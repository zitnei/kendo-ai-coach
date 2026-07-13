import React, { useState, useRef, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import { Send, Sparkles, User, RotateCcw } from 'lucide-react';
import { base44 } from '@/api/base44Client';

// Base44 の InvokeLLM 経由でAIチャット。バックエンド関数は不要（クライアントから直接呼べる）。
// モデルはここを変えるだけで切替可（gpt_5_mini / gemini_3_flash / gemini_3_1_pro / claude_opus_4_8 など）。
const MODEL = 'gpt_5_mini';

const SYSTEM_PROMPT = `あなたは剣道の熟練指導者「AIコーチ」です。剣道の技術（面・小手・胴・突き、構え、足さばき、間合い、攻め、残心）、稽古法、心構えやメンタル、試合・審判のルール、防具や竹刀の手入れ、体づくりや怪我予防、段位審査などについて、初心者から上級者までにわかりやすく助言します。

守ること：
- 日本語で、親しみやすく前向きな口調で、簡潔かつ具体的に答える。長くなりすぎない。
- 実践しやすいアドバイスを心がけ、手順や練習メニューは箇条書きで示す。
- 剣道から離れた一般的な話題にも簡潔に応じてよいが、基本は剣道のサポートが専門と心得る。
- 健康・怪我・医療に関わる重大な判断は、無理をせず専門家（医師・指導者）への相談を促す。断定を避け、安全第一で助言する。`;

const GREETING =
  'こんにちは！剣道AIコーチです。稽古の悩み、技のコツ、練習メニュー、ルールのことなど、何でも聞いてください。今日はどんなことを相談しますか？';

const SUGGESTIONS = [
  '面打ちのコツを教えて',
  '初心者向けの練習メニューは？',
  '試合で緊張しない方法は？',
  '有効打突の条件は？',
];

// react-markdown を typography プラグイン無しで整える
const MD = {
  p: (p) => <p className="my-1.5 first:mt-0 last:mb-0" {...p} />,
  ul: (p) => <ul className="my-1.5 pl-4 list-disc space-y-0.5" {...p} />,
  ol: (p) => <ol className="my-1.5 pl-4 list-decimal space-y-0.5" {...p} />,
  li: (p) => <li className="leading-relaxed" {...p} />,
  strong: (p) => <strong className="font-bold text-stone-900" {...p} />,
  a: (p) => <a className="text-brand-700 underline" target="_blank" rel="noopener noreferrer" {...p} />,
  code: (p) => <code className="bg-stone-100 rounded px-1 py-0.5 text-[13px]" {...p} />,
  h1: (p) => <p className="font-bold text-base my-1.5" {...p} />,
  h2: (p) => <p className="font-bold my-1.5" {...p} />,
  h3: (p) => <p className="font-bold my-1.5" {...p} />,
};

function Bubble({ role, content, error }) {
  const isUser = role === 'user';
  return (
    <div className={`flex gap-2.5 ${isUser ? 'flex-row-reverse' : ''}`}>
      <div
        className={`w-8 h-8 rounded-lg shrink-0 flex items-center justify-center shadow-sm ${
          isUser ? 'bg-brand-600' : 'bg-gradient-to-br from-[#1a2c47] to-[#0f1b30]'
        }`}
      >
        {isUser ? <User className="h-4 w-4 text-white" /> : <Sparkles className="h-4 w-4 text-[#e9c87a]" />}
      </div>
      <div
        className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed shadow-sm ${
          isUser
            ? 'bg-brand-600 text-white rounded-tr-sm'
            : error
            ? 'bg-red-50 text-red-700 border border-red-100 rounded-tl-sm'
            : 'bg-white text-stone-800 border border-stone-200 rounded-tl-sm'
        }`}
      >
        {isUser ? (
          <p className="whitespace-pre-wrap">{content}</p>
        ) : (
          <ReactMarkdown components={MD}>{content}</ReactMarkdown>
        )}
      </div>
    </div>
  );
}

export default function Chat() {
  const [messages, setMessages] = useState<any[]>([{ role: 'assistant', content: GREETING }]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const taRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, loading]);

  const buildPrompt = (msgs) => {
    // 直近16メッセージのみ送る（トークン/コスト抑制）
    const recent = msgs.slice(-16);
    const convo = recent
      .map((m) => (m.role === 'user' ? '生徒' : 'AIコーチ') + '：' + m.content)
      .join('\n\n');
    return `${SYSTEM_PROMPT}

以下はこれまでの会話です。最後の「生徒」の発言に、AIコーチとして自然に続けて返答してください。返答本文だけを書いてください（「AIコーチ：」などの接頭辞は不要）。

${convo}

AIコーチ：`;
  };

  const resetTextarea = () => {
    const el = taRef.current;
    if (el) el.style.height = 'auto';
  };

  const send = async (text?: any) => {
    const content = (text ?? input).trim();
    if (!content || loading) return;
    const next = [...messages, { role: 'user', content }];
    setMessages(next);
    setInput('');
    resetTextarea();
    setLoading(true);
    try {
      const reply: any = await base44.integrations.Core.InvokeLLM({
        prompt: buildPrompt(next),
        model: MODEL,
      });
      const replyText =
        typeof reply === 'string' ? reply : reply?.text || reply?.content || JSON.stringify(reply);
      setMessages((m) => [...m, { role: 'assistant', content: (replyText || '').trim() || '（応答が空でした）' }]);
    } catch (err) {
      setMessages((m) => [
        ...m,
        {
          role: 'assistant',
          error: true,
          content: '⚠️ すみません、応答の生成に失敗しました。通信状況を確認し、少し時間をおいてもう一度お試しください。',
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const onKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };

  const onInput = (e) => {
    const el = e.target;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 160) + 'px';
  };

  const reset = () => {
    setMessages([{ role: 'assistant', content: GREETING }]);
    setInput('');
    resetTextarea();
  };

  return (
    <div className="max-w-3xl mx-auto flex flex-col h-[calc(100dvh-7rem)] min-h-[420px]">
      {/* ヘッダー */}
      <div className="flex items-center justify-between gap-3 mb-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#1a2c47] to-[#0f1b30] flex items-center justify-center shrink-0">
            <Sparkles className="h-5 w-5 text-[#e9c87a]" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-stone-900 leading-tight">AIチャット</h1>
            <p className="text-xs text-stone-500 truncate">剣道の相談・技のコツ・練習メニューをAIコーチに質問</p>
          </div>
        </div>
        <button
          onClick={reset}
          title="会話をリセット"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-500 hover:text-stone-800 bg-white/70 hover:bg-white border border-stone-200 rounded-lg px-2.5 py-1.5 shrink-0 transition-colors"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">リセット</span>
        </button>
      </div>

      {/* メッセージ一覧 */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto rounded-2xl border border-stone-200/70 bg-white/40 p-3 sm:p-4 space-y-4"
      >
        {messages.map((m, i) => (
          <Bubble key={i} role={m.role} content={m.content} error={m.error} />
        ))}

        {loading && (
          <div className="flex gap-2.5">
            <div className="w-8 h-8 rounded-lg shrink-0 flex items-center justify-center bg-gradient-to-br from-[#1a2c47] to-[#0f1b30] shadow-sm">
              <Sparkles className="h-4 w-4 text-[#e9c87a]" />
            </div>
            <div className="bg-white border border-stone-200 rounded-2xl rounded-tl-sm px-4 py-3 shadow-sm">
              <div className="flex gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-stone-400 animate-bounce" style={{ animationDelay: '0ms' }} />
                <span className="w-1.5 h-1.5 rounded-full bg-stone-400 animate-bounce" style={{ animationDelay: '150ms' }} />
                <span className="w-1.5 h-1.5 rounded-full bg-stone-400 animate-bounce" style={{ animationDelay: '300ms' }} />
              </div>
            </div>
          </div>
        )}

        {/* 最初だけ質問例チップを表示 */}
        {messages.length <= 1 && !loading && (
          <div className="flex flex-wrap gap-2 pt-1 pl-10">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                onClick={() => send(s)}
                className="text-xs text-brand-700 bg-white hover:bg-brand-50 border border-brand-200 rounded-full px-3 py-1.5 transition-colors"
              >
                {s}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 入力欄 */}
      <div className="mt-3 flex items-end gap-2">
        <textarea
          ref={taRef}
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onInput={onInput}
          onKeyDown={onKeyDown}
          placeholder="メッセージを入力（Enterで送信 / Shift+Enterで改行）"
          className="flex-1 resize-none max-h-40 rounded-xl border border-stone-300 bg-white px-4 py-3 text-sm text-stone-800 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-brand-400"
        />
        <button
          onClick={() => send()}
          disabled={loading || !input.trim()}
          className="h-[46px] w-[46px] shrink-0 rounded-xl bg-brand-600 text-white flex items-center justify-center shadow-sm hover:bg-brand-700 disabled:opacity-40 disabled:cursor-default transition-colors"
          title="送信"
        >
          <Send className="h-4 w-4" />
        </button>
      </div>
      <p className="text-[10px] text-stone-400 mt-1.5 text-center">
        AIの回答は誤りを含む場合があります。重要な判断は指導者にご確認ください。
      </p>
    </div>
  );
}
