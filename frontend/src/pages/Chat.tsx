// AIチャットの画面。中身は components/kendo/ChatPanel.tsx（右下のいつでも開けるチャットと同じもの）。
// おとなは「AIコーチ」、こどもモードは「けんたくん」が答える。会話は人格ごとに残り、続きから話せる。
// 答えるのは剣道AIコーチのサーバー（VPS）の Gemini。指示文と1日の回数の上限は backend/chat_ai.py。
import React from 'react';
import ChatPanel from '@/components/kendo/ChatPanel';
import { useIsKids } from '@/lib/kids';

export default function Chat() {
  const kids = useIsKids();
  return (
    <div className="max-w-3xl mx-auto">
      <ChatPanel persona={kids ? 'kenta' : 'coach'} />
    </div>
  );
}
