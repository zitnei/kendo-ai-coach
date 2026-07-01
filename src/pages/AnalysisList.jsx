import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle, ArrowRight, BarChart3, Trash2, Pencil, RotateCcw, Check, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { listLocalAnalyses, saveLocalAnalysis, deleteLocalAnalysis, clearLocalAnalyses } from '@/lib/localStore';

const AGE_TABS = [
  { key: 'all', label: 'すべて' },
  { key: 'adult', label: '大人' },
  { key: 'child', label: '子供' },
];

export default function AnalysisList() {
  const { toast } = useToast();
  const [analyses, setAnalyses] = useState([]);
  const [ageFilter, setAgeFilter] = useState('all');
  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState('');

  const refresh = () => setAnalyses(listLocalAnalyses());
  useEffect(() => { refresh(); }, []);

  const filtered = ageFilter === 'all' ? analyses : analyses.filter((a) => a.age_category === ageFilter);

  const handleDelete = (e, id) => {
    e.preventDefault();
    e.stopPropagation();
    if (!confirm('この分析を削除しますか？')) return;
    deleteLocalAnalysis(id);
    refresh();
    toast({ title: '削除しました' });
  };

  const handleStartRename = (e, a) => {
    e.preventDefault();
    e.stopPropagation();
    setEditingId(a.id);
    setEditName(a.title || '動画');
  };

  const handleSaveRename = (e, a) => {
    e.preventDefault();
    e.stopPropagation();
    saveLocalAnalysis({ ...a, title: editName });
    setEditingId(null);
    setEditName('');
    refresh();
    toast({ title: '名前を変更しました' });
  };

  const handleCancelRename = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setEditingId(null);
    setEditName('');
  };

  const handleReset = () => {
    if (!confirm('すべての分析結果を削除しますか？この操作は取り消せません。')) return;
    clearLocalAnalyses();
    refresh();
    toast({ title: 'すべての分析結果を削除しました' });
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-stone-900 mb-1">分析一覧</h1>
          <p className="text-stone-500 text-sm">この端末内に保存された分析結果</p>
        </div>
        {analyses.length > 0 && (
          <Button
            variant="outline"
            size="sm"
            onClick={handleReset}
            className="gap-1.5 text-red-600 border-red-200 hover:bg-red-50 hover:border-red-300">
            <RotateCcw className="h-4 w-4" />
            リセット
          </Button>
        )}
      </div>

      {/* Age category buttons */}
      <div className="flex gap-2">
        {AGE_TABS.map((tab) => (
          <button
            key={tab.key}
            onClick={() => setAgeFilter(tab.key)}
            className={`px-4 py-2 rounded-lg text-sm font-semibold border shadow-sm transition-all active:translate-y-px ${
              ageFilter === tab.key
                ? 'bg-brand-600 border-brand-700 text-white'
                : 'bg-white/80 border-[#ddd2bf] text-stone-700 hover:bg-white hover:border-brand-400 hover:text-brand-700 hover:shadow'
            }`}>
            {tab.label}
            <span className={`ml-1.5 text-xs ${ageFilter === tab.key ? 'text-brand-100' : 'text-stone-400'}`}>
              {tab.key === 'all' ? analyses.length : analyses.filter((a) => a.age_category === tab.key).length}
            </span>
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-2xl border border-stone-100">
          <BarChart3 className="h-10 w-10 text-stone-200 mx-auto mb-3" />
          <p className="text-stone-400 mb-4">このカテゴリーの分析結果はありません</p>
          <Link to="/upload" className="text-brand-600 text-sm font-medium hover:underline">
            動画をアップロードして分析を始める →
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((a) => (
            <Link
              key={a.id}
              to={`/analysis/${a.id}`}
              className="block bg-white rounded-xl border border-stone-100 p-4 transition-all hover:shadow-md hover:border-brand-100 cursor-pointer">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full text-emerald-600 bg-emerald-50">
                    <CheckCircle className="h-3.5 w-3.5" />
                    完了
                  </div>
                  {a.age_category && (
                    <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${
                      a.age_category === 'child' ? 'text-orange-600 bg-orange-50' : 'text-brand-600 bg-brand-50'
                    }`}>
                      {a.age_category === 'child' ? '子供' : '大人'}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    {editingId === a.id ? (
                      <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                        <Input
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveRename(e, a);
                            if (e.key === 'Escape') handleCancelRename(e);
                          }}
                          className="h-7 text-sm"
                          autoFocus />
                        <button onClick={(e) => handleSaveRename(e, a)} className="text-emerald-600 hover:bg-emerald-50 p-1 rounded">
                          <Check className="h-4 w-4" />
                        </button>
                        <button onClick={handleCancelRename} className="text-stone-400 hover:bg-stone-100 p-1 rounded">
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <p className="text-sm font-medium text-stone-900 truncate">{a.title || '動画'}</p>
                        <p className="text-xs text-stone-400">
                          {new Date(a.created_date).toLocaleDateString('ja-JP')}
                        </p>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  {a.total_score != null && (
                    <div className="text-right">
                      <span className="text-2xl font-bold text-stone-900">{a.total_score}</span>
                      <span className="text-xs text-stone-400 ml-0.5">/100</span>
                    </div>
                  )}
                  {editingId !== a.id && (
                    <div className="flex items-center gap-1">
                      <button onClick={(e) => handleStartRename(e, a)} className="text-stone-300 hover:text-brand-600 p-1 rounded hover:bg-brand-50 transition-colors">
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button onClick={(e) => handleDelete(e, a.id)} className="text-stone-300 hover:text-red-600 p-1 rounded hover:bg-red-50 transition-colors">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                  {editingId !== a.id && <ArrowRight className="h-4 w-4 text-stone-300" />}
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
