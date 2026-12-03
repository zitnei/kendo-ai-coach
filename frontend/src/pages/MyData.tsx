import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Trash2, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { clearAnalyses, listPlayers, deletePlayer } from '@/lib/store';
import { clearFitness } from '@/lib/fitnessStore';
import { loadConsent } from '@/lib/consent';

// 保護者・本人が、自分で動画とデータを消せる画面。
// 動画は分析を消すときに一緒に消える（store.clearAnalyses）。

export default function MyData() {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const consent = loadConsent();

  const run = async (label: string, msg: string, fn: () => Promise<void> | void) => {
    if (!window.confirm(msg)) return;
    setBusy(true);
    setDone(null);
    try {
      await fn();
      setDone(`${label}を消しました。`);
    } catch (e) {
      console.error(e);
      setDone(`${label}を消せませんでした。もう一度お試しください。`);
    } finally {
      setBusy(false);
    }
  };

  const allPlayers = async () => {
    const ps = await listPlayers();
    for (const p of ps) await deletePlayer(p.id);
  };

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      <div className="bg-white/90 rounded-2xl border border-stone-200 p-5 sm:p-6">
        <h1 className="font-display text-xl font-bold flex items-center gap-2 mb-1">
          <ShieldCheck className="h-5 w-5 text-brand-600" /> 自分のデータの管理・削除
        </h1>
        <p className="text-sm text-stone-600">
          登録した動画やデータは、ここからいつでも消せます。消したものは元にもどせません。
          保存のしくみは<Link to="/privacy" className="underline">プライバシーポリシー</Link>をご覧ください。
        </p>
        {consent && (
          <p className="text-xs text-stone-500 mt-2">
            同意の記録：{new Date(consent.at).toLocaleDateString('ja-JP')}（版 {consent.version}）
            {consent.guardian ? '・保護者の同意あり' : ''}
          </p>
        )}
      </div>

      <div className="bg-white/90 rounded-2xl border border-stone-200 p-5 space-y-4">
        <Row
          title="動画と分析をすべて消す"
          note="分析の結果と、この端末の動画・骨格データが消えます。"
          disabled={busy}
          onClick={() => run('動画と分析', '動画と分析をすべて消します。元にもどせません。よろしいですか？', clearAnalyses)}
        />
        <Row
          title="選手をすべて消す"
          note="登録した選手の情報が消えます。"
          disabled={busy}
          onClick={() => run('選手', '登録した選手をすべて消します。元にもどせません。よろしいですか？', allPlayers)}
        />
        <Row
          title="体力テストの記録を消す"
          note="この端末に残した体力テストの数値が消えます。"
          disabled={busy}
          onClick={() => run('体力テストの記録', '体力テストの記録を消します。よろしいですか？', clearFitness)}
        />
        {done && <p className="text-sm text-emerald-700" role="status">{done}</p>}
      </div>

      <p className="text-xs text-stone-500">
        アカウントそのものの削除や、サーバーに残るデータの削除をご希望のときは、プライバシーポリシーの連絡先までお知らせください。
      </p>
    </div>
  );
}

function Row({ title, note, onClick, disabled }: { title: string; note: string; onClick: () => void; disabled: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div>
        <p className="font-semibold text-sm">{title}</p>
        <p className="text-xs text-stone-500">{note}</p>
      </div>
      <Button variant="outline" size="sm" onClick={onClick} disabled={disabled} className="shrink-0 text-red-700 border-red-200 hover:bg-red-50">
        <Trash2 className="h-4 w-4 mr-1" /> 消す
      </Button>
    </div>
  );
}
