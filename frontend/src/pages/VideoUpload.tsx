import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Upload, X, Film, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/components/ui/use-toast';
import PoseExtractor from '@/components/kendo/PoseExtractor';
import PoseModelSelector from '@/components/kendo/PoseModelSelector';
import MentalCheckCard from '@/components/kendo/MentalCheckCard';
import FitnessTestCard from '@/components/kendo/FitnessTestCard';
import { loadFitness, type FitnessEntry } from '@/lib/fitnessStore';
import { loadKokoro52, type Kokoro52Answer } from '@/lib/kokoro52';
import { currentUploadPlayer, unselectUploadPlayer } from '@/lib/intakePlayers';
// 心・体・総合は、それぞれ1つのファイルにまとめてある（不具合はそのファイルだけ直せばよい）
import { attachMental, attachKokoro52 } from '@/lib/analysisMental';
import { attachFitness } from '@/lib/analysisFitness';
import { attachSummary } from '@/lib/analysisSummary';
import SkeletonVideoPlayer from '@/components/kendo/SkeletonVideoPlayer';
import { extractPose } from '@/lib/poseBackend';
import { analyzeBothPlayers } from '@/lib/skeletonAnalysis';
import { loadMental12 } from '@/lib/mental12';
import type { Mental12Answer } from '@/lib/mental12';
import { compareToTemplate, pickTemplateForTechnique } from '@/lib/poseTemplate';

const TECH_LABELS = { men: '面', kote: '小手', do: '胴', tsuki: '突き' };
import { createAnalysis, putAnalysisMedia } from '@/lib/store';
import type { Frame } from '@/lib/types';

interface UploadVideo { id: string; title: string; url: string; file: File }
type Point = { x: number; y: number };

export default function VideoUpload() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [advancedOpen, setAdvancedOpen] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 768);
  const [videos, setVideos] = useState<UploadVideo[]>([]); // { id, title, url, file }
  const [skeletonData, setSkeletonData] = useState<Record<string, Frame[]>>({}); // id -> frames
  const [targets, setTargets] = useState<Record<string, Point[]>>({}); // id -> [{x,y}...] タップで選んだ選手
  const [technique, setTechnique] = useState('none');
  const [ageCategory, setAgeCategory] = useState('adult');
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeStatus, setAnalyzeStatus] = useState('');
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

  const unselectPlayer = () => {
    unselectUploadPlayer();
    setUploadPlayer(null);
    setMental(null);
    setKokoro(null);
    setFitness(null);
    setCardsKey((k) => k + 1);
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
    if (videos.length === 0) {
      toast({
        title: 'メンタルチェックを取り込みました',
        description: '動画を追加すると、この回答を使って分析します。',
      });
      return;
    }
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
    setAnalyzing(true);
    try {
      let lastId: string | null = null;
      for (let i = 0; i < videos.length; i++) {
        const video = videos[i];
        setAnalyzeStatus(`(${i + 1}/${videos.length}) ${video.title} を解析中...`);

        // 骨格が未抽出なら自動で抽出
        let frames = skeletonData[video.id];
        if (!frames) {
          const tg = targets[video.id];
          frames = await extractPose({
            file: video.file,
            url: video.url,
            targets: tg && tg.length ? tg : null,
            onStage: (s) => setAnalyzeStatus(`(${i + 1}/${videos.length}) ${s === 'server' ? 'サーバーで解析中' : s === 'model' ? 'モデル読込中' : '骨格抽出中'}...`),
            onProgress: (p) => setAnalyzeStatus(`(${i + 1}/${videos.length}) 骨格抽出中... ${p}%`),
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
      navigate(lastId ? `/analysis/${lastId}` : '/analyses');
    } catch (err) {
      console.error(err);
      toast({ title: '分析に失敗しました', description: err.message, variant: 'destructive' });
    }
    setAnalyzing(false);
    setAnalyzeStatus('');
  };

  return (
    <div className="max-w-5xl mx-auto h-full flex flex-col">
      <div className="mb-3">
        <h1 className="text-xl font-bold text-stone-900">動画アップロード</h1>
        <p className="text-stone-500 text-xs">動画から骨格を抽出し、ブラウザ内でAIが心技体を分析します（動画はこの端末内に保存）</p>
      </div>

      {playerName && (
        <div className="mb-3 flex items-center gap-2 rounded-lg bg-brand-50 border border-brand-100 px-3 py-2 text-sm">
          <span className="flex-1 text-stone-700">
            選手: <b>{playerName}</b> さん — 心・体のサイトの結果を入れてあります。動画を追加して分析してください。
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
            <MentalCheckCard key={`desktop-m${cardsKey}`} onChange={handleMentalChange} onKokoro={setKokoro} />
            <FitnessTestCard key={`desktop-f${cardsKey}`} onChange={setFitness} />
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
            ※ 骨格は最大2人まで検出します（選手二人の動画も可）。<br />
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
                  <p className="text-sm text-stone-500 px-1 leading-relaxed md:text-[11px]">
                    👆 動画をタップして分析したい選手を選択（最大2人）。
                    {picked.length === 0
                      ? '未選択の場合は自動で選手を判定します。'
                      : <span className="text-brand-700 font-medium">{picked.length}人選択中</span>}
                    {picked.length > 0 && (
                      <button onClick={() => clearTargets(video.id)} className="min-h-11 text-brand-600 hover:underline ml-1">選択解除</button>
                    )}
                  </p>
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
            <MentalCheckCard key={`m${cardsKey}`} onChange={handleMentalChange} onKokoro={setKokoro} />
            <FitnessTestCard key={`f${cardsKey}`} onChange={setFitness} />
            <div className="text-sm text-stone-500 leading-relaxed">
              ※ 動画はサーバーに送信されず、この端末（ブラウザ）内だけで処理・保存されます。<br />
              ※ ログインすると分析結果（スコアや選手情報）がアカウントに保存され、ご家族と、管理者・担当のスタッフが見られます。<br />
              ※ ログインしていないときは、この端末内にだけ保存されます（後でログインすると引き継がれます）。<br />
              ※ 骨格は最大2人まで検出します（選手二人の動画も可）。<br />
              ※ 参考資料：文部科学省「<a href="https://www.mext.go.jp/a_menu/sports/stamina/03040901.htm" target="_blank" rel="noreferrer" className="text-brand-600 hover:underline">新体力テスト実施要項</a>」
            </div>
          </div>
        </details>
      </div>
    </div>
  );
}
