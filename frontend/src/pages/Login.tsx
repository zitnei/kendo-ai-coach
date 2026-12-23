import React, { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import PasswordInput from '@/components/PasswordInput';
import { Label } from '@/components/ui/label';
import { LogIn, Mail, Lock, Loader2, Eye } from 'lucide-react';
import AuthLayout from '@/components/AuthLayout';
import GoogleSignIn from '@/components/GoogleSignIn';
import { auth } from '@/lib/api';
import { useAuth } from '@/lib/AuthContext';
import { safeFrom } from '@/lib/safeFrom';
import { isGuestMode, startGuestMode, endGuestMode } from '@/lib/guestMode';

export default function Login() {
  const { signedIn, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = safeFrom(location.state?.from);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const u = await auth.login(email, password);
      // ゲストで試したデータは、ログインした人のアカウントに混ぜない
      if (isGuestMode()) await endGuestMode();
      signedIn(u);
      navigate(from, { replace: true });
    } catch (err: any) {
      setError(err.message || 'ログインできませんでした');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async (idToken: string) => {
    setError('');
    try {
      const r = await auth.google({ id_token: idToken });
      if (r.needRegister) {
        // 初めての人は、親か子どもかを選んでもらう（登録の画面で続ける）
        sessionStorage.setItem('google_id_token', idToken);
        navigate(`/register?google=1&email=${encodeURIComponent(r.email)}&name=${encodeURIComponent(r.name)}`, { state: { from: location.state?.from } });
        return;
      }
      if (isGuestMode()) await endGuestMode();
      signedIn(r.user);
      navigate(from, { replace: true });
    } catch (err: any) {
      setError(err.message || 'Google でログインできませんでした');
    }
  };

  if (isAuthenticated) return <Navigate replace to={from} />;

  return (
    <AuthLayout
      icon={LogIn}
      title="ログイン"
      subtitle="剣道AIコーチにログインします"
      footer={<>はじめての方は <Link to="/register" state={{ from: location.state?.from }} className="text-primary font-medium hover:underline">新規登録</Link></>}
    >
      <GoogleSignIn onToken={handleGoogle} />
      {error && <div className="mb-4 p-3 rounded-lg bg-destructive/10 text-destructive text-sm">{error}</div>}
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="email">メールアドレス または ID</Label>
          <div className="relative">
            <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
            <Input id="email" type="text" autoComplete="username" autoFocus placeholder="メールアドレスかID"
              value={email} onChange={(e) => setEmail(e.target.value)} className="pl-10 h-12" required />
          </div>
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">パスワード</Label>
            <Link to="/forgot-password" className="text-xs text-primary hover:underline">パスワードを忘れた</Link>
          </div>
          <div className="relative">
            <Lock className="absolute left-3 top-6 -translate-y-1/2 w-4 h-4 text-muted-foreground z-10" aria-hidden="true" />
            <PasswordInput id="password" autoComplete="current-password" placeholder="パスワード"
              value={password} onChange={(e) => setPassword(e.target.value)} className="pl-10 h-12" required />
          </div>
        </div>
        <Button type="submit" className="w-full h-12 font-medium" disabled={loading}>
          {loading ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />ログインしています…</> : 'ログイン'}
        </Button>
      </form>
      <div className="mt-6 border-t border-stone-200 pt-5 text-center" data-testid="guest-entry">
        <Button type="button" variant="outline" className="w-full h-12 font-medium" onClick={() => { startGuestMode(); navigate('/home', { replace: true }); }}>
          <Eye className="w-4 h-4 mr-2" aria-hidden="true" />ログインせずに見る（ゲスト）
        </Button>
        <p className="mt-2 text-xs leading-relaxed text-stone-500">
          はじめての方・企業の方のお試し用です。見本の分析を見たり、動画を入れて試したりできます。
          ゲストで入れたデータはこの端末の中だけに保存され、ゲストを終えると消えます。
        </p>
      </div>
    </AuthLayout>
  );
}
