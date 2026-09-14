import React, { useState } from 'react';
import { Cpu } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { POSE_TIERS, getPoseTierKey, setPoseTierKey, getPoseTier, stars, type PoseTier } from '@/lib/poseModel';

// 骨格分析モデル（精度/速度）を選ぶセレクタ。選択はローカルに保存され、全ての骨格抽出に適用される。
export default function PoseModelSelector({ className = '' }: { className?: string }) {
  const [key, setKey] = useState<PoseTier['key']>(getPoseTierKey());
  const tier = getPoseTier(key);

  const change = (k: string) => {
    const kk = k as PoseTier['key'];
    setKey(kk);
    setPoseTierKey(kk);
  };

  return (
    <div className={className}>
      <label className="text-xs text-stone-600 mb-1 flex items-center gap-1">
        <Cpu className="h-3 w-3" /> 骨格モデル（精度・速度）
      </label>
      <Select value={key} onValueChange={change}>
        <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
        <SelectContent>
          {POSE_TIERS.map((t) => (
            <SelectItem key={t.key} value={t.key}>
              {t.label}｜精度{stars(t.accuracy, t.accuracyPlus)}／速度{stars(t.speed)}｜{t.vram}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className="text-[11px] text-stone-400 mt-1 leading-relaxed">
        {tier.note}。この選択は、このPCで骨格サーバーを起動しているときに使われます。
        起動していないときは常時起動のサーバー（CPUのため「バランス」固定・1分の動画で約11分）、
        それも使えないときはブラウザ処理になります。
      </p>
    </div>
  );
}
