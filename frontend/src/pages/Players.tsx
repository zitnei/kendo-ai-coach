import { isAuthed } from '@/lib/authState';
import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { listPlayers, savePlayer, deletePlayer } from '@/lib/store';
import { useAuth } from '@/lib/AuthContext';
import { admin as adminApi } from '@/lib/api';
import type { Player } from '@/lib/types';
// GASで答えた人を自動で選手にする → lib/intakePlayers.ts
import {
  fetchIntakePlayers, registerMissingPlayers, findIntake, prepareUploadFor, hiddenIntakePeople,
  hideIntakeName, unhideIntakeName, type IntakePlayer,
} from '@/lib/intakePlayers';
import { User, Plus, Loader2, X, Check } from 'lucide-react';
import PlayerCard from '@/components/kendo/PlayerCard';
import PlayerSlider from '@/components/kendo/PlayerSlider';
import SampleSection from '@/components/kendo/SampleSection';
import { isDemoId, visibleDemoPlayers } from '@/lib/demoSeed';
import { isSampleName } from '@/lib/demoMaker';
import { nameKey } from '@/lib/intakePlayers';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/components/ui/use-toast';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

const EMPTY_FORM = {
  name: '', height_cm: '', weight_kg: '', age: '', gender: 'male',
  kendo_grade: '', experience_years: '', dominant_hand: 'right',
  strengths: '', weaknesses: '', injury_history: '', notes: ''
};

export default function Players() {
  const { toast } = useToast();
  const [players, setPlayers] = useState<Player[]>([]);
  // 管理者だけ: プルダウンで、表示する選手を切り替える（家族コードも添えて出す）
  const { isAdmin } = useAuth();
  const [pick, setPick] = useState('');
  const [famCodes, setFamCodes] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!isAdmin) return;
    adminApi.families().then((fs) => setFamCodes(Object.fromEntries(fs.map((f: any) => [f.id, f.code])))).catch(() => {});
  }, [isAdmin]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<any>({ ...EMPTY_FORM });
  const navigate = useNavigate();
  // GAS（心の52問・体の記録シート）で答えた人の結果。名前で選手と結びつける
  const [intake, setIntake] = useState<IntakePlayer[]>([]);
  const [intakeError, setIntakeError] = useState('');
  // 「選んで削除」: 選んでいる選手の id。null のときは選ぶモードではない
  const [selecting, setSelecting] = useState<Set<string> | null>(null);
  // 削除の確認に出す選手（1人でも複数でも、必ずここで確かめてから消す）
  const [confirmDel, setConfirmDel] = useState<Player[] | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = async () => {
    let list: Player[] = [];
    try {
      list = await listPlayers();
      setPlayers(list);
    } catch (err) { console.error(err); }
    setLoading(false);
    // GASの結果を取り出し、まだいない名前は選手として登録する（サーバーに届かなくても選手管理は使える）
    // ゲスト（ログインなし）は、心・体の結果をサーバーから読めないので、読みに行かない
    if (!isAuthed()) { setIntake([]); setIntakeError(''); return; }
    try {
      const rows = await fetchIntakePlayers();
      setIntake(rows);
      setIntakeError('');
      // 自動登録は管理者だけ（親・子ども・スタッフの所に、ほかの人の選手カードを作らない）
      if (!isAdmin) return;
      // サンプル選手（「（例）」）は一覧に出ていなくても、同じ名前を作らない
      const added = await registerMissingPlayers([...list, ...visibleDemoPlayers()], rows);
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
    prepareUploadFor(String(p.name || ''), findIntake(intake, p.name), p.id);
    navigate('/upload', { state: { fromPlayer: true } });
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

  // ごみ箱を押したときは、すぐ消さずに確認を出す
  const handleDelete = (p: Player) => setConfirmDel([p]);

  const toggleSelect = (p: Player) => setSelecting((prev) => {
    const next = new Set(prev ?? []);
    if (next.has(p.id)) next.delete(p.id); else next.add(p.id);
    return next;
  });

  const runDelete = async () => {
    if (!confirmDel) return;
    setDeleting(true);
    let ok = 0, ng = 0;
    for (const p of confirmDel) {
      try {
        await deletePlayer(p.id);
        hideIntakeName(p.name);   // 消した人は、自動登録でもう一度出さない
        ok++;
      } catch { ng++; }
    }
    setDeleting(false);
    setConfirmDel(null);
    setSelecting(null);
    toast(ng
      ? { title: `${ok}人を削除しました。${ng}人は削除できませんでした`, variant: 'destructive' }
      : { title: `${ok}人を削除しました` });
    await load();
  };

  const set = (key, val) => setForm(prev => ({ ...prev, [key]: val }));

  // ふつうの選手と、サンプル（名前が「（例）」で終わる人・最初から入っている見本）を分ける
  const allReal = players.filter((p) => !isDemoId(p.id) && !isSampleName(p.name));
  const realPlayers = isAdmin && pick ? allReal.filter((p) => p.id === pick) : allReal;
  const samples: Player[] = [];
  for (const p of [...visibleDemoPlayers() as Player[], ...players.filter((x) => !isDemoId(x.id) && isSampleName(x.name))]) {
    if (!samples.some((q) => nameKey(q.name) === nameKey(p.name))) samples.push(p);
  }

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

      {isAdmin && allReal.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 bg-white rounded-xl border border-stone-200 px-4 py-3">
          <span className="text-sm font-semibold text-stone-700">表示する選手（管理者）</span>
          <select value={pick} onChange={(e) => setPick(e.target.value)} className="flex-1 min-w-[14rem] border rounded-md px-2 py-1.5 text-sm bg-white">
            <option value="">全員（{allReal.length}人）</option>
            {[...allReal].sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ja')).map((p) => {
              const fam = (p as any).family_id ? famCodes[(p as any).family_id] : '';
              return <option key={p.id} value={p.id}>{p.name || '（名前なし）'}{fam ? `　家族 ${fam}` : ''}</option>;
            })}
          </select>
          {pick && <button className="text-xs text-stone-500 underline" onClick={() => setPick('')}>全員に戻す</button>}
        </div>
      )}

      {/* 消した選手を元に戻す（心・体の結果はサーバーに残っているので、もう一度選手として登録する） */}
      {isAdmin && !loading && hiddenIntakePeople(intake).length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm">
          <span className="text-amber-900">
            削除した選手 {hiddenIntakePeople(intake).length}人の心・体の結果が残っています
            （{hiddenIntakePeople(intake).map((ip) => ip.name).join('、')}）
          </span>
          <Button size="sm" variant="outline" className="ml-auto"
            onClick={async () => {
              const people = hiddenIntakePeople(intake);
              for (const ip of people) unhideIntakeName(ip.name);
              await load();
            }}>
            元に戻す
          </Button>
        </div>
      )}

      {intakeError && (
        <p className="text-xs text-amber-700 bg-amber-50 rounded-lg px-3 py-2">{intakeError}</p>
      )}

      {loading ? (
        <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-stone-300" /></div>
      ) : realPlayers.length === 0 ? (
        <div className="text-center py-12 bg-white rounded-2xl border border-stone-100">
          <User className="h-10 w-10 text-stone-200 mx-auto mb-3" />
          <p className="text-stone-400">選手がまだ登録されていません</p>
        </div>
      ) : (
        <div className="space-y-2">
          {/* 選んで削除: 選ぶモードにして、カードを押して選び、まとめて消す */}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {selecting ? (
              <>
                <span className="mr-auto text-sm text-stone-600">消す選手をカードを押して選んでください（{selecting.size}人 選択中）</span>
                <Button variant="outline" size="sm"
                  onClick={() => setSelecting(selecting.size === realPlayers.length ? new Set() : new Set(realPlayers.map((p) => p.id)))}>
                  {selecting.size === realPlayers.length ? 'すべて外す' : 'すべて選ぶ'}
                </Button>
                <Button variant="outline" size="sm" onClick={() => setSelecting(null)}>やめる</Button>
                <Button size="sm" disabled={selecting.size === 0}
                  className="bg-red-600 hover:bg-red-700 text-white"
                  onClick={() => setConfirmDel(realPlayers.filter((p) => selecting.has(p.id)))}>
                  選んだ{selecting.size}人を削除
                </Button>
              </>
            ) : (
              <Button variant="outline" size="sm" className="text-red-600 border-red-200 hover:bg-red-50"
                onClick={() => setSelecting(new Set())}>
                選んで削除
              </Button>
            )}
          </div>
          <PlayerSlider>
            {realPlayers.map((p) => (
              <PlayerCard key={p.id} p={p} ip={findIntake(intake, p.name)}
                onEdit={openEdit} onDelete={handleDelete} onUpload={openUpload}
                selectable={!!selecting} selected={!!selecting?.has(p.id)} onToggle={toggleSelect} />
            ))}
          </PlayerSlider>
        </div>
      )}

      <AlertDialog open={!!confirmDel} onOpenChange={(o) => { if (!o && !deleting) setConfirmDel(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader className="">
            <AlertDialogTitle>{confirmDel?.length === 1 ? 'この選手を削除しますか？' : `${confirmDel?.length ?? 0}人の選手を削除しますか？`}</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                <p className="max-h-40 overflow-y-auto rounded-md bg-stone-50 px-3 py-2 text-stone-700">
                  {confirmDel?.map((p) => p.name || '（名前なし）').join('、')}
                </p>
                <p>削除すると元に戻せません。これまでの分析結果は消えずに残ります（分析一覧の「リセット」で消せます）。</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="">
            <AlertDialogCancel disabled={deleting}>やめる</AlertDialogCancel>
            <AlertDialogAction disabled={deleting} className="bg-red-600 hover:bg-red-700"
              onClick={(e) => { e.preventDefault(); runDelete(); }}>
              {deleting ? '削除しています…' : '削除する'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {!loading && (
        <SampleSection
          samples={samples}
          allPlayers={players}
          intake={intake}
          defaultOpen={realPlayers.length === 0}
          onEdit={openEdit}
          onDelete={handleDelete}
          onUpload={openUpload}
          onMade={load}
        />
      )}
    </div>
  );
}
