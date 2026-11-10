// アップロード画面に置く「新体力テスト」の入力カード。
//
// 測ったままの記録を入れると、要項の決まり（よい方・平均・切り上げ等）で1つにまとめ、
// 文部科学省の項目別得点表で採点して、合計と総合評価（A〜E）をその場で出す。
// 体の点数はこの結果から出す（骨格から体力は測らない）。
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Check, ChevronDown, ChevronUp, ExternalLink, Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  BAND_LABEL, ITEM_DEFS, bandForAge, cardioChoices, formatRecord, itemsFor, validHeight,
  type CardioChoice, type ItemKey, type Sex,
} from '@/lib/fitnessTest';
import {
  EMPTY_RAW, clearFitness, evaluateEntry, loadFitness, saveFitness,
  FITNESS_GAS_URL, entryFromGas,
  type FitnessEntry, type FitnessRaw,
} from '@/lib/fitnessStore';
import { fetchByCode, onIntakeCode } from '@/lib/kokoro52';
import { loadUploadPrefill, nameKey } from '@/lib/intakePlayers';

type Field = { k: keyof FitnessRaw; ph: string; step?: string };

/** 項目ごとの入力欄（測ったまま入れてもらう） */
const FIELDS: Record<ItemKey, Field[]> = {
  grip:      [{ k: 'grip_r1', ph: '右1' }, { k: 'grip_r2', ph: '右2' }, { k: 'grip_l1', ph: '左1' }, { k: 'grip_l2', ph: '左2' }],
  situp:     [{ k: 'situp', ph: '回数' }],
  sitreach:  [{ k: 'sitreach_1', ph: '1回目' }, { k: 'sitreach_2', ph: '2回目' }],
  sidestep:  [{ k: 'sidestep_1', ph: '1回目' }, { k: 'sidestep_2', ph: '2回目' }],
  endurance: [{ k: 'run_min', ph: '分' }, { k: 'run_sec', ph: '秒' }],
  walk:      [{ k: 'run_min', ph: '分' }, { k: 'run_sec', ph: '秒' }],
  shuttle:   [{ k: 'shuttle', ph: '折り返し回数' }],
  sprint50:  [{ k: 'sprint', ph: '秒（例 7.5）', step: '0.1' }],
  jump:      [{ k: 'jump_1', ph: '1回目' }, { k: 'jump_2', ph: '2回目' }],
  handball:  [{ k: 'throw_1', ph: '1回目' }, { k: 'throw_2', ph: '2回目' }],
  softball:  [{ k: 'throw_1', ph: '1回目' }, { k: 'throw_2', ph: '2回目' }],
};

const CARDIO_LABEL: Record<CardioChoice, string> = {
  endurance: '持久走', walk: '急歩', shuttle: '20mシャトルラン',
};

const GRADE_COLOR: Record<string, string> = {
  A: 'bg-emerald-600', B: 'bg-lime-600', C: 'bg-amber-500', D: 'bg-orange-600', E: 'bg-red-600',
};

export default function FitnessTestCard({ onChange, playerName }: {
  onChange?: (e: FitnessEntry | null) => void;
  /** 手順の最初に決めた選手名 */
  playerName?: string;
}) {
  const saved = useMemo(() => loadFitness(), []);
  // 手順の最初に入れた名前・年齢・性別があれば、それを先に入れておく
  const pre = useMemo(() => {
    if (saved || !playerName) return null;
    const p = loadUploadPrefill();
    return p && nameKey(p.name) === nameKey(playerName) ? p : { name: playerName, age: null, sex: null };
  }, [saved, playerName]);
  const [open, setOpen] = useState(!saved);
  const [sex, setSex] = useState<Sex>(saved?.sex ?? pre?.sex ?? 'male');
  const [age, setAge] = useState<string>(saved ? String(saved.age) : pre?.age ? String(pre.age) : '');
  const [cardio, setCardio] = useState<CardioChoice>(saved?.cardio ?? 'shuttle');
  const [measuredOn, setMeasuredOn] = useState(saved?.measuredOn ?? '');
  const [height, setHeight] = useState(saved?.heightCm != null ? String(saved.heightCm) : '');
  const [name, setName] = useState(saved?.name ?? pre?.name ?? '');
  const [raw, setRaw] = useState<FitnessRaw>(saved?.raw ?? EMPTY_RAW);
  const [current, setCurrent] = useState<FitnessEntry | null>(saved);
  const [code, setCode] = useState('');
  const [loadingCode, setLoadingCode] = useState(false);
  const [codeMsg, setCodeMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const ageNum = age.trim() === '' ? NaN : Number(age);
  const band = bandForAge(ageNum);
  const choices = band ? cardioChoices(band) : [];
  const cardioNow: CardioChoice = choices.includes(cardio) ? cardio : (choices[0] ?? 'shuttle');

  const draft: FitnessEntry | null = band
    ? { name: name.trim() || undefined, sex, age: Math.floor(ageNum), cardio: cardioNow, measuredOn: measuredOn || undefined, heightCm: validHeight(height), raw, savedAt: '' }
    : null;
  const result = evaluateEntry(draft);
  const savedResult = evaluateEntry(current);

  const set = (k: keyof FitnessRaw, v: string) => setRaw((p) => ({ ...p, [k]: v }));

  const apply = () => {
    if (!draft) return;
    const e = { ...draft, savedAt: new Date().toISOString() };
    saveFitness(e);
    setCurrent(e);
    setOpen(false);
    onChange?.(e);
  };

  /** GASの記録シートで送ったあと、受検コードで記録を取り込む */
  const importByCode = async (c: string = code) => {
    setLoadingCode(true);
    setCodeMsg(null);
    try {
      const r = await fetchByCode(c);
      const e = entryFromGas(r.fitness);
      if (!e) throw new Error('そのコードには、体（新体力テスト）の記録が入っていませんでした。');
      saveFitness(e);
      setCurrent(e);
      setName(e.name ?? '');
      setSex(e.sex);
      setAge(String(e.age));
      setCardio(e.cardio);
      setHeight(e.heightCm != null ? String(e.heightCm) : '');
      setRaw(e.raw);
      onChange?.(e);
      setCode('');
      const res = evaluateEntry(e);
      setCodeMsg({ ok: true, text: `${e.name ?? '記録'} を取り込みました（${res?.total ?? '—'}点・総合${res?.grade ?? '—'}）` });
    } catch (err: any) {
      setCodeMsg({ ok: false, text: err?.message || '取り込めませんでした。通信の状態をご確認ください。' });
    }
    setLoadingCode(false);
  };

  // 記録シートを別のタブで送ったら、受検コードを打たなくても自動で取り込む
  const importRef = useRef(importByCode);
  importRef.current = importByCode;
  useEffect(() => onIntakeCode('fitness', (c) => importRef.current(c)), []);

  const remove = () => {
    clearFitness();
    setCurrent(null);
    setRaw(EMPTY_RAW);
    onChange?.(null);
  };

  return (
    <div className="rounded-xl border border-stone-200 bg-stone-50/60 p-3">
      <button type="button" onClick={() => setOpen((v) => !v)}
              className="w-full flex items-center gap-2 text-left">
        <Activity className="h-4 w-4 text-[#5f6a3c]" />
        <span className="text-sm font-semibold text-stone-900">新体力テスト（体の点数）</span>
        {savedResult?.complete && (
          <span className="ml-auto inline-flex items-center gap-1 text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-2 py-0.5">
            <Check className="h-3 w-3" />{savedResult.total}点・総合{savedResult.grade}
          </span>
        )}
        {current && !savedResult?.complete && (
          <span className="ml-auto text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-full px-2 py-0.5">
            入力途中
          </span>
        )}
        {open ? <ChevronUp className="h-4 w-4 text-stone-400 shrink-0" /> : <ChevronDown className="h-4 w-4 text-stone-400 shrink-0" />}
      </button>

      <div className="mt-2 space-y-2">
        <Button asChild size="sm" className="gap-1 w-full bg-[#5f6a3c] hover:bg-[#4d5731]">
          <a href={FITNESS_GAS_URL} target="_blank" rel="noreferrer">
            <ExternalLink className="h-3.5 w-3.5 shrink-0" /><span className="truncate">記録シートで入れる（記録に残る）</span>
          </a>
        </Button>
        <p className="text-[11px] text-stone-500 leading-relaxed">
          記録シートで「送る」を押すと、ここに自動で取り込まれます。
          {loadingCode && <span className="ml-1 text-brand-700">取り込み中…</span>}
        </p>
        <div className="flex gap-2">
          <Input value={code}
                 onChange={(e) => setCode(e.target.value.toUpperCase())}
                 onKeyDown={(e) => { if (e.key === 'Enter' && code.trim()) importByCode(); }}
                 placeholder="別の端末なら 受検コード" className="h-8 text-xs min-w-0" />
          <Button size="sm" onClick={() => importByCode()} disabled={!code.trim() || loadingCode}>
            {loadingCode ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : '取り込む'}
          </Button>
        </div>
        {codeMsg && (
          <p className={`text-xs ${codeMsg.ok ? 'text-emerald-700' : 'text-red-600'}`}>{codeMsg.text}</p>
        )}
      </div>

      {open && (
        <div className="mt-3 space-y-3">
          <p className="text-xs text-stone-500 leading-relaxed">
            測ったままの記録を入れてください。よい方を選ぶ・平均する・切り上げるなどは、要項どおりアプリが行います。
            点数は文部科学省の項目別得点表と総合評価基準表で出します（6〜64歳）。
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <label className="text-xs text-stone-600">名前
              <Input value={name} onChange={(e) => setName(e.target.value)} className="h-9 mt-0.5 text-sm" placeholder="任意" />
            </label>
            <label className="text-xs text-stone-600">年齢（4月1日時点）
              <Input type="number" inputMode="numeric" min={6} max={64} value={age}
                     onChange={(e) => setAge(e.target.value)} className="h-9 mt-0.5 text-sm" placeholder="例 13" />
            </label>
            <div className="text-xs text-stone-600">性別
              <div className="flex gap-1 mt-0.5">
                {(['male', 'female'] as Sex[]).map((s) => (
                  <button key={s} type="button" onClick={() => setSex(s)}
                          className={`flex-1 h-9 rounded-md border text-sm ${sex === s ? 'bg-[#5f6a3c] text-white border-[#5f6a3c]' : 'bg-white border-stone-200 text-stone-600'}`}>
                    {s === 'male' ? '男子' : '女子'}
                  </button>
                ))}
              </div>
            </div>
            <label className="text-xs text-stone-600">測定日
              <Input type="date" value={measuredOn} onChange={(e) => setMeasuredOn(e.target.value)} className="h-9 mt-0.5 text-sm" />
            </label>
            <label className="text-xs text-stone-600">身長（cm）
              <Input type="number" inputMode="decimal" min={80} max={220} step={0.1} value={height}
                     onChange={(e) => setHeight(e.target.value)} className="h-9 mt-0.5 text-sm" placeholder="任意 例 152.5" />
            </label>
          </div>

          {age.trim() !== '' && !band && (
            <p className="text-xs text-red-600">新体力テストの採点表は6〜64歳が対象です。</p>
          )}

          {band && (
            <>
              <p className="text-xs text-stone-500">
                使う要項: <b className="text-stone-700">{BAND_LABEL[band]}</b>
                {choices.length > 1 && (
                  <span className="inline-flex gap-1 ml-2 align-middle">
                    {choices.map((c) => (
                      <button key={c} type="button" onClick={() => setCardio(c)}
                              className={`px-2 py-0.5 rounded border text-[11px] ${cardioNow === c ? 'bg-[#5f6a3c] text-white border-[#5f6a3c]' : 'bg-white border-stone-200 text-stone-600'}`}>
                        {CARDIO_LABEL[c]}
                      </button>
                    ))}
                    <span className="text-[11px] text-stone-400 self-center">どちらか1つ</span>
                  </span>
                )}
              </p>

              <div className="divide-y divide-stone-100 rounded-lg bg-white border border-stone-100">
                {itemsFor(band, cardioNow).map((d) => {
                  const r = result?.items.find((i) => i.key === d.key);
                  return (
                    // 入力欄は項目名の下に横いっぱいに並べる（握力は4つあるので、横に詰めると数字が見えない）
                    <div key={d.key} className="p-2 grid grid-cols-[1fr_auto] gap-x-2 gap-y-1.5 items-center">
                      <div className="text-sm text-stone-800">
                        {d.label}
                        <span className="text-[10px] text-stone-400 ml-1">{d.key === 'endurance' || d.key === 'walk' ? (sex === 'male' ? '1500m' : '1000m') : d.unit}</span>
                      </div>
                      <div className="text-right">
                        {r?.score != null ? (
                          <span className="text-xs text-stone-500">
                            {formatRecord(d.key, r.record!)} → <b className="text-base text-[#5f6a3c]">{r.score}</b>点
                          </span>
                        ) : <span className="text-xs text-stone-300">未入力</span>}
                      </div>
                      <div className="col-span-2 flex gap-1.5">
                        {FIELDS[d.key].map((f) => (
                          <Input key={f.k} type="number" inputMode="decimal" step={f.step ?? 'any'} min={0}
                                 value={raw[f.k]} onChange={(e) => set(f.k, e.target.value)}
                                 placeholder={f.ph}
                                 // 数値の上下ボタンは幅を取って数字が隠れるので出さない
                                 className="h-10 flex-1 min-w-0 text-base px-2 text-center [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" />
                        ))}
                      </div>
                      <p className="col-span-2 text-[10px] text-stone-400">{ITEM_DEFS[d.key].rule}</p>
                    </div>
                  );
                })}
              </div>

              {result && (
                <div className="flex items-center gap-3 rounded-lg bg-white border border-stone-100 p-3">
                  <div className="flex-1 text-sm text-stone-700">
                    合計 <b className="text-xl text-stone-900">{result.total}</b>
                    <span className="text-xs text-stone-400"> / {result.maxTotal}点</span>
                    {!result.complete && (
                      <p className="text-[11px] text-amber-700 mt-0.5">
                        未入力: {result.missing.join('・')}（全項目そろうと総合評価が出ます）
                      </p>
                    )}
                    {result.fitnessAge && <p className="text-xs text-stone-500 mt-0.5">体力年齢 {result.fitnessAge}</p>}
                  </div>
                  <div className="text-center">
                    <p className="text-[10px] text-stone-400">総合評価</p>
                    {result.grade ? (
                      <span className={`inline-flex items-center justify-center h-11 w-11 rounded-full text-white text-2xl font-bold ${GRADE_COLOR[result.grade]}`}>
                        {result.grade}
                      </span>
                    ) : <span className="inline-flex items-center justify-center h-11 w-11 rounded-full border border-dashed border-stone-300 text-stone-300 text-sm">—</span>}
                  </div>
                </div>
              )}

              <div className="flex gap-2">
                <Button type="button" size="sm" className="flex-1 bg-[#5f6a3c] hover:bg-[#4d5731]" onClick={apply}>
                  この記録を分析に使う
                </Button>
                {current && (
                  <Button type="button" size="sm" variant="ghost" onClick={remove} title="保存した記録を消す">
                    <X className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
              <a href={result?.sourceUrl} target="_blank" rel="noreferrer"
                 className="inline-flex items-center gap-0.5 text-[11px] text-brand-600 hover:underline">
                出典：文部科学省 新体力テスト実施要項（{BAND_LABEL[band]}）<ExternalLink className="h-3 w-3" />
              </a>
            </>
          )}
        </div>
      )}
    </div>
  );
}
