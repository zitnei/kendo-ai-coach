import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { Loader2, CheckCircle, Clock, AlertCircle, ArrowRight, BarChart3, Trash2, Pencil, RotateCcw, Check, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';

const STATUS_CONFIG = {
  completed: { icon: CheckCircle, label: '完了', color: 'text-emerald-600 bg-emerald-50' },
  processing: { icon: Loader2, label: '処理中', color: 'text-brand-600 bg-brand-50', spin: true },
  pending: { icon: Clock, label: '待機中', color: 'text-amber-600 bg-amber-50' },
  error: { icon: AlertCircle, label: 'エラー', color: 'text-red-600 bg-red-50' },
};

const AGE_TABS = [
  { key: 'all', label: 'すべて' },
  { key: 'adult', label: '大人' },
  { key: 'child', label: '子供' },
];

export default function AnalysisList() {
  const [analyses, setAnalyses] = useState([]);
  const [videos, setVideos] = useState({});
  const [refVideos, setRefVideos] = useState({});
  const [players, setPlayers] = useState({});
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [ageFilter, setAgeFilter] = useState('all');
  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState('');
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    const load = async () => {
      try {
        const [analysisList, userVids, refVids, playerList] = await Promise.all([
          base44.entities.Analysis.list('-created_date'),
          base44.entities.UserVideo.list(),
          base44.entities.ReferenceVideo.list(),
          base44.entities.Player.list(),
        ]);
        setAnalyses(analysisList);
        const vMap = {};
        userVids.forEach(v => { vMap[v.id] = v; });
        setVideos(vMap);
        const rMap = {};
        refVids.forEach(v => { rMap[v.id] = v; });
        setRefVideos(rMap);
        const pMap = {};
        playerList.forEach(p => { pMap[p.id] = p; });
        setPlayers(pMap);
      } catch (err) {
        console.error(err);
      }
      setLoading(false);
    };
    load();
  }, []);

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-stone-300" />
      </div>
    );
  }

  const filteredAnalyses = ageFilter === 'all'
    ? analyses
    : analyses.filter(a => a.age_category === ageFilter);

  const handleDelete = async (e, analysisId) => {
    e.preventDefault();
    e.stopPropagation();
    if (!confirm('この分析を削除しますか？')) return;
    try {
      await base44.entities.Analysis.delete(analysisId);
      setAnalyses(prev => prev.filter(a => a.id !== analysisId));
      toast({ title: '削除しました' });
    } catch (err) {
      toast({ title: '削除に失敗しました', variant: 'destructive' });
    }
  };

  const handleStartRename = (e, analysis) => {
    e.preventDefault();
    e.stopPropagation();
    const currentName = analysis.title || videos[analysis.user_video_id]?.title || '動画';
    setEditingId(analysis.id);
    setEditName(currentName);
  };

  const handleSaveRename = async (e, analysisId) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      await base44.entities.Analysis.update(analysisId, { title: editName });
      setAnalyses(prev => prev.map(a => a.id === analysisId ? { ...a, title: editName } : a));
      toast({ title: '名前を変更しました' });
    } catch (err) {
      toast({ title: '変更に失敗しました', variant: 'destructive' });
    }
    setEditingId(null);
    setEditName('');
  };

  const handleCancelRename = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setEditingId(null);
    setEditName('');
  };

  const handleReset = async () => {
    if (!confirm('すべての分析結果を削除しますか？この操作は取り消せません。')) return;
    setResetting(true);
    try {
      await base44.entities.Analysis.deleteMany({});
      setAnalyses([]);
      toast({ title: 'すべての分析結果を削除しました' });
    } catch (err) {
      toast({ title: 'リセットに失敗しました', description: err.message, variant: 'destructive' });
    }
    setResetting(false);
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-stone-900 mb-1">分析一覧</h1>
          <p className="text-stone-500 text-sm">すべての分析結果を確認できます</p>
        </div>
        {analyses.length > 0 && (
          <Button
            variant="outline"
            size="sm"
            onClick={handleReset}
            disabled={resetting}
            className="gap-1.5 text-red-600 border-red-200 hover:bg-red-50 hover:border-red-300"
          >
            {resetting ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
            リセット
          </Button>
        )}
      </div>

      {/* Age category tabs */}
      <div className="flex gap-2">
        {AGE_TABS.map(tab => (
          <button
            key={tab.key}
            onClick={() => setAgeFilter(tab.key)}
            className={`px-4 py-2 rounded-lg text-sm font-semibold border shadow-sm transition-all active:translate-y-px ${
              ageFilter === tab.key
                ? 'bg-brand-600 border-brand-700 text-white'
                : 'bg-white/80 border-[#ddd2bf] text-stone-700 hover:bg-white hover:border-brand-400 hover:text-brand-700 hover:shadow'
            }`}
          >
            {tab.label}
            <span className={`ml-1.5 text-xs ${ageFilter === tab.key ? 'text-brand-100' : 'text-stone-400'}`}>
              {tab.key === 'all' ? analyses.length : analyses.filter(a => a.age_category === tab.key).length}
            </span>
          </button>
        ))}
      </div>

      {filteredAnalyses.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-2xl border border-stone-100">
          <BarChart3 className="h-10 w-10 text-stone-200 mx-auto mb-3" />
          <p className="text-stone-400 mb-4">このカテゴリーの分析結果はありません</p>
          <Link to="/upload" className="text-brand-600 text-sm font-medium hover:underline">
            動画をアップロードして分析を始める →
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredAnalyses.map(analysis => {
            const statusConf = STATUS_CONFIG[analysis.status] || STATUS_CONFIG.pending;
            const StatusIcon = statusConf.icon;
            const userVideo = videos[analysis.user_video_id];
            const refVideo = refVideos[analysis.reference_video_id];

            return (
              <Link
                key={analysis.id}
                to={analysis.status === 'completed' ? `/analysis/${analysis.id}` : '#'}
                className={`block bg-white rounded-xl border border-stone-100 p-4 transition-all
                  ${analysis.status === 'completed' ? 'hover:shadow-md hover:border-brand-100 cursor-pointer' : 'opacity-80'}`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full ${statusConf.color}`}>
                      <StatusIcon className={`h-3.5 w-3.5 ${statusConf.spin ? 'animate-spin' : ''}`} />
                      {statusConf.label}
                    </div>
                    {analysis.age_category && (
                      <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${
                        analysis.age_category === 'child'
                          ? 'text-orange-600 bg-orange-50'
                          : 'text-brand-600 bg-brand-50'
                      }`}>
                        {analysis.age_category === 'child' ? '子供' : '大人'}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      {editingId === analysis.id ? (
                        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                          <Input
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleSaveRename(e, analysis.id);
                              if (e.key === 'Escape') handleCancelRename(e);
                            }}
                            className="h-7 text-sm"
                            autoFocus
                          />
                          <button onClick={(e) => handleSaveRename(e, analysis.id)} className="text-emerald-600 hover:bg-emerald-50 p-1 rounded">
                            <Check className="h-4 w-4" />
                          </button>
                          <button onClick={handleCancelRename} className="text-stone-400 hover:bg-stone-100 p-1 rounded">
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <p className="text-sm font-medium text-stone-900 truncate">
                            {analysis.title || userVideo?.title || '動画'}
                          </p>
                          <p className="text-xs text-stone-400">
                            {players[analysis.player_id]?.name ? `${players[analysis.player_id].name} · ` : ''}vs {refVideo?.title || 'お手本'} · {new Date(analysis.created_date).toLocaleDateString('ja-JP')}
                          </p>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    {analysis.status === 'completed' && analysis.total_score != null && (
                      <div className="text-right">
                        <span className="text-2xl font-bold text-stone-900">{analysis.total_score}</span>
                        <span className="text-xs text-stone-400 ml-0.5">/100</span>
                      </div>
                    )}
                    {editingId !== analysis.id && (
                      <div className="flex items-center gap-1">
                        <button onClick={(e) => handleStartRename(e, analysis)} className="text-stone-300 hover:text-brand-600 p-1 rounded hover:bg-brand-50 transition-colors">
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button onClick={(e) => handleDelete(e, analysis.id)} className="text-stone-300 hover:text-red-600 p-1 rounded hover:bg-red-50 transition-colors">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                    {analysis.status === 'completed' && editingId !== analysis.id && (
                      <ArrowRight className="h-4 w-4 text-stone-300" />
                    )}
                    {analysis.status === 'error' && analysis.error_message && (
                      <span className="text-xs text-red-400 max-w-[200px] truncate">{analysis.error_message}</span>
                    )}
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}