// 提案: 社長への提案を書き、社長（ほかの人も）がコメントを付けられるページ。
// 保存の仕組みは lib/proposals.ts（いまは試作で、この端末にだけ保存）。
import React, { useState } from 'react';
import { ClipboardList, MessageSquare, Send, Trash2, ChevronDown, ChevronRight, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  listProposals, createProposal, setProposalStatus, addComment, deleteComment, deleteProposal,
  STATUS_LABEL, type Proposal, type ProposalStatus,
} from '@/lib/proposals';

const STATUS_STYLE: Record<ProposalStatus, string> = {
  open: 'bg-sky-50 text-sky-700 border-sky-200',
  reviewing: 'bg-amber-50 text-amber-700 border-amber-200',
  adopted: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  declined: 'bg-stone-100 text-stone-500 border-stone-200',
};

// 名前は毎回打たなくてよいよう、この端末に覚えておく
const NAME_KEY = 'kendo_proposal_name';
const savedName = () => { try { return localStorage.getItem(NAME_KEY) || ''; } catch { return ''; } };
const saveName = (n: string) => { try { localStorage.setItem(NAME_KEY, n); } catch { /* 覚えられなくても使える */ } };

const fmt = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export default function Proposals() {
  const [items, setItems] = useState<Proposal[]>(() => listProposals());
  const [filter, setFilter] = useState<ProposalStatus | 'all'>('all');
  const [formOpen, setFormOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [name, setName] = useState(savedName);

  const reload = () => setItems(listProposals());

  const submit = () => {
    if (!title.trim() || !body.trim()) return;
    saveName(name);
    createProposal({ title, body, author: name || '名前なし' });
    setTitle(''); setBody(''); setFormOpen(false);
    reload();
  };

  const shown = filter === 'all' ? items : items.filter((p) => p.status === filter);
  const count = (s: ProposalStatus) => items.filter((p) => p.status === s).length;

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 shrink-0 w-10 h-10 rounded-xl bg-gradient-to-br from-[#1a2c47] to-[#0f1b30] flex items-center justify-center">
          <ClipboardList className="h-5 w-5 text-[#e9c87a]" />
        </div>
        <div className="flex-1">
          <h1 className="text-2xl font-bold text-stone-900 mb-1">提案</h1>
          <p className="text-stone-500 text-sm">社長への提案をまとめるページです。提案ごとにコメントを付けて、採用・見送りを決められます。</p>
        </div>
        <Button onClick={() => setFormOpen(!formOpen)} className="shrink-0">
          <Plus className="h-4 w-4 mr-1" /> 提案する
        </Button>
      </div>

      <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
        試作版です。提案とコメントは<b>この端末のブラウザにだけ</b>保存されます（ほかの端末からは見えません）。
      </p>

      {formOpen && (
        <section className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-5 space-y-3 shadow-sm">
          <p className="font-bold text-stone-800">新しい提案</p>
          <Input placeholder="題名（例：道場の稽古動画を毎週1本分析する）" value={title} onChange={(e) => setTitle(e.target.value)} />
          <Textarea rows={6} placeholder="内容（なぜ・何を・いつまでに・費用 など）" value={body} onChange={(e) => setBody(e.target.value)} />
          <div className="flex flex-wrap items-center gap-2">
            <Input className="w-48" placeholder="提案者の名前" value={name} onChange={(e) => setName(e.target.value)} />
            <div className="flex-1" />
            <Button variant="outline" onClick={() => setFormOpen(false)}>やめる</Button>
            <Button onClick={submit} disabled={!title.trim() || !body.trim()}>
              <Send className="h-4 w-4 mr-1" /> 提案を出す
            </Button>
          </div>
        </section>
      )}

      {items.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {(['all', 'open', 'reviewing', 'adopted', 'declined'] as const).map((s) => (
            <button key={s} onClick={() => setFilter(s)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors ${
                filter === s ? 'bg-stone-900 border-stone-900 text-white' : 'bg-white border-[#ddd2bf] text-stone-700 hover:border-brand-400'}`}>
              {s === 'all' ? 'すべて' : STATUS_LABEL[s]}
              <span className={`ml-1 ${filter === s ? 'text-stone-300' : 'text-stone-400'}`}>
                {s === 'all' ? items.length : count(s)}
              </span>
            </button>
          ))}
        </div>
      )}

      {shown.length === 0 ? (
        <div className="text-center py-14 bg-white rounded-2xl border border-stone-100">
          <ClipboardList className="h-10 w-10 text-stone-200 mx-auto mb-3" />
          <p className="text-stone-400 text-sm">
            {items.length === 0 ? 'まだ提案はありません。右上の「提案する」から書けます。' : 'この状態の提案はありません。'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {shown.map((p) => (
            <ProposalCard key={p.id} p={p} name={name} onChange={reload}
              onName={(n) => { setName(n); saveName(n); }} />
          ))}
        </div>
      )}
    </div>
  );
}

function ProposalCard({ p, name, onName, onChange }: {
  p: Proposal; name: string; onName: (n: string) => void; onChange: () => void;
}) {
  const [open, setOpen] = useState(p.comments.length > 0);
  const [text, setText] = useState('');

  const send = () => {
    if (!text.trim()) return;
    addComment(p.id, { author: name || '名前なし', body: text });
    setText('');
    setOpen(true);
    onChange();
  };

  return (
    <article className="bg-white rounded-2xl border border-stone-200 shadow-sm overflow-hidden">
      <div className="p-4 sm:p-5">
        <div className="flex items-start gap-2 mb-2">
          <h2 className="flex-1 font-display text-lg font-bold text-stone-900 leading-snug">{p.title}</h2>
          <select
            value={p.status}
            onChange={(e) => { setProposalStatus(p.id, e.target.value as ProposalStatus); onChange(); }}
            aria-label="状態"
            className={`shrink-0 text-xs font-bold rounded-full border px-2.5 py-1 cursor-pointer ${STATUS_STYLE[p.status]}`}>
            {(Object.keys(STATUS_LABEL) as ProposalStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
        </div>
        <p className="text-sm text-stone-700 leading-relaxed whitespace-pre-wrap">{p.body}</p>
        <div className="flex items-center gap-3 mt-3 text-xs text-stone-400">
          <span>{p.author}・{fmt(p.created_at)}</span>
          <div className="flex-1" />
          <button
            onClick={() => { if (window.confirm(`「${p.title}」を削除しますか？コメントも消えます。`)) { deleteProposal(p.id); onChange(); } }}
            className="inline-flex items-center gap-1 hover:text-red-600">
            <Trash2 className="h-3.5 w-3.5" /> 削除
          </button>
        </div>
      </div>

      <div className="border-t border-stone-100 bg-stone-50/70">
        <button onClick={() => setOpen(!open)} className="w-full flex items-center gap-1.5 px-4 sm:px-5 py-2.5 text-sm font-semibold text-stone-600 hover:text-brand-700">
          {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          <MessageSquare className="h-4 w-4" /> コメント {p.comments.length}
        </button>
        {open && (
          <div className="px-4 sm:px-5 pb-4 space-y-3">
            {p.comments.map((c) => (
              <div key={c.id} className="bg-white rounded-xl border border-stone-200 px-3 py-2.5">
                <div className="flex items-center gap-2 text-xs text-stone-400 mb-1">
                  <span className="font-bold text-stone-700">{c.author}</span>
                  <span>{fmt(c.at)}</span>
                  <div className="flex-1" />
                  <button onClick={() => { deleteComment(p.id, c.id); onChange(); }} aria-label="コメントを削除" className="hover:text-red-600">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <p className="text-sm text-stone-700 whitespace-pre-wrap leading-relaxed">{c.body}</p>
              </div>
            ))}
            <div className="space-y-2">
              <Textarea rows={2} placeholder="コメントを書く（例：いいですね。来月から始めましょう）" value={text} onChange={(e) => setText(e.target.value)} />
              <div className="flex items-center gap-2">
                <Input className="w-40 h-9" placeholder="名前（例：社長）" value={name} onChange={(e) => onName(e.target.value)} />
                <div className="flex-1" />
                <Button size="sm" onClick={send} disabled={!text.trim()}>
                  <Send className="h-4 w-4 mr-1" /> コメントする
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </article>
  );
}
