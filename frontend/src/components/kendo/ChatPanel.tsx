// AIチャットの中身（「AIチャット」の画面と、右下のいつでも開けるチャットの両方で使う）。
// persona: coach＝AIコーチ（おとな）、kenta＝けんたくん（こどもモード）。人格ごとに会話を残し、続きから見られる。
// 「おぼえてほしいこと」に書いたことは、毎回AIに伝える（自分専用のAIチャット）。
import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { Send, Sparkles, User, RotateCcw, Brain, Loader2 } from 'lucide-react';
import { askCoach, chatRemaining } from '@/lib/chatApi';
import { checkSafety } from '@/lib/safety';
import { furiChildren, useFurigana } from '@/lib/furigana';
import { loadChat, saveChat, type ChatMsg, type Persona } from '@/lib/chatHistory';
import { useAuth } from '@/lib/AuthContext';
import Kenta from '@/components/kendo/Kenta';

const TEXT: Record<Persona, { name: string; greeting: string; suggestions: string[]; placeholder: string; memoLabel: string; memoHint: string }> = {
  coach: {
    name: 'AIコーチ',
    greeting: 'こんにちは！剣道AIコーチです。稽古の悩み、技のコツ、練習メニュー、ルールのことなど、何でも聞いてください。今日はどんなことを相談しますか？',
    suggestions: ['面打ちのコツを教えて', '初心者向けの練習メニューは？', '試合で緊張しない方法は？', '有効打突の条件は？'],
    placeholder: 'メッセージを入力（Enterで送信 / Shift+Enterで改行）',
    memoLabel: 'AIに覚えておいてほしいこと',
    memoHint: '例：三段。中学生を指導している。面打ちのとき左足が遅れるのが課題。',
  },
  kenta: {
    name: 'けんたくん',
    greeting: 'やあ！ぼく、けんたくん！剣道のことなら、なんでも きいてね。きょうは どんな れんしゅうを したの？',
    suggestions: ['めんを うまく うつには？', 'すりあしの れんしゅうを おしえて', 'しあいで どきどき しないには？', 'れいの しかたを おしえて'],
    placeholder: 'ここに かいてね（Enterで おくる）',
    memoLabel: 'けんたくんに おぼえてほしいこと',
    memoHint: 'れい：3ねんせい。剣道をはじめて 1年。めんが すき。',
  },
};

const MD = {
  p: (p: any) => <p className="my-1.5 first:mt-0 last:mb-0" {...p} />,
  ul: (p: any) => <ul className="my-1.5 pl-4 list-disc space-y-0.5" {...p} />,
  ol: (p: any) => <ol className="my-1.5 pl-4 list-decimal space-y-0.5" {...p} />,
  li: (p: any) => <li className="leading-relaxed" {...p} />,
  strong: (p: any) => <strong className="font-bold text-stone-900" {...p} />,
  a: (p: any) => <a className="text-brand-700 underline" target="_blank" rel="noopener noreferrer" {...p} />,
  code: (p: any) => <code className="bg-stone-100 rounded px-1 py-0.5 text-[13px]" {...p} />,
  h1: (p: any) => <p className="font-bold text-base my-1.5" {...p} />,
  h2: (p: any) => <p className="font-bold my-1.5" {...p} />,
  h3: (p: any) => <p className="font-bold my-1.5" {...p} />,
};

function Avatar({ persona, user }: { persona: Persona; user?: boolean }) {
  if (user) return <div className="w-8 h-8 rounded-lg shrink-0 flex items-center justify-center shadow-sm bg-brand-600"><User className="h-4 w-4 text-white" /></div>;
  if (persona === 'kenta') return <Kenta className="w-9 h-9 shrink-0" />;
  return <div className="w-8 h-8 rounded-lg shrink-0 flex items-center justify-center shadow-sm bg-gradient-to-br from-[#1a2c47] to-[#0f1b30]"><Sparkles className="h-4 w-4 text-[#e9c87a]" /></div>;
}

function Bubble({ m, persona }: { m: ChatMsg; persona: Persona }) {
  const isUser = m.role === 'user';
  // こどもモード・ふりがなモードのときは、AIの文章にふりがなを付ける
  const furiOn = useFurigana();
  const md = furiOn ? {
    ...MD,
    p: (p: any) => <p className="my-1.5 first:mt-0 last:mb-0">{furiChildren(p.children, true)}</p>,
    li: (p: any) => <li className="leading-relaxed">{furiChildren(p.children, true)}</li>,
  } : MD;
  return (
    <div className={`flex gap-2.5 ${isUser ? 'flex-row-reverse' : ''}`}>
      <Avatar persona={persona} user={isUser} />
      <div className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed shadow-sm ${
        isUser ? 'bg-brand-600 text-white rounded-tr-sm'
          : m.error ? 'bg-red-50 text-red-700 border border-red-100 rounded-tl-sm'
          : 'bg-white text-stone-800 border border-stone-200 rounded-tl-sm'}`}>
        {isUser ? <p className="whitespace-pre-wrap">{m.content}</p> : <ReactMarkdown components={md}>{m.content}</ReactMarkdown>}
      </div>
    </div>
  );
}

export default function ChatPanel({ persona, compact = false }: { persona: Persona; compact?: boolean }) {
  const t = TEXT[persona];
  const { user } = useAuth();
  const [messages, setMessages] = useState<ChatMsg[] | null>(null);   // 残っている会話（あいさつは入れない）
  const [resumed, setResumed] = useState(false);
  const [memo, setMemo] = useState('');
  const [memoOpen, setMemoOpen] = useState(false);
  const [memoDraft, setMemoDraft] = useState('');
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [left, setLeft] = useState<{ remaining: number; limit: number } | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const taRef = useRef<HTMLTextAreaElement | null>(null);

  // 人格やログインする人が変わったら、その人のその人格の会話を読み直す（続きから）
  useEffect(() => {
    let alive = true;
    setMessages(null);
    loadChat(persona).then((d) => {
      if (!alive) return;
      setMessages(d.messages); setResumed(d.messages.length > 0); setMemo(d.memo); setMemoDraft(d.memo);
    });
    chatRemaining().then((r) => alive && setLeft(r));
    return () => { alive = false; };
  }, [persona, user?.id]);

  useEffect(() => { const el = scrollRef.current; if (el) el.scrollTop = el.scrollHeight; }, [messages, loading]);

  // AIに伝える「覚えておいてほしいこと」。名前は自動で足す
  const memoForAI = [user?.name ? `名前: ${user.name}` : '', memo].filter(Boolean).join('\n');

  const send = async (text?: string) => {
    const content = (text ?? input).trim();
    if (!content || loading || !messages) return;
    if (left && left.remaining <= 0) return;
    const next: ChatMsg[] = [...messages, { role: 'user', content }];
    setMessages(next);
    setInput('');
    if (taRef.current) taRef.current.style.height = 'auto';
    // けが・不適切な内容は、AIに送らず決まった案内を返す（lib/safety.ts）
    const hit = checkSafety(content);
    if (hit) {
      const done: ChatMsg[] = [...next, { role: 'assistant', content: hit.reply, safety: true }];
      setMessages(done);
      saveChat(persona, { messages: done });
      return;
    }
    setLoading(true);
    try {
      const reply = await askCoach(next.filter((m) => !m.error && !m.safety).map((m) => ({ role: m.role, content: m.content })), { persona, memo: memoForAI });
      if (reply.remaining != null) setLeft({ remaining: reply.remaining, limit: reply.limit ?? left?.limit ?? 0 });
      const done: ChatMsg[] = [...next, reply.ok
        ? { role: 'assistant', content: (reply.text || '').trim() }
        : { role: 'assistant', error: true, content: `⚠️ ${reply.error || '応答の生成に失敗しました。少し時間をおいてもう一度お試しください。'}` }];
      setMessages(done);
      saveChat(persona, { messages: done });
    } finally {
      setLoading(false);
    }
  };

  const reset = () => {
    if (!window.confirm(persona === 'kenta' ? 'おはなしを ぜんぶ けして、はじめからに する？' : 'これまでの会話を消して、はじめからにしますか？')) return;
    setMessages([]); setResumed(false); saveChat(persona, { messages: [] });
  };
  const saveMemo = () => { setMemo(memoDraft.trim()); saveChat(persona, { memo: memoDraft.trim() }); setMemoOpen(false); };

  return (
    <div className={`flex flex-col min-h-0 ${compact ? 'h-full' : 'h-[calc(100dvh-7rem)] min-h-[420px]'}`}>
      {/* 上: 名前・おぼえてほしいこと・リセット */}
      <div className="flex items-center gap-2 mb-2">
        {!compact && <Avatar persona={persona} />}
        <div className="min-w-0 flex-1">
          {!compact && <h1 className="text-xl font-bold text-stone-900 leading-tight">{persona === 'kenta' ? 'けんたくんAI' : 'AIチャット'}</h1>}
          <p className="text-xs text-stone-500 truncate">
            {persona === 'kenta' ? 'けんたくんと 剣道の おはなしを しよう' : '剣道の相談・技のコツ・練習メニューをAIコーチに質問'}
            {user ? '（あなた専用。続きから話せます）' : ''}
          </p>
        </div>
        <button onClick={() => setMemoOpen(!memoOpen)} title={t.memoLabel}
          className={`inline-flex items-center gap-1 text-xs font-semibold border rounded-lg px-2 py-1.5 shrink-0 ${memo ? 'text-brand-700 border-brand-200 bg-brand-50' : 'text-stone-500 border-stone-200 bg-white/70 hover:text-stone-800'}`}>
          <Brain className="h-3.5 w-3.5" /><span className="hidden sm:inline">{persona === 'kenta' ? 'おぼえてね' : '覚えてほしいこと'}</span>
        </button>
        <button onClick={reset} title="会話をはじめからにする"
          className="inline-flex items-center gap-1 text-xs font-semibold text-stone-500 hover:text-stone-800 bg-white/70 border border-stone-200 rounded-lg px-2 py-1.5 shrink-0">
          <RotateCcw className="h-3.5 w-3.5" /><span className="hidden sm:inline">{persona === 'kenta' ? 'はじめから' : 'リセット'}</span>
        </button>
      </div>

      {memoOpen && (
        <div className="mb-2 rounded-xl border border-brand-200 bg-brand-50/60 p-3 space-y-2">
          <div className="text-xs font-bold text-stone-800">{t.memoLabel}</div>
          <textarea value={memoDraft} onChange={(e) => setMemoDraft(e.target.value)} maxLength={1000} rows={3} placeholder={t.memoHint}
            className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm" />
          <div className="flex items-center gap-2">
            <button onClick={saveMemo} className="rounded-lg bg-brand-600 text-white text-xs font-bold px-3 py-1.5">保存</button>
            <span className="text-[11px] text-stone-500">{user ? 'あなたのアカウントに残り、毎回AIに伝えます。' : 'この端末に残り、毎回AIに伝えます。'}</span>
          </div>
        </div>
      )}

      {/* 会話 */}
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto rounded-2xl border border-stone-200/70 bg-white/50 p-3 space-y-4">
        {!messages ? (
          <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-stone-300" /></div>
        ) : (
          <>
            {resumed && <div className="text-center text-[11px] text-stone-400">― {persona === 'kenta' ? 'まえの おはなしの つづき' : '前回の続き'} ―</div>}
            {messages.length === 0 && <Bubble m={{ role: 'assistant', content: t.greeting }} persona={persona} />}
            {messages.map((m, i) => <Bubble key={i} m={m} persona={persona} />)}
            {loading && (
              <div className="flex gap-2.5">
                <Avatar persona={persona} />
                <div className="bg-white border border-stone-200 rounded-2xl rounded-tl-sm px-4 py-3 shadow-sm flex gap-1">
                  {[0, 150, 300].map((d) => <span key={d} className="w-1.5 h-1.5 rounded-full bg-stone-400 animate-bounce" style={{ animationDelay: `${d}ms` }} />)}
                </div>
              </div>
            )}
            {messages.length === 0 && !loading && (
              <div className="flex flex-wrap gap-2 pt-1 pl-10">
                {t.suggestions.map((s) => (
                  <button key={s} onClick={() => send(s)}
                    className="text-xs text-brand-700 bg-white hover:bg-brand-50 border border-brand-200 rounded-full px-3 py-1.5">{s}</button>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {/* 入力 */}
      <div className="mt-2 flex items-end gap-2">
        <textarea ref={taRef} rows={1} value={input} onChange={(e) => setInput(e.target.value)}
          onInput={(e) => { const el = e.currentTarget; el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, 140) + 'px'; }}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
          placeholder={t.placeholder}
          className="flex-1 resize-none max-h-36 rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-800 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-brand-400" />
        <button onClick={() => send()} disabled={loading || !input.trim() || !messages || (left != null && left.remaining <= 0)} title="送信"
          className="h-[42px] w-[42px] shrink-0 rounded-xl bg-brand-600 text-white flex items-center justify-center shadow-sm hover:bg-brand-700 disabled:opacity-40">
          <Send className="h-4 w-4" />
        </button>
      </div>
      <p className="text-[10px] text-stone-400 mt-1 text-center">
        {left && (
          <span className={`mr-2 font-semibold ${left.remaining <= 0 ? 'text-red-600' : 'text-stone-500'}`}>
            {left.remaining <= 0 ? '今日の質問は上限に達しました（明日の0時すぎにまた使えます）' : `今日あと ${left.remaining} 回（1日 ${left.limit} 回まで）`}
          </span>
        )}
        {persona === 'kenta' ? 'AIは まちがえることも あるよ。だいじなことは 先生に きいてね。' : 'AIの回答は誤りを含む場合があります。重要な判断は指導者にご確認ください。'}
      </p>
    </div>
  );
}
