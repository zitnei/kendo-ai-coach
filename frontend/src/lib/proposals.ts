// 提案（社長への提案と、それへのコメント）の保存・読み出し。
//
// いまは試作なので、この端末のブラウザにだけ保存する（サーバーには送らない・本番には出していない）。
// 社長が自分の端末からコメントできるようにするには、保存先を共有の場所（Base44 のエンティティなど）に
// 替える必要がある。そのときは、この中の read / write だけを差し替えればよい（画面はこの関数だけを使う）。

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
}

export interface Proposal {
  id: string;
  title: string;
  body: string;
  author: string;
  status: ProposalStatus;
  created_at: string;
  updated_at: string;
  comments: ProposalComment[];
}

const KEY = 'kendo_proposals_v1';

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const now = () => new Date().toISOString();

function read(): Proposal[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function write(all: Proposal[]): void {
  localStorage.setItem(KEY, JSON.stringify(all));
}

/** 新しい順 */
export function listProposals(): Proposal[] {
  return read().sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export function createProposal(p: { title: string; body: string; author: string }): Proposal {
  const item: Proposal = {
    id: newId(), title: p.title.trim(), body: p.body.trim(), author: p.author.trim(),
    status: 'open', created_at: now(), updated_at: now(), comments: [],
  };
  write([item, ...read()]);
  return item;
}

function patch(id: string, f: (p: Proposal) => Proposal): void {
  write(read().map((p) => (p.id === id ? { ...f(p), updated_at: now() } : p)));
}

export function setProposalStatus(id: string, status: ProposalStatus): void {
  patch(id, (p) => ({ ...p, status }));
}

export function addComment(id: string, c: { author: string; body: string }): void {
  patch(id, (p) => ({
    ...p,
    comments: [...p.comments, { id: newId(), author: c.author.trim(), body: c.body.trim(), at: now() }],
  }));
}

export function deleteComment(id: string, commentId: string): void {
  patch(id, (p) => ({ ...p, comments: p.comments.filter((c) => c.id !== commentId) }));
}

export function deleteProposal(id: string): void {
  write(read().filter((p) => p.id !== id));
}
