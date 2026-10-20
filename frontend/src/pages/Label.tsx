// 印付け（正解データ作り）のトップ（/label）。ログイン不要。
// 大学生のPCでも、ブラウザだけで印付けとチェックができるようにする。
import React from 'react';
import { Link } from 'react-router-dom';
import { Swords, ScanEye, ClipboardCheck, ShieldCheck, Youtube, GraduationCap, Wrench } from 'lucide-react';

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
  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="max-w-3xl mx-auto px-4 py-6 space-y-6">
        <header className="space-y-1">
          <h1 className="text-2xl font-bold">剣道AI 正解データ作り（印付け）</h1>
          <p className="text-sm text-muted-foreground">
            AIが打突や選手を正しく見つけられているかを測るために、人の目で「正解」を付けていただくページです。
            インストールは要りません。PCのブラウザ（Chrome / Edge）で開いてください。
          </p>
        </header>

        <section className="grid sm:grid-cols-2 gap-3">
          <Card to="/label/tracking" icon={ScanEye} title="① 骨格の判定（はじめての方はここから）">
            骨格の線が、試合をしている選手に乗っているかを1コマずつ答えます。80コマで5分ほど。剣道経験は要りません。
          </Card>
          <Card to="/label/strikes" icon={Swords} title="② 打突の印付け">
            動画を見ながら、打突した瞬間に「左の選手」「右の選手」を押し、分かれば技・分類・好機・残心も選びます。2分の動画で30〜45分ほど。剣道経験者向け。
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
        </section>

        <section className="border rounded-xl p-4 space-y-2 text-sm">
          <h2 className="font-bold text-base">進め方</h2>
          <ol className="list-decimal pl-5 space-y-1">
            <li>まとめ役から<b>動画</b>と<b>骨格データ（同じ名前の .json）</b>を受け取ります。</li>
            <li>①か②を開き、名前・動画・骨格を選んで印を付けます。付けるたびにこのブラウザに保存されます。</li>
            <li>終わったら「書き出す」を押し、できたファイル（<code>動画名__名前.json</code>）をまとめ役に送ります。</li>
            <li><b>同じ動画を、別の人がもう1人付けます。</b>お互いの印は見ないでください。</li>
            <li>チェック係が③で2人分を読み込み、食い違いを決めて「正解データ」を書き出します。</li>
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
