import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import PasswordInput from '@/components/PasswordInput';
import { Label } from '@/components/ui/label';
import { KeyRound, Loader2 } from 'lucide-react';
import AuthLayout from '@/components/AuthLayout';
import { auth, pwOk, PW_HINT } from '@/lib/api';

export default function ResetPassword() {
  const [sp] = useSearchParams();
  const token = sp.get('token') || '';
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (pw !== pw2) { setError('2回入れたパスワードが違います'); return; }
    if (!pwOk(pw)) { setError(`パスワードは${PW_HINT}にしてください`); return; }
    setLoading(true);
    try { await auth.reset(token, pw); setDone(true); }
    catch (err: any) { setError(err.message || '再設定できませんでした'); }
    finally { setLoading(false); }
  };

  return (
    <AuthLayout icon={KeyRound} title="新しいパスワード" subtitle="新しいパスワードを決めてください"
      footer={<Link to="/login" className="text-primary font-medium hover:underline">ログインに戻る</Link>}>
      {!token ? (
        <p className="text-sm">リンクが正しくありません。もう一度「パスワードを忘れた」からやり直してください。</p>
      ) : done ? (
        <p className="text-sm">パスワードを変えました。<Link to="/login" className="text-primary underline">ログイン</Link>してください。</p>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {error && <div className="p-3 rounded-lg bg-destructive/10 text-destructive text-sm">{error}</div>}
          <div className="space-y-2">
            <Label htmlFor="pw">新しいパスワード（{PW_HINT}）</Label>
            <PasswordInput id="pw" autoComplete="new-password" minLength={8} value={pw} onChange={(e) => setPw(e.target.value)} className="h-12" required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="pw2">もう一度</Label>
            <PasswordInput id="pw2" autoComplete="new-password" minLength={8} value={pw2} onChange={(e) => setPw2(e.target.value)} className="h-12" required />
          </div>
          <Button type="submit" className="w-full h-12" disabled={loading}>
            {loading ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />変えています…</> : 'パスワードを変える'}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
