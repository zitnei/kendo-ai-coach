// アップロード画面に置く「メンタルチェックリスト」のカード。
//
// 12項目は映像から測れないので、Googleフォームで本人・指導者に答えていただき、
// その結果を分析に使う。フォームの質問文は backend/tools/メンタル12_フォーム.md。
//
// 取り込みは2通り。どちらでも同じ結果になる。
//   1. フォームの回答スプレッドシートを CSV で書き出して読み込む
//   2. その場で12項目を 1〜5 で答える（フォームを使わない場合の控え）
import React, { useEffect, useRef, useState } from 'react';
import {
  ClipboardList, ExternalLink, Check, Upload, Pencil, FolderOpen, Loader2, ChevronDown, ChevronUp,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import {
  MENTAL12_DEF, loadMental12, saveMental12, clearMental12,
  loadFormUrl, saveFormUrl, parseMental12Csv,
  loadSheetUrl, saveSheetUrl, isFetchableCsv, fetchMental12FromSheet, DIPCA_URL,
  MENTAL_CHECK_PAGE, onMental12Saved,
} from '@/lib/mental12';
import type { Mental12Answer } from '@/lib/mental12';

import {
  loadKokoro52, clearKokoro52, saveKokoro52, onKokoro52Saved, mental12FromKokoro,
  KOKORO_CHECK_PAGE, KOKORO_GAS_URL, fetchByCode, onIntakeCode,
  type Kokoro52Answer,
} from '@/lib/kokoro52';

const SCALE = [1, 2, 3, 4, 5];

export default function MentalCheckCard({ onChange, onKokoro, playerName, flow }: {
  onChange?: (a: Mental12Answer | null) => void;
  onKokoro?: (a: Kokoro52Answer | null) => void;
  /** 手順の最初に決めた選手名（12問の名前に使う） */
  playerName?: string;
  /** アップロードの手順の中で使うとき。52問のあと、12問をそのまま並べて出す */
  flow?: boolean;
}) {
  const { toast } = useToast();
  const [answer, setAnswer] = useState<Mental12Answer | null>(() => loadMental12());
  const [kokoro, setKokoro] = useState<Kokoro52Answer | null>(() => loadKokoro52());
  const [code, setCode] = useState('');
  const [loadingCode, setLoadingCode] = useState(false);
  const [formUrl, setFormUrl] = useState(() => loadFormUrl());
  const [editUrl, setEditUrl] = useState(false);
  const [manual, setManual] = useState(false);
  const [draft, setDraft] = useState<Record<string, number>>({});
  const [name, setName] = useState(playerName || '');
  const [sheetUrl, setSheetUrl] = useState(() => loadSheetUrl());
  const [editSheet, setEditSheet] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const apply = (a: Mental12Answer | null) => {
    setAnswer(a);
    if (a) saveMental12(a); else clearMental12();
    onChange?.(a);
  };

  // 親の onChange は描画のたびに作り直される（追加した動画の一覧を持つため）。
  // イベントから呼ぶときに古いものを使わないよう、いつも最新を指しておく。
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  // 52問の検査ページで「送る」が押されたら、ここで受け取る
  useEffect(() => onMental12Saved((a) => {
    setAnswer(a);
    toast({
      title: `${a.name} の回答を受け取りました`,
      description: a.method === 'dipca52' && a.total != null
        ? `52問・素点合計 ${a.total} 点（48〜240）`
        : '12項目の回答を受け取りました',
    });
    onChangeRef.current?.(a);
  }), []);

  const onKokoroRef = useRef(onKokoro);
  onKokoroRef.current = onKokoro;

  // 心の自己チェック（52問）で「送る」が押されたら、ここで受け取る
  useEffect(() => onKokoro52Saved((a) => {
    setKokoro(a);
    const m12 = mental12FromKokoro(a);
    if (m12) { setAnswer(m12); saveMental12(m12); onChangeRef.current?.(m12); }
    toast({
      title: `${a.name} の回答を受け取りました`,
      description: `52問・合計 ${a.total} 点（0〜100に直すと ${a.pct}）`,
    });
    onKokoroRef.current?.(a);
  }), []);

  /** GASのページで答えたあと、受検コードで結果を取り込む */
  const importByCode = async (c: string = code) => {
    setLoadingCode(true);
    try {
      const r = await fetchByCode(c);
      if (!r.mental) throw new Error('そのコードには、心の回答が入っていませんでした。');
      saveKokoro52(r.mental);
      setKokoro(r.mental);
      onKokoro?.(r.mental);
      const m12 = mental12FromKokoro(r.mental);
      if (m12) apply(m12);
      setCode('');
      toast({
        title: `${r.mental.name} の回答を取り込みました`,
        description: `合計 ${r.mental.total} 点（0〜100に直すと ${r.mental.pct}）`,
      });
    } catch (e: any) {
      toast({
        title: '取り込めませんでした',
        description: e?.message || '通信の状態をご確認ください。',
        variant: 'destructive',
      });
    }
    setLoadingCode(false);
  };

  // 52問のページを別のタブで送ったら、受検コードを打たなくても自動で取り込む
  const importRef = useRef(importByCode);
  importRef.current = importByCode;
  useEffect(() => onIntakeCode('mental', (c) => importRef.current(c)), []);

  const openGasPage = () => {
    const w = window.open(KOKORO_GAS_URL, 'kendo-kokoro-gas');
    if (!w) {
      toast({
        title: '別のタブを開けませんでした',
        description: 'ブラウザがポップアップを止めています。許可してから、もう一度押してください。',
        variant: 'destructive',
      });
    }
  };

  const openCheckPage = () => {
    // 同じタブで開くと追加した動画が消えるので、必ず別のタブで開く
    const w = window.open(KOKORO_CHECK_PAGE, 'kendo-kokoro-check');
    if (!w) {
      toast({
        title: '別のタブを開けませんでした',
        description: 'ブラウザがポップアップを止めています。許可してから、もう一度押してください。',
        variant: 'destructive',
      });
    }
  };

  const handleCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const rows = parseMental12Csv(await f.text());
    if (!rows.length) {
      toast({
        title: '回答を読み取れませんでした',
        description: '項目名（忍耐力・闘争心…）を含む列が見つかりませんでした。フォームの回答をCSVで書き出したものか確認してください。',
        variant: 'destructive',
      });
      return;
    }
    applyRows(rows);
  };

  /** 同じフォームに複数人ぶんある場合は、いちばん新しい回答（最終行）を使う */
  const applyRows = (rows: Mental12Answer[]) => {
    const last = rows[rows.length - 1];
    const got = Object.keys(last.values).length;
    apply(last);
    toast({
      title: `${last.name} の回答を取り込みました`,
      description: `12項目のうち ${got} 項目を読み取りました`
        + (rows.length > 1 ? `（${rows.length}件のうち最新のもの）` : ''),
    });
  };

  /** 共有ドライブの回答スプレッドシートから直接読む（ウェブに公開されている場合） */
  const fetchFromSheet = async () => {
    setFetching(true);
    try {
      const rows = await fetchMental12FromSheet(sheetUrl);
      if (!rows.length) throw new Error('回答が1件もありませんでした');
      applyRows(rows);
    } catch (e: any) {
      toast({
        title: '共有ドライブから読み込めませんでした',
        description: e?.message
          || 'スプレッドシートを開いて CSV を書き出し、「回答（CSV）を取り込む」をお使いください。',
        variant: 'destructive',
      });
    }
    setFetching(false);
  };

  const saveManual = () => {
    const values: Record<string, number> = {};
    MENTAL12_DEF.forEach((d) => {
      const v = draft[d.key];
      if (v) values[d.key] = Math.round(((v - 1) / 4) * 100);
    });
    if (Object.keys(values).length < MENTAL12_DEF.length) {
      toast({ title: '未回答の項目があります', variant: 'destructive' });
      return;
    }
    apply({ name: name.trim() || '入力', values, savedAt: new Date().toISOString(), method: 'simple12' });
    setManual(false);
    toast({ title: 'メンタルチェックを保存しました' });
  };

  return (
    <div className="rounded-xl border border-stone-200 bg-stone-50/60 p-3">
      <div className="flex items-center gap-2 mb-2">
        <ClipboardList className="h-4 w-4 text-brand-600" />
        <span className="text-sm font-semibold text-stone-900">心の自己チェック</span>
        {(kokoro || answer) && (
          <span className="ml-auto inline-flex items-center gap-1 text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-2 py-0.5 min-w-0">
            <Check className="h-3 w-3 shrink-0" />
            <span className="truncate">{kokoro ? `${kokoro.name}・${kokoro.pct}点` : answer!.name}</span>
          </span>
        )}
      </div>

      <p className="text-xs text-stone-500 leading-relaxed mb-2">
        心の状態は映像から測れないので、本人に答えてもらい、映像の分析と並べて講評します。
        <button type="button" className="ml-1 text-brand-700 hover:underline"
                onClick={() => setShowAbout((v) => !v)}>
          {showAbout ? 'とじる' : 'くわしく'}
        </button>
      </p>
      {showAbout && (
        <p className="text-[11px] text-stone-500 leading-relaxed mb-2 rounded-md bg-white border border-stone-100 p-2">
          面をつけていて視線が見えないため、心の状態は映像からは測れません。答えが無い項目は「判定不能」と表示します。
          回答を取り込むと、そのまま骨格分析が始まります（動画を追加してある場合）。
          52問の自己チェックは、質問も領域も剣道AIコーチが独自に作ったものです（市販の検査は使っていません）。
          「その他の取り込み方」にあるGoogleフォームと「その場で答える」は、1項目1問（12問）の簡易版です。
        </p>
      )}

      {flow && <p className="text-xs font-semibold text-stone-800 mb-1">① 心の自己チェック（52問）</p>}
      <Button size="sm" className="gap-1 w-full mb-1" onClick={openGasPage}>
        <ExternalLink className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">{kokoro ? 'もう一度答える' : '心の自己チェックを始める'}</span>
      </Button>
      <p className="text-[11px] text-stone-500 mb-2">
        52問・約7分。別のタブで開き、「送る」を押すとここに自動で取り込まれます。
        {loadingCode && <span className="ml-1 text-brand-700">取り込み中…</span>}
      </p>

      <div className="flex gap-2 mb-2">
        <Input
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          onKeyDown={(e) => { if (e.key === 'Enter' && code.trim()) importByCode(); }}
          placeholder="別の端末なら 受検コード"
          className="h-8 text-xs min-w-0" />
        <Button size="sm" onClick={() => importByCode()} disabled={!code.trim() || loadingCode}>
          {loadingCode ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : '取り込む'}
        </Button>
      </div>

      {kokoro && (
        <div className="mb-2 rounded-lg border border-emerald-200 bg-emerald-50/60 p-2 text-xs text-stone-700">
          <div className="font-semibold text-stone-900 mb-1">
            {kokoro.name}：合計 {kokoro.total} / {kokoro.maxTotal}（0〜100に直すと {kokoro.pct}）
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-0.5">
            {kokoro.areas.map((a) => (
              <span key={a.key}>{a.name} {a.pct}％</span>
            ))}
          </div>
          <button type="button" className="mt-1 text-stone-500 hover:underline"
                  onClick={() => { clearKokoro52(); setKokoro(null); onKokoro?.(null); }}>
            この回答を消す
          </button>
        </div>
      )}

      {answer && (flow || !kokoro) && (
        <div className="mb-2 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 p-2 text-xs text-stone-700">
          <span className="flex-1 min-w-0 truncate">{answer.name}：12問の簡易版を取り込み済み</span>
          <button type="button" className="text-stone-500 hover:underline shrink-0" onClick={() => apply(null)}>
            消す
          </button>
        </div>
      )}

      <button type="button" onClick={() => setShowMore((v) => !v)}
              className="w-full flex items-center gap-1 text-xs text-stone-600 hover:text-stone-900 py-1">
        {showMore ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        {flow ? 'その他の取り込み方（記録に残さない・Googleフォーム・CSV）' : 'その他の取り込み方（記録に残さない・Googleフォーム・CSV・12問の簡易版）'}
      </button>

      {showMore && (<div className="mt-1 space-y-2">
      <Button variant="outline" size="sm" className="gap-1 w-full" onClick={openCheckPage}>
        <ClipboardList className="h-3.5 w-3.5 shrink-0" /><span className="truncate">記録に残さずに答える</span>
      </Button>

      {!editUrl && formUrl ? (
        <div className="flex gap-2">
          <Button asChild variant="outline" size="sm" className="gap-1 flex-1 min-w-0">
            <a href={formUrl} target="_blank" rel="noreferrer">
              <ExternalLink className="h-3.5 w-3.5" />Googleフォーム（12問）
            </a>
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setEditUrl(true)} title="フォームのリンクを変更">
            <Pencil className="h-3.5 w-3.5" />
          </Button>
        </div>
      ) : (
        <div className="flex gap-2">
          <Input
            value={formUrl}
            onChange={(e) => setFormUrl(e.target.value)}
            placeholder="GoogleフォームのURLを貼り付け"
            className="h-8 text-xs" />
          <Button size="sm" onClick={() => { saveFormUrl(formUrl.trim()); setEditUrl(false); }}>保存</Button>
        </div>
      )}

      <div className="flex gap-2">
        {isFetchableCsv(sheetUrl) ? (
          <Button variant="outline" size="sm" className="gap-1 flex-1 min-w-0"
                  onClick={fetchFromSheet} disabled={fetching}>
            {fetching ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      : <FolderOpen className="h-3.5 w-3.5" />}
            共有ドライブから取り込む
          </Button>
        ) : (
          <Button asChild variant="outline" size="sm" className="gap-1 flex-1 min-w-0">
            <a href={sheetUrl} target="_blank" rel="noreferrer">
              <FolderOpen className="h-3.5 w-3.5" />回答（共有ドライブ）を開く
            </a>
          </Button>
        )}
        <Button variant="ghost" size="sm" onClick={() => setEditSheet((v) => !v)}
                title="回答スプレッドシートのリンクを変更">
          <Pencil className="h-3.5 w-3.5" />
        </Button>
      </div>

      {editSheet && (
        <div>
          <div className="flex gap-2">
            <Input
              value={sheetUrl}
              onChange={(e) => setSheetUrl(e.target.value)}
              placeholder="回答スプレッドシートのURL"
              className="h-8 text-xs" />
            <Button size="sm" onClick={() => { saveSheetUrl(sheetUrl.trim()); setEditSheet(false); }}>保存</Button>
          </div>
          <p className="text-[10px] text-stone-400 mt-1 leading-relaxed">
            共有ドライブの非公開ファイルは、ブラウザから直接読めません（開いてCSVを書き出してください）。<br />
            スプレッドシートを「ウェブに公開」してCSV形式のURL（.../pub?output=csv）を入れると、
            このボタンから直接取り込めます。ただし公開すると、URLを知る人は誰でも回答を見られます。
          </p>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" size="sm" className="gap-1 min-w-0" onClick={() => fileRef.current?.click()}>
          <Upload className="h-3.5 w-3.5 shrink-0" /><span className="truncate">CSV取り込み</span>
        </Button>
        <input ref={fileRef} type="file" accept=".csv,text/csv" onChange={handleCsv} className="hidden" />
        {!flow && (
          <Button variant="outline" size="sm" className="min-w-0" onClick={() => setManual((v) => !v)}>
            <span className="truncate">その場で12問</span>
          </Button>
        )}
      </div>
      </div>)}

      {((showMore && manual && !flow) || (flow && !answer)) && (
        <div className="mt-3 border-t border-stone-200 pt-3">
          {flow && (
            <p className="text-xs font-semibold text-stone-800 mb-1">
              ② メンタル12項目（1〜5で答える・約1分）
            </p>
          )}
          {!(flow && playerName) && <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="選手名"
            className="h-8 text-xs mb-2" />}
          <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
            {MENTAL12_DEF.map((d) => (
              <div key={d.key} className="flex items-center gap-2">
                <span className="text-xs text-stone-700 w-32 shrink-0">{d.label}</span>
                <div className="flex gap-1">
                  {SCALE.map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setDraft((p) => ({ ...p, [d.key]: n }))}
                      className={`h-6 w-6 rounded text-xs border transition-colors ${
                        draft[d.key] === n
                          ? 'bg-brand-600 text-white border-brand-600'
                          : 'bg-white text-stone-500 border-stone-200 hover:border-brand-300'}`}>
                      {n}
                    </button>
                  ))}
                </div>
                {d.source === 'estimated' && (
                  <span className="text-[10px] text-stone-400">映像からも推定</span>
                )}
              </div>
            ))}
          </div>
          <p className="text-[10px] text-stone-400 mt-1">1 = まったく当てはまらない　5 = とてもよく当てはまる</p>
          <Button size="sm" className="w-full mt-2" onClick={saveManual}>この内容で保存</Button>
        </div>
      )}
    </div>
  );
}
