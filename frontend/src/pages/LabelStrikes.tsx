// 打突の印付け（/label/strikes）。backend/tools/label_strikes.py のブラウザ版。
//
// 印は「画面の左の選手／右の選手」で付けていただく。追跡の番号（P1/P2）は
// 12〜25%のコマで別人に飛ぶため、番号で付けると正解データ自体が壊れる。
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import FixBanner from '@/components/labeling/FixBanner';
import { audioLevels, audioOnsets, buildCandidates, makeDetailSuggester, type StrikeCandidate } from '@/lib/strikeCandidates';
import { fixFor, pendingFix, saveFixResult, type FixRequest } from '@/lib/gtDataset';
import { ArrowLeft, Download, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import LabelSetup, { type LabelSource } from '@/components/labeling/LabelSetup';
import PoseVideo, { type PoseVideoHandle } from '@/components/labeling/PoseVideo';
import StrikeDetailPanel from '@/components/labeling/StrikeDetailPanel';
import SaveNotice from '@/components/labeling/SaveNotice';
import LabelSubmitAction from '@/components/labeling/LabelSubmitAction';
import CompletenessChecklist from '@/components/labeling/CompletenessChecklist';
import {
  newStrikeLabels, parseStrikeLabels, loadDraft, saveDraft, saveExport, exportName, mergeSpans, spansTotal,
  stem, safeName, detailSummary, detailText, type StrikeLabels, type StrikeMark, type Side, type Span, type DetailField, type StrikeDetail,
  type SemeMark, type TsubaSpan, TSUBA_END, type PositionLabels, parsePositionLabels, DETAIL_FIELDS,
} from '@/lib/labeling';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/AuthContext';

const draftKey = (s: LabelSource) => `strikes:${s.videoName}:${s.labeler}`;
/** AIの中身を確かめたあと、空なら人に聞く項目（AIが入れられなかった所） */
const REVIEW_FIELDS: DetailField[] = ['tech', 'target', 'part_side', 'waza', 'cat', 'center', 'chance', 'contact', 'ippon', 'timing', 'defense', 'zanshin'];

export default function LabelStrikes() {
  const { isAdmin, isStaff } = useAuth();
  const [src, setSrc] = useState<LabelSource | null>(null);
  const [data, setData] = useState<StrikeLabels | null>(null);
  const [msg, setMsg] = useState('');
  const [storageOk, setStorageOk] = useState(true);
  const [dur, setDur] = useState(0);
  const player = useRef<PoseVideoHandle>(null);
  const seenBuf = useRef<Span[]>([]);
  const added = useRef<StrikeMark[]>([]);     // このセッションで付けた順（取り消し用）
  const [sel, setSel] = useState<StrikeMark | null>(null);   // 中身（技・分類・好機・残心）を付ける印
  const [semeSel, setSemeSel] = useState<SemeMark | null>(null);
  const [positions, setPositions] = useState<PositionLabels | null>(null);
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [quickEnabled, setQuickEnabled] = useState(() => {
    try { return localStorage.getItem('label-strikes:quick-questions') !== 'false'; } catch { return true; }
  });
  const [quickFields, setQuickFields] = useState<DetailField[]>([]);
  const [quickIndex, setQuickIndex] = useState(0);
  const [quickCollapsed, setQuickCollapsed] = useState(false);
  const quickOpen = quickIndex < quickFields.length;

  useEffect(() => {
    try { localStorage.setItem('label-strikes:quick-questions', String(quickEnabled)); } catch { /* 保存できない環境では既定値を使う */ }
  }, [quickEnabled]);

  // 印のあとに聞く質問の数。ふだんは「技だけ」（1打突1問で速い）。くわしく付けたい人だけ「全部」（11問）
  const [questionSet, setQuestionSet] = useState<'tech' | 'all'>(() => {
    try { return localStorage.getItem('label-strikes:question-set') === 'all' ? 'all' : 'tech'; } catch { return 'tech'; }
  });
  useEffect(() => {
    try { localStorage.setItem('label-strikes:question-set', questionSet); } catch { /* 保存できない環境では既定値を使う */ }
  }, [questionSet]);
  const openQuickQuestions = useCallback((m: StrikeMark) => {
    if (!quickEnabled) return;
    setQuickFields([
      ...(!m.attacker ? ['attacker' as const] : []),
      ...(questionSet === 'tech' ? ['tech' as const]
        : ['tech', 'part_side', 'waza', 'cat', 'center', 'chance', 'contact', 'ippon', 'timing', 'defense', 'zanshin'] as DetailField[]),
    ]);
    setQuickIndex(0);
    setQuickCollapsed(false);
  }, [quickEnabled, questionSet]);

  const closeQuickQuestions = useCallback((resume = false) => {
    setQuickIndex(quickFields.length);
    setQuickCollapsed(false);
    if (resume) player.current?.toggle();
  }, [quickFields.length]);

  const start = (s: LabelSource) => {
    const fx = fixParams.get('fix') ? fixFor('strikes', s.manifest?.sha256) : null;
    if (fixParams.get('fix') && !fx) setMsg('！ まとめで選んだ動画と違う動画です。直しではなく、ふつうの印付けとして始めます。');
    if (fx) {
      setFix(fx);
      if (fx.positions) setPositions(fx.positions);
      setData(fx.data ? { ...fx.data, manifest: fx.data.manifest || s.manifest, reviewed: fx.data.reviewed || [], marks: fx.data.marks || [] } : { ...newStrikeLabels(s.videoName, s.skelName, s.skel, s.labeler, 30), manifest: s.manifest });
      setSrc(s);
      return;
    }
    const prev = loadDraft<StrikeLabels>(draftKey(s));
    setData(prev && prev.video_name === s.videoName ? { ...prev, manifest: prev.manifest || s.manifest } : { ...newStrikeLabels(s.videoName, s.skelName, s.skel, s.labeler, 30), manifest: s.manifest });
    if (prev) setMsg(`前回の続きです（印 ${prev.marks.length} 件）`);
    setSrc(s);
    const sourceSha = s.manifest?.sha256;
    if ((isAdmin || isStaff) && sourceSha) api<any[]>('GET','/gt/labels').then(rows=>{
      const row=rows.find(r=>r.sha256===sourceSha&&r.kind==='positions'&&r.complete);
      if(row)setPositions(row.data);
    }).catch(()=>{});
  };

  // ---- AIの打突の候補（音＋骨格）。人が答えた分だけ印になる ----
  const cands: StrikeCandidate[] = (data as any)?.ai_candidates || [];
  const candIdx = cands.findIndex((c) => !c.answer);
  const [candBusy, setCandBusy] = useState(false);
  const setCands = (next: StrikeCandidate[]) => setData((d) => (d ? ({ ...d, ai_candidates: next } as any) : d));
  const findCandidates = async () => {
    if (!src || !data) return;
    setCandBusy(true); setMsg('AIが打突の候補を探しています（音を読んでいます）…');
    const db = await audioLevels(src.videoUrl);
    const onsets = db ? audioOnsets(db) : null;
    const list = buildCandidates(src.skel, onsets, data.marks, player.current?.duration() || Infinity);
    setCands(list); setCandBusy(false);
    setMsg(`AIの候補が ${list.length} か所あります（${onsets ? '音＋骨格' : '音が読めないので骨格だけ'}）。順に「左／右／打突ではない」を答えてください`);
    if (list.length) player.current?.loopAround(list[0].t);
  };
  /** 前に作った候補（AIの案が付いていない）に、まだ答えていない分だけ案を付け直す */
  const refreshSuggestions = async () => {
    if (!src || !data) return;
    setCandBusy(true); setMsg('AIの案を付け直しています（音を読んでいます）…');
    const db = await audioLevels(src.videoUrl);
    const fresh = buildCandidates(src.skel, db ? audioOnsets(db) : null, [], Infinity);
    const next = cands.map((c) => {
      if (c.answer) return c;
      const f = fresh.find((x) => Math.abs(x.t - c.t) <= 0.05);
      return f?.suggest ? { ...c, suggest: f.suggest } : c;
    });
    setCands(next); setCandBusy(false);
    setMsg(`まだ答えていない候補 ${next.filter((c) => !c.answer).length} 個のうち、${next.filter((c) => !c.answer && c.suggest).length} 個にAIの案を付けました`);
  };

  // ---- 打突の中身をAIがまとめて入れる → 人が1本ずつ Enter で確かめる ----
  const suggester = useMemo(() => (src?.skel ? makeDetailSuggester(src.skel) : null), [src]);
  const [detailReview, setDetailReview] = useState(false);
  const reviewMarks = (data?.marks || []).filter((m) => m.detail_ai === 'suggested');
  const fillAllDetails = () => {
    if (!suggester || !data) return;
    let filled = 0, none = 0;
    const marks = data.marks.map((m) => {
      if (m.detail_ai) return m;                 // 前に入れた・確かめた印はそのまま
      const s = suggester(m);
      // 人が答えた項目は変えない。空の項目だけAIの案で埋める
      const add = Object.fromEntries(Object.entries(s || {}).filter(([k, v]) => v && (m as any)[k] == null)) as StrikeDetail;
      // AIが何も足せない印: 人がもう中身を選んでいればそのまま。空なら「確かめる」に入れて人が答える
      if (!Object.keys(add).length) { if (REVIEW_FIELDS.some((f) => m[f] != null)) return m; none++; } else filled++;
      return { ...m, ...add, detail_ai: 'suggested' as const, ai_detail: add };
    });
    setData({ ...data, marks });
    added.current = added.current.map((x) => marks[data.marks.indexOf(x)] ?? x);
    setMsg(`AIが ${filled} 本の中身を入れました${none ? `（${none} 本はアプリの骨格分析に打突が無く入れられないので、確かめる時に人が選びます）` : ''}。1 本ずつ Enter で確かめてください`);
    const first = marks.find((m) => m.detail_ai === 'suggested');
    if (first) startDetailReview(first);
  };
  const startDetailReview = (m: StrikeMark) => {
    setDetailReview(true); setSel(m); closeQuickQuestions();
    player.current?.loopAround(m.t);
  };
  /** 次の未確認の印へ（時刻順で、いまの印のあと。無ければ最初から） */
  const nextDetailReview = (marks: StrikeMark[], after: number) => {
    const rest = marks.filter((m) => m.detail_ai === 'suggested');
    const n = rest.find((m) => m.t > after) ?? rest[0];
    if (n) { setSel(n); player.current?.loopAround(n.t); }
    else { setDetailReview(false); player.current?.stopLoop(); setMsg('AIが入れた中身は全部確かめました'); }
  };
  const pendingReview = useRef<number | null>(null);
  /** Enter: いまの印のAIの中身は合っている。AIが入れられなかった項目だけ質問を出し、終わったら次の印へ */
  const acceptDetail = () => {
    if (!sel || !data) return;
    // Enter を押した時に決める: AIの値のままなら accepted、人が1つでも変えていれば edited
    const changed = Object.entries(sel.ai_detail || {}).some(([k, v]) => (sel as any)[k] !== v);
    const nm: StrikeMark = { ...sel, detail_ai: sel.detail_ai === 'suggested' ? (changed ? 'edited' : 'accepted') : sel.detail_ai };
    const marks = data.marks.map((x) => (x === sel ? nm : x));
    setData({ ...data, marks });
    added.current = added.current.map((x) => (x === sel ? nm : x));
    setSel(nm);
    const empty = REVIEW_FIELDS.filter((f) => nm[f] == null && (questionSet === 'all' || f === 'tech'));
    if (quickEnabled && empty.length) {
      setQuickFields(empty); setQuickIndex(0); setQuickCollapsed(false);
      pendingReview.current = nm.t;
    } else nextDetailReview(marks, nm.t);
  };
  // キー処理からは最新の関数を呼ぶ
  const acceptDetailRef = useRef(acceptDetail); acceptDetailRef.current = acceptDetail;
  const detailReviewRef = useRef(detailReview); detailReviewRef.current = detailReview && !!sel;
  useEffect(() => {
    if (quickOpen || pendingReview.current == null || !data) return;
    const after = pendingReview.current;
    pendingReview.current = null;
    nextDetailReview(data.marks, after);
  }, [quickOpen]);
  const answerCand = (answer: 'L' | 'R' | 'no' | 'unsure') => {
    if (candIdx < 0) return;
    const c = cands[candIdx];
    const next = cands.map((x, i) => (i === candIdx ? { ...x, answer } : x));
    // AIの案がある候補は、案と同じ答えなら accepted（技も入れる）、ちがえば edited。どちらも案を控えておく
    const same = !!c.suggest && answer === c.suggest.side;
    if (answer === 'L' || answer === 'R') mark(answer, c.t, c.suggest
      ? { ai: same ? 'accepted' : 'edited', ai_suggest: c.suggest, ...(same && c.suggest.tech ? { tech: c.suggest.tech } : {}) }
      : undefined);
    setData((d) => (d ? ({ ...d, ai_candidates: next } as any) : d));
    const n = next.findIndex((x) => !x.answer);
    // 中身の質問が出るときは、答え終わるまで同じ打突をくり返し、そのあと次の候補へ
    if ((answer === 'L' || answer === 'R') && quickEnabled) { pendingCand.current = true; player.current?.loopAround(c.t); }
    else if (n >= 0) player.current?.loopAround(next[n].t);
    else { player.current?.stopLoop(); setMsg('AIの候補は全部見ました。最後に動画を通して見て（速くしてOK）、AIが拾えなかった打突だけ足してください'); }
  };
  const pendingCand = useRef(false);
  useEffect(() => {
    if (quickOpen || !pendingCand.current) return;
    pendingCand.current = false;
    if (candIdx >= 0) player.current?.loopAround(cands[candIdx].t);
    else player.current?.stopLoop();
  }, [quickOpen, candIdx]);
  // 候補を答えている間は 1=左 2=右 0=打突ではない 9=分からない Backspace=ひとつ戻る Enter=AIの案のとおり
  const candKeyRef = useRef<(k: string) => boolean>(() => false);
  candKeyRef.current = (k: string) => {
    if (candIdx < 0) return false;
    const suggest = cands[candIdx].suggest;
    if (k === 'Enter') { if (!suggest) return false; answerCand(suggest.side); }
    else if (k === '1') answerCand('L'); else if (k === '2') answerCand('R'); else if (k === '0') answerCand('no'); else if (k === '9') answerCand('unsure'); else if (k === 'Backspace') backCand(); else return false;
    return true;
  };
  const backCand = () => {
    const last = cands.map((c, i) => (c.answer ? i : -1)).filter((i) => i >= 0).pop();
    if (last == null) return;
    const c = cands[last];
    // 左右で答えていたら、そのとき付けた印も消す（答え直すと印が2つになるため）
    const made = c.answer === 'L' || c.answer === 'R';
    setData((d) => (d ? ({
      ...d,
      marks: made ? d.marks.filter((m) => Math.abs(m.t - c.t) > 0.0005) : d.marks,
      ai_candidates: cands.map((x, i) => (i === last ? { ...x, answer: undefined } : x)),
    } as any) : d));
    if (made) { added.current = added.current.filter((m) => Math.abs(m.t - c.t) > 0.0005); setSel(null); closeQuickQuestions(); }
    player.current?.loopAround(cands[last].t);
  };

  // 「正解データまとめ」から直しに来たとき: 直す所へ飛び、直した分をまとめへ戻す
  const [fixParams] = useSearchParams();
  const [fix, setFix] = useState<FixRequest | null>(null);
  const [wantFix] = useState(() => (fixParams.get('fix') ? pendingFix('strikes') : null));
  useEffect(() => { if (fix && data) saveFixResult('strikes', { ...data, reviewed: mergeSpans(data.reviewed) }); }, [fix, data]);
  const jumped = useRef(false);
  useEffect(() => {
    if (!fix || !data || jumped.current || fix.focus == null) return;
    const id = setInterval(() => {
      const p = player.current; if (!p) return;
      jumped.current = true; clearInterval(id);
      p.jump(Math.max(0, fix.focus! - (fix.times?.length ? 0 : 1)));
      const m = fix.times?.length ? data.marks.find((x) => Math.abs(x.t - fix.times![0]) < 0.01) : null;
      if (m) setSel(m);
    }, 300);
    return () => clearInterval(id);
  }, [fix, data]);

  // 変わるたびにこのブラウザへ保存する。途中で閉じても手作業は消えない
  useEffect(() => {
    if (src && data) setStorageOk(saveDraft(draftKey(src), data));
  }, [src, data]);

  // 見た範囲は毎フレーム届くので、まとめて反映する
  useEffect(() => {
    const id = setInterval(() => {
      if (!seenBuf.current.length) return;
      const spans = seenBuf.current;
      seenBuf.current = [];
      setData((d) => (d ? { ...d, reviewed: mergeSpans([...d.reviewed, ...spans]) } : d));
    }, 700);
    return () => clearInterval(id);
  }, []);

  const mark = useCallback((side: Side, at?: number, extra?: Partial<StrikeMark>) => {
    const p = player.current;
    if (!p || !data) return;
    p.pause();
    const t = Math.round((at ?? p.time()) * 1000) / 1000;
    const m: StrikeMark = { ...extra, t, frame: Math.round(t * p.fps()), side };
    added.current.push(m);
    setSel(m);
    setData((d) => (d ? { ...d, video_fps: p.fps(), marks: [...d.marks, m].sort((a, b) => a.t - b.t) } : d));
    openQuickQuestions(m);
    setMsg(`${side === 'L' ? '左' : '右'}の選手の打突に印を付けました（${t.toFixed(2)}秒）。間違えたら u で取り消せます`);
  }, [data, openQuickQuestions]);
  const choosePerson = useCallback((attacker:'p1'|'p2') => {
    const p=player.current;if(!p||!data)return;p.pause();const t=Math.round(p.time()*1000)/1000;
    const m:StrikeMark={t,frame:Math.round(t*p.fps()),side:attacker==='p1'?'L':'R',attacker};added.current.push(m);setSel(m);setData(d=>d?{...d,marks:[...d.marks,m].sort((a,b)=>a.t-b.t)}:d);openQuickQuestions(m);
  }, [data, openQuickQuestions]);
  const markSeme = useCallback((by: 'p1' | 'p2') => {
    const p = player.current; if (!p) return; p.pause();
    const m: SemeMark = { t_start: Math.round(p.time() * 1000) / 1000, by, type: 'kensaki', result: 'unsure' };
    setData(d => d ? { ...d, seme: [...(d.seme || []), m] } : d); setSemeSel(m); setSel(null);
  }, []);
  // つばぜり合い: 5 で始まり、もう一度 5 で終わり
  const tsubaOpen = (data?.tsuba || []).find((x) => x.t_end == null) || null;
  const [tsubaSel, setTsubaSel] = useState<TsubaSpan | null>(null);
  const toggleTsuba = useCallback(() => {
    const p = player.current; if (!p) return;
    const t = Math.round(p.time() * 1000) / 1000;
    setData((d) => {
      if (!d) return d;
      const list = d.tsuba || [];
      const open = list.find((x) => x.t_end == null);
      if (open) {
        const done = { ...open, t_end: Math.max(t, open.t_start + 0.1) };
        setTsubaSel(done); p.pause();
        setMsg(`つばぜり合い ${open.t_start.toFixed(2)}〜${done.t_end.toFixed(2)}秒 を付けました。どう終わったかを選んでください`);
        return { ...d, tsuba: list.map((x) => (x === open ? done : x)) };
      }
      const start: TsubaSpan = { t_start: t };
      setTsubaSel(null);
      setMsg(`つばぜり合いの始まり（${t.toFixed(2)}秒）。分かれたら、もう一度 5 を押してください`);
      return { ...d, tsuba: [...list, start].sort((a, b) => a.t_start - b.t_start) };
    });
  }, []);
  const setTsubaEnd = (end: TsubaSpan['end']) => {
    if (!tsubaSel) return;
    const next = { ...tsubaSel, end: tsubaSel.end === end ? undefined : end };
    setData((d) => (d ? { ...d, tsuba: (d.tsuba || []).map((x) => (x === tsubaSel ? next : x)) } : d));
    setTsubaSel(next);
  };
  const removeTsuba = (x: TsubaSpan) => { setData((d) => (d ? { ...d, tsuba: (d.tsuba || []).filter((y) => y !== x) } : d)); if (tsubaSel === x) setTsubaSel(null); };
  const setSeme = (patch: Partial<SemeMark>) => { if (!semeSel) return; const next={...semeSel,...patch}; setData(d=>d?{...d,seme:(d.seme||[]).map(x=>x===semeSel?next:x)}:d); setSemeSel(next); };

  const removeMark = (m: StrikeMark) => {
    setData((d) => (d ? { ...d, marks: d.marks.filter((x) => x !== m) } : d));
    setSel((x) => (x === m ? null : x));
  };

  // 選んだ印の中身を1つ変える。同じものをもう一度押すと「答えていない」に戻す
  const setDetail = (field: DetailField, value: string) => {
    if (!sel) return;
    const nm: StrikeMark = { ...sel, [field]: sel[field] === value ? undefined : value } as StrikeMark;
    if (!nm[field]) delete nm[field];
    // 技の名前から分類が決まるときは、分類が空なら入れておく（すりあげ→応じ技、引き→引き技）
    if (field === 'waza' && nm.waza && !nm.cat) {
      const cat = ['suriage', 'kaeshi', 'uchiotoshi', 'nuki'].includes(nm.waza) ? 'oji' : nm.waza === 'hiki' ? 'hiki' : nm.waza === 'unsure' ? null : 'shikake';
      if (cat) nm.cat = cat as StrikeMark['cat'];
    }
    // AIの案と左右・技が変わったら「直した」にする
    if (nm.ai_suggest && ((field === 'tech' && nm.tech !== nm.ai_suggest.tech) || field === 'attacker')) nm.ai = 'edited';
    setData((d) => (d ? { ...d, marks: d.marks.map((x) => (x === sel ? nm : x)) } : d));
    added.current = added.current.map((x) => (x === sel ? nm : x));
    setSel(nm);
  };

  const answerQuickQuestion = (value: string) => {
    const field = quickFields[quickIndex];
    if (!field) return;
    // もう入っている答え（AIの案）と同じなら消さずにそのまま次へ
    if (sel?.[field] !== value) setDetail(field, value);
    if (quickIndex + 1 >= quickFields.length) closeQuickQuestions();
    else setQuickIndex((i) => i + 1);
  };

  /** その質問に、AIの案のままの答えが入っていればその値（いまは技だけ） */
  const aiAnswer = (field: DetailField | undefined): string | undefined =>
    field === 'tech' && sel?.ai_suggest?.tech && sel.tech === sel.ai_suggest.tech ? sel.tech : undefined;

  const skipQuickQuestion = () => {
    if (quickIndex + 1 >= quickFields.length) closeQuickQuestions();
    else setQuickIndex((i) => i + 1);
  };

  const undo = useCallback(() => {
    if (!data) return;
    // 「時刻順で最後」ではなく「付けた順で最後」を取り消す。
    // 前に戻って付け足すことがあるので、この2つは一致しない
    while (added.current.length && !data.marks.includes(added.current[added.current.length - 1])) {
      added.current.pop();
    }
    const m = added.current.pop();
    if (!m) { setMsg('このたび付けた印はもうありません'); return; }
    removeMark(m);
    setMsg(`取り消しました（${m.side === 'L' ? '左' : '右'} ${m.t.toFixed(2)}秒）`);
  }, [data]);

  const removeNear = useCallback(() => {
    if (!data?.marks.length) return;
    const t = player.current?.time() ?? 0;
    const m = data.marks.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
    if (Math.abs(m.t - t) >= 1) { setMsg('この近くに印はありません'); return; }
    removeMark(m);
    setMsg(`消しました（${m.side === 'L' ? '左' : '右'} ${m.t.toFixed(2)}秒）`);
  }, [data]);

  useEffect(() => {
    if (!src) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      const p = player.current;
      if (!p) return;
      const k = e.key;
      // 中身を確かめている間の Enter＝AIの中身は合っている（候補の Enter より先）
      if (!quickOpen && detailReviewRef.current && k === 'Enter') { e.preventDefault(); acceptDetailRef.current(); return; }
      if (!quickOpen && candKeyRef.current(k)) { e.preventDefault(); return; }
      if (quickOpen) {
        const field = quickFields[quickIndex];
        const question = DETAIL_FIELDS.find((item) => item.key === field);
        const numbered = question?.options.filter(([value]) => value !== 'unsure') || [];
        if (/^[1-9]$/.test(k)) {
          const option = numbered[Number(k) - 1];
          if (option) answerQuickQuestion(option[0]); else return;
        } else if (k === '0') {
          const unsure = question?.options.find(([value]) => value === 'unsure');
          if (unsure) answerQuickQuestion(unsure[0]); else return;
        } else if (k.toLowerCase() === 's' || k === 'ArrowRight') skipQuickQuestion();
        // AIの案が入っている質問では Enter＝その案で決めて次へ。それ以外の Enter・Escape は今までどおり閉じる
        else if (k === 'Enter' && aiAnswer(field)) skipQuickQuestion();
        else if (k === 'Escape' || k === 'Enter') closeQuickQuestions();
        else if (k === ' ') closeQuickQuestions(true);
        else return;
      } else if (k === ' ') p.toggle();
      else if (k === '1') positions ? choosePerson('p1') : mark('L');
      else if (k === '2') positions ? choosePerson('p2') : mark('R');
      else if (k === '0' && sel) setDetail('attacker', 'unsure');
      else if (k === '5') toggleTsuba();
      else if (k === '3') markSeme('p1');
      else if (k === '4') markSeme('p2');
      else if (k === '[') p.rate(.25);
      else if (k === ']') p.rate(.5);
      else if (k === '\\') p.rate(1);
      else if (k === ',') p.step(-1);
      else if (k === '.') p.step(1);
      else if (k === 'j') p.jump(p.time() - 1);
      else if (k === 'l') p.jump(p.time() + 1);
      else if (k === 'J') p.jump(p.time() - 5);
      else if (k === 'L') p.jump(p.time() + 5);
      else if (k === 'u') undo();
      else if (k === 'x') removeNear();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [src, mark, markSeme, toggleTsuba, undo, removeNear, positions, choosePerson, sel, quickOpen, quickFields, quickIndex, closeQuickQuestions]);

  const importFile = async (f: File | undefined) => {
    if (!f || !src) return;
    try {
      const d = parseStrikeLabels(await f.text(), src.labeler);
      if (stem(d.video_name) !== stem(src.videoName)) {
        setMsg(`！ この印は別の動画（${d.video_name}）のものです。読み込みませんでした`);
        return;
      }
      if (data?.marks.length && !window.confirm('いまの印を、読み込んだファイルの印で置き換えます。よろしいですか？')) return;
      added.current = [];
      setSel(null);
      setData({ ...d, labeler: src.labeler, frames_file: src.skelName });
      setMsg(`読み込みました（印 ${d.marks.length} 件）`);
    } catch (e) {
      setMsg(`読み込めませんでした: ${e?.message || e}`);
    }
  };

  const exportFile = () => {
    if (!src || !data) return;
    saveExport(exportName(src.videoName, '打突', src.labeler), { ...data, reviewed: mergeSpans(data.reviewed) }, src.videoName);
  };
  if (!src || !data) {
    return (
      <Shell wide>
        <FixBanner fix={wantFix} setup />
        <LabelSetup title="打突の印付け" assignedKind="strikes" onReady={start} />
      </Shell>
    );
  }

  const output = { ...data, reviewed: mergeSpans(data.reviewed) };

  const nL = data.marks.filter((m) => m.side === 'L').length;
  const nR = data.marks.length - nL;
  const seen = spansTotal(data.reviewed);
  const p = () => player.current;

  const compactButton = 'min-h-8 h-8 px-2 text-xs';
  const strikeLabel = (person: 'p1' | 'p2') => positions
    ? `${person === 'p1' ? '1　①' : '2　②'}が打突した`
    : `${person === 'p1' ? '1　左' : '2　右'}の選手が打突した`;
  const quickQuestion = quickOpen ? DETAIL_FIELDS.find((field) => field.key === quickFields[quickIndex]) : undefined;
  const quickOptions = quickQuestion?.options.filter(([value]) => value !== 'unsure') || [];
  const quickUnsure = quickQuestion?.options.find(([value]) => value === 'unsure');
  const quickAi = quickOpen ? aiAnswer(quickFields[quickIndex]) : undefined;
  const quickOverlay = quickQuestion && quickCollapsed ? (
    <div className="absolute inset-x-0 bottom-0 z-10 flex items-center justify-between gap-3 border-t border-white/20 bg-neutral-950/90 px-3 py-2 text-white">
      <span className="text-sm font-semibold">{quickQuestion.title} <span className="ml-1 text-xs font-normal text-neutral-300">{quickIndex + 1}/{quickFields.length}</span></span>
      <button className="min-h-8 rounded border border-white/30 px-3 text-xs hover:bg-white/10" onClick={() => setQuickCollapsed(false)}>質問を開く</button>
    </div>
  ) : quickQuestion ? (
    <section className="absolute inset-x-0 bottom-0 z-10 max-h-[48%] overflow-y-auto border-t border-white/20 bg-neutral-950/90 px-3 py-2 text-white backdrop-blur-sm" aria-label={`${quickQuestion.title}のクイック回答`}>
      <div className="mb-2 flex items-center justify-between gap-3">
        <div className="flex items-baseline gap-2"><span className="text-base font-bold">{quickQuestion.title}</span><span className="text-xs text-neutral-300">{quickIndex + 1}/{quickFields.length}</span>{quickAi && <span className="rounded bg-violet-600 px-1.5 py-0.5 text-xs font-semibold">AIの案: {quickOptions.find(([v]) => v === quickAi)?.[1] ?? quickAi}（<kbd>Enter</kbd> でこのまま）</span>}</div>
        <div className="flex items-center gap-3"><button className="min-h-8 text-xs text-neutral-200 underline-offset-2 hover:underline" onClick={() => setQuickCollapsed(true)}>たたむ</button><button className="min-h-8 text-xs text-neutral-200 underline-offset-2 hover:underline" onClick={() => closeQuickQuestions()}>ここで終わる <kbd>{quickAi ? 'Esc' : 'Enter / Esc'}</kbd></button></div>
      </div>
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 xl:grid-cols-4">
        {quickOptions.map(([value, text], index) => (
          <button key={value} className={`min-h-11 rounded-md border px-2 text-sm font-semibold hover:bg-white/20 focus:outline-none focus:ring-2 focus:ring-white ${quickAi === value ? 'border-violet-300 bg-violet-600/70' : 'border-white/30 bg-white/10'}`} onClick={() => answerQuickQuestion(value)}>
            <kbd className="mr-1.5 text-neutral-300">{index + 1}</kbd>{text}
          </button>
        ))}
        {quickUnsure && <button className="min-h-11 rounded-md border border-white/30 bg-white/10 px-2 text-sm hover:bg-white/20 focus:outline-none focus:ring-2 focus:ring-white" onClick={() => answerQuickQuestion(quickUnsure[0])}><kbd className="mr-1.5 text-neutral-300">0</kbd>{quickUnsure[1]}</button>}
        <button className="min-h-11 rounded-md border border-white/30 px-2 text-sm text-neutral-200 hover:bg-white/10 focus:outline-none focus:ring-2 focus:ring-white" onClick={skipQuickQuestion}>とばす <kbd className="ml-1 text-neutral-400">s / →</kbd></button>
      </div>
      <p className="mt-1.5 text-[11px] text-neutral-400"><kbd>space</kbd> 質問を閉じて再生</p>
    </section>
  ) : null;

  return (
    <Shell wide>
      <FixBanner fix={fix} />
      <div className="grid lg:grid-cols-[minmax(0,1fr)_410px] gap-4 items-start">
        <main className="min-w-0 space-y-2">
          <div className="flex flex-wrap gap-x-4 text-sm">
            <b>{src.videoName}</b>
            <span>左 <b style={{ color: '#d08c00' }}>{nL}</b> 本 / 右 <b style={{ color: '#3a6fe0' }}>{nR}</b> 本</span>
            <span>見た範囲 {seen.toFixed(0)}秒（{dur ? Math.round((seen / dur) * 100) : 0}%）</span>
            <span className="text-muted-foreground">付けている人: {src.labeler}</span>
          </div>
          <PoseVideo
            ref={player} src={src.videoUrl} skel={src.skel} marks={data.marks} reviewed={data.reviewed}
            bands={(data.tsuba || []).map((x) => ({ a: x.t_start, b: x.t_end ?? (player.current?.time() ?? x.t_start), color: '#a855f7' }))}
            onSeen={(s) => seenBuf.current.push(s)} onReady={({ duration }) => setDur(duration)}
            showSkeleton={showSkeleton} positions={positions} onPersonClick={positions && !quickOpen ? choosePerson : undefined}
            fitViewport
            overlay={quickOverlay}
          />
          {msg && <p className="text-sm text-orange-600 dark:text-orange-400">{msg}</p>}
          {!storageOk && (
            <p className="text-sm text-red-600">このブラウザに保存できません（シークレットウィンドウ等）。こまめに「書き出す」を押してください。</p>
          )}
          <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-1">
            <Button className={compactButton} variant="outline" onClick={() => p()?.rate(.25)}><kbd>[</kbd> 0.25倍</Button><Button className={compactButton} variant="outline" onClick={() => p()?.rate(.5)}><kbd>]</kbd> 0.5倍</Button><Button className={compactButton} variant="outline" onClick={() => p()?.rate(1)}><kbd>\</kbd> 1倍</Button>
            <Button className={compactButton} variant="outline" onClick={() => p()?.jump(p()!.time() - 5)}><kbd>J</kbd> −5秒</Button>
            <Button className={compactButton} variant="outline" onClick={() => p()?.jump(p()!.time() - 1)}><kbd>j</kbd> −1秒</Button>
            <Button className={compactButton} variant="outline" onClick={() => p()?.step(-1)}><kbd>,</kbd> −1コマ</Button>
            <Button className={compactButton} onClick={() => p()?.toggle()}><kbd>space</kbd> 再生／停止</Button>
            <Button className={compactButton} variant="outline" onClick={() => p()?.step(1)}><kbd>.</kbd> +1コマ</Button>
            <Button className={compactButton} variant="outline" onClick={() => p()?.jump(p()!.time() + 1)}><kbd>l</kbd> +1秒</Button>
            <Button className={compactButton} variant="outline" onClick={() => p()?.jump(p()!.time() + 5)}><kbd>L</kbd> +5秒</Button>
            <Button className={compactButton} variant="outline" onClick={undo}><kbd>u</kbd> 取り消す</Button>
            <Button className={compactButton} variant="outline" onClick={removeNear}><kbd>x</kbd> 近くを消す</Button>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs"><label className="flex items-center gap-2"><input type="checkbox" checked={showSkeleton} onChange={e=>setShowSkeleton(e.target.checked)}/>骨格を表示</label><label className="flex items-center gap-2">選手位置ファイル<input className="max-w-52" type="file" accept=".json" onChange={async e=>{const f=e.target.files?.[0];if(!f)return;try{const d=parsePositionLabels(await f.text());if(d.manifest.sha256!==src.manifest?.sha256){setMsg('別の動画の選手位置ファイルです');return;}setPositions(d);setMsg('選手位置を読み込みました。枠をクリックして打った選手を選べます');}catch(x:any){setMsg(`選手位置を読めませんでした: ${x?.message||x}`)}}}/></label></div>
          <LabelSubmitAction data={output} />
          <details className="border rounded-lg p-3 text-sm">
            <summary className="cursor-pointer font-semibold">付け方・保存・抜けありチェック</summary>
            <div className="mt-3 grid gap-4 xl:grid-cols-2">
              <div><div className="font-bold mb-1">付け方</div><ul className="list-disc pl-5 space-y-1 text-muted-foreground">
              <li>{positions ? <>打った選手（①②）を押すか、枠をクリック。</> : <>打った選手（画面の左／右）を押してください。骨格の色は気にしないでください。</>}</li>
              <li>止めてから <b>, .</b> で打った瞬間のコマに合わせて押すと正確です。</li>
              <li><b>迷ったら付けない。</b>間違った印は、印が無いことより害になります。</li>
              <li>P1・P2 の線が観客や審判に乗っている場面は、印を付けずに通り過ぎてください。</li>
              <li>飛ばした所は「見た範囲」に入りません。最後まで再生かコマ送りで見てください。</li>
              </ul></div>
              <div className="space-y-2"><div className="font-bold">保存</div><p className="text-xs text-muted-foreground">付けるたびにこのブラウザに保存しています。</p>
            <CompletenessChecklist data={output} onJump={(text)=>{const m=text.match(/区間 (\d+):(\d+)/);if(m)p()?.jump(Number(m[1])*60+Number(m[2]));}} />
            <Button variant="outline" className="w-full" onClick={exportFile}><Download className="w-4 h-4 mr-1" />書き出す（.json）</Button>
            <label className="block">
              <span className="text-xs text-muted-foreground">別のPCで付けた続きを読み込む</span>
              <span className="mt-1 flex items-center gap-1 text-xs"><Upload className="w-3 h-3" />
                <input type="file" accept=".json" onChange={(e) => importFile(e.target.files?.[0])} />
              </span>
            </label></div></div>
          </details>
        </main>

        <aside className="space-y-2 text-sm lg:sticky lg:top-3 lg:max-h-[calc(100vh-1.5rem)] lg:overflow-y-auto lg:pr-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <label className="flex items-center gap-2"><input type="checkbox" checked={quickEnabled} onChange={(e) => { setQuickEnabled(e.target.checked); if (!e.target.checked && quickOpen) closeQuickQuestions(); }} />印のあとに質問を出す</label>
            {quickEnabled && <label className="flex items-center gap-1">聞くこと
              <select className="rounded border bg-background px-1 py-0.5" value={questionSet} onChange={(e) => setQuestionSet(e.target.value === 'all' ? 'all' : 'tech')}>
                <option value="tech">技だけ（1問・おすすめ）</option>
                <option value="all">全部（11問・くわしく）</option>
              </select></label>}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button disabled={quickOpen} className="h-12 text-base font-semibold" style={{ background: '#9a6700' }} onClick={() => positions ? choosePerson('p1') : mark('L')}>
              {strikeLabel('p1')}
            </Button>
            <Button disabled={quickOpen} className="h-12 text-base font-semibold" style={{ background: '#315f9f' }} onClick={() => positions ? choosePerson('p2') : mark('R')}>
              {strikeLabel('p2')}
            </Button>
          </div>
          <div className="border rounded-lg p-2 space-y-1.5"><div className="grid grid-cols-2 gap-1.5"><Button className={compactButton} variant="outline" onClick={()=>markSeme('p1')}><kbd>3</kbd>　①が攻めた</Button><Button className={compactButton} variant="outline" onClick={()=>markSeme('p2')}><kbd>4</kbd>　②が攻めた</Button></div>{semeSel&&<><div className="flex flex-wrap gap-1">{([['kensaki','剣先'],['ashi','足で詰める'],['feint','打つと見せる'],['kiai','声'],['other','その他']] as const).map(([v,l])=><Button className={compactButton} key={v} variant={semeSel.type===v?'default':'outline'} onClick={()=>setSeme({type:v})}>{l}</Button>)}</div><div className="flex flex-wrap gap-1">{([['opp_retreat','相手が下がった'],['opp_attack','相手が打った'],['no_reaction','反応なし'],['self_strike','自分が打った'],['unsure','分からない']] as const).map(([v,l])=><Button className={compactButton} key={v} variant={semeSel.result===v?'default':'outline'} onClick={()=>setSeme({result:v})}>{l}</Button>)}</div></>}</div>
          <div className="rounded-lg border-2 border-violet-400 bg-violet-50 p-2 text-sm space-y-1.5">
            {!cands.length && <>
              <Button className="w-full bg-violet-600 hover:bg-violet-700" disabled={candBusy} onClick={() => void findCandidates()}>{candBusy ? 'AIが探しています…' : 'AIで打突の候補を出す（音＋骨格）'}</Button>
              <p className="text-xs text-muted-foreground">AIが「打ったらしい瞬間」を出します。あなたは1つずつ「左／右／打突ではない」を答えるだけ。最後に通して見て、AIが拾えなかった打突だけ足します。</p>
            </>}
            {cands.length > 0 && candIdx >= 0 && (() => {
              const c = cands[candIdx];
              const done = cands.filter((x) => x.answer).length;
              return <>
                <div className="flex items-baseline justify-between"><b>AIの候補 {done + 1} / {cands.length}</b><span className="text-xs tabular-nums">{c.t.toFixed(2)}秒・{c.why}で見つけた</span></div>
                <p className="text-xs">くり返し再生しています。打ったのはどちら？</p>
                {c.suggest && <Button className={`w-full ${compactButton} bg-violet-600 hover:bg-violet-700`} onClick={() => answerCand(c.suggest!.side)}>
                  <kbd>Enter</kbd>　AIの案のとおり: {c.suggest.side === 'L' ? '左' : '右'}が打った{c.suggest.tech ? `・${detailText('tech', c.suggest.tech)}` : ''}
                </Button>}
                <div className="grid grid-cols-2 gap-1.5">
                  <Button className={compactButton} style={{ background: '#9a6700' }} onClick={() => answerCand('L')}><kbd>1</kbd>　左が打った</Button>
                  <Button className={compactButton} style={{ background: '#315f9f' }} onClick={() => answerCand('R')}><kbd>2</kbd>　右が打った</Button>
                  <Button className={compactButton} variant="outline" onClick={() => answerCand('no')}><kbd>0</kbd>　打突ではない</Button>
                  <Button className={compactButton} variant="outline" onClick={() => answerCand('unsure')}><kbd>9</kbd>　分からない（とばす）</Button>
                </div>
                <div className="flex justify-between text-xs"><button className="underline disabled:opacity-40" disabled={!done} onClick={backCand}>← ひとつ戻る（Backspace）</button><button className="underline" onClick={() => { player.current?.stopLoop(); setCands(cands.map((x) => x.answer ? x : { ...x, answer: 'unsure' })); }}>候補をやめる</button></div>
                {!cands.some((x) => x.suggest) && <button className="text-xs text-violet-700 underline disabled:opacity-40" disabled={candBusy} onClick={() => void refreshSuggestions()}>{candBusy ? '付け直しています…' : 'この候補は前に作ったので、AIの案（Enter で決める）がありません。付け直す'}</button>}
              </>;
            })()}
            {cands.length > 0 && candIdx < 0 && <p className="text-xs"><b>AIの候補は全部見ました</b>（打突 {cands.filter((x) => x.answer === 'L' || x.answer === 'R').length}・ちがう {cands.filter((x) => x.answer === 'no').length}・分からない {cands.filter((x) => x.answer === 'unsure').length}）。最後に動画を通して見て、AIが拾えなかった打突だけ足してください。</p>}
          </div>
          {data.marks.length > 0 && <div className="space-y-1.5 rounded-lg border border-violet-300 bg-violet-50 p-2 text-sm text-violet-950">
            <b>打突の中身をAIで入れる</b>
            <Button className={`w-full ${compactButton} bg-violet-600 hover:bg-violet-700`} disabled={!suggester} onClick={fillAllDetails}>
              AIで中身を全部入れる（まだの印 {data.marks.filter((m) => !m.detail_ai).length} 本）</Button>
            <p className="text-xs">技・分類・好機・残心・順序をアプリの骨格分析から入れます（人が選んだ所は変えません）。中心・命中・一本・守りはAIには分からないので、確かめたあとに質問で聞きます。</p>
            {reviewMarks.length > 0 && !detailReview && <Button className={`w-full ${compactButton}`} variant="outline" onClick={() => startDetailReview(reviewMarks[0])}>中身を確かめる（残り {reviewMarks.length} 本）</Button>}
            {detailReview && sel && <div className="space-y-1 rounded border border-violet-300 bg-white p-2 text-xs">
              <div className="flex justify-between"><b>確かめる {sel.t.toFixed(2)}秒・{sel.side === 'L' ? '左' : '右'}の選手</b><span>残り {reviewMarks.length} 本</span></div>
              <p>AIの答え: <b>{sel.ai_detail && Object.keys(sel.ai_detail).length ? detailSummary(sel.ai_detail) : '（AIには分かりませんでした。Enter のあと人が選びます）'}</b></p>
              <p className="text-muted-foreground">くり返し再生しています。合っていれば Enter。ちがう所は下の「打突の中身」で選び直してから Enter。</p>
              <div className="grid grid-cols-2 gap-1.5">
                <Button className={compactButton} onClick={acceptDetail}><kbd>Enter</kbd>　合っている</Button>
                <Button className={compactButton} variant="outline" onClick={() => { setDetailReview(false); player.current?.stopLoop(); }}>やめる</Button>
              </div>
            </div>}
          </div>}
          <div className="border rounded-lg p-2 space-y-1.5 text-sm">
            <Button className={`w-full ${compactButton}`} style={{ background: tsubaOpen ? '#7e22ce' : undefined }} variant={tsubaOpen ? 'default' : 'outline'} onClick={toggleTsuba}>
              <kbd>5</kbd>　{tsubaOpen ? `つばぜり合い 終わり（${tsubaOpen.t_start.toFixed(1)}秒から）` : 'つばぜり合い 始まり'}
            </Button>
            {tsubaSel && tsubaSel.t_end != null && <div className="space-y-1">
              <p className="text-xs">どう終わった？（{tsubaSel.t_start.toFixed(1)}〜{tsubaSel.t_end.toFixed(1)}秒）</p>
              <div className="flex flex-wrap gap-1">{TSUBA_END.map(([v, l]) => <Button key={v} className={compactButton} variant={tsubaSel.end === v ? 'default' : 'outline'} onClick={() => setTsubaEnd(v)}>{l}</Button>)}</div>
            </div>}
            {(data.tsuba || []).length > 0 && <details className="text-xs"><summary className="cursor-pointer">つばぜり合い（{(data.tsuba || []).length}）</summary>
              <ul className="mt-1 space-y-0.5">{(data.tsuba || []).map((x, i) => <li key={i} className="flex items-center gap-2">
                <button className="tabular-nums underline-offset-2 hover:underline" onClick={() => { player.current?.jump(x.t_start); setTsubaSel(x); }}>{x.t_start.toFixed(2)}〜{x.t_end != null ? `${x.t_end.toFixed(2)}秒` : '（終わり未入力）'}</button>
                <span className="text-muted-foreground">{TSUBA_END.find(([v]) => v === x.end)?.[1] || ''}</span>
                <button className="ml-auto text-red-600" onClick={() => removeTsuba(x)}>消す</button>
              </li>)}</ul></details>}
          </div>
          <StrikeDetailPanel compact sel={sel} timeText={(t) => `${t.toFixed(2)}秒`} onSet={setDetail} />
          <div className="border rounded-lg p-2">
            <div className="font-bold mb-1">付けた印（{data.marks.length}）</div>
            <ul className="max-h-52 overflow-auto divide-y">
              {data.marks.map((m, i) => (
                <li key={`${m.t}-${m.side}-${i}`} className={`py-1 px-1 ${sel === m ? 'bg-muted rounded' : ''}`}>
                  <div className="flex items-center justify-between">
                    <button className="tabular-nums underline-offset-2 hover:underline" onClick={() => { p()?.jump(m.t); setSel(m); }}>
                      {m.t.toFixed(2)}秒
                    </button>
                    <span style={{ color: m.side === 'L' ? '#d08c00' : '#3a6fe0' }}>{m.side === 'L' ? '左' : '右'}</span>
                    <button className="text-xs text-red-600" onClick={() => removeMark(m)}>消す</button>
                  </div>
                  {detailSummary(m) && <div className="text-xs text-muted-foreground">{detailSummary(m)}</div>}
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>
    </Shell>
  );
}

export function Shell({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className={`${wide ? 'max-w-[1600px]' : 'max-w-6xl'} mx-auto px-4 py-4 space-y-4`}>
        <Link to="/label" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline">
          <ArrowLeft className="w-4 h-4" />印付けのトップへ
        </Link>
        {children}
      </div>
      <SaveNotice />
    </div>
  );
}
