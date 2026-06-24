import React, { useState, useEffect } from 'react';
import { base44 } from '@/api/base44Client';
import { Upload, Video, Loader2, Trash2, CheckCircle, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/components/ui/use-toast';
import PoseExtractor from '@/components/kendo/PoseExtractor';

export default function ReferenceVideos() {
  const { toast } = useToast();
  const [videos, setVideos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [title, setTitle] = useState('');
  const [grade, setGrade] = useState('');
  const [technique, setTechnique] = useState('men');
  const [description, setDescription] = useState('');
  const [masterName, setMasterName] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [file, setFile] = useState(null);

  const loadVideos = async () => {
    try {
      const data = await base44.entities.ReferenceVideo.list('-created_date');
      setVideos(data);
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
        source_url: sourceUrl,
        status: 'uploaded',
      });
      toast({ title: 'お手本動画を登録しました' });
      setTitle('');
      setGrade('');
      setDescription('');
      setMasterName('');
      setSourceUrl('');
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

  const handleSkeletonReady = async (videoId, skeletonData) => {
    try {
      await base44.entities.ReferenceVideo.update(videoId, {
        skeleton_data: JSON.stringify(skeletonData),
        status: 'ready',
      });
      toast({ title: '骨格データを保存しました' });
      loadVideos();
    } catch (err) {
      toast({ title: '保存に失敗しました', variant: 'destructive' });
    }
  };

  const TECHNIQUE_LABELS = { men: '面', kote: '小手', do: '胴', tsuki: '突き' };

  return (
    <div className="max-w-4xl mx-auto space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 mb-1">お手本動画管理</h1>
        <p className="text-gray-500 text-sm">権利確認済みのお手本動画を登録・管理します</p>
      </div>

      {/* Upload Form */}
      <section className="bg-white rounded-2xl border border-gray-100 p-6">
        <h2 className="font-semibold text-gray-900 mb-4">新規登録</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
          <div>
            <label className="text-sm text-gray-600 mb-1 block">タイトル *</label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例: 8段範士 面打ち正面"
            />
          </div>
          <div>
            <label className="text-sm text-gray-600 mb-1 block">段位</label>
            <Input
              value={grade}
              onChange={(e) => setGrade(e.target.value)}
              placeholder="例: 8段範士"
            />
          </div>
          <div>
            <label className="text-sm text-gray-600 mb-1 block">技の種類</label>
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
            <label className="text-sm text-gray-600 mb-1 block">説明</label>
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="任意の補足説明"
            />
          </div>
          <div>
            <label className="text-sm text-gray-600 mb-1 block">先生のお名前</label>
            <Input
              value={masterName}
              onChange={(e) => setMasterName(e.target.value)}
              placeholder="例: 栗田和一郎"
            />
          </div>
          <div>
            <label className="text-sm text-gray-600 mb-1 block">参照元URL（YouTube再生リスト等）</label>
            <Input
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              placeholder="https://www.youtube.com/playlist?list=..."
            />
          </div>
        </div>

        <div className="flex items-center gap-4">
          <label className="flex-1 border-2 border-dashed border-gray-200 rounded-lg px-4 py-3 cursor-pointer hover:border-blue-300 transition-all flex items-center gap-2">
            <Video className="h-4 w-4 text-gray-400" />
            <span className="text-sm text-gray-500">
              {file ? file.name : 'MP4ファイルを選択'}
            </span>
            <input
              type="file"
              accept="video/mp4,video/*"
              onChange={(e) => setFile(e.target.files[0])}
              className="hidden"
            />
          </label>
          <Button onClick={handleUpload} disabled={uploading} className="gap-2">
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            登録
          </Button>
        </div>
      </section>

      {/* YouTube Playlist List */}
      <section>
        <h2 className="font-semibold text-gray-900 mb-4">YouTube再生リスト</h2>
        {loading ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-gray-300" />
          </div>
        ) : (
          <div className="grid gap-3">
            {videos.filter(v => v.source_url).map(video => (
              <a
                key={video.id}
                href={video.source_url}
                target="_blank"
                rel="noopener noreferrer"
                className="group flex items-center gap-4 bg-white rounded-xl border border-gray-100 p-4 hover:border-red-200 hover:shadow-sm transition-all"
              >
                <div className="flex items-center justify-center w-10 h-10 rounded-lg bg-red-50 text-red-500 flex-shrink-0">
                  <ExternalLink className="h-5 w-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-gray-900 truncate">{video.master_name || video.title}</p>
                  <p className="text-xs text-gray-400 truncate">{video.source_url}</p>
                </div>
                <span className="text-xs text-blue-600 group-hover:text-blue-700 flex-shrink-0">
                  開く
                </span>
              </a>
            ))}
          </div>
        )}
      </section>

      {/* Video List */}
      <section>
        <h2 className="font-semibold text-gray-900 mb-4">登録済みお手本動画</h2>
        {loading ? (
          <div className="flex justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin text-gray-300" />
          </div>
        ) : videos.length === 0 ? (
          <div className="text-center py-12 bg-white rounded-2xl border border-gray-100">
            <Video className="h-10 w-10 text-gray-200 mx-auto mb-3" />
            <p className="text-gray-400">お手本動画はまだ登録されていません</p>
          </div>
        ) : (
          <div className="grid gap-4">
            {videos.map(video => (
              <div key={video.id} className="bg-white rounded-xl border border-gray-100 p-4 flex flex-col sm:flex-row items-start gap-4">
                <div className="w-full sm:w-48 flex-shrink-0">
                  <video
                    src={video.video_url}
                    className="w-full aspect-video rounded-lg bg-black object-contain"
                    controls
                    preload="metadata"
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-semibold text-gray-900">{video.title}</h3>
                      <div className="flex items-center gap-2 mt-1">
                        <span className="text-xs bg-blue-50 text-blue-700 px-2 py-0.5 rounded-full">
                          {TECHNIQUE_LABELS[video.technique_type] || video.technique_type}
                        </span>
                        {video.grade && (
                          <span className="text-xs bg-gray-50 text-gray-600 px-2 py-0.5 rounded-full">
                            {video.grade}
                          </span>
                        )}
                        <span className={`text-xs px-2 py-0.5 rounded-full flex items-center gap-1
                          ${video.status === 'ready' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
                          {video.status === 'ready' && <CheckCircle className="h-3 w-3" />}
                          {video.status === 'ready' ? '準備完了' : '骨格未抽出'}
                        </span>
                      </div>
                      {video.master_name && (
                        <p className="text-xs text-gray-500 mt-1 font-medium">{video.master_name}</p>
                      )}
                      {video.description && (
                        <p className="text-xs text-gray-400 mt-1">{video.description}</p>
                      )}
                      {video.source_url && (
                        <a href={video.source_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-blue-600 hover:text-blue-700 hover:underline mt-1">
                          <ExternalLink className="h-3 w-3" />
                          参照元を確認
                        </a>
                      )}
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleDelete(video.id)}
                      className="text-gray-300 hover:text-red-500 flex-shrink-0"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                  <div className="mt-3">
                    <PoseExtractor
                      videoUrl={video.video_url}
                      onComplete={(data) => handleSkeletonReady(video.id, data)}
                      buttonLabel="骨格を抽出する"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}