// Google でログインするボタン（Google Identity Services）。
// サーバーに Google のクライアントIDが設定されているときだけ出す（/api/auth/config）。
// 押すと Google の確認の印（id_token）が返るので、onToken に渡す。
import React, { useEffect, useRef, useState } from 'react';
import { auth } from '@/lib/api';

let scriptPromise: Promise<void> | null = null;
function loadScript(): Promise<void> {
  if ((window as any).google?.accounts?.id) return Promise.resolve();
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('Google の部品を読み込めませんでした'));
      document.head.appendChild(s);
    });
  }
  return scriptPromise;
}

export default function GoogleSignIn({ onToken, text = 'signin_with' }: {
  onToken: (idToken: string) => void; text?: 'signin_with' | 'signup_with' | 'continue_with';
}) {
  const box = useRef<HTMLDivElement>(null);
  const [clientId, setClientId] = useState<string | null>(null);
  const cb = useRef(onToken);
  cb.current = onToken;

  useEffect(() => { auth.config().then((c) => setClientId(c.google_client_id)).catch(() => setClientId(null)); }, []);

  useEffect(() => {
    if (!clientId || !box.current) return;
    let alive = true;
    loadScript().then(() => {
      if (!alive || !box.current) return;
      const g = (window as any).google.accounts.id;
      g.initialize({ client_id: clientId, callback: (r: { credential: string }) => cb.current(r.credential) });
      g.renderButton(box.current, { theme: 'outline', size: 'large', text, width: box.current.clientWidth || 320, locale: 'ja' });
    }).catch(() => { /* 出せなければメールで入ってもらう */ });
    return () => { alive = false; };
  }, [clientId, text]);

  if (!clientId) return null;
  return (
    <div className="mb-6">
      <div ref={box} className="w-full flex justify-center" />
      <div className="relative mt-6">
        <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-border" /></div>
        <div className="relative flex justify-center text-xs"><span className="bg-card px-3 text-muted-foreground">または</span></div>
      </div>
    </div>
  );
}
