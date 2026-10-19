import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';

// 管理者ページ用のデータ取得。合い言葉（Deno.env の ADMIN_PASSWORD）を照合し、
// 通ったものだけ asServiceRole で全ユーザー横断の読み取りを行う。
// 合い言葉をサーバー側に置くのは、クライアントに埋めるとビルド後のJSから読めてしまうため。

// list() の既定 limit は 50。明示しないと51件目以降が黙って消えるので必ず渡す。
const PAGE = 500;
const MAX_ROWS = 20000;
const EXPORT_PAGE = 200;

// 分析はメタデータだけあれば足りる。score_details / timeseries_data / practice_menu は
// 巨大なJSON文字列なので取得しない。
const ANALYSIS_FIELDS = [
  'id',
  'title',
  'created_by',
  'created_date',
  'performed_date',
  'status',
  'total_score',
  'shin_score',
  'gi_score',
  'tai_score',
  'age_category',
  'technique_type',
  'player_id',
];

/** 長さを漏らさない範囲での定数時間比較 */
function secretsMatch(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** limit 既定50・1リクエスト5,000件上限を越えてページングで全件集める */
async function listAll(entity: any, sort: string, fields?: string[]): Promise<any[]> {
  const out: any[] = [];
  for (let skip = 0; skip < MAX_ROWS; skip += PAGE) {
    const page = await entity.list(sort, PAGE, skip, fields);
    if (!page || page.length === 0) break;
    out.push(...page);
    if (page.length < PAGE) break;
  }
  return out;
}

/** 実施日時。移行した分析は created_date がサーバー採番の「今日」になるため performed_date を優先 */
function when(a: any): string {
  return a.performed_date || a.created_date;
}

function dayKey(iso: string): string {
  return String(iso).slice(0, 10);
}

function average(nums: number[]): number | null {
  const valid = nums.filter((n) => typeof n === 'number' && !Number.isNaN(n));
  if (valid.length === 0) return null;
  return Math.round(valid.reduce((s, n) => s + n, 0) / valid.length);
}

function countBy(rows: any[], key: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) {
    const k = r[key] || 'unknown';
    out[k] = (out[k] || 0) + 1;
  }
  return out;
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    // アプリ自体がログイン必須なので、ログインしていない呼び出しはここで落とす（多層防御）
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const expected = Deno.env.get('ADMIN_PASSWORD');
    if (!expected) {
      // 未設定を「誰でも通る」に倒さない
      return Response.json(
        { error: 'ADMIN_PASSWORD が未設定です。Base44の関数環境変数に設定してください。' },
        { status: 500 },
      );
    }

    const { password, action, analysis_id, entity, skip } = await req.json();
    if (typeof password !== 'string' || !secretsMatch(password, expected)) {
      return Response.json({ error: '合い言葉が違います' }, { status: 401 });
    }

    const svc = base44.asServiceRole.entities;

    if (action === 'verify') {
      return Response.json({ success: true });
    }

    if (action === 'deleteAnalysis') {
      if (!analysis_id) return Response.json({ error: 'analysis_id が必要です' }, { status: 400 });
      await svc.Analysis.delete(analysis_id);
      return Response.json({ success: true });
    }

    if (action === 'stats') {
      const [analyses, players, users] = await Promise.all([
        listAll(svc.Analysis, '-created_date', ANALYSIS_FIELDS),
        listAll(svc.Player, '-created_date', ['id', 'created_by', 'created_date']),
        listAll(svc.User, '-created_date', ['id', 'email', 'created_date']),
      ]);

      const now = Date.now();
      const since = (days: number) => now - days * 86400000;
      const inLast = (days: number) =>
        analyses.filter((a) => new Date(when(a)).getTime() >= since(days)).length;

      // 直近30日の日別件数（0件の日も埋める）
      const counts: Record<string, number> = {};
      for (const a of analyses) {
        const t = new Date(when(a)).getTime();
        if (t >= since(30)) counts[dayKey(when(a))] = (counts[dayKey(when(a))] || 0) + 1;
      }
      const daily: { date: string; count: number }[] = [];
      for (let i = 29; i >= 0; i--) {
        const d = dayKey(new Date(now - i * 86400000).toISOString());
        daily.push({ date: d, count: counts[d] || 0 });
      }

      return Response.json({
        totals: {
          users: users.length,
          analyses: analyses.length,
          players: players.length,
        },
        recent: { last7: inLast(7), last30: inLast(30) },
        avg_total_score: average(analyses.map((a) => a.total_score)),
        by_age_category: countBy(analyses, 'age_category'),
        by_technique: countBy(analyses, 'technique_type'),
        daily,
      });
    }

    if (action === 'users') {
      const [users, analyses] = await Promise.all([
        listAll(svc.User, '-created_date', ['id', 'email', 'full_name', 'created_date']),
        listAll(svc.Analysis, '-created_date', ANALYSIS_FIELDS),
      ]);

      const byUser: Record<string, any[]> = {};
      for (const a of analyses) {
        const k = a.created_by || 'unknown';
        (byUser[k] ||= []).push(a);
      }

      const rows = users.map((u: any) => {
        const mine = byUser[u.email] || [];
        const dates = mine.map((a) => when(a)).sort();
        return {
          id: u.id,
          email: u.email,
          full_name: u.full_name || '',
          created_date: u.created_date,
          analysis_count: mine.length,
          last_analysis_date: dates.length ? dates[dates.length - 1] : null,
          avg_total_score: average(mine.map((a) => a.total_score)),
        };
      });

      // 分析はあるがUserに紐づかない created_by（退会・別アカウント等）を取りこぼさない
      const known = new Set(users.map((u: any) => u.email));
      const orphans = Object.keys(byUser).filter((k) => !known.has(k));

      return Response.json({ users: rows, orphan_owners: orphans });
    }

    if (action === 'analyses') {
      const analyses = await listAll(svc.Analysis, '-created_date', ANALYSIS_FIELDS);
      return Response.json({
        analyses: analyses.map((a) => ({ ...a, performed_or_created: when(a) })),
      });
    }

    // Base44 から移すための書き出し。表ごとに少しずつ（1回 200 件）全項目を返す。
    // 1回で全部返すと、分析の大きな項目（score_details など）で応答が大きくなりすぎるため
    if (action === 'exportPage') {
      const ALLOWED = ['Analysis', 'Player', 'Proposal', 'ReferenceVideo', 'UserVideo', 'User'];
      if (!ALLOWED.includes(entity)) return Response.json({ error: `書き出せない表: ${entity}` }, { status: 400 });
      const n = Math.max(0, Number(skip) || 0);
      const fields = entity === 'User' ? ['id', 'email', 'full_name', 'role', 'created_date', 'updated_date'] : undefined;
      const rows = await svc[entity].list('created_date', EXPORT_PAGE, n, fields);
      return Response.json({ entity, skip: n, rows: rows || [], done: !rows || rows.length < EXPORT_PAGE });
    }

    return Response.json({ error: `未知の action: ${action}` }, { status: 400 });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});
