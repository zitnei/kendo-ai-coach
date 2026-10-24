import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { KeyRound, Loader2 } from 'lucide-react';
import AuthLayout from '@/components/AuthLayout';
import { auth } from '@/lib/api';

export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try { await auth.forgot(email); setSent(true); }
    catch (err: any) { setError(err.message || '送れませんでした'); }
    finally { setLoading(false); }
  };

  return (
    <AuthLayout icon={KeyRound} title="パスワードを忘れた" subtitle="再設定のメールを送ります"
      footer={<Link to="/login" className="text-primary font-medium hover:underline">ログインに戻る</Link>}>
      {sent ? (
        <div className="space-y-3 text-sm">
          <p><b>{email}</b> が登録されていれば、パスワード再設定のメールを送りました。メールのリンクから新しいパスワードを決めてください（60分間有効）。</p>
          <p className="text-muted-foreground">メールが届かないときは、迷惑メールのフォルダを見るか、管理者に「仮のパスワード」を頼んでください。</p>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {error && <div className="p-3 rounded-lg bg-destructive/10 text-destructive text-sm">{error}</div>}
          <div className="space-y-2">
            <Label htmlFor="email">登録したメールアドレス</Label>
            <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="h-12" required />
          </div>
          <Button type="submit" className="w-full h-12" disabled={loading}>
            {loading ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />送っています…</> : '再設定のメールを送る'}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
