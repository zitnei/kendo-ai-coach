// AIチャットの記録（自分専用）。続きから見られるように、会話と「覚えておいてほしいこと」を残す。
// ログインしているときはサーバー（本人のアカウント。backend/accounts.py の chat_history）だけに残す
// （同じ端末を家族で使っても、ほかの人の会話が見えないように）。していないときはこの端末に残す。
// 人格（coach＝AIコーチ／kenta＝けんたくん）ごとに別々。
import { api } from '@/lib/api';
import { isAuthed } from '@/lib/authState';

export type Persona = 'coach' | 'kenta';
export type ChatMsg = { role: 'user' | 'assistant'; content: string; error?: boolean; safety?: boolean };
export type ChatSaved = { messages: ChatMsg[]; memo: string };

const localKey = (p: Persona) => `kendo_chat_${p}`;

function readLocal(p: Persona): ChatSaved {
  try {
    const v = JSON.parse(localStorage.getItem(localKey(p)) || 'null');
    return { messages: Array.isArray(v?.messages) ? v.messages : [], memo: typeof v?.memo === 'string' ? v.memo : '' };
  } catch {
    return { messages: [], memo: '' };
  }
}

export async function loadChat(p: Persona): Promise<ChatSaved> {
  if (!isAuthed()) return readLocal(p);
  try {
    const r = await api<ChatSaved>('GET', `/chat_history/${p}`);
    return { messages: r.messages || [], memo: r.memo || '' };
  } catch {
    return { messages: [], memo: '' };
  }
}

export async function saveChat(p: Persona, data: Partial<ChatSaved>): Promise<void> {
  if (isAuthed()) {
    try { await api('PUT', `/chat_history/${p}`, data); } catch { /* サーバーに残せなくても、画面はそのまま使える */ }
    return;
  }
  const keep = { ...readLocal(p), ...data };
  if (keep.messages.length > 200) keep.messages = keep.messages.slice(-200);
  try { localStorage.setItem(localKey(p), JSON.stringify(keep)); } catch { /* 端末に残せなくても続ける */ }
}
