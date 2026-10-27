// 右下にいつもいるチャット。ボタンで開いたり閉じたりする（どの画面からでも聞ける）。
// こどもモードは「けんたくん」、おとなは「AIチャット」。「AIチャット」の画面を開いているときは出さない。
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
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
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const updateViewport = () => {
      const keyboardInset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      document.documentElement.style.setProperty('--chat-viewport-height', `${viewport.height}px`);
      document.documentElement.style.setProperty('--chat-keyboard-inset', `${keyboardInset}px`);
    };
    updateViewport();
    viewport.addEventListener('resize', updateViewport);
    viewport.addEventListener('scroll', updateViewport);
    return () => {
      viewport.removeEventListener('resize', updateViewport);
      viewport.removeEventListener('scroll', updateViewport);
      document.documentElement.style.removeProperty('--chat-viewport-height');
      document.documentElement.style.removeProperty('--chat-keyboard-inset');
    };
  }, []);

  if (pathname === '/chat') return null;
  const title = kids ? 'けんたくんAI' : 'AIチャット';

  return createPortal(
    <div className={`chat-widget fixed bottom-[calc(4rem+env(safe-area-inset-bottom)+0.5rem+var(--chat-keyboard-inset,0px))] right-3 z-[60] flex-col items-end gap-2 print:hidden md:bottom-4 md:right-4 md:flex md:gap-3 ${pathname === '/home' ? 'hidden' : 'flex'}`}>
      {open && (
        <div role="dialog" aria-label={title}
          className="w-[calc(100vw-1.5rem)] max-w-[400px] h-[min(600px,calc(var(--chat-viewport-height,100dvh)-10rem-env(safe-area-inset-bottom)))] rounded-2xl border border-[#ddd2bf] bg-[#fbf8f2] shadow-2xl p-3 flex flex-col md:w-[calc(100vw-2rem)] md:h-[min(600px,calc(100dvh-7rem))]">
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center gap-2 font-bold text-stone-900">
              {kids ? <Kenta className="w-8 h-8" /> : <MessageCircle className="h-5 w-5 text-brand-600" />}
              {title}
            </div>
            <div className="flex items-center gap-1">
              <Link to="/chat" onClick={() => setOpen(false)} title="大きな画面で開く"
                className="grid h-11 w-11 place-items-center rounded-md text-stone-500 hover:text-stone-800 hover:bg-stone-100 md:h-auto md:w-auto md:p-1.5"><Maximize2 className="h-4 w-4" /></Link>
              <button onClick={() => setOpen(false)} aria-label="閉じる" className="grid h-11 w-11 place-items-center rounded-md text-stone-500 hover:text-stone-800 hover:bg-stone-100 md:h-auto md:w-auto md:p-1.5">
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
        className={`chat-fab flex h-12 w-12 items-center justify-center rounded-full shadow-xl font-bold text-sm transition-transform hover:-translate-y-0.5 md:h-auto md:w-auto md:gap-2 md:pl-2 md:pr-4 md:py-2 ${
          kids ? 'bg-white text-[#f0517f] border-[3px] border-[#ffb3cb]' : 'bg-stone-900 text-white'}`}>
        {kids ? <Kenta className="w-10 h-10" /> : <span className="w-9 h-9 rounded-full bg-brand-600 flex items-center justify-center"><MessageCircle className="h-5 w-5" /></span>}
        <span className="hidden md:inline">{open ? '閉じる' : kids ? 'けんたくんに きく' : 'AIに質問'}</span>
      </button>
    </div>, document.body
  );
}
