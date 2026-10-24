// 右下にいつもいるチャット。ボタンで開いたり閉じたりする（どの画面からでも聞ける）。
// こどもモードは「けんたくん」、おとなは「AIチャット」。「AIチャット」の画面を開いているときは出さない。
import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { MessageCircle, X, Maximize2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import ChatPanel from '@/components/kendo/ChatPanel';
import Kenta from '@/components/kendo/Kenta';
import { useIsKids } from '@/lib/kids';

const KEY = 'kendo_chat_widget_open';

export default function ChatWidget() {
  const kids = useIsKids();
  const { pathname } = useLocation();
  const [open, setOpen] = useState<boolean>(() => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } });
  useEffect(() => { try { localStorage.setItem(KEY, open ? '1' : '0'); } catch { /* 覚えられなくてもよい */ } }, [open]);

  if (pathname === '/chat') return null;
  const title = kids ? 'けんたくんAI' : 'AIチャット';

  return (
    <div className="chat-widget fixed bottom-4 right-4 z-[60] flex flex-col items-end gap-3 print:hidden">
      {open && (
        <div role="dialog" aria-label={title}
          className="w-[calc(100vw-2rem)] max-w-[400px] h-[min(600px,calc(100dvh-7rem))] rounded-2xl border border-[#ddd2bf] bg-[#fbf8f2] shadow-2xl p-3 flex flex-col">
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center gap-2 font-bold text-stone-900">
              {kids ? <Kenta className="w-8 h-8" /> : <MessageCircle className="h-5 w-5 text-brand-600" />}
              {title}
            </div>
            <div className="flex items-center gap-1">
              <Link to="/chat" onClick={() => setOpen(false)} title="大きな画面で開く"
                className="rounded-md p-1.5 text-stone-500 hover:text-stone-800 hover:bg-stone-100"><Maximize2 className="h-4 w-4" /></Link>
              <button onClick={() => setOpen(false)} aria-label="閉じる" className="rounded-md p-1.5 text-stone-500 hover:text-stone-800 hover:bg-stone-100">
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
          <div className="flex-1 min-h-0">
            <ChatPanel persona={kids ? 'kenta' : 'coach'} compact />
          </div>
        </div>
      )}
      <button onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? `${title}を閉じる` : `${title}を開く`}
        className={`chat-fab flex items-center gap-2 rounded-full shadow-xl pl-2 pr-4 py-2 font-bold text-sm transition-transform hover:-translate-y-0.5 ${
          kids ? 'bg-white text-[#f0517f] border-[3px] border-[#ffb3cb]' : 'bg-stone-900 text-white'}`}>
        {kids ? <Kenta className="w-10 h-10" /> : <span className="w-9 h-9 rounded-full bg-brand-600 flex items-center justify-center"><MessageCircle className="h-5 w-5" /></span>}
        {open ? '閉じる' : kids ? 'けんたくんに きく' : 'AIに質問'}
      </button>
    </div>
  );
}
