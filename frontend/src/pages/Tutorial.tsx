// チュートリアル（使い方ガイド public/guide.html）を、アプリの中（サイドのメニュー付き）で見せる
import React from 'react';

export default function Tutorial() {
  return (
    <div className="max-w-6xl mx-auto">
      <iframe
        src="/guide.html"
        title="チュートリアル（使い方ガイド）"
        className="w-full rounded-2xl border border-[#e3dac7] bg-white shadow-sm"
        style={{ height: 'calc(100vh - 7rem)', minHeight: 520 }}
      />
    </div>
  );
}
