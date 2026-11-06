import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/AuthContext';
import { api } from '@/lib/api';
import { checkComplete, withoutUnconfirmedAi } from '@/lib/labeling';

export default function LabelSubmitAction({ data, disabled = false }: { data: unknown; disabled?: boolean }) {
  const { isAdmin, isStaff } = useAuth();
  const location = useLocation();
  const [state, setState] = useState<'idle' | 'sending' | 'success' | 'error'>('idle');
  const [message, setMessage] = useState('');
  const canSend = isAdmin || isStaff;

  if (!canSend) return <p className="text-xs text-muted-foreground">スタッフのアカウントでログインすると、そのまま送れます。{' '}
    <Link className="underline font-medium" to="/login" state={{ from: `${location.pathname}${location.search}${location.hash}` }}>ログイン</Link></p>;

  const send = async () => {
    setState('sending'); setMessage('');
    try {
      let payload = data as any;
      const completeness = checkComplete(payload);
      if (!completeness.complete && !window.confirm(`抜けが${completeness.missing.length}件あります。途中データとして送りますか？`)) { setState('idle'); return; }
      payload = { ...withoutUnconfirmedAi(payload), partial: !completeness.complete };
      const result = await api<{attempt:number}>('POST', '/gt/labels', payload);
      setState('success'); setMessage(`${result.attempt}回目として送りました`);
    } catch (e: any) {
      setState('error'); setMessage(`送れませんでした: ${String(e?.message || e)}`);
    }
  };
  return <div className="space-y-1">
    <Button className="w-full" disabled={disabled || state === 'sending'} onClick={send}>
      <Send className="w-4 h-4 mr-1" />{state === 'sending' ? '送っています…' : 'アプリに送る'}
    </Button>
    {message && <p role="status" className={`text-xs ${state === 'error' ? 'text-red-700' : 'text-green-700'}`}>{message}</p>}
  </div>;
}
