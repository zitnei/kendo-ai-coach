import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Upload, X, Film, Loader2, Video, BookOpen, Info, ArrowLeft, Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/components/ui/use-toast';
import PoseExtractor from '@/components/kendo/PoseExtractor';
import PoseModelSelector from '@/components/kendo/PoseModelSelector';
import MentalCheckCard from '@/components/kendo/MentalCheckCard';
import FitnessTestCard from '@/components/kendo/FitnessTestCard';
import { loadFitness, evaluateEntry, type FitnessEntry } from '@/lib/fitnessStore';
import { loadKokoro52, type Kokoro52Answer } from '@/lib/kokoro52';
import {
  currentUploadPlayer, unselectUploadPlayer, startUploadFor, loadUploadPrefill, nameKey,
} from '@/lib/intakePlayers';
// 心・体・総合は、それぞれ1つのファイルにまとめてある（不具合はそのファイルだけ直せばよい）
import { attachMental, attachKokoro52 } from '@/lib/analysisMental';
import { attachFitness } from '@/lib/analysisFitness';
import { attachSummary } from '@/lib/analysisSummary';
import SkeletonVideoPlayer from '@/components/kendo/SkeletonVideoPlayer';
import SkeletonCoverageLine from '@/components/kendo/SkeletonCoverageLine';
import { extractPose } from '@/lib/poseBackend';
import { analyzeBothPlayers } from '@/lib/skeletonAnalysis';
import { analyzeBoth, opponentPositionOnly, putSelfFirst, type PickMode } from '@/lib/playerPick';
import PlayerPickPanel from '@/components/kendo/PlayerPickPanel';
import { loadMental12 } from '@/lib/mental12';
import type { Mental12Answer } from '@/lib/mental12';
import { compareToTemplate, pickTemplateForTechnique } from '@/lib/poseTemplate';
import { compareWithMasters } from '@/lib/masterTemplate';
import { TEACHINGS } from '@/lib/kendoTeachings';
import { SCIENCE_REFS } from '@/lib/kendoScience';

const TECH_LABELS = { men: '面', kote: '小手', do: '胴', tsuki: '突き' };
import { createAnalysis, putAnalysisMedia } from '@/lib/store';
import { useAuth } from '@/lib/AuthContext';
import { useAnalysisJob, updateJob, runAnalysisJob, askConfirm, clearJobResult } from '@/lib/analysisJob';
import type { ReidInfo } from '@/lib/poseBackend';
import type { Frame } from '@/lib/types';
import kendokaRight from '@/assets/kendoka-right.webp';
import kendokaKids from '@/assets/kendoka-kids.webp';
import ShootingTipsSheet from '@/components/kendo/ShootingTipsSheet';

interface UploadVideo { id: string; title: string; url: string; file: File }
type Point = { x: number; y: number };

export default function VideoUpload() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [advancedOpen, setAdvancedOpen] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 768);
  const [usePhoneLayout, setUsePhoneLayout] = useState(() => window.matchMedia('(max-width: 767px)').matches || document.documentElement.classList.contains('is-phone'));
  const [tipsOpen, setTipsOpen] = useState(false);
  const [handlingOpen, setHandlingOpen] = useState(false);
  const mobileFileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const widthQuery = window.matchMedia('(max-width: 767px)');
    const updateLayout = () => setUsePhoneLayout(widthQuery.matches || document.documentElement.classList.contains('is-phone'));
    widthQuery.addEventListener('change', updateLayout);
    window.addEventListener('phone-layout-change', updateLayout);
    return () => {
      widthQuery.removeEventListener('change', updateLayout);
      window.removeEventListener('phone-layout-change', updateLayout);
    };
  }, []);
  const [videos, setVideos] = useState<UploadVideo[]>([]); // { id, title, url, file }
  const [skeletonData, setSkeletonData] = useState<Record<string, Frame[]>>({}); // id -> frames
  const [targets, setTargets] = useState<Record<string, Point[]>>({}); // id -> [{x,y}...] タップで選んだ選手
  // 分析する選手: 自分だけ（基本）／二人とも（相手の同意を押したときだけ）
  const [pickMode, setPickMode] = useState<PickMode>('self');
  const [pickConsent, setPickConsent] = useState(false);
  const [technique, setTechnique] = useState('none');
  const [ageCategory, setAgeCategory] = useState('adult');
  // 分析の状態はページの外（lib/analysisJob.ts）に置く。別のページへ移っても裏で続き、戻ってきても続きが見える
  const job = useAnalysisJob();
  const analyzing = job.running;
  const analyzeStatus = job.status;
  const setAnalyzeStatus = (status: string) => updateJob({ status });
  // メンタル12要素は映像から測れないので、フォームで答えていただいた値を使う。
  // 無ければ「判定不能」として出す（それらしい点数を出さない）。
  const [mental, setMental] = useState<Mental12Answer | null>(() => loadMental12());
  // 体の点数は新体力テストの記録から出す（骨格からは体力を測らない）
  const [fitness, setFitness] = useState<FitnessEntry | null>(() => loadFitness());
  // 心の自己チェック（52問・6領域）。あれば心の点はこちらを使う
  const [kokoro, setKokoro] = useState<Kokoro52Answer | null>(() => loadKokoro52());
  // 選手管理の「アップロード」から来たときの選手名（その人の心・体が入っている）
  const [uploadPlayer, setUploadPlayer] = useState(() => currentUploadPlayer());
  const playerName = uploadPlayer?.name || '';
  // 心・体のカードを入れ直すための番号（選手を外したとき、カードの中身も空にする）
  const [cardsKey, setCardsKey] = useState(0);

  // 手順: 0 選手 → 1 心（52問＋12項目）→ 2 体（新体力テスト）→ 3 動画
  // 選手管理の「アップロード」から来たときは、選手は決まっているので、まだの手順から始める
  const location = useLocation();
  const fromPlayer = !!(location.state as any)?.fromPlayer;
  const [step, setStep] = useState<number>(() => {
    if (!fromPlayer || !currentUploadPlayer()) return 0;
    if (!loadKokoro52()) return 1;
    if (!loadFitness()) return 2;
    return 3;
  });
  // 管理者は、選手・心・体を飛ばして、すぐ動画を入れて骨格分析できる（試しの分析を速く回すため）
  const { isAdmin } = useAuth();
  const adminSkipped = useRef(false);
  useEffect(() => {
    if (isAdmin && !adminSkipped.current && !fromPlayer && step === 0) { adminSkipped.current = true; setStep(3); }
  }, [isAdmin, fromPlayer, step]);
  const pre = loadUploadPrefill();
  const preMatch = pre && playerName && nameKey(pre.name) === nameKey(playerName) ? pre : null;
  const [pName, setPName] = useState(playerName);
  const [pAge, setPAge] = useState(preMatch?.age ? String(preMatch.age) : '');
  const [pSex, setPSex] = useState<'male' | 'female' | ''>(preMatch?.sex ?? '');
  const [registering, setRegistering] = useState(false);

  /** 手順1: 選手を決める。選手管理に無ければ自動で登録する */
  const submitPlayer = async () => {
    const name = pName.trim();
    if (!name) {
      toast({ title: '選手の名前を入れてください', variant: 'destructive' });
      return;
    }
    const ageNum = Number(pAge);
    setRegistering(true);
    try {
      const same = !!playerName && nameKey(name) === nameKey(playerName);
      const r = await startUploadFor(
        name,
        Number.isFinite(ageNum) && ageNum > 0 ? Math.floor(ageNum) : undefined,
        pSex || undefined,
        same,
      );
      setUploadPlayer({ id: r.playerId || (same ? uploadPlayer?.id : undefined), name });
      // 動画の年齢区分も年齢から決めておく（子供 = 小学生以下）
      if (Number.isFinite(ageNum) && ageNum > 0) setAgeCategory(ageNum <= 12 ? 'child' : 'adult');
      setMental(loadMental12());
      setKokoro(loadKokoro52());
      setFitness(loadFitness());
      setCardsKey((k) => k + 1);
      const found = [r.mental && '心', r.fitness && '体'].filter(Boolean).join('・');
      toast({
        title: r.registered ? `${name} さんを選手管理に登録しました` : `${name} さんで進めます`,
        description: found ? `サーバーにあった${found}の結果を入れました。` : undefined,
      });
      setStep(1);
    } catch (e: any) {
      toast({ title: '選手を登録できませんでした', description: e?.message, variant: 'destructive' });
    }
    setRegistering(false);
  };

  const unselectPlayer = () => {
    unselectUploadPlayer();
    setUploadPlayer(null);
    setPName('');
    setMental(null);
    setKokoro(null);
    setFitness(null);
    setCardsKey((k) => k + 1);
    setStep(0);
    toast({ title: '選手の選択を外しました', description: 'その選手の心・体の結果も外しました。' });
  };

  /**
   * メンタルチェックの回答を受け取ったときの動き。
   *
   * 回答が入ったら、動画が追加されていればそのまま骨格分析を始める。
   * 「取り込む → 分析ボタンを押す」の2手間をなくすため。
   * 動画がまだ無いときは、回答だけ覚えて分析は始めない。
   */
  const handleMentalChange = (a: Mental12Answer | null) => {
    setMental(a);
    if (!a) return;
    if (analyzing) return;
    // 動画がまだ無いとき（手順の途中）は、回答を覚えるだけ。お知らせはカードが出す
    if (videos.length === 0) return;
    startAnalysis(a);
  };

  const handleFileSelect = (e) => {
    const selected = Array.from(e.target.files as FileList).filter((f) => f.type.startsWith('video/'));
    if (selected.length === 0) {
      toast({ title: '動画ファイルを選択してください', variant: 'destructive' });
      return;
    }
    const added = selected.map((file) => ({
      // 画面上でファイルを見分けるためだけのキー（保存先のIDとは無関係）
      id: crypto.randomUUID(),
      title: file.name.replace(/\.[^.]+$/, ''),
      url: URL.createObjectURL(file),
      file,
    }));
    setVideos((prev) => [...prev, ...added]);
    e.target.value = '';
  };

  const setVideoTitle = (id, title) => {
    setVideos((prev) => prev.map((v) => (v.id === id ? { ...v, title } : v)));
  };

  const removeVideo = (id) => {
    setVideos((prev) => prev.filter((v) => v.id !== id));
    setSkeletonData((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setTargets((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  // 動画上のタップで選手を選択（最大2人）。既存マーカー付近をタップで解除
  const handlePick = (id, point) => {
    setTargets((prev) => {
      const cur = prev[id] || [];
      const near = cur.findIndex((m) => Math.hypot(m.x - point.x, m.y - point.y) < 0.06);
      let next;
      if (near >= 0) next = cur.filter((_, i) => i !== near);
      else if (cur.length < 2) next = [...cur, point];
      else next = cur;
      return { ...prev, [id]: next };
    });
  };

  const clearTargets = (id) => setTargets((prev) => ({ ...prev, [id]: [] }));

  // 「この2人で合っていますか？」の確かめ（サーバーが選手を選んだときだけ出す）
  // 選手の確認は、どのページにいても出せるよう入れ物で待つ（画面は BackgroundJobBar が出す）
  /** 骨格に AI が選んだ2人の情報があれば確かめてもらい、選び直したら新しい骨格を返す */
  const confirmPlayers = async (video, frames) => {
    const reid = (frames as any)?.reid as ReidInfo | undefined;
    if (!reid || (frames as any).reidConfirmed || !reid.candidates?.length) return frames;
    const [picked, self] = await askConfirm({ url: video.url, title: video.title, reid });
    const out = picked || frames;
    (out as any).reidConfirmed = true;
    (out as any).selfRole = self;     // 自分はどちらか（八段のお手本と比べる人）
    return out;
  };

  const handleSkeletonExtracted = (id, frames) => {
    setSkeletonData((prev) => ({ ...prev, [id]: frames }));
  };

  const startAnalysis = async (mentalOverride?: Mental12Answer | null) => {
    // 回答そのもの（values を持つもの）か null だけを「差し替え」とみなす。
    // ボタンから直接呼ばれるとクリックのイベントが入ってくるので、それは無視して保存済みの回答を使う
    // （以前はイベントを回答と取り違え、分析ボタンを押すとメンタルの回答が使われていなかった）。
    const isAnswer = (x: unknown): x is Mental12Answer => !!x && typeof x === 'object' && 'values' in (x as object);
    const mentalNow = mentalOverride === null ? null : isAnswer(mentalOverride) ? mentalOverride : mental;
    if (videos.length === 0) {
      toast({ title: '動画を追加してください', variant: 'destructive' });
      return;
    }
    if (job.running) return;
    try {
     await runAnalysisJob(async () => {
      let lastId: string | null = null;
      for (let i = 0; i < videos.length; i++) {
        const video = videos[i];
        setAnalyzeStatus(`${videos.length > 1 ? `(${i + 1}/${videos.length}) ` : ''}${video.title} を解析中...`);

        // 骨格が未抽出なら自動で抽出
        let frames = skeletonData[video.id];
        if (!frames) {
          const tg = targets[video.id];
          // 動画が2本以上のときだけ「(1/3)」のように何本目かを出す。骨格はサーバーかブラウザのどちらで取っているかも出す
          const head = videos.length > 1 ? `(${i + 1}/${videos.length}) ` : '';
          let where: 'サーバーで' | 'ブラウザで' | '' = '';
          frames = await extractPose({
            file: video.file,
            url: video.url,
            targets: tg && tg.length ? tg : null,
            onStage: (s) => {
              where = s === 'server' ? 'サーバーで' : 'ブラウザで';
              setAnalyzeStatus(`${head}${s === 'model' ? 'ブラウザでモデル読込中' : `${where}骨格抽出中`}...`);
            },
            onProgress: (p) => setAnalyzeStatus(`${head}${where}骨格抽出中... ${p}%`),
          });
          setSkeletonData((prev) => ({ ...prev, [video.id]: frames }));
          if ((frames as any).truncated) {
            toast({
              title: `${video.title}: 動画の一部のみ解析されました`,
              description: 'サーバーの処理時間制限のため途中で打ち切られました。短い動画や軽量モデルでの再試行をお試しください。',
              variant: 'destructive',
            });
          }
        }

        // AI が選んだ2人を確かめてもらう（違えば選び直して追い直す）
        if ((frames as any)?.reid && !(frames as any).reidConfirmed) {
          setAnalyzeStatus(`${videos.length > 1 ? `(${i + 1}/${videos.length}) ` : ''}選手の確認を待っています…`);
          frames = await confirmPlayers(video, frames);
          setSkeletonData((prev) => ({ ...prev, [video.id]: frames }));
        }

        // 自分だけのとき: 自分（「あなたはどちら？」で選んだ人。答えが無ければ①）を選手①にし、
        // 相手は間合いを測る腰の位置だけにする（相手の骨格・採点は作らず、端末にも残さない）
        if (!analyzeBoth(pickMode, pickConsent)) {
          putSelfFirst(frames, (frames as any).selfRole);
          opponentPositionOnly(frames);
          setSkeletonData((prev) => ({ ...prev, [video.id]: frames }));
        }

        // 選手①(左)・選手②(右)をそれぞれ採点する。保存の主体は選手①、
        // 選手②の結果は score_details.playerB に添える（1件の分析で両者を見られるように）。
        const { a: result, b: resultB, hasB } = analyzeBothPlayers(frames, { ageCategory });
        if (hasB && resultB) {
          result.score_details.playerB = {
            total_score: resultB.total_score,
            gi_score: resultB.gi_score,
            tai_score: resultB.tai_score,
            shin_score: resultB.shin_score,
            categories: resultB.score_details.categories,
            matchAnalysis: resultB.score_details.matchAnalysis,
          };
        }
        // 選手管理から来たときは選手名を残す（心技体の結果ページで、この選手の分析として並べるため）
        if (playerName) result.score_details.playerName = playerName;
        // 心（メンタル）を添える → lib/analysisMental.ts
        attachMental(result.score_details, mentalNow);
        // 心の自己チェック（52問・6領域）があれば、それも添える
        const shinScore = attachKokoro52(result.score_details, kokoro);

        // 自分（確認で選んだ人）の打突を、八段の先生のお手本と1本ずつ比べる（lib/masterTemplate.ts）
        const selfRole = (frames as any).selfRole;
        if (selfRole === 0 || selfRole === 1) result.score_details.selfRole = selfRole;
        try {
          const cmp = await compareWithMasters(frames, selfRole === 1 ? 1 : 0);
          if (cmp) {
            result.score_details.masterComparison = cmp;
            // 古文書の教えは、先生とのずれ（いちばん直したい所）に合うものにする
            const tc = cmp.main && TEACHINGS.find((t) => t.id === cmp.main!.teaching);
            if (tc) result.score_details.teaching = tc;
            // スライド資料（図解）も、同じ直し所に合う1枚にする
            const sc = cmp.main && SCIENCE_REFS.find((r) => r.deckSlug === cmp.main!.science[0] && r.slideNum === cmp.main!.science[1]);
            if (sc) result.score_details.scienceRef = sc;
          }
        } catch (e) { console.error('八段のお手本との比較に失敗:', e); }

        // フェーズ2: お手本の基準テンプレと比較（あれば結果に添える）
        try {
          const tpl = pickTemplateForTechnique(TECH_LABELS[technique]);
          if (tpl) {
            const cmp = compareToTemplate(frames, tpl);
            if (cmp) result.score_details.templateComparison = cmp;
          }
        } catch (e) { console.error('お手本比較に失敗:', e); }

        // 体（新体力テスト）を添える → lib/analysisFitness.ts
        const fitnessResult = attachFitness(result.score_details, fitness);

        // 心・技・体をそろえて総合とコーチコメントを作る → lib/analysisSummary.ts
        const { comment: coachComment, scores } = attachSummary(result.score_details, {
          mental: mentalNow,
          shinScore,
          fitnessEntry: fitness,
          fitnessResult,
          giScore: result.gi_score,
        });

        // 先に分析を作ってサーバー採番のIDを得る。動画・骨格はそのIDで端末内に保存する
        const saved = await createAnalysis({
          ...(uploadPlayer?.id ? { player_id: uploadPlayer.id } : {}),
          status: 'completed',
          title: playerName ? `${playerName}｜${video.title}` : video.title,
          performed_date: new Date().toISOString(),
          technique_type: technique === 'none' ? undefined : technique,
          age_category: result.age_category,
          total_score: scores.total,
          gi_score: scores.gi,
          tai_score: scores.tai,
          shin_score: scores.shin,
          score_details: JSON.stringify(result.score_details),
          practice_menu: JSON.stringify(result.practice_menu),
          ai_comment: coachComment,
        });
        lastId = saved.id;
        await putAnalysisMedia(saved.id, video.file, frames);
      }

      toast({ title: `${videos.length}件の分析が完了しました` });
      // まだこのページを見ていれば結果へ進む。別のページにいれば、画面の下の帯に「結果を見る」を出す
      if (window.location.pathname.startsWith('/upload')) {
        clearJobResult();
        navigate(lastId ? `/analysis/${lastId}` : '/analyses');
      }
      return { lastId, count: videos.length };
     });
    } catch (err) {
      console.error(err);
      toast({ title: '分析に失敗しました', description: err.message, variant: 'destructive' });
    }
  };

  const mobileStep = analyzing ? 3 : videos.length > 0 ? 2 : 1;
  const resetMobileVideos = () => {
    videos.forEach((video) => URL.revokeObjectURL(video.url));
    setVideos([]);
    setSkeletonData({});
    setTargets({});
  };

  const fitnessDone = !!evaluateEntry(fitness)?.complete;
  const STEPS = [
    { label: '選手', done: !!playerName },
    { label: '心', done: !!kokoro && !!mental },
    { label: '体', done: fitnessDone },
    { label: '動画', done: false },
  ];

  // 進み具合。終わった手順と今の手順には戻れる
  const stepper = (
    <ol className="mb-3 grid grid-cols-4 gap-1">
      {STEPS.map((st, i) => {
        const can = i === 0 || !!playerName || isAdmin;
        const now = step === i;
        return (
          <li key={st.label}>
            <button type="button" disabled={!can || analyzing} onClick={() => setStep(i)}
                    className={`w-full min-h-10 rounded-lg border px-1 py-1.5 text-xs flex items-center justify-center gap-1 transition-colors ${
                      now ? 'bg-brand-600 text-white border-brand-600 font-semibold'
                        : st.done ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-white text-stone-500 border-stone-200'} disabled:opacity-50`}>
              {st.done && !now ? <Check className="h-3.5 w-3.5 shrink-0" /> : <span>{i + 1}.</span>}
              <span className="truncate">{st.label}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );

  // 動画の画面に出す、心・体の入り具合。押すとその手順に戻る
  const shinTaiStatus = (
    <div className="grid grid-cols-2 gap-2 text-xs">
      <button type="button" onClick={() => setStep(1)} disabled={analyzing}
              className={`min-h-10 rounded-lg border px-2 py-1.5 text-left ${kokoro || mental ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-amber-50 border-amber-200 text-amber-800'}`}>
        心: {kokoro ? `52問 ${kokoro.pct}点` : '52問 未'}・{mental ? '12項目 済' : '12項目 未'}
      </button>
      <button type="button" onClick={() => setStep(2)} disabled={analyzing}
              className={`min-h-10 rounded-lg border px-2 py-1.5 text-left ${fitnessDone ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-amber-50 border-amber-200 text-amber-800'}`}>
        体: {fitnessDone ? `新体力テスト 総合${evaluateEntry(fitness)?.grade}` : fitness ? '入力途中' : '未入力'}
      </button>
    </div>
  );

  const stepNav = (next: string, nextDone: boolean) => (
    <div className="flex gap-2 mt-3">
      <Button variant="outline" onClick={() => setStep((n) => n - 1)} className="min-h-11 gap-1">
        <ChevronLeft className="h-4 w-4" />戻る
      </Button>
      <Button onClick={() => setStep((n) => n + 1)}
              className={`min-h-11 flex-1 gap-1 whitespace-normal ${nextDone ? 'bg-brand-600 hover:bg-brand-700' : ''}`}
              variant={nextDone ? 'default' : 'outline'}>
        {nextDone ? `次へ（${next}）` : `あとで答えて次へ（${next}）`}<ChevronRight className="h-4 w-4 shrink-0" />
      </Button>
    </div>
  );

  // 選手・心・体の手順。動画の画面より前に出す
  if (step < 3) {
    return (
      <div className="max-w-xl w-full mx-auto">
        <div className="mb-3">
          <h1 className="text-xl font-bold text-stone-900">動画アップロード</h1>
          <p className="text-stone-500 text-sm md:text-xs">選手 → 心 → 体 → 動画 の順に進みます。</p>
        </div>
        {stepper}

        {isAdmin && (
          <Button variant="outline" onClick={() => setStep(3)}
                  className="mb-3 min-h-11 w-full gap-1 whitespace-normal border-violet-300 text-violet-800">
            管理者: 選手・心・体を飛ばして、すぐ骨格分析へ<ChevronRight className="h-4 w-4 shrink-0" />
          </Button>
        )}

        {playerName && step > 0 && (
          <div className="mb-3 flex items-center gap-2 rounded-lg bg-brand-50 border border-brand-100 px-3 py-2 text-sm">
            <span className="flex-1 min-w-0 text-stone-700 truncate">選手: <b>{playerName}</b> さん</span>
            <Button variant="outline" size="sm" onClick={unselectPlayer} className="gap-1 shrink-0">
              <X className="h-4 w-4" /> 選手を変える
            </Button>
          </div>
        )}

        {step === 0 && (
          <section className="bg-white rounded-xl border border-stone-100 p-4">
            <h2 className="text-sm font-semibold text-stone-900 mb-1">1. 選手を決める</h2>
            <p className="text-sm md:text-xs text-stone-500 mb-3">
              選手管理にまだいない人は、自動で登録します。年齢・性別は新体力テストの採点に使います。
            </p>
            <div className="space-y-3">
              <label className="block text-sm md:text-xs text-stone-600">名前（必須）
                <Input value={pName} onChange={(e) => setPName(e.target.value)}
                       onKeyDown={(e) => { if (e.key === 'Enter') submitPlayer(); }}
                       placeholder="例）剣道 太郎" className="h-11 mt-0.5 text-base" autoFocus />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="text-sm md:text-xs text-stone-600">年齢（4月1日時点）
                  <Input type="number" inputMode="numeric" min={6} max={99} value={pAge}
                         onChange={(e) => setPAge(e.target.value)} placeholder="例 13" className="h-11 mt-0.5 text-base" />
                </label>
                <div className="text-sm md:text-xs text-stone-600">性別
                  <div className="flex gap-1 mt-0.5">
                    {(['male', 'female'] as const).map((sx) => (
                      <button key={sx} type="button" onClick={() => setPSex(sx)}
                              className={`flex-1 h-11 rounded-md border text-sm ${pSex === sx ? 'bg-brand-600 text-white border-brand-600' : 'bg-white border-stone-200 text-stone-600'}`}>
                        {sx === 'male' ? '男子' : '女子'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <Button onClick={submitPlayer} disabled={registering || !pName.trim()}
                      className="min-h-12 w-full gap-1 whitespace-normal bg-brand-600 hover:bg-brand-700" size="lg">
                {registering ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                次へ（心の自己チェック）<ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </section>
        )}

        {step === 1 && (
          <section>
            <h2 className="text-sm font-semibold text-stone-900 mb-2">2. 心 — 52問の自己チェックと、メンタル12項目</h2>
            <MentalCheckCard key={`m${cardsKey}`} flow playerName={playerName}
                             onChange={handleMentalChange} onKokoro={setKokoro} />
            {stepNav('体', !!kokoro && !!mental)}
          </section>
        )}

        {step === 2 && (
          <section>
            <h2 className="text-sm font-semibold text-stone-900 mb-2">3. 体 — 新体力テストの記録</h2>
            <FitnessTestCard key={`f${cardsKey}`} playerName={playerName} onChange={setFitness} />
            {stepNav('動画', fitnessDone)}
          </section>
        )}
      </div>
    );
  }

  return (<>
    {usePhoneLayout && <div className="phone-mobile-only mx-auto max-w-md space-y-5 md:hidden">
      <div>{stepper}{shinTaiStatus}</div>
      <div className="flex items-start justify-between px-1">
        {['動画選択', '確認', '結果'].map((label, index) => { const step = index + 1; return <React.Fragment key={label}><div className="flex w-16 flex-col items-center gap-1 text-center"><span className={`grid h-8 w-8 place-items-center rounded-full text-sm font-bold ${mobileStep === step ? 'bg-[#1b2d4f] text-white' : mobileStep > step ? 'bg-[#b8913a] text-white' : 'bg-stone-200 text-stone-500'}`}>{step}</span><span className={`text-[12px] font-semibold ${mobileStep === step ? 'text-[#1b2d4f]' : 'text-stone-500'}`}>{label}</span></div>{step < 3 && <span className={`mt-4 h-px flex-1 ${mobileStep > step ? 'bg-[#b8913a]' : 'bg-stone-300'}`} />}</React.Fragment>; })}
      </div>

      {videos.length === 0 ? <>
        <div className="text-center"><h1 className="font-display text-2xl font-bold text-[#1b2d4f]">フォームを振り返ろう</h1><p className="mt-1 text-sm text-stone-600">稽古の動画を選んでください</p></div>
        <section className="overflow-hidden rounded-2xl border border-[#ded3c1] bg-white shadow-sm">
          <div className="relative h-44 overflow-hidden bg-[radial-gradient(ellipse_at_center,#f1dfb6_0%,#f8f1e3_58%,#fff_100%)]">
            <Film className="absolute left-7 top-1/2 h-14 w-14 -translate-y-1/2 text-[#b8913a]/70" />
            <img src={kendokaRight} alt="" aria-hidden className="adult-only absolute -right-6 bottom-0 h-40 w-auto" />
            <img src={kendokaKids} alt="" aria-hidden className="kids-only absolute right-2 bottom-0 h-36 w-auto" />
          </div>
          <div className="p-5"><h2 className="font-display text-lg font-bold text-[#1b2d4f]">全身が映った動画がおすすめ</h2><p className="mt-1 text-sm leading-relaxed text-stone-600">正面・横からの映像があると、より正確に分析できます。</p>
            <input ref={mobileFileRef} type="file" accept="video/mp4,video/*" multiple onChange={handleFileSelect} className="hidden" />
            <button type="button" onClick={() => mobileFileRef.current?.click()} className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#1b2d4f] px-4 text-sm font-bold text-white"><Video className="h-5 w-5" />動画を選ぶ</button>
            <button type="button" onClick={() => setTipsOpen(true)} className="mt-2 flex min-h-12 w-full items-center justify-center gap-2 rounded-lg border border-[#1b2d4f] bg-white px-4 text-sm font-bold text-[#1b2d4f]"><BookOpen className="h-5 w-5" />撮影のポイント</button>
          </div>
        </section>
        <section className="rounded-xl border border-[#ded3c1] bg-white p-4"><div className="flex gap-3"><Info className="mt-0.5 h-5 w-5 shrink-0 text-[#b8913a]" /><div><h2 className="text-sm font-bold text-[#1b2d4f]">動画を送信する前に</h2><p className="mt-1 text-sm text-stone-600">映っている方の同意を確認してください。</p><button type="button" onClick={() => setHandlingOpen(true)} className="mt-1 min-h-11 text-left text-sm font-semibold text-[#76591f]">動画の取り扱いについて <span aria-hidden>›</span></button></div></div></section>
        <p className="flex items-center justify-center gap-1.5 text-sm text-stone-500"><Info className="h-4 w-4" />AIの分析は練習の参考情報です。</p>
      </> : <>
        <div className="flex items-center justify-between"><button type="button" onClick={resetMobileVideos} disabled={analyzing} className="flex min-h-11 items-center gap-1 text-sm font-semibold text-[#1b2d4f]"><ArrowLeft className="h-4 w-4" />動画選択へ</button><span className="text-sm text-stone-500">{videos.length}件</span></div>
        {analyzing && <div className="rounded-xl border border-[#d9c38d] bg-[#fffaf0] p-4 text-center"><Loader2 className="mx-auto h-7 w-7 animate-spin text-[#1b2d4f]" /><p className="mt-2 text-sm font-bold text-[#1b2d4f]">{analyzeStatus || '分析を準備しています…'}</p></div>}
        {playerName && <div className="rounded-lg border border-[#ded3c1] bg-white p-3 text-sm text-stone-700">選手：<b>{playerName}</b>さん <button type="button" onClick={unselectPlayer} disabled={analyzing} className="ml-2 min-h-11 text-[#76591f] underline">選択を外す</button></div>}
        <section className="space-y-4 rounded-xl border border-[#ded3c1] bg-white p-4 shadow-sm">
          {videos.map((video) => { const picked = targets[video.id] || []; return <div key={video.id} className="space-y-3 border-b border-stone-100 pb-4 last:border-0 last:pb-0"><Input value={video.title} onChange={(e) => setVideoTitle(video.id, e.target.value)} placeholder="名前・タイトル" className="h-11 bg-white" /><SkeletonVideoPlayer videoUrl={video.url} label={video.title} skeletonData={skeletonData[video.id]} selectable markers={picked} onPick={(point) => handlePick(video.id, point)} /><SkeletonCoverageLine frames={skeletonData[video.id]} /><p className="text-sm leading-relaxed text-stone-600">動画をタップして、追う選手を選べます（最大2人）。選ばなければ自動で選びます。</p><PlayerPickPanel mode={pickMode} consent={pickConsent} onMode={setPickMode} onConsent={setPickConsent} disabled={analyzing} /><div className="flex justify-end"><button type="button" onClick={() => removeVideo(video.id)} disabled={analyzing} className="flex min-h-11 items-center gap-1 text-sm text-red-600"><X className="h-4 w-4" />この動画を外す</button></div></div>; })}
        </section>
        <section className="grid grid-cols-2 gap-3 rounded-xl border border-[#ded3c1] bg-white p-4"><div><label className="mb-1 block text-sm font-semibold text-stone-700">年齢区分</label><Select value={ageCategory} onValueChange={setAgeCategory}><SelectTrigger className="h-11"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="adult">大人</SelectItem><SelectItem value="child">子供</SelectItem></SelectContent></Select></div><div><label className="mb-1 block text-sm font-semibold text-stone-700">技</label><Select value={technique} onValueChange={setTechnique}><SelectTrigger className="h-11"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">選択しない</SelectItem><SelectItem value="men">面</SelectItem><SelectItem value="kote">小手</SelectItem><SelectItem value="do">胴</SelectItem><SelectItem value="tsuki">突き</SelectItem></SelectContent></Select></div></section>
        <details className="rounded-xl border border-[#ded3c1] bg-white" open={advancedOpen} onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}><summary className="flex min-h-12 cursor-pointer list-none items-center justify-between px-4 text-sm font-bold text-[#1b2d4f] [&::-webkit-details-marker]:hidden">くわしい設定（任意）<span>⌄</span></summary><div className="space-y-3 border-t border-stone-100 p-4"><PoseModelSelector /><MentalCheckCard key={`mobile-m${cardsKey}`} onChange={handleMentalChange} onKokoro={setKokoro} /><FitnessTestCard key={`mobile-f${cardsKey}`} onChange={setFitness} /></div></details>
        <Button onClick={() => startAnalysis()} disabled={analyzing} className="min-h-12 w-full whitespace-normal rounded-lg bg-[#1b2d4f] text-base font-bold text-white hover:bg-[#13213b]">{analyzing ? <><Loader2 className="mr-2 h-5 w-5 animate-spin" />分析中…</> : '分析をはじめる'}</Button>
      </>}
      <ShootingTipsSheet open={tipsOpen} onClose={() => setTipsOpen(false)} />
      {handlingOpen && <div className="fixed inset-0 z-[80]"><button type="button" className="absolute inset-0 bg-black/40" onClick={() => setHandlingOpen(false)} aria-label="動画の取り扱いを閉じる" /><section role="dialog" aria-modal="true" aria-label="動画の取り扱い" className="absolute inset-x-0 bottom-0 rounded-t-2xl bg-[#fbf8f2] px-5 pt-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"><div className="flex items-center justify-between"><h2 className="font-display text-xl font-bold text-[#1b2d4f]">動画の取り扱い</h2><button type="button" onClick={() => setHandlingOpen(false)} className="grid h-11 w-11 place-items-center" aria-label="閉じる"><X className="h-5 w-5" /></button></div><ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-stone-700"><li>姿勢解析サーバーが利用できる場合、動画は骨格抽出のためだけに一時送信され、処理後に一時ファイルを削除します。</li><li>サーバーを利用できない場合は、この端末のブラウザ内で骨格を抽出します。</li><li>元の動画ファイルと骨格データは、この端末内に保存します。</li><li>分析スコアや選手情報はアカウントに保存され、共有対象のご家族・管理者・担当スタッフが確認できます。</li></ul></section></div>}
    </div>}

    {!usePhoneLayout && <div className="phone-desktop-only max-w-5xl mx-auto h-full hidden flex-col md:flex">
      <div className="mb-3">
        <h1 className="text-xl font-bold text-stone-900">動画アップロード</h1>
        <p className="text-stone-500 text-xs">動画から骨格を抽出し、ブラウザ内でAIが心技体を分析します（動画はこの端末内に保存）</p>
      </div>
      {stepper}

      {playerName && (
        <div className="mb-3 flex items-center gap-2 rounded-lg bg-brand-50 border border-brand-100 px-3 py-2 text-sm">
          <span className="flex-1 text-stone-700">
            選手: <b>{playerName}</b> さん — 動画を追加して分析してください。
          </span>
          <Button variant="outline" size="sm" onClick={unselectPlayer} disabled={analyzing} className="gap-1 shrink-0">
            <X className="h-4 w-4" /> 選択を外す
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 flex-1 min-h-0">
        {/* Mobile first: the choices needed to start an analysis */}
        <section className="bg-white rounded-xl border border-stone-100 p-4 flex flex-col gap-3 lg:col-start-1">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-sm md:text-xs text-stone-600 mb-1 block">年齢区分</label>
              <Select value={ageCategory} onValueChange={setAgeCategory}>
                <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="adult">大人</SelectItem>
                  <SelectItem value="child">子供（小学生以下）</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-sm md:text-xs text-stone-600 mb-1 block">技</label>
              <Select value={technique} onValueChange={setTechnique}>
                <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">選択しない</SelectItem>
                  <SelectItem value="men">面</SelectItem>
                  <SelectItem value="kote">小手</SelectItem>
                  <SelectItem value="do">胴</SelectItem>
                  <SelectItem value="tsuki">突き</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="hidden space-y-3 md:block">
            <PoseModelSelector />
            {shinTaiStatus}
          </div>

          <label className="border-2 border-dashed border-stone-200 rounded-xl flex items-center justify-center gap-3 cursor-pointer hover:border-brand-300 hover:bg-brand-50/30 transition-all py-10 flex-shrink-0">
            <Upload className="h-6 w-6 text-stone-300" />
            <div>
              <span className="text-sm font-medium text-stone-600">クリックして動画を選択</span>
              <p className="text-sm text-stone-500 md:text-xs md:text-stone-400">複数可・骨格サーバー起動時は数分の動画も可（未起動時は30秒程度を推奨）</p>
            </div>
            <input type="file" accept="video/mp4,video/*" multiple onChange={handleFileSelect} className="hidden" />
          </label>

          <div className="hidden text-xs text-stone-400 leading-relaxed md:block">
            ※ 動画はサーバーに送信されず、この端末（ブラウザ）内だけで処理・保存されます。<br />
            ※ ログインすると分析結果（スコアや選手情報）がアカウントに保存され、ご家族と、管理者・担当のスタッフが見られます。<br />
            ※ ログインしていないときは、この端末内にだけ保存されます（後でログインすると引き継がれます）。<br />
            ※ 分析するのは自分だけです。相手も分析するときは「二人とも」を選び、相手の同意をもらってください。<br />
            ※ 参考資料：文部科学省「<a href="https://www.mext.go.jp/a_menu/sports/stamina/03040901.htm" target="_blank" rel="noreferrer" className="text-brand-600 hover:underline">新体力テスト実施要項</a>」
          </div>

          {videos.length > 0 && (
            <Button onClick={() => startAnalysis()} disabled={analyzing} className="mt-auto hidden w-full gap-2 bg-brand-600 hover:bg-brand-700 md:flex" size="lg">
              {analyzing ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {analyzing ? (analyzeStatus || '分析中...') : `${videos.length}件を骨格から分析する`}
            </Button>
          )}

        </section>

        {/* Right: added videos with skeleton */}
        <section className="bg-white rounded-xl border border-stone-100 p-4 flex flex-col gap-3 min-h-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-stone-900">追加した動画</h2>
            {videos.length > 0 && <span className="text-sm text-stone-500 md:text-xs md:text-stone-400">{videos.length}件</span>}
          </div>

          {videos.length === 0 ? (
            <div className="flex-1 flex items-center justify-center">
              <div className="text-center text-stone-300">
                <Film className="h-10 w-10 mx-auto mb-2" />
                <p className="text-sm md:text-xs">選んだ動画がここに表示されます</p>
              </div>
            </div>
          ) : (
            <div className="flex-1 space-y-3 overflow-y-auto min-h-0">
              {videos.map((video) => {
                const picked = targets[video.id] || [];
                return (
                <div key={video.id} className="bg-stone-50 rounded-lg p-2 space-y-2">
                  <Input
                    value={video.title}
                    onChange={(e) => setVideoTitle(video.id, e.target.value)}
                    placeholder="名前・タイトル（例: 山田太郎）"
                    className="h-8 text-sm bg-white" />
                  <SkeletonVideoPlayer
                    videoUrl={video.url}
                    label={skeletonData[video.id] ? `${video.title}（骨格表示）` : video.title}
                    skeletonData={skeletonData[video.id]}
                    selectable
                    markers={picked}
                    onPick={(pt) => handlePick(video.id, pt)} />
                  <SkeletonCoverageLine frames={skeletonData[video.id]} />
                  <p className="text-sm text-stone-500 px-1 leading-relaxed md:text-[11px]">
                    👆 動画をタップして分析したい選手を選択（最大2人）。
                    {picked.length === 0
                      ? '未選択の場合は自動で選手を判定します。'
                      : <span className="text-brand-700 font-medium">{picked.length}人選択中</span>}
                    {picked.length > 0 && (
                      <button onClick={() => clearTargets(video.id)} className="min-h-11 text-brand-600 hover:underline ml-1">選択解除</button>
                    )}
                  </p>
                  <PlayerPickPanel mode={pickMode} consent={pickConsent} onMode={setPickMode} onConsent={setPickConsent} disabled={analyzing} />
                  <div className="flex items-center justify-between gap-2 px-1">
                    <PoseExtractor
                      videoUrl={video.url}
                      file={video.file}
                      targets={picked}
                      onComplete={(data) => handleSkeletonExtracted(video.id, data)}
                      buttonLabel={skeletonData[video.id] ? '骨格を再抽出' : '骨格を抽出'} />
                    <button onClick={() => removeVideo(video.id)} aria-label={`${video.title}を削除`} className="grid h-11 w-11 place-items-center text-stone-400 hover:text-red-500">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
              })}
            </div>
          )}
          {videos.length > 0 && (
            <Button onClick={() => startAnalysis()} disabled={analyzing} className="min-h-11 w-full gap-2 whitespace-normal bg-brand-600 text-center leading-snug hover:bg-brand-700 md:hidden" size="lg">
              {analyzing ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> : null}
              {analyzing ? (analyzeStatus || '分析中...') : `${videos.length}件を骨格から分析する`}
            </Button>
          )}
        </section>

        <details className="group rounded-xl border border-stone-200 bg-white md:hidden" open={advancedOpen} onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}>
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between px-4 py-3 text-sm font-bold text-stone-800 [&::-webkit-details-marker]:hidden">
            くわしい設定（任意）<span className="text-stone-400 transition-transform group-open:rotate-180">⌄</span>
          </summary>
          <div className="space-y-3 border-t border-stone-100 p-4">
            <PoseModelSelector />
            <div className="text-sm text-stone-500 leading-relaxed">
              ※ 動画はサーバーに送信されず、この端末（ブラウザ）内だけで処理・保存されます。<br />
              ※ ログインすると分析結果（スコアや選手情報）がアカウントに保存され、ご家族と、管理者・担当のスタッフが見られます。<br />
              ※ ログインしていないときは、この端末内にだけ保存されます（後でログインすると引き継がれます）。<br />
              ※ 分析するのは自分だけです。相手も分析するときは「二人とも」を選び、相手の同意をもらってください。<br />
              ※ 参考資料：文部科学省「<a href="https://www.mext.go.jp/a_menu/sports/stamina/03040901.htm" target="_blank" rel="noreferrer" className="text-brand-600 hover:underline">新体力テスト実施要項</a>」
            </div>
          </div>
        </details>
      </div>
    </div>}
  </>);
}
