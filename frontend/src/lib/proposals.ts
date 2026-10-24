// 提案（社長への提案と、それへのコメント）の保存・読み出し。
//
// 保存先は Base44 の Proposal（base44/entities/Proposal.jsonc）。ログインしている人なら誰でも読み書きでき、
// 社長と同じものを見て、コメントし合える（提案を消せるのは出した本人だけ）。
// まだ Base44 に Proposal が無いとき（entities push 前）や、ログインしていないときは、
// この端末のブラウザに保存する（storageMode() が 'local' になり、画面に注意を出す）。

import { base44 } from '@/api/base44Client';
import { isAuthed } from './authState';

export type ProposalStatus = 'open' | 'reviewing' | 'adopted' | 'declined';

export const STATUS_LABEL: Record<ProposalStatus, string> = {
  open: '提案中',
  reviewing: '検討中',
  adopted: '採用',
  declined: '見送り',
};

export interface ProposalComment {
  id: string;
  author: string;
  body: string;
  at: string;
  /** 書いた人（ログインしているとき）。消せるのは本人と管理者 */
  user_id?: string;
}

export interface Proposal {
  id: string;
  title: string;
  body: string;
  author: string;
  status: ProposalStatus;
  created_date: string;
  comments: ProposalComment[];
  /** 出した人（サーバーに保存したとき）。消せるのは本人と管理者 */
  created_by?: string;
}

const KEY = 'kendo_proposals_v1';
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const now = () => new Date().toISOString();

// ---- この端末に保存（Base44 が使えないとき） ----
function readLocal(): Proposal[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
function writeLocal(all: Proposal[]): void {
  localStorage.setItem(KEY, JSON.stringify(all));
}

// ---- どちらに保存するか ----
let mode: 'server' | 'local' | null = null;
export const storageMode = () => mode ?? 'local';

const entity = () => (base44 as any).entities?.Proposal;

const normalize = (r: any): Proposal => ({
  id: r.id, title: r.title || '', body: r.body || '', author: r.author || '',
  status: r.status || 'open', created_date: r.created_date || r.created_at || now(),
  comments: Array.isArray(r.comments) ? r.comments : [],
  created_by: r.created_by,
});

/** 新しい順 */
export async function listProposals(): Promise<Proposal[]> {
  if (isAuthed() && entity()) {
    try {
      const rows = await entity().list('-created_date', 200);
      mode = 'server';
      return rows.map(normalize);
    } catch (e) {
      // Proposal がまだ無い（404）など。端末保存に切り替える
      console.warn('提案をサーバーから読めませんでした。この端末に保存します:', e);
    }
  }
  mode = 'local';
  return readLocal().map(normalize).sort((a, b) => b.created_date.localeCompare(a.created_date));
}

export async function createProposal(p: { title: string; body: string; author: string }): Promise<void> {
  const data = { title: p.title.trim(), body: p.body.trim(), author: p.author.trim(), status: 'open' as const, comments: [] };
  if (mode === 'server') { await entity().create(data); return; }
  writeLocal([{ ...data, id: newId(), created_date: now() }, ...readLocal()]);
}

async function patch(p: Proposal, change: Partial<Proposal>): Promise<void> {
  if (mode === 'server') { await entity().update(p.id, change); return; }
  writeLocal(readLocal().map((x) => (x.id === p.id ? { ...x, ...change } : x)));
}

export const setProposalStatus = (p: Proposal, status: ProposalStatus) => patch(p, { status });

export const addComment = (p: Proposal, c: { author: string; body: string; user_id?: string }) =>
  patch(p, { comments: [...p.comments, { id: newId(), author: c.author.trim(), body: c.body.trim(), at: now(), ...(c.user_id ? { user_id: c.user_id } : {}) }] });

export const deleteComment = (p: Proposal, commentId: string) =>
  patch(p, { comments: p.comments.filter((c) => c.id !== commentId) });

export async function deleteProposal(p: Proposal): Promise<void> {
  if (mode === 'server') { await entity().delete(p.id); return; }
  writeLocal(readLocal().filter((x) => x.id !== p.id));
}
