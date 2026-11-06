import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { hasCurrentConsent, saveConsent } from '@/lib/consent';

// 初めて使うとき（規約を変えたとき）に、同意をとる画面。
// 規約とプライバシーポリシーのページ自体は、読めるように覆わない。
export default function ConsentGate({ children }: { children: React.ReactNode }) {
  const [ok, setOk] = useState(hasCurrentConsent());
  const [agree, setAgree] = useState(false);
  const [minor, setMinor] = useState(false);
  const { pathname } = useLocation();

  if (ok || pathname === '/terms' || pathname === '/privacy') return <>{children}</>;

  const canGo = agree;
  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[#f4efe4]">
      <div className="max-w-md w-full bg-white rounded-2xl border border-stone-200 shadow p-6 space-y-4 text-sm">
        <h1 className="font-display text-lg font-bold">はじめに、おねがい</h1>
        <p className="text-stone-700 leading-relaxed">
          このアプリは、剣道の動画と、身長・体重・体力テストなどの数値をあつかいます。
          どう使われ、どう消せるかを、次のページでご確認ください。
        </p>
        <p>
          <Link to="/terms" className="underline text-brand-700">利用規約</Link>
          <Link to="/privacy" className="underline text-brand-700">プライバシーポリシー</Link>
        </p>
        <label className="flex gap-2 items-start">
          <input type="checkbox" className="mt-1 h-4 w-4" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
          <span>利用規約とプライバシーポリシーに同意します。</span>
        </label>
        <label className="flex gap-2 items-start">
          <input type="checkbox" className="mt-1 h-4 w-4" checked={minor} onChange={(e) => setMinor(e.target.checked)} />
          <span>
            18歳未満の方の動画やデータを登録します。<b>保護者の方の同意を得ています。</b>
            <span className="block text-xs text-stone-500">（子どもの登録がある場合はチェックしてください）</span>
          </span>
        </label>
        <Button
          className="w-full h-11"
          disabled={!canGo}
          onClick={() => { saveConsent(minor); setOk(true); }}
        >
          同意して始める
        </Button>
      </div>
    </div>
  );
}
