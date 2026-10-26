// 管理者ページ（管理者だけ）。利用者の立場（管理者・スタッフ・親・子ども）を変える、
// 家族コードでつなぎ直す、スタッフに担当の選手を割り当てる、仮のパスワードを決める、利用状況を見る。
// 見える範囲の決まりはサーバー（backend/accounts.py）が守る。この画面は操作の入口だけ。
import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck, Users, Home, BarChart3, Loader2, Trash2, KeyRound, Search, UserPlus, UserCog } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/lib/AuthContext';
import { admin, entities, ROLE_LABEL, pwOk, PW_HINT, idOk, ID_HINT, type Role, type User } from '@/lib/api';

const TABS = [
  { key: 'users', label: '利用者', icon: Users },
  { key: 'staff', label: 'スタッフ', icon: UserCog },
  { key: 'families', label: '家族', icon: Home },
  { key: 'stats', label: '利用状況', icon: BarChart3 },
] as const;

const fmt = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('ja-JP') : '—');

export default function Admin() {
  const { user, isAdmin } = useAuth();
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>('users');
  if (!isAdmin) {
    return <div className="max-w-xl mx-auto text-center py-16 text-stone-500">このページは管理者だけが使えます。</div>;
  }
  return (
    <div className="max-w-6xl mx-auto space-y-5">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#1a2c47] to-[#0f1b30] flex items-center justify-center">
          <ShieldCheck className="h-5 w-5 text-[#e9c87a]" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-stone-900">管理者</h1>
          <p className="text-sm text-stone-500">{user?.name || user?.email} さん（管理者）</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link to="/ground-truth" className="px-4 py-2 rounded-lg text-sm font-semibold border bg-white">正解データを管理</Link>
        {TABS.map(({ key, label, icon: Icon }) => (
          <button key={key} onClick={() => setTab(key)}
            className={`px-4 py-2 rounded-lg text-sm font-semibold border inline-flex items-center gap-1.5 ${tab === key ? 'bg-stone-900 border-stone-900 text-white' : 'bg-white border-[#ddd2bf] text-stone-700 hover:border-brand-400'}`}>
            <Icon className="h-4 w-4" />{label}
          </button>
        ))}
      </div>
      {tab === 'users' && <UsersTab mode="users" />}
      {tab === 'staff' && <UsersTab mode="staff" />}
      {tab === 'families' && <FamiliesTab />}
      {tab === 'stats' && <StatsTab />}
    </div>
  );
}

// 利用者の一覧。mode="users" は管理者・親・子ども、mode="staff" はスタッフだけ（担当の選手も出す）
function UsersTab({ mode }: { mode: 'users' | 'staff' }) {
  const staffMode = mode === 'staff';
  const { toast } = useToast();
  const { user: me } = useAuth();
  const [users, setUsers] = useState<User[] | null>(null);
  const [players, setPlayers] = useState<any[]>([]);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [roleFilter, setRoleFilter] = useState<Role | 'all'>('all');
  const [adding, setAdding] = useState(false);

  const load = async () => {
    try {
      const [u, p] = await Promise.all([admin.users(), entities.Player.list()]);
      setUsers(u); setPlayers(p);
    } catch (e: any) { toast({ title: '読み込めませんでした', description: e.message, variant: 'destructive' }); }
  };
  useEffect(() => { load(); }, []);

  const run = async (f: () => Promise<unknown>, ok: string) => {
    try { await f(); toast({ title: ok }); await load(); }
    catch (e: any) { toast({ title: 'できませんでした', description: e.message, variant: 'destructive' }); }
  };

  const inTab = useMemo(() => (users || []).filter((u) => (u.role === 'staff') === staffMode), [users, staffMode]);
  const shown = useMemo(() => inTab.filter((u) => (roleFilter === 'all' || u.role === roleFilter) &&
    (!q || `${u.name} ${u.login_id || ''} ${u.email} ${u.family_code || ''}`.toLowerCase().includes(q.toLowerCase()))), [inTab, q, roleFilter]);
  const playerName = (id: string) => players.find((p) => p.id === id)?.name || '（消えた選手）';
  const count = (r: Role) => (users || []).filter((u) => u.role === r).length;

  if (!users) return <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-stone-300" /></div>;
  return (
    <div className="space-y-3">
      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-400" />
        <Input className="pl-9" placeholder="名前・ID・メール・家族コードで探す" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {/* 立場でしぼる（利用者のタブだけ）／追加ボタン */}
      <div className="flex flex-wrap items-center gap-1.5">
        {staffMode ? (
          <span className="text-sm font-semibold text-stone-700">スタッフ（{inTab.length}人）</span>
        ) : (['all', 'admin', 'parent', 'child'] as const).map((r) => (
          <button key={r} onClick={() => setRoleFilter(r)}
            className={`rounded-full px-3 py-1.5 text-sm font-semibold border ${roleFilter === r ? 'bg-stone-900 border-stone-900 text-white' : 'bg-white border-[#ddd2bf] text-stone-700 hover:border-brand-400'}`}>
            {r === 'all' ? `すべて（${inTab.length}）` : `${ROLE_LABEL[r]}（${count(r)}）`}
          </button>
        ))}
        <div className="flex-1" />
        <Button size="sm" onClick={() => setAdding(!adding)} className="gap-1.5"><UserPlus className="h-4 w-4" />{adding ? '閉じる' : staffMode ? 'スタッフを追加' : '利用者を追加'}</Button>
      </div>
      {adding && <AddUser players={players} roles={staffMode ? ['staff'] : ['parent', 'child', 'admin']} onDone={() => { setAdding(false); load(); }} />}
      {shown.length === 0 && (
        <p className="text-sm text-stone-500 bg-white rounded-2xl border border-stone-200 p-4">
          {staffMode ? 'まだスタッフはいません。「スタッフを追加」で作れます。' : '当てはまる人はいません。'}
        </p>
      )}
      <div className={`bg-white rounded-2xl border border-stone-200 divide-y ${shown.length ? '' : 'hidden'}`}>
        {shown.map((u) => (
          <div key={u.id} className="p-3 sm:p-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex-1 min-w-[12rem]">
                <div className="font-semibold text-stone-900">{u.name || '（名前なし）'}{u.id === me?.id && <span className="ml-1 text-xs text-brand-600">あなた</span>}{u.disabled && <span className="ml-1.5 rounded bg-red-100 px-1.5 py-0.5 text-xs font-bold text-red-700">停止中</span>}</div>
                <div className="text-xs text-stone-500">ID: {u.login_id || '（なし）'}　{u.email}　登録 {fmt(u.created_date)}　最後のログイン {fmt(u.last_login)}</div>
              </div>
              <select value={u.role} disabled={u.id === me?.id}
                onChange={(e) => run(() => admin.updateUser(u.id, { role: e.target.value as Role }), '立場を変えました')}
                className="border rounded-md px-2 py-1.5 text-sm bg-white">
                {(Object.keys(ROLE_LABEL) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
              </select>
              {staffMode ? (
                <span className="text-xs text-stone-600 max-w-[16rem]">
                  担当：{(u.player_ids || []).length ? (u.player_ids || []).map(playerName).join('、') : 'まだいません'}
                </span>
              ) : (
                <span className="text-xs text-stone-500 w-28">{u.family_code ? `家族 ${u.family_code}` : '家族なし'}</span>
              )}
              {u.id !== me?.id && (
                <Button size="sm" variant="outline" className={u.disabled ? 'text-emerald-700' : 'text-red-600'}
                  onClick={() => { if (u.disabled || window.confirm(`${u.name || u.email} さんを停止しますか？（ログインできなくなります。データは消えません）`))
                    run(() => admin.updateUser(u.id, { disabled: !u.disabled }), u.disabled ? '再開しました' : '停止しました'); }}>
                  {u.disabled ? '再開' : '停止'}
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={() => setOpen(open === u.id ? null : u.id)}>くわしく</Button>
            </div>
            {open === u.id && (
              <UserDetail u={u} players={players} isMe={u.id === me?.id} run={run} />
            )}
          </div>
        ))}
      </div>
      <p className="text-xs text-stone-500">
        {staffMode
          ? 'スタッフは、担当の選手の情報・点数・成長の記録を見て、AIコメントや練習メニューに補足コメントを書けます。「くわしく」で担当の選手を選びなおせます。「停止」でログインできなくなります（データは消えません。「再開」でもどります）。'
          : '立場の意味: 管理者＝すべて見られる／親・子ども＝自分の家族だけ。新しく登録した人は「親」か「子ども」になります。立場を「スタッフ」に変えると「スタッフ」のタブに移ります。'}
      </p>
    </div>
  );
}

// 管理者が利用者を作る。立場（親・子ども・スタッフ・管理者）を選ぶ。最初のパスワードは管理者が決めて、本人に直接伝える
function AddUser({ players, onDone, roles = ['parent', 'child', 'staff', 'admin'] }: { players: any[]; onDone: () => void; roles?: Role[] }) {
  const { toast } = useToast();
  const [role, setRole] = useState<Role>(roles[0]);
  const [name, setName] = useState('');
  const [loginId, setLoginId] = useState('');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [code, setCode] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const family = role === 'parent' || role === 'child';
  const ready = !!name.trim() && idOk(loginId) && /@/.test(email) && pwOk(pw);

  const save = async () => {
    setBusy(true);
    try {
      await admin.createUser({ role, name, login_id: loginId, email, password: pw,
        family_code: family && code ? code : undefined, player_ids: role === 'staff' ? picked : undefined });
      toast({ title: `${ROLE_LABEL[role]}の「${name}」さんを作りました`, description: 'IDとパスワードを本人に直接伝えてください' });
      onDone();
    } catch (e: any) { toast({ title: '作れませんでした', description: e.message, variant: 'destructive' }); }
    finally { setBusy(false); }
  };

  return (
    <div className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-5 space-y-3 text-sm">
      <div className="font-bold text-stone-900">{roles.length === 1 ? `${ROLE_LABEL[roles[0]]}を追加` : '利用者を追加'}</div>
      <div className="space-y-1">
        <div className={`font-semibold ${roles.length === 1 ? 'hidden' : ''}`}>立場</div>
        <div className={`flex flex-wrap gap-2 ${roles.length === 1 ? 'hidden' : ''}`}>
          {roles.map((r) => (
            <button key={r} type="button" onClick={() => setRole(r)}
              className={`rounded-lg border-2 px-3 py-2 font-semibold ${role === r ? 'border-primary bg-primary/5 text-stone-900' : 'border-[#ddd2bf] text-stone-600'}`}>
              {ROLE_LABEL[r]}
            </button>
          ))}
        </div>
        <p className="text-xs text-stone-500">
          {role === 'parent' && '親：自分の家族の分析や結果を見ます。'}
          {role === 'child' && '子ども（選手）：自分の家族の分析や結果を見ます。選手カードが自動でできます。'}
          {role === 'staff' && 'スタッフ：担当の選手だけを見ます。'}
          {role === 'admin' && '管理者：すべての家族と選手を見られ、利用者の管理ができます。'}
        </p>
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <label className="space-y-1"><span className="font-semibold">お名前</span>
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={30} placeholder="例: 佐藤 花子" /></label>
        <label className="space-y-1"><span className="font-semibold">ID（ログインに使う名前）</span>
          <Input value={loginId} onChange={(e) => setLoginId(e.target.value)} maxLength={20} placeholder="例: さとうはなこ" />
          <span className="block text-xs text-stone-500">{ID_HINT}</span></label>
        <label className="space-y-1"><span className="font-semibold">メールアドレス</span>
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="例: hanako@example.com" />
          <span className="block text-xs text-stone-500">パスワードを忘れたときのメールが、ここに届きます。</span></label>
        <label className="space-y-1"><span className="font-semibold">最初のパスワード</span>
          <Input type="text" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="例: Kendo2026" autoComplete="off" />
          <span className="block text-xs text-stone-500">{PW_HINT}。本人に直接伝えてください。</span></label>
        {family && (
          <label className="space-y-1 sm:col-span-2"><span className="font-semibold">家族コード（あれば）</span>
            <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="例: K7Q3-XP9M" className="tracking-widest" />
            <span className="block text-xs text-stone-500">同じ家族の人がもう登録していれば、その家族コードを入れます。空なら新しい家族ができます。</span></label>
        )}
        {role === 'staff' && (
          <div className="space-y-1 sm:col-span-2">
            <div className="font-semibold">担当の選手（{picked.length}人）</div>
            <div className="max-h-40 overflow-auto bg-stone-50 border rounded-lg p-2 grid sm:grid-cols-3 gap-1">
              {players.length === 0 && <span className="text-xs text-stone-500">まだ選手がいません。あとからでも選べます。</span>}
              {players.map((p) => (
                <label key={p.id} className="flex items-center gap-1.5">
                  <input type="checkbox" checked={picked.includes(p.id)}
                    onChange={(e) => setPicked(e.target.checked ? [...picked, p.id] : picked.filter((x) => x !== p.id))} />
                  {p.name || '（名前なし）'}
                </label>
              ))}
            </div>
          </div>
        )}
      </div>
      <Button onClick={save} disabled={!ready || busy}>{busy ? '作っています…' : `${ROLE_LABEL[role]}として作る`}</Button>
    </div>
  );
}

function UserDetail({ u, players, isMe, run }: { u: User; players: any[]; isMe: boolean; run: (f: () => Promise<unknown>, ok: string) => void }) {
  const [code, setCode] = useState(u.family_code || '');
  const [pw, setPw] = useState('');
  const [lid, setLid] = useState(u.login_id || '');
  const [picked, setPicked] = useState<string[]>(u.player_ids || []);
  return (
    <div className="mt-3 grid gap-3 sm:grid-cols-2 bg-stone-50 rounded-xl p-3 text-sm">
      {(u.role === 'parent' || u.role === 'child') && (
        <div className="space-y-1">
          <div className="font-semibold">家族コードでつなぎ直す</div>
          <div className="flex gap-2">
            <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ABCD-EFGH" className="h-9" />
            <Button size="sm" onClick={() => run(() => admin.updateUser(u.id, { family_code: code }), '家族を変えました')}>変える</Button>
          </div>
        </div>
      )}
      {u.role === 'staff' && (
        <div className="space-y-1 sm:col-span-2">
          <div className="font-semibold">担当の選手（{picked.length}人）</div>
          <div className="max-h-48 overflow-auto bg-white border rounded-lg p-2 grid sm:grid-cols-3 gap-1">
            {players.map((p) => (
              <label key={p.id} className="flex items-center gap-1.5">
                <input type="checkbox" checked={picked.includes(p.id)}
                  onChange={(e) => setPicked(e.target.checked ? [...picked, p.id] : picked.filter((x) => x !== p.id))} />
                {p.name || '（名前なし）'}
              </label>
            ))}
          </div>
          <Button size="sm" onClick={() => run(() => admin.updateUser(u.id, { player_ids: picked }), '担当を保存しました')}>担当を保存</Button>
        </div>
      )}
      <div className="space-y-1">
        <div className="font-semibold">IDを変える</div>
        <div className="flex gap-2">
          <Input value={lid} onChange={(e) => setLid(e.target.value)} maxLength={20} className="h-9" />
          <Button size="sm" variant="outline" disabled={!idOk(lid) || lid === (u.login_id || '')}
            onClick={() => run(() => admin.updateUser(u.id, { login_id: lid }), 'IDを変えました')}>変える</Button>
        </div>
        <p className="text-xs text-stone-500">{ID_HINT}</p>
      </div>
      <div className="space-y-1">
        <div className="font-semibold flex items-center gap-1"><KeyRound className="h-4 w-4" />仮のパスワードを決める</div>
        <div className="flex gap-2">
          <Input type="text" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="例: Kendo2026" className="h-9" />
          <Button size="sm" variant="outline" disabled={!pwOk(pw)}
            onClick={() => run(() => admin.resetPassword(u.id, pw), '仮のパスワードにしました。本人に伝えてください')}>決める</Button>
        </div>
        <p className="text-xs text-stone-500">{PW_HINT}。メールが届かない人のため。決めたら本人に直接伝えてください。</p>
      </div>
      {!isMe && (
        <div className="flex items-end">
          <Button size="sm" variant="outline" className="text-red-600"
            onClick={() => { if (window.confirm(`${u.name || u.email} さんのアカウントを消しますか？（選手カードと分析は残ります）`)) run(() => admin.deleteUser(u.id), 'アカウントを消しました'); }}>
            <Trash2 className="h-4 w-4 mr-1" />アカウントを消す
          </Button>
        </div>
      )}
    </div>
  );
}

function FamiliesTab() {
  const [fams, setFams] = useState<any[] | null>(null);
  useEffect(() => { admin.families().then(setFams).catch(() => setFams([])); }, []);
  if (!fams) return <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-stone-300" /></div>;
  if (!fams.length) return <p className="text-sm text-stone-500">まだ家族はありません。</p>;
  return (
    <div className="grid sm:grid-cols-2 gap-3">
      {fams.map((f) => (
        <div key={f.id} className="bg-white rounded-2xl border border-stone-200 p-4 text-sm">
          <div className="font-bold tracking-widest text-stone-900">{f.code}</div>
          <div className="mt-2 text-stone-700">
            {f.members.map((m: any) => <div key={m.id}>{ROLE_LABEL[m.role as Role]}：{m.name || m.email}</div>)}
          </div>
          <div className="mt-2 text-xs text-stone-500">選手カード: {f.players.map((p: any) => p.name || '（名前なし）').join('、') || 'なし'}</div>
        </div>
      ))}
    </div>
  );
}

function StatsTab() {
  const [s, setS] = useState<any>(null);
  useEffect(() => { admin.stats().then(setS).catch(() => setS({})); }, []);
  if (!s) return <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-stone-300" /></div>;
  const box = (label: string, v: any) => (
    <div className="bg-white rounded-xl border border-stone-100 p-4"><p className="text-xs text-stone-400">{label}</p><p className="text-2xl font-bold text-stone-900 mt-1">{v ?? 0}</p></div>
  );
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
      {box('管理者', s.users?.admin)}{box('スタッフ', s.users?.staff)}{box('親', s.users?.parent)}{box('子ども', s.users?.child)}
      {box('家族', s.families)}{box('選手カード', s.players)}{box('分析', s.analyses)}{box('お手本動画', s.reference_videos)}
    </div>
  );
}
