// VPS のサーバー（backend/accounts.py）と話す部品。ログイン・データの保存はすべてここを通る。
//
// ログインの印（トークン）はこのブラウザの localStorage に置き、毎回 Authorization: Bearer で送る。
// サーバーの場所は骨格分析と同じ VPS（VITE_ACCOUNTS_BACKEND で変えられる）。

export const API_BASE: string =
  (import.meta as any).env?.VITE_ACCOUNTS_BACKEND
  || (import.meta as any).env?.VITE_POSE_BACKEND
  || 'https://133-18-141-81.sslip.io';

const TOKEN_KEY = 'kendo_token';
let authExpiredDispatched = false;

export type Role = 'admin' | 'staff' | 'parent' | 'child';
export type User = {
  id: string; email: string; login_id: string | null; name: string; full_name: string; role: Role;
  family_id: string | null; family_code: string | null; has_password: boolean; has_google: boolean;
  created_date: string; last_login?: string; player_ids?: string[]; disabled?: boolean;
};

// パスワードの決まり（サーバーの check_pw_rule と同じ）: 8文字以上・英字と数字・大文字1つ以上
export const PW_HINT = '8文字以上・英字と数字を両方・大文字を1つ以上';
export const pwOk = (pw: string) => pw.length >= 8 && /[A-Za-z]/.test(pw) && /[0-9]/.test(pw) && /[A-Z]/.test(pw);

// ID の決まり（サーバーの norm_login_id と同じ）。ひらがな・カタカナ・漢字も使える
export const ID_HINT = '3〜20文字。ひらがな・カタカナ・漢字・英字・数字と「_ - .」が使えます';
export const idOk = (v: string) => { const s = v.normalize('NFKC').trim(); return s.length >= 3 && s.length <= 20 && /^[\p{L}\p{N}_.\-]+$/u.test(s); };

// 指導者（管理者・スタッフ）の補足コメント
export type NoteSection = 'ai_comment' | 'practice_menu';
export type AnalysisNote = { id: string; analysis_id: string; section: NoteSection; author_id: string; author_name: string;
  author_role: string; body: string; created_date: string; updated_date: string };
export const notes = {
  list: (aid: string) => api<AnalysisNote[]>('GET', `/analyses/${aid}/notes`),
  add: (aid: string, section: NoteSection, body: string) => api<AnalysisNote>('POST', `/analyses/${aid}/notes`, { section, body }),
  edit: (aid: string, nid: string, body: string) => api<AnalysisNote>('PUT', `/analyses/${aid}/notes/${nid}`, { body }),
  remove: (aid: string, nid: string) => api('DELETE', `/analyses/${aid}/notes/${nid}`),
};

// 人が決めた打突の部位（正解データ）。試合ビューアの印を分析ごとに丸ごと送る
export type StrikeLabel = { t: number; part: 'men' | 'kote' | 'do' | 'tsuki' | 'none' | 'unknown'; striker: 0 | 1; added: boolean; hit?: boolean; waza?: string; wazaAi?: string; fail?: string; pose: unknown[] | null };
export type StrikeLabelSummary = { analyses: number; parts: Record<string, number>; with_pose: number; added: number; goal: Record<string, number> };
export const strikeLabels = {
  put: (aid: string, fps: number, labels: StrikeLabel[], tsuba: { t: number; ok: boolean }[] = []) => api<{ ok: boolean; saved: number }>('PUT', `/analyses/${aid}/strike-labels`, { fps, labels, tsuba }),
  summary: () => api<StrikeLabelSummary>('GET', '/strike-labels/summary'),
};

// Colab の鍵（Colab が学習の答えをサーバーへ直接送るためだけの鍵。管理者・スタッフだけ）
export const colabKey = {
  status: () => api<{ has_key: boolean; created_at: string | null; last_used: string | null }>('GET', '/colab-key'),
  create: () => api<{ key: string }>('POST', '/colab-key'),
  remove: () => api<{ ok: boolean }>('DELETE', '/colab-key'),
};

// 人が直した骨格（骨格のAIを学び直す材料）。直したコマの、直す前と後の骨格の数字だけを分析ごとに丸ごと送る
export type PoseFix = { i: number; t: number; k: 0 | 1; hand: boolean; before: number[] | null; after: number[] | null };
export type PoseFixSummary = { analyses: number; frames: number; hand: number };
export const poseFixes = {
  put: (aid: string, fps: number, fixes: PoseFix[]) => api<{ ok: boolean; saved: number }>('PUT', `/analyses/${aid}/pose-fixes`, { fps, fixes }),
  summary: () => api<PoseFixSummary>('GET', '/pose-fixes/summary'),
};

export const ROLE_LABEL: Record<Role, string> = { admin: '管理者', staff: 'スタッフ', parent: '親', child: '子ども（選手）' };

export function getToken(): string | null {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}
export function setToken(t: string | null): void {
  if (t) authExpiredDispatched = false;
  try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch { /* 保存できなくても続ける */ }
}

/** ログインが必要な別経路の通信に付けるヘッダー。未ログインなら通信しないため null を返す */
export function authorizationHeaders(): Record<string, string> | null {
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}` } : null;
}

/** 別経路の通信でも、期限切れならいつものログイン切れとして画面に知らせる */
export function handleAuthExpired(res: Response): void {
  if (res.status !== 401 || !getToken()) return;
  setToken(null);
  if (!authExpiredDispatched) {
    authExpiredDispatched = true;
    window.dispatchEvent(new Event('kendo:auth-expired'));
  }
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const token = getToken();
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api${path}`, {
      method,
      headers: {
        ...(isForm || body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'サーバーにつながりません。通信の状態を確かめてください');
  }
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    if (res.status === 401 && token) {
      if (!path.startsWith('/auth/')) handleAuthExpired(res);
      else setToken(null);
    }
    throw new ApiError(res.status, (data && (data.detail || data.error)) || `エラー（${res.status}）`);
  }
  return data as T;
}

/** サーバーが返すファイルの場所（/api/files/…）を、画面からそのまま開けるアドレスにする */
export const fileUrl = (u: string) => (u && u.startsWith('/api/') ? `${API_BASE}${u}` : u);

// ---- ログイン ----
type Session = { token: string; user: User };
const keep = (s: Session) => { setToken(s.token); return s.user; };

export const auth = {
  config: () => api<{ google_client_id: string | null; mail_enabled: boolean }>('GET', '/auth/config'),
  me: () => api<User>('GET', '/auth/me'),
  /** login はメールアドレスか ID（@ があればメールアドレスとして探す） */
  login: async (login: string, password: string) => keep(await api<Session>('POST', '/auth/login', { login, password })),
  register: async (b: { email: string; login_id: string; password: string; name: string; role: 'parent' | 'child'; family_code?: string }) =>
    keep(await api<Session>('POST', '/auth/register', b)),
  /** Google で入る。初めての人は need_register が返るので、親か子どもかを選んで、もう一度送る */
  google: async (b: { id_token: string; role?: string; name?: string; login_id?: string; family_code?: string }) => {
    const r = await api<any>('POST', '/auth/google', b);
    if (r.need_register) return { needRegister: true as const, email: r.email as string, name: r.name as string };
    return { needRegister: false as const, user: keep(r) };
  },
  logout: async () => { try { await api('POST', '/auth/logout'); } catch { /* もう切れていても良い */ } setToken(null); },
  forgot: (email: string) => api('POST', '/auth/forgot', { email }),
  reset: (token: string, password: string) => api('POST', '/auth/reset', { token, password }),
  profile: (b: { name?: string; login_id?: string; password?: string; new_password?: string }) => api<User>('POST', '/auth/profile', b),
};

export const family = {
  get: () => api<{ code: string | null; members: { id: string; name: string; login_id?: string | null; role: Role; email: string }[] }>('GET', '/family'),
  join: (code: string) => api('POST', '/family/join', { code }),
};

export const admin = {
  users: () => api<User[]>('GET', '/admin/users'),
  /** 管理者が利用者を作る（立場を選べる。最初のパスワードは管理者が決めて本人に伝える） */
  createUser: (b: { role: Role; name: string; login_id: string; email: string; password: string; family_code?: string; player_ids?: string[] }) =>
    api<User>('POST', '/admin/users', b),
  updateUser: (id: string, b: { disabled?: boolean; role?: Role; login_id?: string; name?: string; family_code?: string; player_ids?: string[] }) => api<User>('PUT', `/admin/users/${id}`, b),
  deleteUser: (id: string) => api('DELETE', `/admin/users/${id}`),
  resetPassword: (id: string, password: string) => api('POST', `/admin/users/${id}/reset-password`, { password }),
  families: () => api<any[]>('GET', '/admin/families'),
  stats: () => api<any>('GET', '/admin/stats'),
};

/** Base44 のエンティティと同じ使い方（list/get/create/update/delete）で使える入れ物 */
function table(path: string) {
  return {
    list: (..._args: unknown[]) => api<any[]>('GET', `/${path}`),
    filter: (q: Record<string, string>) => api<any[]>('GET', `/${path}?${new URLSearchParams(q)}`),
    get: (id: string) => api<any>('GET', `/${path}/${id}`),
    create: (data: any) => api<any>('POST', `/${path}`, data),
    update: (id: string, data: any) => api<any>('PUT', `/${path}/${id}`, data),
    delete: (id: string) => api('DELETE', `/${path}/${id}`),
  };
}

export const entities = {
  Analysis: table('analyses'),
  Player: table('players'),
  ReferenceVideo: table('reference_videos'),
  Proposal: table('proposals'),
};

/** わたしの師匠動画（親・子ども専用。自分の家族だけが見られる） */
export const myRefs = {
  list: () => api<any[]>('GET', '/my_refs'),
  create: (data: any) => api<any>('POST', '/my_refs', data),
  update: (id: string, data: any) => api<any>('PUT', `/my_refs/${id}`, data),
  remove: (id: string) => api('DELETE', `/my_refs/${id}`),
};

export async function uploadFile(file: File): Promise<{ file_url: string }> {
  const fd = new FormData();
  fd.append('file', file);
  const r = await api<{ file_url: string }>('POST', '/files', fd);
  return { file_url: fileUrl(r.file_url) };
}
