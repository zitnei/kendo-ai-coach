// 選手管理の「サンプル」の欄。サンプル選手（名前が「（例）」で終わる人）をまとめて出し、
// 「デモを作る」で心・技・体がそろったサンプル選手を1人作れる（作り方は lib/demoMaker.ts）。
import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Loader2, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import PlayerCard from '@/components/kendo/PlayerCard';
import PlayerSlider from '@/components/kendo/PlayerSlider';
import type { Player } from '@/lib/types';
import type { Sex } from '@/lib/fitnessTest';
import { findIntake, type IntakePlayer } from '@/lib/intakePlayers';
import { DEMO_BANDS, makeDemoPlayer, type DemoBand } from '@/lib/demoMaker';

interface Props {
  samples: Player[];
  allPlayers: Player[];
  intake: IntakePlayer[];
  defaultOpen: boolean;
  onEdit: (p: Player) => void;
  onDelete: (p: Player) => void;
  onUpload: (p: Player) => void;
  /** デモを作ったあと、一覧を読み直す */
  onMade: () => Promise<void> | void;
}

export default function SampleSection(props: Props) {
  const { toast } = useToast();
  const [open, setOpen] = useState(props.defaultOpen);
  const [band, setBand] = useState<DemoBand>('junior');
  const [sex, setSex] = useState<Sex>('male');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState('');

  const make = async () => {
    if (busy) return;
    try {
      const made = await makeDemoPlayer({ name, band, sex }, props.allPlayers, setBusy);
      setName('');
      await props.onMade();
      toast({ title: `デモ「${made}」を作りました`, description: '「心技体の結果」で、心・技・体と総合評価を見られます。' });
      window.open(`/karte?name=${encodeURIComponent(made)}`, '_blank');
    } catch (e: any) {
      toast({ title: 'デモを作れませんでした', description: String(e?.message || e), variant: 'destructive' });
    }
    setBusy('');
  };

  return (
    <section className="rounded-2xl border border-dashed border-stone-300 bg-stone-50/60">
      <button onClick={() => setOpen(!open)} className="w-full flex items-center gap-2 px-4 py-3 text-left">
        {open ? <ChevronDown className="h-4 w-4 text-stone-500" /> : <ChevronRight className="h-4 w-4 text-stone-500" />}
        <h2 className="font-bold text-stone-800">サンプル</h2>
        <span className="text-xs text-stone-500">{props.samples.length}人・使い方を見せるための見本の選手です</span>
      </button>

      {open && (
        <div className="px-4 pb-4 space-y-4">
          {/* デモを作る */}
          <div className="rounded-xl bg-white border border-stone-200 p-4">
            <p className="text-sm font-semibold text-stone-800 mb-1 flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-brand-500" /> デモを作る
            </p>
            <p className="text-xs text-stone-500 mb-3">
              心（52問）・技（骨格分析）・体（新体力テスト）がそろったサンプル選手を1人作ります。
              点はそれらしい値をその場で作ったもので、本物の選手の記録ではありません。AIコーチのコメントも付きます。
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded-lg border border-stone-200 overflow-hidden">
                {DEMO_BANDS.map((b) => (
                  <button key={b.key} onClick={() => setBand(b.key)}
                    className={`px-3 py-1.5 text-sm ${band === b.key ? 'bg-brand-600 text-white' : 'bg-white text-stone-600 hover:bg-stone-50'}`}>
                    {b.label}
                  </button>
                ))}
              </div>
              <div className="flex rounded-lg border border-stone-200 overflow-hidden">
                {([['male', '男子'], ['female', '女子']] as [Sex, string][]).map(([k, l]) => (
                  <button key={k} onClick={() => setSex(k)}
                    className={`px-3 py-1.5 text-sm ${sex === k ? 'bg-brand-600 text-white' : 'bg-white text-stone-600 hover:bg-stone-50'}`}>
                    {l}
                  </button>
                ))}
              </div>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="名前（空なら自動）"
                className="w-44 h-9" />
              <Button size="sm" onClick={make} disabled={!!busy} className="gap-1.5">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                デモを作る
              </Button>
            </div>
            {busy && <p className="text-xs text-brand-700 mt-2">{busy}…</p>}
            <p className="text-[11px] text-stone-400 mt-2">名前の最後には「（例）」が付き、この欄に入ります。</p>
          </div>

          {props.samples.length > 0 ? (
            <PlayerSlider>
              {props.samples.map((p) => (
                <PlayerCard key={p.id} p={p} ip={findIntake(props.intake, p.name)}
                  onEdit={props.onEdit} onDelete={props.onDelete} onUpload={props.onUpload} />
              ))}
            </PlayerSlider>
          ) : (
            <p className="text-sm text-stone-500">サンプルの選手はいません。「デモを作る」で作れます。</p>
          )}
        </div>
      )}
    </section>
  );
}
