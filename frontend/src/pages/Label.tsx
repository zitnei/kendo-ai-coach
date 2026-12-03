// 印付け（正解データ作り）のトップ（/label）。ログイン不要。
// 社内スタッフがブラウザだけで印付けとチェックを行う。
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Swords, ScanEye, ClipboardCheck, ShieldCheck, Youtube, GraduationCap, Wrench, MapPin, BookOpen, Columns2, Crosshair, UserX, HardHat } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import CompletenessChecklist from '@/components/labeling/CompletenessChecklist';
import AssignedVideos from '@/components/labeling/AssignedVideos';
import { checkComplete } from '@/lib/labeling';

const Card = ({ to, icon: Icon, title, children }: {
  to: string; icon: React.ComponentType<{ className?: string }>; title: string; children: React.ReactNode;
}) => (
  <Link to={to} className="block border rounded-xl p-4 hover:bg-muted/50 transition-colors">
    <div className="flex items-start gap-3">
      <span className="shrink-0 w-12 h-12 rounded-xl bg-brand-100 text-brand-700 dark:bg-brand-900/40 dark:text-brand-200 flex items-center justify-center">
        <Icon className="w-7 h-7" />
      </span>
      <div className="min-w-0">
        <div className="font-bold text-base">{title}</div>
        <div className="text-sm text-muted-foreground mt-1">{children}</div>
      </div>
    </div>
  </Link>
);

export default function Label() {
  const { isAdmin } = useAuth();
  const [checked, setChecked] = useState<any>(null);
  const [checkError, setCheckError] = useState('');
  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="max-w-3xl mx-auto px-4 py-6 space-y-6">
        <header className="space-y-1">
          <h1 className="text-2xl font-bold">剣道AI 正解データ作り（印付け）</h1>
          <p className="text-sm font-semibold">社内スタッフ向け</p>
          <p className="text-sm text-muted-foreground">
            AIが打突や選手を正しく見つけられているかを測るために、人の目で「正解」を付けていただくページです。
            インストールは要りません。PCのブラウザ（Chrome / Edge）で開いてください。
          </p>
        </header>

        <AssignedVideos />

        <section className="border-y border-stone-200 py-5 space-y-3">
          <h2 className="text-lg font-bold">正解ファイルを読み込んで確かめる</h2>
          <p className="text-sm text-muted-foreground">別のPCで作ったファイルも、送る前に入力済みの項目と抜けを確認できます。</p>
          <label className="inline-flex cursor-pointer items-center rounded-md border px-3 py-2 text-sm font-medium">
            正解ファイルを読み込んで確かめる
            <input className="sr-only" type="file" accept=".json" onChange={async e=>{const f=e.target.files?.[0];if(!f)return;try{const raw=JSON.parse(await f.text());checkComplete(raw);setChecked(raw);setCheckError('');}catch(x:any){setChecked(null);setCheckError(`読み込めませんでした: ${x?.message||x}`);}}}/>
          </label>
          {checked&&<CompletenessChecklist data={checked}/>} {checkError&&<p className="text-sm text-red-700">{checkError}</p>}
        </section>

        <section className="border-y py-5 space-y-3">
          <h2 className="text-xl font-bold">はじめての方へ</h2>
          <ol className="grid sm:grid-cols-3 gap-4 text-sm">
            <li><b>1. 動画を開く</b><br />指定された動画をPCで選びます。</li>
            <li><b>2. 印を付ける</b><br />先に選手の位置、次に打突です。</li>
            <li><b>3. アプリに送る</b><br />作業画面の「アプリに送る」を押します。</li>
          </ol>
          <p className="text-sm">目安: 位置10〜15分、打突は2分動画で30〜45分。迷った時は推測せず「分からない」にしてください。</p>
          <p className="text-sm">スタッフのアカウントでログインすると、作った正解データをそのままアプリに送れます。「書き出す」はバックアップ用です。</p>
          <Link className="inline-flex items-center gap-1 rounded-lg bg-[#e8553d] px-3 py-1.5 text-sm font-bold text-white hover:bg-[#d4472f]" to="/label/tutorial">使い方（写真で説明）</Link>
          <Link className="inline-flex items-center gap-1 text-sm underline" to="/label/guide"><BookOpen className="w-4 h-4" />印刷用の手順書</Link>
        </section>

        <section className="grid sm:grid-cols-2 gap-3">
          <Card to="/label/positions" icon={MapPin} title="① 選手の位置（最初に行う）">
            約80コマで、固定の人物①②を全身の枠で囲みます。骨格JSONは任意です。
          </Card>
          <Card to="/label/strikes" icon={Swords} title="② 打突の印付け">
            動画を見ながら、打突した瞬間に「左の選手」「右の選手」を押し、分かれば技・分類・好機・残心も選びます。2分の動画で30〜45分ほど。剣道経験者向け。
          </Card>
          <Card to="/label/shinai" icon={Crosshair} title="⑥ 竹刀の先（竹刀を見つけるAIを育てる）">
            打った瞬間のコマで、左の選手・右の選手の手元（白い丸）から伸びる竹刀の先を1回押します。②の打突の印があれば、そのコマを自動で選びます。1回3〜5秒です。
          </Card>
          <Card to="/label/people" icon={UserX} title="⑦ 審判・観客（骨格の乗り移りを減らす）">
            動画から選んだ30コマで、審判や選手の近くの観客など、選手以外の人をドラッグで囲みます（審判か観客かは分けません）。AIが「この人は選手ではない」と覚えます。1本10分ほど。
          </Card>
          <Card to="/label/men" icon={HardHat} title="⑧ 面（面をかぶっているか）">
            動画から選んだ30コマで、人の頭を押して「面あり」「面なし」を付けます。AIが選手（面をかぶった人）を見分ける力を育てます。1本10分ほど。
          </Card>
          <Card to="/label/tracking" icon={ScanEye} title="補助: 既存の骨格を判定">
            骨格の線が、試合をしている選手に乗っているかを1コマずつ答えます。80コマで5分ほどです。
          </Card>
          <Card to="/label/youtube" icon={Youtube} title="②' YouTube の動画で打突の印付け">
            動画ファイルが無くても、YouTube のアドレスだけで②と同じ印を付けます。打った秒数（YouTube の時間）と中身を記録します。
          </Card>
          <Card to="/label/fix" icon={Wrench} title="骨格を直す（選手を指し直す）">
            線が審判や観客に乗り移った所で、正しい選手をタップし直すと、そこから先を追いかけ直します。直した骨格は印付けにそのまま使えます。
          </Card>
          <Card to="/label/teacher" icon={GraduationCap} title="師範の実演の正解表を確かめる">
            師範の実演動画で、音声から作った正解表の案（好機5つ・技の3種類）が合っているかを区間ごとに確かめ、打った瞬間に印を付けます。
          </Card>
          <Card to="/label/check" icon={ClipboardCheck} title="③ チェック（正解データを作る）">
            同じ動画に2人以上が付けた印を突き合わせ、食い違った所だけを見て決めます。
          </Card>
          <Link to="/label/merge" className="block rounded-xl border-2 border-[#e8553d] bg-[#e8553d]/10 p-4 transition-colors hover:bg-[#e8553d]/20">
            <div className="flex items-center gap-2 text-base font-bold text-[#c2410c]"><Columns2 className="h-5 w-5" />④ 合体して2画面で比べる<span className="rounded-full bg-[#e8553d] px-2 py-0.5 text-xs text-white">NEW</span></div>
            <div className="mt-1 text-sm text-muted-foreground">選手の位置・打突・骨格の判定・直した骨格を全部まとめて骨格を作り直し、<b>前の骨格分析</b>と<b>正解データで作った骨格分析</b>を左右に並べて、線がちゃんと選手に乗っているかを確かめます。</div>
          </Link>
          {isAdmin && <Link to="/ground-truth/all" className="block rounded-xl border-2 border-[#e8553d] bg-[#e8553d]/10 p-4 transition-colors hover:bg-[#e8553d]/20">
            <div className="flex items-center gap-2 text-base font-bold text-[#c2410c]"><ClipboardCheck className="h-5 w-5" />⑤ 正解データまとめ（管理者）<span className="rounded-full bg-[#e8553d] px-2 py-0.5 text-xs text-white">NEW</span></div>
            <div className="mt-1 text-sm text-muted-foreground">正解ファイルを全部入れて動画ごとに1つにまとめ、<b>まだできていない所</b>を出します。そこだけ直して、できたら<b>アプリ（VPS）に送ります</b>。</div>
          </Link>}
        </section>

        <section className="border rounded-xl p-4 space-y-2 text-sm">
          <h2 className="font-bold text-base">進め方</h2>
          <ol className="list-decimal pl-5 space-y-1">
            <li>まとめ役から<b>動画</b>と<b>骨格データ（同じ名前の .json）</b>を受け取ります。</li>
            <li>①か②を開き、名前・動画・骨格を選んで印を付けます。付けるたびにこのブラウザに保存されます。</li>
            <li>終わったら「アプリに送る」を押します。念のため残す場合は「書き出す」を使います。</li>
            <li><b>同じ動画を、別の人がもう1人付けます。</b>お互いの印は見ないでください。</li>
            <li>チェック係が③で2人分を読み込み、食い違いを決めて「正解データ」をアプリに送ります。</li>
          </ol>
        </section>

        <section className="border rounded-xl p-4 space-y-2 text-sm">
          <h2 className="font-bold text-base">いちばん大事な約束</h2>
          <ul className="list-disc pl-5 space-y-1">
            <li><b>迷ったら付けない／「分からない」を押す。</b>間違った印は、印が無いことより害になります。</li>
            <li>動画と骨格は<b>必ず同じ試合のもの</b>を選んでください。名前が違うと警告が出ます。</li>
            <li>途中でやめても大丈夫です。同じPC・同じブラウザ・同じ名前で開けば続きから始まります。
              別のPCで続けるときは、書き出したファイルを「続きを読み込む」で読み込んでください。</li>
          </ul>
        </section>

        <section className="border rounded-xl p-4 space-y-2 text-sm">
          <h2 className="font-bold text-base flex items-center gap-2"><ShieldCheck className="w-6 h-6" />動画の扱い</h2>
          <ul className="list-disc pl-5 space-y-1">
            <li>動画と骨格は、このPCの中で開くだけです。<b>インターネットには送りません。</b></li>
            <li>試合動画には選手が写っています。作業が終わったら、受け取った動画はPCから消してください。
              SNS や他の人への共有はしないでください。</li>
          </ul>
        </section>
      </div>
    </div>
  );
}
