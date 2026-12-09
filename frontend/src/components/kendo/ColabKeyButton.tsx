// Colab の鍵を作る・消すボタン（管理者・スタッフだけに出す）。
// 鍵は Colab が学習の答えをサーバーへ直接送るためだけのもの（ログインはできない）。作ったときに1回だけコピーできる。
import { useEffect, useState } from 'react';
import { KeyRound } from 'lucide-react';
import { colabKey } from '@/lib/api';
import { useAuth } from '@/lib/AuthContext';

export default function ColabKeyButton() {
  const { user } = useAuth();
  const allowed = user?.role === 'admin' || user?.role === 'staff';
  const [st, setSt] = useState<{ has_key: boolean; last_used: string | null } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { if (allowed) colabKey.status().then(setSt).catch(() => setSt(null)); }, [allowed]);
  if (!allowed) return null;

  const make = async () => {
    if (st?.has_key && !window.confirm('新しい鍵を作ると、今の鍵は使えなくなります。作りますか？')) return;
    try {
      const { key } = await colabKey.create();
      try { await navigator.clipboard.writeText(key); setMsg('鍵をコピーしました。Colab の左の「鍵」マーク（シークレット）で、名前を KENDO_COLAB_KEY にして貼り付け、「ノートブックからのアクセス」をオンにしてください。この鍵はもう表示できません。'); }
      catch { window.prompt('この鍵をコピーして、Colab のシークレット KENDO_COLAB_KEY に貼り付けてください（もう表示できません）', key); setMsg('鍵を作りました。'); }
      setSt({ has_key: true, last_used: null });
    } catch (e) { setMsg(`鍵を作れませんでした: ${e instanceof Error ? e.message : String(e)}`); }
  };
  const remove = async () => {
    if (!window.confirm('Colab の鍵を消しますか？ Colab から答えが送れなくなります（あとで作り直せます）。')) return;
    try { await colabKey.remove(); setSt({ has_key: false, last_used: null }); setMsg('鍵を消しました。'); }
    catch (e) { setMsg(`消せませんでした: ${e instanceof Error ? e.message : String(e)}`); }
  };
  return (
    <div className="space-y-1" data-testid="colab-key">
      <div className="flex flex-wrap items-center gap-1.5">
        <button onClick={make} className="flex h-8 items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 font-medium">
          <KeyRound className="h-3.5 w-3.5" />{st?.has_key ? 'Colab の鍵を作り直す' : 'Colab の鍵を作る'}
        </button>
        {st?.has_key && <button onClick={remove} className="h-8 rounded-lg border border-stone-300 bg-white px-2.5 text-stone-600">鍵を消す</button>}
        {st?.has_key && <span className="text-stone-500">{st.last_used ? `最後に答えが届いた日時: ${st.last_used.slice(0, 16).replace('T', ' ')}` : '鍵はあります（まだ答えは届いていません）'}</span>}
      </div>
      {msg && <p className="text-stone-600">{msg}</p>}
      <p className="text-[11px] text-stone-500">鍵を Colab に入れておくと、学習が終わったときに答えがこのアプリへ自動で届きます（読み込みのボタンを押さなくてよい）。鍵でできるのは答えを送ることだけです。</p>
    </div>
  );
}
