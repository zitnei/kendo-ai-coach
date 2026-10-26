// 新規登録。親か子ども（選手）かを選ぶ。家族コードを入れると、その家族（親子）とつながる。
// 入れなければ新しい家族ができ、コードが出る（あとで親か子どもに伝えて、つないでもらう）。
import React, { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import PasswordInput from '@/components/PasswordInput';
import { Label } from '@/components/ui/label';
import { UserPlus, Loader2, Users, User as UserIcon } from 'lucide-react';
import AuthLayout from '@/components/AuthLayout';
import GoogleSignIn from '@/components/GoogleSignIn';
import { auth, pwOk, PW_HINT, idOk, ID_HINT } from '@/lib/api';
import { useAuth } from '@/lib/AuthContext';
import { safeFrom } from '@/lib/safeFrom';

export default function Register() {
  const { signedIn, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = safeFrom(location.state?.from);
  const [sp] = useSearchParams();
  const viaGoogle = sp.get('google') === '1';
  const [role, setRole] = useState<'parent' | 'child' | ''>('');
  const [name, setName] = useState(sp.get('name') || '');
  const [email, setEmail] = useState(sp.get('email') || '');
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const finish = (u: any) => { signedIn(u); navigate('/family?welcome=1'); };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!role) { setError('「親」か「子ども（選手）」を選んでください'); return; }
    if (!name.trim()) { setError('名前を入れてください'); return; }
    if (!idOk(loginId)) { setError(`IDは${ID_HINT}`); return; }
    if (!viaGoogle && !pwOk(password)) { setError(`パスワードは${PW_HINT}にしてください`); return; }
    setLoading(true);
    try {
      if (viaGoogle) {
        const idToken = sessionStorage.getItem('google_id_token') || '';
        const r = await auth.google({ id_token: idToken, role, name, login_id: loginId, family_code: code || undefined });
        if (r.needRegister) throw new Error('Google の確認からやり直してください');
        sessionStorage.removeItem('google_id_token');
        finish(r.user);
      } else {
        finish(await auth.register({ email, login_id: loginId, password, name, role, family_code: code || undefined }));
      }
    } catch (err: any) {
      setError(err.message || '登録できませんでした');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async (idToken: string) => {
    setError('');
    try {
      const r = await auth.google({ id_token: idToken });
      if (!r.needRegister) { signedIn(r.user); navigate(from, { replace: true }); return; }
      sessionStorage.setItem('google_id_token', idToken);
      navigate(`/register?google=1&email=${encodeURIComponent(r.email)}&name=${encodeURIComponent(r.name)}`, { state: { from: location.state?.from } });
    } catch (err: any) { setError(err.message || 'Google で登録できませんでした'); }
  };

  const roleButton = (r: 'parent' | 'child', label: string, note: string, Icon: any) => (
    <button type="button" onClick={() => setRole(r)}
      className={`flex-1 rounded-xl border-2 p-3 text-left transition-colors ${role === r ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/50'}`}>
      <div className="flex items-center gap-2 font-bold"><Icon className="w-4 h-4" />{label}</div>
      <div className="text-xs text-muted-foreground mt-1">{note}</div>
    </button>
  );

  if (isAuthenticated) return <Navigate replace to={from} />;

  return (
    <AuthLayout
      icon={UserPlus}
      title="新規登録"
      subtitle={viaGoogle ? `Google（${email}）で登録します` : '剣道AIコーチのアカウントを作ります'}
      footer={<>アカウントをお持ちの方は <Link to="/login" state={{ from: location.state?.from }} className="text-primary font-medium hover:underline">ログイン</Link></>}
    >
      {!viaGoogle && <GoogleSignIn onToken={handleGoogle} text="signup_with" />}
      {error && <div className="mb-4 p-3 rounded-lg bg-destructive/10 text-destructive text-sm">{error}</div>}
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2">
          <Label>あなたは</Label>
          <div className="flex gap-2">
            {roleButton('parent', '親', '子どもの分析や結果を見ます', Users)}
            {roleButton('child', '子ども（選手）', '自分の分析や結果を見ます', UserIcon)}
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="name">お名前（ひらがな・漢字も使えます）</Label>
          <Input id="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="例: 佐藤 花子" className="h-12" maxLength={30} required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="login_id">ID（ログインに使う名前）</Label>
          <Input id="login_id" value={loginId} onChange={(e) => setLoginId(e.target.value)} placeholder="例: さとうはなこ / hanako01" className="h-12" maxLength={20} autoComplete="username" required />
          <p className="text-xs text-muted-foreground">{ID_HINT}。ほかの人と同じIDは使えません。ログインのときは、メールアドレスかこのIDを入れます。</p>
        </div>
        {!viaGoogle && (
          <>
            <div className="space-y-2">
              <Label htmlFor="email">メールアドレス</Label>
              <Input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="h-12" required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">パスワード（{PW_HINT}）</Label>
              <PasswordInput id="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className="h-12" minLength={8} placeholder="例: Kendo2026" required />
            </div>
          </>
        )}
        <div className="space-y-2">
          <Label htmlFor="code">家族コード（あれば）</Label>
          <Input id="code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="例: K7Q3-XP9M" className="h-12 tracking-widest" />
          <p className="text-xs text-muted-foreground">
            親（または子ども）がもう登録していれば、その人の「家族」のページに出ているコードを入れてください。同じ家族になり、お互いの結果が見られます。
            はじめて登録する人は空のままで大丈夫です（登録したあとにコードが出ます）。
          </p>
        </div>
        <Button type="submit" className="w-full h-12 font-medium" disabled={loading}>
          {loading ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />登録しています…</> : '登録する'}
        </Button>
        <p className="text-xs text-muted-foreground">登録した内容と結果は、あなたの家族と、管理者・担当のスタッフだけが見られます。</p>
      </form>
    </AuthLayout>
  );
}
