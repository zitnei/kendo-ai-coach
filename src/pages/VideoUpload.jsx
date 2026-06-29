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
    const selected = Array.from(e.target.files).filter(f => f.type.startsWith('video/'));
    if (selected.length === 0) {
      toast({ title: 'MP4ファイルを選択してください', variant: 'destructive' });
      return;
    }
    setFiles(prev => [...prev, ...selected]);
  };

  const removeFile = (idx) => {
    setFiles(prev => prev.filter((_, i) => i !== idx));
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
          status: 'uploaded',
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
    setSkeletonData(prev => ({ ...prev, [videoId]: data }));
  };

  const startAnalysis = async () => {
    setAnalyzing(true);
    try {
      const selectedPlayerData = players.find(p => p.id === selectedPlayer);

      for (const video of uploadedVideos) {
        // Save skeleton data on video if available (compacted to fit entity field limit)
        if (skeletonData[video.id]) {
          try {
            const fullData = skeletonData[video.id];
            // Downsample to max 15 frames and drop z coordinate to keep size under ~8KB
            const step = Math.max(1, Math.ceil(fullData.length / 15));
            const compacted = fullData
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
            await base44.entities.UserVideo.update(video.id, {
              skeleton_data: JSON.stringify(compacted),
              status: 'ready',
            });
          } catch (skeletonErr) {
            console.warn('Skeleton data save skipped:', skeletonErr.message);
          }
        }

        const analysis = await base44.entities.Analysis.create({
        user_video_id: video.id,
        reference_video_id: selectedRef || undefined,
        player_id: selectedPlayer || undefined,
        status: 'pending',
        });

        // Run profile-aware AI analysis with 心技体 + practice menu
        await base44.functions.invoke('analyzeWithProfile', {
          analysis_id: analysis.id,
          video_url: video.video_url,
          player_profile: selectedPlayerData || null,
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
    <div className="max-w-3xl mx-auto space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 mb-1">動画アップロード</h1>
        <p className="text-gray-500 text-sm">練習動画をアップロードし、お手本と比較分析します</p>
      </div>

      {/* Step 1: File Selection */}
      <section className="bg-white rounded-2xl border border-gray-100 p-6">
        <h2 className="font-semibold text-gray-900 mb-4 flex items-center gap-2">
          <span className="w-6 h-6 rounded-full bg-blue-100 text-blue-700 text-xs font-bold flex items-center justify-center">1</span>
          動画ファイルを選択
        </h2>

        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="text-sm text-gray-600 mb-1 block">選手</label>
              <Select value={selectedPlayer} onValueChange={setSelectedPlayer}>
                <SelectTrigger><SelectValue placeholder="選択しない" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={null}>選択しない</SelectItem>
                  {players.map(p => (
                    <SelectItem key={p.id} value={p.id}>{p.name}{p.kendo_grade ? ` (${p.kendo_grade})` : ''}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div className="mt-2">
                <PlayerQuickCreate onCreated={(player) => {
                  setPlayers(prev => [player, ...prev]);
                  setSelectedPlayer(player.id);
                }} />
              </div>
            </div>
            <div>
              <label className="text-sm text-gray-600 mb-1 block">技の種類</label>
              <Select value={technique} onValueChange={setTechnique}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">選択しない</SelectItem>
                  <SelectItem value="men">面打ち</SelectItem>
                  <SelectItem value="kote">小手打ち</SelectItem>
                  <SelectItem value="do">胴打ち</SelectItem>
                  <SelectItem value="tsuki">突き</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="sm:col-span-2">
              <label className="text-sm text-gray-600 mb-1 block">お手本動画（任意）</label>
              <Select value={selectedRef} onValueChange={setSelectedRef}>
                <SelectTrigger>
                  <SelectValue placeholder="選択しない場合は未選択" />
                </SelectTrigger>
                <SelectContent>
                  {referenceVideos.map(ref => (
                    <SelectItem key={ref.id} value={ref.id}>
                      {ref.title} ({ref.grade || ref.technique_type})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Drop zone */}
          <label className="border-2 border-dashed border-gray-200 rounded-xl p-8 flex flex-col items-center gap-3 cursor-pointer hover:border-blue-300 hover:bg-blue-50/30 transition-all">
            <Upload className="h-8 w-8 text-gray-300" />
            <div className="text-center">
              <span className="text-sm font-medium text-gray-600">クリックしてMP4ファイルを選択</span>
              <p className="text-xs text-gray-400 mt-1">複数ファイル選択可・60秒以内推奨</p>
            </div>
            <input
              type="file"
              accept="video/mp4,video/*"
              multiple
              onChange={handleFileSelect}
              className="hidden"
            />
          </label>

          {/* File list */}
          {files.length > 0 && (
            <div className="space-y-2">
              {files.map((file, idx) => (
                <div key={idx} className="flex items-center justify-between bg-gray-50 rounded-lg px-3 py-2">
                  <div className="flex items-center gap-2">
                    <Film className="h-4 w-4 text-gray-400" />
                    <span className="text-sm text-gray-700">{file.name}</span>
                    <span className="text-xs text-gray-400">{(file.size / 1024 / 1024).toFixed(1)}MB</span>
                  </div>
                  <button onClick={() => removeFile(idx)} className="text-gray-400 hover:text-red-500">
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ))}
              <Button onClick={handleUpload} disabled={uploading} className="w-full gap-2">
                {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                {uploading ? 'アップロード中...' : `${files.length}件をアップロード`}
              </Button>
            </div>
          )}
        </div>
      </section>

      {/* Step 2: Skeleton Extraction (optional) */}
      {uploadedVideos.length > 0 && (
        <section className="bg-white rounded-2xl border border-gray-100 p-6">
          <h2 className="font-semibold text-gray-900 mb-1 flex items-center gap-2">
            <span className="w-6 h-6 rounded-full bg-blue-100 text-blue-700 text-xs font-bold flex items-center justify-center">2</span>
            骨格抽出（任意）
          </h2>
          <p className="text-xs text-gray-400 mb-4">骨格データは比較表示に使用します。省略してもAI分析は可能です。</p>
          <div className="space-y-3">
            {uploadedVideos.map(video => (
              <div key={video.id} className="flex items-center justify-between bg-gray-50 rounded-lg px-4 py-3">
                <div className="flex items-center gap-3">
                  <Play className="h-4 w-4 text-gray-400" />
                  <span className="text-sm font-medium text-gray-700">{video.title}</span>
                </div>
                <PoseExtractor
                  videoUrl={video.video_url}
                  onComplete={(data) => handleSkeletonExtracted(video.id, data)}
                  buttonLabel="骨格抽出"
                />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Step 3: Start Analysis */}
      {uploadedVideos.length > 0 && (
        <section className="bg-white rounded-2xl border border-gray-100 p-6">
          <h2 className="font-semibold text-gray-900 mb-4 flex items-center gap-2">
            <span className="w-6 h-6 rounded-full bg-blue-100 text-blue-700 text-xs font-bold flex items-center justify-center">3</span>
            分析開始
          </h2>
          <p className="text-sm text-gray-500 mb-4">
            アップロード済み: {uploadedVideos.length}件{Object.keys(skeletonData).length > 0 && `（骨格抽出済み: ${Object.keys(skeletonData).length}件）`}
          </p>
          <Button
            onClick={startAnalysis}
            disabled={analyzing}
            className="w-full gap-2 bg-blue-600 hover:bg-blue-700"
            size="lg"
          >
            {analyzing ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {analyzing ? '分析中...' : '分析を開始する'}
          </Button>
        </section>
      )}
    </div>
  );
}