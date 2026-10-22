// AIチャットを、剣道AIコーチのサーバー（VPS）の Gemini（有料キー）で答えてもらう部分。
// 1日の回数の上限はサーバーが数える（1台20回が既定。日本時間の0時で戻る）。
// device は、この端末を見分けるためだけの目印（名前などは入っていない）。

const BACKEND: string =
  (import.meta as any).env?.VITE_COMMENT_BACKEND
  || (import.meta as any).env?.VITE_POSE_BACKEND
  || 'https://133-18-141-81.sslip.io';

const DEVICE_KEY = 'kendo_chat_device';

function deviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = 'd' + crypto.randomUUID().replace(/-/g, '').slice(0, 24);
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return '';   // 覚えられない端末は、サーバー側で回線ごとに数える
  }
}

export interface ChatTurn { role: 'user' | 'assistant'; content: string }

export interface ChatReply {
  ok: boolean;
  text: string | null;
  /** 今日あと何回聞けるか */
  remaining: number | null;
  limit: number | null;
  error: string | null;
}

/** persona: coach＝AIコーチ（おとな）、kenta＝けんたくん（こども）。memo: 本人が覚えておいてほしいこと */
export async function askCoach(messages: ChatTurn[], opts: { persona?: 'coach' | 'kenta'; memo?: string } = {}): Promise<ChatReply> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 60000);
  try {
    const res = await fetch(`${BACKEND}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ device: deviceId(), messages: messages.slice(-16), persona: opts.persona || 'coach', memo: opts.memo || '' }),
      signal: ctl.signal,
    });
    const body = await res.json().catch(() => ({}));
    return {
      ok: !!body.ok && !!body.text,
      text: body.text ?? null,
      remaining: typeof body.remaining === 'number' ? body.remaining : null,
      limit: typeof body.limit === 'number' ? body.limit : null,
      error: body.error ?? (res.ok ? null : `通信エラー（${res.status}）`),
    };
  } catch (e) {
    const aborted = e instanceof DOMException && e.name === 'AbortError';
    return { ok: false, text: null, remaining: null, limit: null,
      error: aborted ? '時間がかかりすぎました。もう一度お試しください。' : 'サーバーにつながりませんでした。通信の状態をご確認ください。' };
  } finally {
    clearTimeout(timer);
  }
}

/** 今日あと何回聞けるか（画面を開いたときに出す） */
export async function chatRemaining(): Promise<{ remaining: number; limit: number } | null> {
  try {
    const res = await fetch(`${BACKEND}/chat/remaining?device=${encodeURIComponent(deviceId())}`);
    const b = await res.json();
    return typeof b.remaining === 'number' ? { remaining: b.remaining, limit: b.limit } : null;
  } catch {
    return null;
  }
}
