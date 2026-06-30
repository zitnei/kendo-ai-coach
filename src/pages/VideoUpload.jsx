import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { Upload, X, Film, Loader2, Play, User } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import PoseExtractor from '@/components/kendo/PoseExtractor';
import PlayerQuickCreate from '@/components/kendo/PlayerQuickCreate';
import SkeletonVideoPlayer from '@/components/kendo/SkeletonVideoPlayer';

export default function VideoUpload() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [files, setFiles] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [referenceVideos, setReferenceVideos] = useState([]);
  const [players, setPlayers] = useState([]);
  const [selectedPlayer, setSelectedPlayer] = useState('');
  const [selectedRef, setSelectedRef] = useState('');
  const [technique, setTechnique] = useState('none');
  const [uploadedVideos, setUploadedVideos] = useState([]);
  const [skeletonData, setSkeletonData] = useState({});
  const [analyzing, setAnalyzing] = useState(false);

  useEffect(() => {
    base44.entities.ReferenceVideo.filter({ category: 'training' }, '-created_date').then(setReferenceVideos).catch(console.error);
    base44.entities.Player.list('-created_date').then(setPlayers).catch(console.error);
  }, []);

  const handleFileSelect = (e) => {
    const selected = Array.from(e.target.files).filter((f) => f.type.startsWith('video/'));
    if (selected.length === 0) {
      toast({ title: 'MP4ファイルを選択してください', variant: 'destructive' });
      return;
    }
    setFiles((prev) => [...prev, ...selected]);
  };

  const removeFile = (idx) => {
    setFiles((prev) => prev.filter((_, i) => i !== idx));
  };

  const removeUploadedVideo = (videoId) => {
    setUploadedVideos((prev) => prev.filter((v) => v.id !== videoId));
    setSkeletonData((prev) => {
      const next = { ...prev };
      delete next[videoId];
      return next;
    });
  };

  const handleUpload = async () => {
    if (files.length === 0) {
      toast({ title: 'ファイルを選択してください', variant: 'destructive' });
      return;
    }
    setUploading(true);
    try {
      const uploaded = [];
      for (const file of files) {
        const { file_url } = await base44.integrations.Core.UploadFile({ file });
        const video = await base44.entities.UserVideo.create({
          title: file.name.replace(/\.[^.]+$/, ''),
          video_url: file_url,
          technique_type: technique === 'none' ? undefined : technique,
          player_id: selectedPlayer || undefined,
          status: 'uploaded'
        });
        uploaded.push(video);
      }
      setUploadedVideos(uploaded);
      setFiles([]);
      toast({ title: `${uploaded.length}件の動画をアップロードしました` });
    } catch (err) {
      toast({ title: 'アップロードに失敗しました', description: err.message, variant: 'destructive' });
    }
    setUploading(false);
  };

  const handleSkeletonExtracted = (videoId, data) => {
    setSkeletonData((prev) => ({ ...prev, [videoId]: data }));
  };

  const startAnalysis = async () => {
    setAnalyzing(true);
    try {
      const selectedPlayerData = players.find((p) => p.id === selectedPlayer);

      for (const video of uploadedVideos) {
        const analysis = await base44.entities.Analysis.create({
          user_video_id: video.id,
          reference_video_id: selectedRef || undefined,
          player_id: selectedPlayer || undefined,
          status: 'pending'
        });

        // Run profile-aware AI analysis with 心技体 + practice menu
        await base44.functions.invoke('analyzeWithProfile', {
          analysis_id: analysis.id,
          video_url: video.video_url,
          player_profile: selectedPlayerData || null,
          reference_video_id: selectedRef || undefined
        });
      }

      toast({ title: '分析を開始しました' });
      navigate('/analyses');
    } catch (err) {
      toast({ title: '分析の開始に失敗しました', description: err.message, variant: 'destructive' });
    }
    setAnalyzing(false);
  };

  return (
    <div className="max-w-5xl mx-auto h-full flex flex-col">
      <div className="mb-3">
        <h1 className="text-xl font-bold text-stone-900">動画アップロード</h1>
        <p className="text-stone-500 text-xs">動画をアップロードしてAI分析を開始</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 flex-1 min-h-0">
        {/* Left: Upload & Settings */}
        <section className="bg-white rounded-xl border border-stone-100 p-4 flex flex-col gap-3">
          {/* Settings row */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-stone-600 mb-1 block">選手</label>
              <Select value={selectedPlayer} onValueChange={setSelectedPlayer}>
                <SelectTrigger className="h-8 text-sm"><SelectValue placeholder="選択しない" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={null}>選択しない</SelectItem>
                  {players.map((p) =>
                    <SelectItem key={p.id} value={p.id}>{p.name}{p.kendo_grade ? ` (${p.kendo_grade})` : ''}</SelectItem>
                  )}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs text-stone-600 mb-1 block">技</label>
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

          <div>
            <label className="text-xs text-stone-600 mb-1 block">お手本動画（任意・未選択でAI自動選定）</label>
            <Select value={selectedRef} onValueChange={setSelectedRef}>
              <SelectTrigger className="h-8 text-sm">
                <SelectValue placeholder="AIが自動で選定" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={null}>選択しない（AI自動選定）</SelectItem>
                {referenceVideos.map((ref) =>
                  <SelectItem key={ref.id} value={ref.id}>
                    {ref.title} ({ref.grade || ref.technique_type})
                  </SelectItem>
                )}
              </SelectContent>
            </Select>
          </div>

          <div>
            <PlayerQuickCreate onCreated={(player) => {
              setPlayers((prev) => [player, ...prev]);
              setSelectedPlayer(player.id);
            }} />
          </div>

          {/* Drop zone - compact */}
          <label className="border-2 border-dashed border-stone-200 rounded-xl flex items-center justify-center gap-3 cursor-pointer hover:border-brand-300 hover:bg-brand-50/30 transition-all py-6 flex-shrink-0">
            <Upload className="h-6 w-6 text-stone-300" />
            <div>
              <span className="text-sm font-medium text-stone-600">クリックしてMP4を選択</span>
              <p className="text-xs text-stone-400">複数可・60秒以内推奨</p>
            </div>
            <input
              type="file"
              accept="video/mp4,video/*"
              multiple
              onChange={handleFileSelect}
              className="hidden" />
          </label>

          {/* File list + upload button */}
          {files.length > 0 && (
            <div className="space-y-1.5">
              {files.map((file, idx) => (
                <div key={idx} className="flex items-center justify-between bg-stone-50 rounded-lg px-3 py-1.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <Film className="h-3.5 w-3.5 text-stone-400 flex-shrink-0" />
                    <span className="text-xs text-stone-700 truncate">{file.name}</span>
                    <span className="text-xs text-stone-400 flex-shrink-0">{(file.size / 1024 / 1024).toFixed(1)}MB</span>
                  </div>
                  <button onClick={() => removeFile(idx)} className="text-stone-400 hover:text-red-500 flex-shrink-0">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              <Button onClick={handleUpload} disabled={uploading} className="w-full gap-2 h-8" size="sm">
                {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                {uploading ? 'アップロード中...' : `${files.length}件をアップロード`}
              </Button>
            </div>
          )}
        </section>

        {/* Right: Uploaded Videos & Analyze */}
        <section className="bg-white rounded-xl border border-stone-100 p-4 flex flex-col gap-3 min-h-0">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-stone-900">アップロード済み動画</h2>
            {uploadedVideos.length > 0 && (
              <span className="text-xs text-stone-400">{uploadedVideos.length}件</span>
            )}
          </div>

          {uploadedVideos.length === 0 ? (
            <div className="flex-1 flex items-center justify-center">
              <div className="text-center text-stone-300">
                <Film className="h-10 w-10 mx-auto mb-2" />
                <p className="text-xs">アップロード済み動画がここに表示されます</p>
              </div>
            </div>
          ) : (
            <div className="flex-1 space-y-3 overflow-y-auto min-h-0">
              {uploadedVideos.map((video) => (
                <div key={video.id} className="bg-stone-50 rounded-lg p-2 space-y-2">
                  {/* 動画を再生して確認・骨格を重ねて表示 */}
                  <SkeletonVideoPlayer
                    videoUrl={video.video_url}
                    label={skeletonData[video.id] ? `${video.title}（骨格表示）` : video.title}
                    skeletonData={skeletonData[video.id]} />
                  <div className="flex items-center justify-between gap-2 px-1">
                    <PoseExtractor
                      videoUrl={video.video_url}
                      onComplete={(data) => handleSkeletonExtracted(video.id, data)}
                      buttonLabel={skeletonData[video.id] ? '骨格を再抽出' : '骨格を抽出'} />
                    <button onClick={() => removeUploadedVideo(video.id)} className="text-stone-400 hover:text-red-500 p-1">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {uploadedVideos.length > 0 && (
            <Button
              onClick={startAnalysis}
              disabled={analyzing}
              className="w-full gap-2 bg-brand-600 hover:bg-brand-700 flex-shrink-0"
              size="lg">
              {analyzing ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {analyzing ? '分析中...' : '分析を開始する'}
            </Button>
          )}
        </section>
      </div>
    </div>
  );
}