import React, { useState, useEffect, useMemo } from 'react';
import { base44 } from '@/api/base44Client';
import { Upload, Video, Loader2, Presentation, ScrollText, School, Heart } from 'lucide-react';
import SchoolVideos from '@/components/kendo/SchoolVideos';
import { SCHOOL_VIDEO_COUNT } from '@/lib/schoolVideos';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/lib/AuthContext';
import { isYouTubePlaylist, getYouTubeId, isSlideFile } from '@/components/kendo/VideoThumbnail';
import VideoCard from '@/components/kendo/VideoCard';
import { extractPose } from '@/lib/poseBackend';
import { buildTemplate, describeTemplate, saveTemplate, listTemplates } from '@/lib/poseTemplate';
import { KENGO } from '@/lib/kengoData';
import { KengoGrid } from '@/components/kendo/KengoCard';
import SlideDeckViewer from '@/components/kendo/SlideDeckViewer';
import MyMentorVideos from '@/components/kendo/MyMentorVideos';

// 大会・審査のまとまり（先生の名前ではないタブ）。先生のタブとは別の段に並べる
const EVENT_GROUPS = ['八段選抜大会（全剣連公式）', '範士八段の部（東京剣道祭）', '八段審査 合格者の立合', '再生リスト'];

// スライド資料か（固定のスライド、または登録された pptx）。動画のタブには混ぜない
const isSlideItem = (v: any) => !!v._staticSlides || isSlideFile(v.video_url) || isSlideFile(v.source_url);

// 固定のお手本動画/スライド資料（バックエンド登録不要で常に表示）
const STATIC_REF_VIDEOS_BY_MASTER = [
  { master: '東良美 範士八段', grade: '範士八段', ids: ['9ECDr9m7BgI'] },
  { master: '中村孝則八段', grade: '八段', ids: ['hVMBmRoVfUY', 'X1khQT_lepo', 'UDO6rQWaGrY', '7D09AqXxTsE', 'QESrNzoNLFk'] },
  { master: '栗田和一郎八段', grade: '八段', ids: ['DOKPw2zsHpU', 'qAnsnASDWHs'] },
  { master: '古川和男八段', grade: '八段', ids: ['ZDMp9Ew2qTo', 'BB_SgTAbOhw', 'WgcpyIIXGkE'] },
  { master: '鍋山隆弘八段', grade: '八段', ids: ['gWwCV4ZxDVo', 'Mw2DoAAqs9I', '1tLePV6fnYk'] },
].flatMap(g => g.ids.map((id, i) => ({
  id: `static-${id}`,
  _static: true,
  title: `${g.master} お手本${i + 1}`,
  master_name: g.master,
  grade: g.grade,
  video_url: `https://www.youtube.com/watch?v=${id}`,
  source_url: `https://www.youtube.com/watch?v=${id}`,
  technique_type: 'men',
  category: 'training',
  status: 'uploaded',
})));

// 八段の動画集（2026-09-18 追加）。
// 【重要】すべて YouTube oEmbed で実在・公開中を確認済み。タイトルは YouTube の実際のタイトル（投稿者も確認）。
// 広告目的の動画（DVD・用品の宣伝）と、削除済みの動画は入れていない。
const EIGHTDAN_COLLECTION = [
  { master: '八段選抜大会（全剣連公式）', grade: '八段', videos: [
    ['0t9KZ6k8Fyw', '第23回 決勝 栄花直輝 × 井口清（延長メ）'],
    ['9AbrsunXbN8', '第23回 3回戦〜決勝 有効打突集'],
    ['MOR8gEW1564', '第22回 三回戦 藤井良一 × 栄花直輝（ココ）'],
    ['JqOa-eSU7XQ', '第21回 決勝 愛甲和彦 × 栄花直輝（メメ）'],
    ['cNR7rlY74fI', '第20回 3回戦〜決勝 有効打突集'],
    ['a7WZbLCTGjg', '第19回 決勝 栄花英幸 × 鍋山隆弘（メコ）'],
    ['sufu0zJdSPg', '第19回 3回戦〜決勝 有効打突集'],
    ['NZIKOFVLejM', '第1回 決勝'],
  ] },
  { master: '範士八段の部（東京剣道祭）', grade: '範士八段', videos: [
    ['vk8ALsOldiQ', '第65回（2025）恩田浩司 × 井島章／石井猛 × 石田利也'],
    ['SdygAMa8xVQ', '第64回（2024）豊村東盛 × 遠藤正明'],
  ] },
  { master: '八段審査 合格者の立合', grade: '八段', videos: [
    ['blyrA-Uhsdo', '平成29年 八段審査会（東京）一日目 合格者立会い'],
    ['cmaBRtCIBJ8', '平成29年 八段審査会（東京）二日目 合格者立会い'],
    ['30KEpa3r4NY', '高橋直志 八段合格（新潟県剣道連盟）'],
  ] },
  { master: '岡田守正 教士八段', grade: '教士八段', videos: [
    ['SATo5ChKHL8', '正面打ち（基礎）剣道イノベーション研究所'],
  ] },
  { master: '鈴木剛 教士八段', grade: '教士八段', videos: [
    ['mYo_5RmV4mg', '若手八段の秘技公開！鈴木剛教士八段の技術 ダイジェスト'],
  ] },
].flatMap(g => g.videos.map(([id, title]) => ({
  id: `static-${id}`,
  _static: true,
  title,
  master_name: g.master,
  grade: g.grade,
  video_url: `https://www.youtube.com/watch?v=${id}`,
  source_url: `https://www.youtube.com/watch?v=${id}`,
  technique_type: 'men',
  category: 'training',
  status: 'uploaded',
})));

const STATIC_REF_VIDEOS = [...STATIC_REF_VIDEOS_BY_MASTER, ...EIGHTDAN_COLLECTION];

// 固定のスライド資料（元がpptx。全スライドを画像として埋め込み、バックエンド登録不要で常に表示）
const STATIC_SLIDE_DECKS = [
  { slug: 'datotsu-no-koki', title: '昇段審査に合格する「攻め方」', description: '八段審査合否の要点から考察する、剣道における「打突の好機」の科学', count: 10 },
  { slug: 'seme', title: '静と動の設計図：「上下の攻め」の極意', description: '試合と審査ー2つの道を統合する「合気」の戦術論', count: 13 },
  { slug: 'kendo-game', title: '剣道はゲームである：「攻め」を完全解剖する', description: '見えないビーム（念）を捨て、論理とシステムで戦局を支配する戦術プレイブック', count: 13 },
  { slug: 'kamei-hachidan', title: '攻めの設計図：亀井徹先生に学ぶ「構え」の解剖学', description: '', count: 10 },
  { slug: 'kaku-hachidan', title: '昇段審査 虎の巻：「攻め」の正体', description: '範士八段・角先生の教えから紐解く、相手を動かすメカニズム', count: 10 },
  { slug: 'nakahara-hachidan', title: '中原泉八段の剣道：究極の「力まない」一撃', description: '生体力学と心理戦が織りなす、見えない技術の解体新書', count: 10 },
].map(d => ({
  id: `slide-${d.slug}`,
  _staticSlides: true,
  title: d.title,
  description: d.description,
  master_name: '剣道サイエンス',
  category: 'training',
  slides: Array.from({ length: d.count }, (_, i) => `/slides/${d.slug}/${String(i + 1).padStart(2, '0')}.jpg`),
}));

export default function ReferenceVideos() {
  const { toast } = useToast();
  const [videos, setVideos] = useState<any[]>([]);
  const [validIds, setValidIds] = useState<Record<string, boolean> | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [title, setTitle] = useState('');
  const [grade, setGrade] = useState('');
  const [technique, setTechnique] = useState('men');
  const [description, setDescription] = useState('');
  const [masterName, setMasterName] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [category, setCategory] = useState('training');
  const [activeCategory, setActiveCategory] = useState('all');
  const [file, setFile] = useState<File | null>(null);

  const checkVideoValidity = async (v) => {
    const url = v.source_url || v.video_url;
    if (isYouTubePlaylist(url)) return { id: v.id, valid: true };
    const vid = getYouTubeId(url);
    if (!vid) return { id: v.id, valid: true };
    try {
      const res = await fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${vid}&format=json`);
      // 404（削除済み）のみ非表示。埋め込み制限(401)等は表示する
      return { id: v.id, valid: res.status !== 404 };
    } catch {
      return { id: v.id, valid: true };
    }
  };

  const loadVideos = async () => {
    try {
      const data = await base44.entities.ReferenceVideo.list('-created_date');
      setVideos(data);
      setValidIds(null);
      const results = await Promise.all(data.map(checkVideoValidity));
      const map = {};
      results.forEach(r => { map[r.id] = r.valid; });
      setValidIds(map);
    } catch (err) {
      console.error(err);
    }
    setLoading(false);
  };

  useEffect(() => { loadVideos(); }, []);

  const handleUpload = async () => {
    if (!file || !title) {
      toast({ title: 'タイトルとファイルは必須です', variant: 'destructive' });
      return;
    }
    setUploading(true);
    try {
      const { file_url } = await base44.integrations.Core.UploadFile({ file });
      await base44.entities.ReferenceVideo.create({
        title,
        description,
        video_url: file_url,
        technique_type: technique,
        grade,
        master_name: masterName,
        category,
        source_url: sourceUrl,
        status: 'uploaded'
      });
      toast({ title: 'お手本動画/スライド資料を登録しました' });
      setTitle('');
      setGrade('');
      setDescription('');
      setMasterName('');
      setSourceUrl('');
      setCategory('training');
      setFile(null);
      loadVideos();
    } catch (err) {
      toast({ title: '登録に失敗しました', description: err.message, variant: 'destructive' });
    }
    setUploading(false);
  };

  const handleDelete = async (id) => {
    try {
      await base44.entities.ReferenceVideo.delete(id);
      toast({ title: '削除しました' });
      loadVideos();
    } catch (err) {
      toast({ title: '削除に失敗しました', variant: 'destructive' });
    }
  };

  const [templateBusy, setTemplateBusy] = useState<string | null>(null);
  const [templateLines, setTemplateLines] = useState<Record<string, string[]>>({});

  useEffect(() => {
    // 保存済みの基準テンプレを読み込んで表示
    const all = listTemplates();
    const map = {};
    for (const id in all) map[id] = describeTemplate(all[id]);
    setTemplateLines(map);
  }, []);

  const handleMakeTemplate = async (video) => {
    const url = video.source_url || video.video_url;
    if (!url) { toast({ title: '動画がありません', variant: 'destructive' }); return; }
    setTemplateBusy(video.id);
    try {
      let file: File | null = null;
      try {
        const r = await fetch(url);
        const b = await r.blob();
        file = new File([b], 'reference.mp4', { type: b.type || 'video/mp4' });
      } catch { /* fetch不可ならURLでブラウザ処理にフォールバック */ }
      const frames = await extractPose({ file, url, fps: 10, maxSeconds: 20 });
      const tpl = buildTemplate(frames, {
        technique: TECHNIQUE_LABELS[video.technique_type] || video.technique_type || '',
        master: video.grade || '',
      });
      if (!tpl) {
        toast({ title: 'テンプレ生成に失敗', description: '骨格が十分に取れませんでした（選手がはっきり写る動画が必要）', variant: 'destructive' });
        return;
      }
      saveTemplate(video.id, tpl);
      setTemplateLines((m) => ({ ...m, [video.id]: describeTemplate(tpl) }));
      toast({ title: '基準テンプレを作成しました', description: `${tpl.technique || ''}の打突フォームを基準化しました` });
    } catch (err) {
      console.error(err);
      toast({ title: '解析に失敗しました', description: '動画を読み込めませんでした', variant: 'destructive' });
    } finally {
      setTemplateBusy(null);
    }
  };

  const handleSkeletonReady = async (videoId, skeletonData) => {
    try {
      // Downsample to max 15 frames and drop z coordinate to fit entity field limit
      const step = Math.max(1, Math.ceil(skeletonData.length / 15));
      const compacted = skeletonData
        .filter((_, i) => i % step === 0)
        .slice(0, 15)
        .map(frame => {
          const compact = {};
          for (const [k, v] of Object.entries(frame) as [string, any][]) {
            compact[k] = {
              x: Math.round(v.x * 1000) / 1000,
              y: Math.round(v.y * 1000) / 1000,
              visibility: v.visibility,
            };
          }
          return compact;
        });
      await base44.entities.ReferenceVideo.update(videoId, {
        skeleton_data: JSON.stringify(compacted),
        status: 'ready'
      });
      toast({ title: '骨格データを保存しました' });
      loadVideos();
    } catch (err) {
      toast({ title: '保存に失敗しました', variant: 'destructive' });
    }
  };

  const TECHNIQUE_LABELS = { men: '面', kote: '小手', do: '胴', tsuki: '突き' };

  const PREDEFINED_MASTERS = [
    '東良美 範士八段',
    '中村孝則八段',
    '栗田和一郎八段',
    '古川和男八段',
    '鍋山隆弘八段',
  ];

  // 固定動画を常に表示しつつ、バックエンド動画を追加（再生リストは playlist へ）
  const groupedVideos = useMemo(() => {
    const groups = {};
    PREDEFINED_MASTERS.forEach(m => { groups[m] = []; });
    const staticIds = new Set();
    STATIC_REF_VIDEOS.forEach((v) => {
      const key = v.master_name || 'その他';
      if (!groups[key]) groups[key] = [];
      groups[key].push(v);
      const yid = getYouTubeId(v.video_url);
      if (yid) staticIds.add(yid);
    });
    const filtered = validIds ? videos.filter(v => validIds[v.id]) : [];
    filtered.forEach((v) => {
      if (isSlideItem(v)) return; // スライド資料は「スライド資料」の方に出す
      const yid = getYouTubeId(v.video_url) || getYouTubeId(v.source_url);
      if (yid && staticIds.has(yid)) return; // 固定動画と重複する分はスキップ
      let key;
      if (isYouTubePlaylist(v.source_url) || isYouTubePlaylist(v.video_url)) {
        key = '再生リスト';
      } else {
        key = v.master_name || 'その他';
      }
      if (!groups[key]) groups[key] = [];
      groups[key].push(v);
    });
    return groups;
  }, [videos, validIds]);

  // スライド資料（固定のスライド＋登録された pptx）
  const slideItems = useMemo(() => {
    const uploaded = validIds ? videos.filter(v => validIds[v.id] && isSlideItem(v)) : [];
    return [...STATIC_SLIDE_DECKS, ...uploaded];
  }, [videos, validIds]);

  const masterNames = Array.from(new Set([
    ...PREDEFINED_MASTERS,
    ...Object.keys(groupedVideos)
  ])).filter(n => (groupedVideos[n] || []).length > 0 || PREDEFINED_MASTERS.includes(n));
  // 先生のタブと、大会・審査のタブを分けて並べる
  const teacherTabs = masterNames.filter(n => !EVENT_GROUPS.includes(n));
  const eventTabs = EVENT_GROUPS.filter(n => (groupedVideos[n] || []).length > 0);
  const videoCount = masterNames.reduce((s, n) => s + (groupedVideos[n] || []).length, 0);

  // いちばん上の切り替え: 動画 / 強豪校・監督 / スライド資料 / 剣豪・古文書 /（親・子どもだけ）わたしの師匠動画
  const [section, setSection] = useState<'video' | 'school' | 'slides' | 'kengo' | 'mine'>('video');
  const { user: viewer } = useAuth();
  const familyMember = viewer?.role === 'parent' || viewer?.role === 'child';
  const SECTIONS: { key: 'video' | 'school' | 'slides' | 'kengo' | 'mine'; label: string; short: string; count: number | null; Icon: any }[] = [
    ...(familyMember ? [{ key: 'mine' as const, label: 'わたしの師匠動画', short: '師匠', count: null, Icon: Heart }] : []),
    { key: 'video' as const, label: 'お手本動画', short: '動画', count: videoCount, Icon: Video },
    { key: 'school' as const, label: '強豪校・監督', short: '強豪校', count: SCHOOL_VIDEO_COUNT, Icon: School },
    { key: 'slides' as const, label: 'スライド資料', short: 'スライド', count: slideItems.length, Icon: Presentation },
    { key: 'kengo' as const, label: '剣豪・古文書', short: '古文書', count: KENGO.length, Icon: ScrollText },
  ];

  const [activeMaster, setActiveMaster] = useState('');
  const [showUploadForm, setShowUploadForm] = useState(false);
  // お手本教材の登録・削除・基準テンプレ作りは、管理者だけ（サーバーも同じ決まり）
  const { isAdmin } = useAuth();
  const canEdit = isAdmin;
  const [viewerDeck, setViewerDeck] = useState<any>(null);

  useEffect(() => {
    if (masterNames.length > 0 && !activeMaster) {
      setActiveMaster(masterNames[0]);
    }
  }, [masterNames]);

  useEffect(() => {
    setActiveCategory('all');
  }, [activeMaster]);

  const activeMasterVideos = groupedVideos[activeMaster] || [];
  const isPlaylistTab = activeMaster === '再生リスト';

  const categoryFilteredVideos = isPlaylistTab || activeCategory === 'all'
    ? activeMasterVideos
    : activeMasterVideos.filter(v => (v.category || 'training') === activeCategory);

  const CATEGORY_TABS = [
    { key: 'all', label: 'すべて' },
    { key: 'training', label: 'トレーニング' },
  ];
  // 種類が1つしか無いときは「すべて／トレーニング」を出さない（同じ中身が2つ並んで分かりにくいため）
  const hasSeveralCategories = new Set(activeMasterVideos.map(v => v.category || 'training')).size > 1;

  const tabButton = (name: string) => (
    <button
      key={name}
      onClick={() => setActiveMaster(name)}
      className={`px-4 py-2 text-sm font-semibold border shadow-sm transition-all rounded-lg active:translate-y-px ${
      activeMaster === name ?
      'bg-brand-600 border-brand-700 text-white' :
      'bg-white/80 border-[#ddd2bf] text-stone-700 hover:bg-white hover:border-brand-400 hover:text-brand-700 hover:shadow'}`}>
      {name}
      <span className={`ml-1.5 text-xs ${activeMaster === name ? 'text-brand-100' : 'text-stone-400'}`}>
        ({(groupedVideos[name] || []).length})
      </span>
    </button>
  );

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-bold text-stone-900 mb-1">お手本動画/スライド資料管理</h1>
          <p className="text-stone-500 text-sm">権利確認済みのお手本動画/スライド資料を登録・管理します</p>
        </div>
        {canEdit && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowUploadForm(!showUploadForm)}
            className="gap-1.5">

            <Upload className="h-4 w-4" />
            {showUploadForm ? '閉じる' : '新規登録'}
          </Button>
        )}
      </div>

      {/* Upload Form — collapsible */}
      {canEdit && showUploadForm &&
      <section className="bg-white rounded-2xl border border-stone-100 p-6">
        <h2 className="font-semibold text-stone-900 mb-4">新規登録</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
          <div>
            <label className="text-sm text-stone-600 mb-1 block">タイトル *</label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例: 8段範士 面打ち正面" />
            
          </div>
          <div>
            <label className="text-sm text-stone-600 mb-1 block">段位</label>
            <Input
              value={grade}
              onChange={(e) => setGrade(e.target.value)}
              placeholder="例: 8段範士" />
            
          </div>
          <div>
            <label className="text-sm text-stone-600 mb-1 block">技の種類</label>
            <Select value={technique} onValueChange={setTechnique}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="men">面打ち</SelectItem>
                <SelectItem value="kote">小手打ち</SelectItem>
                <SelectItem value="do">胴打ち</SelectItem>
                <SelectItem value="tsuki">突き</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className="text-sm text-stone-600 mb-1 block">説明</label>
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="任意の補足説明" />
            
          </div>
          <div>
            <label className="text-sm text-stone-600 mb-1 block">先生のお名前</label>
            <Input
              value={masterName}
              onChange={(e) => setMasterName(e.target.value)}
              placeholder="例: 栗田和一郎" />
            
          </div>
          <div>
            <label className="text-sm text-stone-600 mb-1 block">カテゴリー</label>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="training">トレーニング</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className="text-sm text-stone-600 mb-1 block">参照元URL（YouTube再生リスト等）</label>
            <Input
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              placeholder="https://www.youtube.com/playlist?list=..." />
            
          </div>
        </div>

        <div className="flex items-center gap-4">
          <label className="flex-1 border-2 border-dashed border-stone-200 rounded-lg px-4 py-3 cursor-pointer hover:border-brand-300 transition-all flex items-center gap-2">
            <Video className="h-4 w-4 text-stone-400" />
            <span className="text-sm text-stone-500">
              {file ? file.name : 'MP4 / PPTX ファイルを選択'}
            </span>
            <input
              type="file"
              accept="video/mp4,video/*,.pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="hidden" />
            
          </label>
          <Button onClick={handleUpload} disabled={uploading} className="gap-2">
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            登録
          </Button>
        </div>
      </section>
      }

      {/* いちばん上の切り替え: 動画 / 強豪校・監督 / スライド資料 / 剣豪・古文書。
          フォルダの見出し（タブ）にして、選んだタブと下の中身がひと続きに見えるようにする */}
      <div>
      <div role="tablist" className="relative z-10 flex items-end gap-1 sm:gap-1.5 pl-2 -mb-px">
        {SECTIONS.map(({ key, label, short, count, Icon }) => (
          <button
            key={key}
            role="tab"
            onClick={() => setSection(key)}
            aria-selected={section === key}
            className={`flex-1 sm:flex-none flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-2 rounded-t-xl border border-b-0 px-2 sm:px-5 text-sm font-bold transition-colors ${
              section === key
                ? 'bg-white border-[#ddd2bf] text-stone-900 py-3 sm:py-3.5'
                : 'bg-[#f1ebe0] border-[#e6dccb] text-stone-500 py-2 sm:py-2.5 hover:text-brand-700 hover:bg-[#f6f1e8]'}`}>
            <Icon className="h-5 w-5" />
            {/* スマホでは短い名前にして、途中で折り返さないようにする */}
            <span className="whitespace-nowrap sm:hidden">{short}</span>
            <span className="whitespace-nowrap hidden sm:inline">{label}</span>
            <span className={`text-xs font-semibold ${section === key ? 'text-brand-600' : 'text-stone-400'}`}>{count}</span>
          </button>
        ))}
      </div>

      <div role="tabpanel" className="rounded-2xl rounded-tl-none sm:rounded-tl-2xl border border-[#ddd2bf] bg-white p-3 sm:p-5 space-y-5">
      {section === 'video' && (
        <>
          {/* 先生 と 大会・審査 を分けて並べる */}
          <div className="space-y-3">
            <div>
              <p className="text-xs font-semibold text-stone-500 mb-1.5">先生</p>
              <div className="flex flex-wrap gap-2">{teacherTabs.map(tabButton)}</div>
            </div>
            {eventTabs.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-stone-500 mb-1.5">大会・審査</p>
                <div className="flex flex-wrap gap-2">{eventTabs.map(tabButton)}</div>
              </div>
            )}
          </div>

          {/* すべて / トレーニング（種類が2つ以上あるときだけ） */}
          {!isPlaylistTab && hasSeveralCategories && (
            <div className="flex gap-2">
              {CATEGORY_TABS.map((tab) => {
                const count = tab.key === 'all'
                  ? activeMasterVideos.length
                  : activeMasterVideos.filter(v => (v.category || 'training') === tab.key).length;
                return (
                  <button
                    key={tab.key}
                    onClick={() => setActiveCategory(tab.key)}
                    className={`px-3 py-1.5 text-xs font-semibold border shadow-sm transition-all rounded-md active:translate-y-px ${
                      activeCategory === tab.key
                        ? 'bg-brand-600 border-brand-700 text-white'
                        : 'bg-white/80 border-[#ddd2bf] text-stone-700 hover:bg-white hover:border-brand-400 hover:text-brand-700 hover:shadow'
                    }`}
                  >
                    {tab.label}
                    <span className={`ml-1 text-xs ${activeCategory === tab.key ? 'text-brand-100' : 'text-stone-400'}`}>
                      ({count})
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <section>
            <h2 className="text-base font-bold text-stone-800 mb-2">{activeMaster}</h2>
            {categoryFilteredVideos.length > 0 ?
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {categoryFilteredVideos.map((video) => (
                  <VideoCard
                    key={video.id}
                    video={video}
                    techniqueLabel={TECHNIQUE_LABELS[video.technique_type] || video.technique_type}
                    onDelete={video._static || !canEdit ? undefined : handleDelete}
                    onMakeTemplate={video._static || !canEdit ? undefined : handleMakeTemplate}
                    templateBusy={templateBusy === video.id}
                    templateLines={templateLines[video.id]}
                    onOpenSlides={setViewerDeck}
                  />
                ))}
              </div> :
            loading ?
            <div className="flex justify-center py-12">
                <Loader2 className="h-6 w-6 animate-spin text-stone-300" />
              </div> :
            <div className="text-center py-12 bg-white rounded-2xl border border-stone-100">
                <Video className="h-10 w-10 text-stone-200 mx-auto mb-3" />
                <p className="text-stone-400">この先生の動画はまだ登録されていません</p>
              </div>
            }
          </section>
        </>
      )}

      {section === 'school' && <SchoolVideos />}

      {section === 'mine' && familyMember && <MyMentorVideos />}

      {section === 'slides' && (
        <section>
          <p className="text-sm text-stone-500 mb-3">
            剣道の攻め・打突の好機・構えなどを、図と文章でまとめた資料です。カードを押すと、1枚ずつめくって読めます。
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {slideItems.map((video) => (
              <VideoCard
                key={video.id}
                video={video}
                techniqueLabel={TECHNIQUE_LABELS[video.technique_type] || video.technique_type}
                onDelete={video._staticSlides || !canEdit ? undefined : handleDelete}
                onMakeTemplate={undefined}
                templateBusy={false}
                templateLines={undefined}
                onOpenSlides={setViewerDeck}
              />
            ))}
          </div>
        </section>
      )}

      {section === 'kengo' && (
        <section>
          <KengoGrid items={KENGO} />
        </section>
      )}
      </div>
      </div>

      <SlideDeckViewer deck={viewerDeck} onClose={() => setViewerDeck(null)} />
    </div>);

}