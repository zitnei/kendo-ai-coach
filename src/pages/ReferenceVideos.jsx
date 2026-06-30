import React, { useState, useEffect, useMemo } from 'react';
import { base44 } from '@/api/base44Client';
import { Upload, Video, Loader2, Trash2, CheckCircle, ExternalLink, ChevronDown, Youtube, ListVideo } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/components/ui/use-toast';
import PoseExtractor from '@/components/kendo/PoseExtractor';
import VideoThumbnail, { isYouTubePlaylist, getYouTubeId } from '@/components/kendo/VideoThumbnail';
import VideoCard from '@/components/kendo/VideoCard';

// 一括登録用のお手本動画データ（先生ごとのYouTube動画ID）
const SEED_MASTERS = [
  { master: '東良美 範士八段', grade: '範士八段', ids: ['9ECDr9m7BgI'] },
  { master: '中村孝則八段', grade: '八段', ids: ['hVMBmRoVfUY', 'X1khQT_lepo', 'UDO6rQWaGrY', '7D09AqXxTsE', 'QESrNzoNLFk'] },
  { master: '古川和男八段', grade: '八段', ids: ['ZDMp9Ew2qTo', 'BB_SgTAbOhw', 'WgcpyIIXGkE'] },
  { master: '鍋山隆弘八段', grade: '八段', ids: ['gWwCV4ZxDVo', 'Mw2DoAAqs9I', '1tLePV6fnYk'] },
];

export default function ReferenceVideos() {
  const { toast } = useToast();
  const [videos, setVideos] = useState([]);
  const [validIds, setValidIds] = useState(null);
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
  const [file, setFile] = useState(null);
  const [seeding, setSeeding] = useState(false);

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

  useEffect(() => {
    (async () => {
      try {
        if (!localStorage.getItem('ref_videos_seeded')) {
          const created = await seedMissingVideos();
          localStorage.setItem('ref_videos_seeded', '1');
          if (created > 0) toast({ title: `${created}件のお手本動画を登録しました` });
        }
      } catch (err) {
        console.error('お手本動画の自動登録に失敗', err);
      }
      loadVideos();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
      toast({ title: 'お手本動画を登録しました' });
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

  // 未登録のお手本動画だけを作成し、作成件数を返す（動画IDで重複チェック）
  const seedMissingVideos = async () => {
    const existing = await base44.entities.ReferenceVideo.list();
    const existingIds = new Set();
    existing.forEach(v => {
      [getYouTubeId(v.video_url), getYouTubeId(v.source_url)].forEach(id => { if (id) existingIds.add(id); });
    });
    let created = 0;
    for (const group of SEED_MASTERS) {
      let n = 0;
      for (const id of group.ids) {
        n++;
        if (existingIds.has(id)) continue;
        const url = `https://www.youtube.com/watch?v=${id}`;
        await base44.entities.ReferenceVideo.create({
          title: `${group.master} お手本${n}`,
          master_name: group.master,
          grade: group.grade,
          video_url: url,
          source_url: url,
          technique_type: 'men',
          category: 'training',
          status: 'uploaded',
        });
        existingIds.add(id);
        created++;
      }
    }
    return created;
  };

  const handleSeed = async () => {
    setSeeding(true);
    try {
      const created = await seedMissingVideos();
      toast({ title: created > 0 ? `${created}件のお手本動画を登録しました` : 'すべて登録済みです' });
      loadVideos();
    } catch (err) {
      toast({ title: '一括登録に失敗しました', description: err.message, variant: 'destructive' });
    }
    setSeeding(false);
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

  const handleSkeletonReady = async (videoId, skeletonData) => {
    try {
      // Downsample to max 15 frames and drop z coordinate to fit entity field limit
      const step = Math.max(1, Math.ceil(skeletonData.length / 15));
      const compacted = skeletonData
        .filter((_, i) => i % step === 0)
        .slice(0, 15)
        .map(frame => {
          const compact = {};
          for (const [k, v] of Object.entries(frame)) {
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

  // Filter to valid videos only, then group: playlist URLs go into 再生リスト, others by master_name
  const groupedVideos = useMemo(() => {
    const groups = {};
    PREDEFINED_MASTERS.forEach(m => { groups[m] = []; });
    const filtered = validIds ? videos.filter(v => validIds[v.id]) : [];
    filtered.forEach((v) => {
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

  const masterNames = Array.from(new Set([
    ...PREDEFINED_MASTERS,
    ...Object.keys(groupedVideos)
  ])).sort((a, b) => {
    if (a === '再生リスト') return 1;
    if (b === '再生リスト') return -1;
    return 0;
  });
  const [activeMaster, setActiveMaster] = useState('');
  const [showUploadForm, setShowUploadForm] = useState(false);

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
    { key: 'match', label: '試合' },
    { key: 'training', label: 'トレーニング' },
  ];

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-bold text-stone-900 mb-1">お手本動画管理</h1>
          <p className="text-stone-500 text-sm">権利確認済みのお手本動画を登録・管理します</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleSeed}
            disabled={seeding}
            className="gap-1.5">

            {seeding ? <Loader2 className="h-4 w-4 animate-spin" /> : <ListVideo className="h-4 w-4" />}
            一括登録
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowUploadForm(!showUploadForm)}
            className="gap-1.5">

            <Upload className="h-4 w-4" />
            {showUploadForm ? '閉じる' : '新規登録'}
          </Button>
        </div>
      </div>

      {/* Upload Form — collapsible */}
      {showUploadForm &&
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
                <SelectItem value="match">試合</SelectItem>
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
              {file ? file.name : 'MP4ファイルを選択'}
            </span>
            <input
              type="file"
              accept="video/mp4,video/*"
              onChange={(e) => setFile(e.target.files[0])}
              className="hidden" />
            
          </label>
          <Button onClick={handleUpload} disabled={uploading} className="gap-2">
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            登録
          </Button>
        </div>
      </section>
      }

      {/* Master Tabs */}
      {!loading && masterNames.length > 0 &&
      <div className="flex flex-wrap gap-2">
          {masterNames.map((name) =>
        <button
          key={name}
          onClick={() => setActiveMaster(name)}
          className={`px-4 py-2 text-sm font-semibold border shadow-sm transition-all rounded-lg active:translate-y-px ${
          activeMaster === name ?
          'bg-brand-600 border-brand-700 text-white' :
          'bg-white/80 border-[#ddd2bf] text-stone-700 hover:bg-white hover:border-brand-400 hover:text-brand-700 hover:shadow'}`
          }>

              {name}
              <span className={`ml-1.5 text-xs ${activeMaster === name ? 'text-brand-100' : 'text-stone-400'}`}>
                ({groupedVideos[name].length})
              </span>
            </button>
        )}
        </div>
      }

      {/* Sub Tabs — 試合 / トレーニング (only for non-playlist masters) */}
      {!loading && !isPlaylistTab && activeMasterVideos.length > 0 && (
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

      {/* Video List — grouped by active master + category */}
      <section>
        {loading ?
        <div className="flex justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin text-stone-300" />
          </div> :
        categoryFilteredVideos.length === 0 ?
        <div className="text-center py-12 bg-white rounded-2xl border border-stone-100">
            <Video className="h-10 w-10 text-stone-200 mx-auto mb-3" />
            <p className="text-stone-400">お手本動画はまだ登録されていません</p>
          </div> :

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {categoryFilteredVideos.map((video) => (
              <VideoCard
                key={video.id}
                video={video}
                techniqueLabel={TECHNIQUE_LABELS[video.technique_type] || video.technique_type}
                onDelete={handleDelete}
              />
            ))}
          </div>
        }
      </section>
    </div>);

}