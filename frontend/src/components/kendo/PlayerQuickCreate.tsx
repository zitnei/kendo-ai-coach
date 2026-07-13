import React, { useState } from 'react';
import { saveLocalPlayer, newLocalId } from '@/lib/localStore';
import { Plus, Loader2, Check, User } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/components/ui/use-toast';

/**
 * Compact inline form to create a new player and return the created record.
 * Calls onCreated(player) with the new Player entity.
 */
export default function PlayerQuickCreate({ onCreated }) {
  const { toast } = useToast();
  const [expanded, setExpanded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<any>({
    name: '', kendo_grade: '', height_cm: '', weight_kg: '', age: '',
    gender: 'male', dominant_hand: 'right', experience_years: '',
    strengths: '', weaknesses: '',
  });

  const set = (key, val) => setForm(prev => ({ ...prev, [key]: val }));

  const handleSave = async () => {
    if (!form.name.trim()) {
      toast({ title: '名前は必須です', variant: 'destructive' });
      return;
    }
    setSaving(true);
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
      const created = saveLocalPlayer({ id: newLocalId(), created_date: new Date().toISOString(), ...payload });
      toast({ title: `${created.name}を選手登録しました` });
      setForm({ name: '', kendo_grade: '', height_cm: '', weight_kg: '', age: '', gender: 'male', dominant_hand: 'right', experience_years: '', strengths: '', weaknesses: '' });
      setExpanded(false);
      onCreated?.(created);
    } catch (err) {
      toast({ title: '登録に失敗しました', description: err.message, variant: 'destructive' });
    }
    setSaving(false);
  };

  if (!expanded) {
    return (
      <button
        type="button"
        onClick={() => setExpanded(true)}
        className="w-full flex items-center justify-center gap-1.5 text-sm text-brand-600 font-medium py-2 border border-dashed border-brand-200 rounded-lg hover:bg-brand-50/50 transition-colors"
      >
        <Plus className="h-4 w-4" />
        新しい選手を登録
      </button>
    );
  }

  return (
    <div className="bg-brand-50/40 border border-brand-100 rounded-xl p-4 space-y-3">
      <div className="flex items-center gap-2 text-brand-700 font-medium text-sm">
        <User className="h-4 w-4" />
        新しい選手を登録
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="sm:col-span-2">
          <label className="text-xs text-stone-600 mb-1 block">名前 *</label>
          <Input value={form.name} onChange={e => set('name', e.target.value)} placeholder="選手名" autoFocus />
        </div>
        <div>
          <label className="text-xs text-stone-600 mb-1 block">段位</label>
          <Input value={form.kendo_grade} onChange={e => set('kendo_grade', e.target.value)} placeholder="例: 三段" />
        </div>
        <div>
          <label className="text-xs text-stone-600 mb-1 block">年齢</label>
          <Input type="number" value={form.age} onChange={e => set('age', e.target.value)} placeholder="例: 18" />
        </div>
        <div>
          <label className="text-xs text-stone-600 mb-1 block">身長（cm）</label>
          <Input type="number" value={form.height_cm} onChange={e => set('height_cm', e.target.value)} placeholder="例: 170" />
        </div>
        <div>
          <label className="text-xs text-stone-600 mb-1 block">体重（kg）</label>
          <Input type="number" value={form.weight_kg} onChange={e => set('weight_kg', e.target.value)} placeholder="例: 65" />
        </div>
        <div>
          <label className="text-xs text-stone-600 mb-1 block">性別</label>
          <Select value={form.gender} onValueChange={v => set('gender', v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="male">男性</SelectItem>
              <SelectItem value="female">女性</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div>
          <label className="text-xs text-stone-600 mb-1 block">利き手</label>
          <Select value={form.dominant_hand} onValueChange={v => set('dominant_hand', v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="right">右利き</SelectItem>
              <SelectItem value="left">左利き</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="sm:col-span-2">
          <label className="text-xs text-stone-600 mb-1 block">得意な技・強み</label>
          <Input value={form.strengths} onChange={e => set('strengths', e.target.value)} placeholder="例: 面打ちが得意" />
        </div>
        <div className="sm:col-span-2">
          <label className="text-xs text-stone-600 mb-1 block">課題・弱み</label>
          <Input value={form.weaknesses} onChange={e => set('weaknesses', e.target.value)} placeholder="例: 小手が苦手" />
        </div>
      </div>
      <div className="flex gap-2 justify-end pt-1">
        <Button variant="outline" size="sm" onClick={() => setExpanded(false)} disabled={saving}>キャンセル</Button>
        <Button size="sm" onClick={handleSave} disabled={saving} className="gap-1.5">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
          {saving ? '登録中...' : '登録して選択'}
        </Button>
      </div>
    </div>
  );
}