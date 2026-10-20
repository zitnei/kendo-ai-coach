// 家族のページ（親と子ども）。家族コードを見せ、家族の人を並べる。別の家族コードでつなぎ直せる。
import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Home, Copy, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/lib/AuthContext';
import { family, auth, ROLE_LABEL, ID_HINT, idOk, type Role } from '@/lib/api';

export default function Family() {
  const { user, refreshUser } = useAuth();
  const { toast } = useToast();
  const [sp] = useSearchParams();
  const [data, setData] = useState<Awaited<ReturnType<typeof family.get>> | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState(user?.name || '');
  const [loginId, setLoginId] = useState(user?.login_id || '');

  const load = () => family.get().then(setData).catch(() => setData({ code: null, members: [] }));
  useEffect(() => { load(); }, []);

  if (!user) return null;
  if (user.role === 'admin' || user.role === 'staff') {
    return <div className="max-w-xl mx-auto text-center py-16 text-stone-500">管理者・スタッフは家族に入りません。</div>;
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(data?.code || ''); toast({ title: '家族コードをコピーしました' }); } catch { /* 手で写してもらう */ }
  };
  const join = async () => {
    try { await family.join(code); await refreshUser(); await load(); setCode(''); toast({ title: '家族をつなぎました' }); }
    catch (e: any) { toast({ title: 'つなげませんでした', description: e.message, variant: 'destructive' }); }
  };
  const saveId = async () => {
    try { await auth.profile({ login_id: loginId }); await refreshUser(); toast({ title: 'IDを変えました' }); }
    catch (e: any) { toast({ title: '変えられませんでした', description: e.message, variant: 'destructive' }); }
  };
  const saveName = async () => {
    try { await auth.profile({ name }); await refreshUser(); toast({ title: '名前を変えました' }); }
    catch (e: any) { toast({ title: '変えられませんでした', description: e.message, variant: 'destructive' }); }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#1a2c47] to-[#0f1b30] flex items-center justify-center"><Home className="h-5 w-5 text-[#e9c87a]" /></div>
        <div>
          <h1 className="text-2xl font-bold text-stone-900">家族</h1>
          <p className="text-sm text-stone-500">{user.name} さん（{ROLE_LABEL[user.role]}）</p>
        </div>
      </div>

      {sp.get('welcome') && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          {(data?.members.length || 0) > 1
            ? <>登録できました。下の家族とつながりました。お互いの分析や結果が見られます（ほかの家族には見えません）。</>
            : <>登録できました。{user.role === 'parent' ? 'お子さん' : '親'}にも登録してもらうときは、下の<b>家族コード</b>を伝えてください。
              同じ家族になると、お互いの分析や結果が見られます（ほかの家族には見えません）。</>}
          <div className="mt-3">
            <a href="/guide.html" className="inline-block rounded-lg bg-stone-900 px-4 py-2 text-sm font-semibold text-white no-underline">使い方（チュートリアル）へ進む</a>
          </div>
        </div>
      )}

      <section className="bg-white rounded-2xl border border-stone-200 p-5 space-y-2">
        <div className="text-sm font-semibold text-stone-600">家族コード</div>
        {data ? (
          <div className="flex items-center gap-3">
            <div className="text-3xl font-bold tracking-[0.2em] text-stone-900">{data.code || '—'}</div>
            {data.code && <Button size="sm" variant="outline" onClick={copy}><Copy className="h-4 w-4 mr-1" />コピー</Button>}
          </div>
        ) : <Loader2 className="h-5 w-5 animate-spin text-stone-300" />}
        <p className="text-xs text-stone-500">このコードを知っている人は、登録のときに入れると、この家族に入れます。家族の外の人には教えないでください。</p>
      </section>

      <section className="bg-white rounded-2xl border border-stone-200 p-5">
        <div className="text-sm font-semibold text-stone-600 mb-2">家族の人</div>
        <ul className="divide-y">
          {(data?.members || []).map((m) => (
            <li key={m.id} className="py-2 flex items-center justify-between text-sm">
              <span>{m.name || '（名前なし）'}{m.login_id && <span className="ml-1 text-xs text-stone-400">ID: {m.login_id}</span>}{m.id === user.id && <span className="ml-1 text-xs text-brand-600">あなた</span>}</span>
              <span className="text-stone-500">{ROLE_LABEL[m.role as Role]}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="bg-white rounded-2xl border border-stone-200 p-5 space-y-2">
        <div className="text-sm font-semibold text-stone-600">別の家族コードでつなぐ</div>
        <p className="text-xs text-stone-500">先に登録した家族とつながっていないときに使います。</p>
        <div className="flex gap-2">
          <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="例: K7Q3-XP9M" className="tracking-widest" />
          <Button onClick={join} disabled={code.replace(/[^A-Z0-9]/g, '').length !== 8}>つなぐ</Button>
        </div>
      </section>

      <section className="bg-white rounded-2xl border border-stone-200 p-5 space-y-2">
        <div className="text-sm font-semibold text-stone-600">あなたの名前</div>
        <div className="flex gap-2">
          <Input value={name} onChange={(e) => setName(e.target.value)} />
          <Button variant="outline" onClick={saveName}>変える</Button>
        </div>
      </section>

      <section className="bg-white rounded-2xl border border-stone-200 p-5 space-y-2">
        <div className="text-sm font-semibold text-stone-600">あなたのID（ログインに使う名前）</div>
        <div className="flex gap-2">
          <Input value={loginId} onChange={(e) => setLoginId(e.target.value)} maxLength={20} placeholder="例: さとうはなこ" />
          <Button variant="outline" onClick={saveId} disabled={!idOk(loginId) || loginId === (user.login_id || '')}>変える</Button>
        </div>
        <p className="text-xs text-stone-500">{ID_HINT}</p>
      </section>
    </div>
  );
}
