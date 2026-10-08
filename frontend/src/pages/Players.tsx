import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { listPlayers, savePlayer, deletePlayer } from '@/lib/store';
import type { Player } from '@/lib/types';
// GASで答えた人を自動で選手にする → lib/intakePlayers.ts
import {
  fetchIntakePlayers, registerMissingPlayers, findIntake, prepareUploadFor,
  hideIntakeName, unhideIntakeName, type IntakePlayer,
} from '@/lib/intakePlayers';
import { User, Plus, Trash2, Loader2, Pencil, X, Check, Ruler, Weight, Calendar, Upload, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/components/ui/use-toast';

const EMPTY_FORM = {
  name: '', height_cm: '', weight_kg: '', age: '', gender: 'male',
  kendo_grade: '', experience_years: '', dominant_hand: 'right',
  strengths: '', weaknesses: '', injury_history: '', notes: ''
};

export default function Players() {
  const { toast } = useToast();
  const [players, setPlayers] = useState<Player[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<any>({ ...EMPTY_FORM });
  const navigate = useNavigate();
  // GAS（心の52問・体の記録シート）で答えた人の結果。名前で選手と結びつける
  const [intake, setIntake] = useState<IntakePlayer[]>([]);
  const [intakeError, setIntakeError] = useState('');

  const load = async () => {
    let list: Player[] = [];
    try {
      list = await listPlayers();
      setPlayers(list);
    } catch (err) { console.error(err); }
    setLoading(false);
    // GASの結果を取り出し、まだいない名前は選手として登録する（サーバーに届かなくても選手管理は使える）
    try {
      const rows = await fetchIntakePlayers();
      setIntake(rows);
      setIntakeError('');
      const added = await registerMissingPlayers(list, rows);
      if (added > 0) {
        setPlayers(await listPlayers());
        toast({ title: `${added}人を自動で登録しました`, description: '心・体のサイトで答えた人です' });
      }
    } catch (err) {
      console.error(err);
      setIntakeError('心・体の結果を読み込めませんでした。しばらくしてから開き直してください。');
    }
  };

  // その選手の心・体をこの端末に入れてから、動画アップロードを開く
  const openUpload = (p: Player) => {
    prepareUploadFor(String(p.name || ''), findIntake(intake, p.name));
    navigate('/upload');
  };

  useEffect(() => { load(); }, []);

  const openCreate = () => { setForm({ ...EMPTY_FORM }); setEditingId(null); setShowForm(true); };
  const openEdit = (p) => {
    setForm({
      name: p.name || '', height_cm: p.height_cm || '', weight_kg: p.weight_kg || '',
      age: p.age || '', gender: p.gender || 'male', kendo_grade: p.kendo_grade || '',
      experience_years: p.experience_years || '', dominant_hand: p.dominant_hand || 'right',
      strengths: p.strengths || '', weaknesses: p.weaknesses || '',
      injury_history: p.injury_history || '', notes: p.notes || ''
    });
    setEditingId(p.id);
    setShowForm(true);
  };

  const handleSave = async () => {
    if (!form.name) { toast({ title: '名前は必須です', variant: 'destructive' }); return; }
    try {
      const payload = { ...form };
      if (payload.height_cm) payload.height_cm = Number(payload.height_cm);
      if (payload.weight_kg) payload.weight_kg = Number(payload.weight_kg);
      if (payload.age) payload.age = Number(payload.age);
      if (payload.experience_years) payload.experience_years = Number(payload.experience_years);
      if (payload.height_cm && payload.weight_kg) {
        const h = payload.height_cm / 100;
        payload.bmi = Math.round((payload.weight_kg / (h * h)) * 10) / 10;
      }
      if (editingId) {
        await savePlayer({ id: editingId, ...payload });
        toast({ title: '更新しました' });
      } else {
        unhideIntakeName(payload.name);
        await savePlayer(payload);
        toast({ title: '登録しました' });
      }
      setShowForm(false);
      await load();
    } catch (err) {
      toast({ title: '保存に失敗しました', description: err.message, variant: 'destructive' });
    }
  };

  const handleDelete = async (p: Player) => {
    try {
      await deletePlayer(p.id);
      hideIntakeName(p.name);   // 消した人は、自動登録でもう一度出さない
      toast({ title: '削除しました' });
      await load();
    } catch { toast({ title: '削除に失敗しました', variant: 'destructive' }); }
  };

  const set = (key, val) => setForm(prev => ({ ...prev, [key]: val }));

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-bold text-stone-900 mb-1">選手管理</h1>
          <p className="text-stone-500 text-sm">心・体のサイトで答えた人は、名前で自動的に登録されます。「アップロード」でその人の動画を分析できます</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => showForm ? setShowForm(false) : openCreate()} className="gap-1.5">
          {showForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          {showForm ? '閉じる' : '新規登録'}
        </Button>
      </div>

      {showForm && (
        <section className="bg-white rounded-2xl border border-stone-100 p-6">
          <h2 className="font-semibold text-stone-900 mb-4">{editingId ? '編集' : '新規登録'}</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-sm text-stone-600 mb-1 block">名前 *</label>
              <Input value={form.name} onChange={e => set('name', e.target.value)} placeholder="選手名" />
            </div>
            <div>
              <label className="text-sm text-stone-600 mb-1 block">段位</label>
              <Input value={form.kendo_grade} onChange={e => set('kendo_grade', e.target.value)} placeholder="例: 三段" />
            </div>
            <div>
              <label className="text-sm text-stone-600 mb-1 block">身長（cm）</label>
              <Input type="number" value={form.height_cm} onChange={e => set('height_cm', e.target.value)} placeholder="例: 170" />
            </div>
            <div>
              <label className="text-sm text-stone-600 mb-1 block">体重（kg）</label>
              <Input type="number" value={form.weight_kg} onChange={e => set('weight_kg', e.target.value)} placeholder="例: 65" />
            </div>
            <div>
              <label className="text-sm text-stone-600 mb-1 block">年齢</label>
              <Input type="number" value={form.age} onChange={e => set('age', e.target.value)} placeholder="例: 18" />
            </div>
            <div>
              <label className="text-sm text-stone-600 mb-1 block">性別</label>
              <Select value={form.gender} onValueChange={v => set('gender', v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="male">男性</SelectItem>
                  <SelectItem value="female">女性</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-sm text-stone-600 mb-1 block">剣道経験年数</label>
              <Input type="number" value={form.experience_years} onChange={e => set('experience_years', e.target.value)} placeholder="例: 10" />
            </div>
            <div>
              <label className="text-sm text-stone-600 mb-1 block">利き手</label>
              <Select value={form.dominant_hand} onValueChange={v => set('dominant_hand', v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="right">右利き</SelectItem>
                  <SelectItem value="left">左利き</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="sm:col-span-2">
              <label className="text-sm text-stone-600 mb-1 block">得意な技・強み</label>
              <Input value={form.strengths} onChange={e => set('strengths', e.target.value)} placeholder="例: 面打ちが得意、踏み込みが速い" />
            </div>
            <div className="sm:col-span-2">
              <label className="text-sm text-stone-600 mb-1 block">課題・弱み</label>
              <Input value={form.weaknesses} onChange={e => set('weaknesses', e.target.value)} placeholder="例: 左足の引き付けが遅い、小手が苦手" />
            </div>
            <div className="sm:col-span-2">
              <label className="text-sm text-stone-600 mb-1 block">怪我の履歴</label>
              <Input value={form.injury_history} onChange={e => set('injury_history', e.target.value)} placeholder="例: 右足首捻挫（半年前）" />
            </div>
          </div>
          <div className="flex justify-end mt-4">
            <Button onClick={handleSave} className="gap-2">
              <Check className="h-4 w-4" /> {editingId ? '更新' : '登録'}
            </Button>
          </div>
        </section>
      )}

      {intakeError && (
        <p className="text-xs text-amber-700 bg-amber-50 rounded-lg px-3 py-2">{intakeError}</p>
      )}

      {loading ? (
        <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-stone-300" /></div>
      ) : players.length === 0 ? (
        <div className="text-center py-12 bg-white rounded-2xl border border-stone-100">
          <User className="h-10 w-10 text-stone-200 mx-auto mb-3" />
          <p className="text-stone-400">選手がまだ登録されていません</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {players.map(p => (
            <div key={p.id} className="bg-white rounded-xl border border-stone-100 p-4">
              <div className="flex items-start justify-between mb-3">
                <div>
                  <h3 className="font-semibold text-stone-900">{p.name}</h3>
                  <p className="text-xs text-stone-400">{p.kendo_grade || '段位未登録'}</p>
                </div>
                <div className="flex gap-1">
                  <button onClick={() => openEdit(p)} className="text-stone-300 hover:text-brand-500 p-1"><Pencil className="h-4 w-4" /></button>
                  <button onClick={() => handleDelete(p)} className="text-stone-300 hover:text-red-500 p-1"><Trash2 className="h-4 w-4" /></button>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                {p.height_cm && (
                  <div className="bg-stone-50 rounded-lg py-2">
                    <Ruler className="h-3 w-3 text-stone-400 mx-auto mb-0.5" />
                    <p className="text-xs text-stone-400">身長</p>
                    <p className="text-sm font-semibold text-stone-700">{p.height_cm}cm</p>
                  </div>
                )}
                {p.weight_kg && (
                  <div className="bg-stone-50 rounded-lg py-2">
                    <Weight className="h-3 w-3 text-stone-400 mx-auto mb-0.5" />
                    <p className="text-xs text-stone-400">体重</p>
                    <p className="text-sm font-semibold text-stone-700">{p.weight_kg}kg</p>
                  </div>
                )}
                {p.age && (
                  <div className="bg-stone-50 rounded-lg py-2">
                    <Calendar className="h-3 w-3 text-stone-400 mx-auto mb-0.5" />
                    <p className="text-xs text-stone-400">年齢</p>
                    <p className="text-sm font-semibold text-stone-700">{p.age}歳</p>
                  </div>
                )}
              </div>
              {p.bmi && (
                <p className="text-xs text-stone-400 mt-2 text-center">BMI: {p.bmi}</p>
              )}
              <IntakeBadges ip={findIntake(intake, p.name)} />
              <div className="grid grid-cols-2 gap-2 mt-3">
                <Button size="sm" className="gap-1.5" onClick={() => openUpload(p)}>
                  <Upload className="h-4 w-4" /> アップロード（骨格分析）
                </Button>
                <Button size="sm" variant="outline" className="gap-1.5"
                  onClick={() => window.open(`/karte?name=${encodeURIComponent(String(p.name || ''))}`, '_blank')}>
                  <FileText className="h-4 w-4" /> 心技体の結果
                </Button>
              </div>
              {(p.strengths || p.weaknesses) && (
                <div className="mt-2 pt-2 border-t border-stone-50 space-y-1">
                  {p.strengths && <p className="text-xs text-emerald-600">強み: {p.strengths}</p>}
                  {p.weaknesses && <p className="text-xs text-amber-600">課題: {p.weaknesses}</p>}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** 心・体の結果が届いているかを、選手のカードに出す */
function IntakeBadges({ ip }: { ip: IntakePlayer | null }) {
  const md = ip?.mental?.data;
  const m = md && Array.isArray(md.areas) && typeof md.pct === 'number' ? md : null;
  const f = ip?.fitness?.data;
  const day = (at?: number) => (at ? new Date(at * 1000).toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' }) : '');
  return (
    <div className="flex gap-2 mt-3 text-xs">
      <span className={`flex-1 rounded-lg px-2 py-1.5 text-center ${m ? 'bg-emerald-50 text-emerald-700' : 'bg-stone-50 text-stone-400'}`}>
        心 {m ? `${m.pct}%（${day(ip?.mental?.at)}）` : '未回答'}
      </span>
      <span className={`flex-1 rounded-lg px-2 py-1.5 text-center ${f ? 'bg-emerald-50 text-emerald-700' : 'bg-stone-50 text-stone-400'}`}>
        体 {f ? `${f.total}点${f.grade ? `・${f.grade}` : ''}（${day(ip?.fitness?.at)}）` : '未回答'}
      </span>
    </div>
  );
}
