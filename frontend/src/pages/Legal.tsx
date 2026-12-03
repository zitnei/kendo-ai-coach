import React from 'react';
import { Link } from 'react-router-dom';
import { TERMS_VERSION } from '@/lib/consent';

// ★公開前に、運営者名と連絡先を入れてください（ここ1か所だけ）。
const OPERATOR = '【運営者名を入れてください】';
const CONTACT = '【連絡先メールアドレスを入れてください】';

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="max-w-3xl mx-auto bg-white/90 rounded-2xl border border-stone-200 shadow-sm p-5 sm:p-8 text-sm leading-relaxed text-stone-800">
      <h1 className="font-display text-xl font-bold mb-1">{title}</h1>
      <p className="text-xs text-stone-500 mb-5">版：{TERMS_VERSION}　運営：{OPERATOR}</p>
      <div className="space-y-5">{children}</div>
      <p className="mt-8 text-xs text-stone-500">
        <Link to="/terms" className="underline">利用規約</Link>
        <Link to="/privacy" className="underline">プライバシーポリシー</Link>
        <Link to="/my-data" className="underline">自分のデータの管理・削除</Link>
      </p>
    </div>
  );
}

const H = ({ children }: { children: React.ReactNode }) => (
  <h2 className="font-bold text-base text-stone-900 mb-1.5">{children}</h2>
);

export function Terms() {
  return (
    <Shell title="利用規約">
      <section>
        <H>1. このアプリについて</H>
        <p>剣道AIコーチ（以下「本アプリ」）は、剣道の動画から動きを読み取り、稽古の参考になる分析とコメントを出すアプリです。医療・診断を行うものではありません。</p>
      </section>
      <section>
        <H>2. 18歳未満の方の利用（保護者の方へ）</H>
        <p>18歳未満の方が使うときは、保護者の方の同意が必要です。小学生・中学生の動画や体力テストの数値を登録する場合は、保護者の方（または同意を得た道場の先生）が、この規約とプライバシーポリシーをお読みのうえ、同意してください。</p>
      </section>
      <section>
        <H>3. 動画を撮る・登録するときの決まり</H>
        <ul className="list-disc pl-5 space-y-1">
          <li>写っている全員（子どもの場合は保護者）の同意を得た動画だけを登録してください。</li>
          <li>道場や会場の撮影ルールを守ってください。</li>
          <li>他の人の動画を、本人の同意なしに登録しないでください。</li>
        </ul>
      </section>
      <section>
        <H>4. AIコメントについて</H>
        <p>AIの分析やコメントは、稽古の参考です。正確さや上達を保証するものではありません。けが・痛み・体調に関することは、必ず医師や指導者にご相談ください。審査や試合の結果を左右するものではありません。</p>
      </section>
      <section>
        <H>5. 禁止すること</H>
        <ul className="list-disc pl-5 space-y-1">
          <li>他の人を傷つける・困らせる目的での利用</li>
          <li>不適切な内容（暴力・性的な内容など）の入力や動画の登録</li>
          <li>本アプリのしくみを壊す、不正に使う行為</li>
        </ul>
      </section>
      <section>
        <H>6. データの削除</H>
        <p>登録したデータは、いつでも本人または保護者が「<Link to="/my-data" className="underline">自分のデータの管理・削除</Link>」から消せます。</p>
      </section>
      <section>
        <H>7. 変更と連絡先</H>
        <p>この規約を変えるときは、アプリ内でお知らせし、もう一度同意をいただきます。お問い合わせ：{CONTACT}</p>
      </section>
    </Shell>
  );
}

export function Privacy() {
  return (
    <Shell title="プライバシーポリシー">
      <section>
        <H>1. 集める情報</H>
        <ul className="list-disc pl-5 space-y-1">
          <li><b>選手の情報</b>：名前（ニックネームで構いません）、年齢、身長・体重、段位、剣道歴、利き手、けがの履歴、メモ</li>
          <li><b>動画と骨格のデータ</b>：撮影した動画（顔や体が写ります）と、そこから読み取った関節の位置</li>
          <li><b>体力テストの数値、心の自己チェックの答え</b></li>
          <li><b>分析の結果</b>：点数、AIが作ったコメント</li>
          <li><b>AIチャットの質問</b></li>
          <li><b>ログイン情報</b>：メールアドレス（ログインしたときのみ）</li>
        </ul>
      </section>
      <section>
        <H>2. 使いみち</H>
        <p>分析・成長の記録・AIコメントの作成のためだけに使います。広告には使いません。第三者に販売しません。</p>
      </section>
      <section>
        <H>3. どこに保存されるか</H>
        <ul className="list-disc pl-5 space-y-1">
          <li><b>動画と骨格データ</b>：お使いの端末の中（ブラウザ内）にだけ保存します。サーバーには送りません。</li>
          <li><b>選手の情報・分析の点数など</b>：ログインした場合はサーバーに、ログインしない場合は端末の中に保存します。</li>
          <li><b>AIコメント・AIチャット</b>：コメントやお返事を作るため、点数などの事実や質問の文章を、本アプリのサーバーを通じて外部のAIサービス（Google Gemini）に送ります。動画そのものは送りません。</li>
        </ul>
      </section>
      <section>
        <H>4. 保存する期間</H>
        <p>本人または保護者が消すまで保存します。ただし、ログインして1年間使われていないアカウントのデータは、削除の対象とします。端末内の動画は、ブラウザのデータを消すとなくなります。</p>
      </section>
      <section>
        <H>5. 消す方法</H>
        <p>「<Link to="/my-data" className="underline">自分のデータの管理・削除</Link>」で、動画・選手・分析・体力テストなどを自分で消せます。保護者の方から「消してほしい」とご連絡をいただいたときも、同じ方法で、または運営が対応します（{CONTACT}）。</p>
      </section>
      <section>
        <H>6. 子どものデータの扱い</H>
        <p>18歳未満の選手のデータは、保護者の同意のもとで預かります。お子さまの名前は、ニックネームや下の名前だけでも使えます。ご家族・指導者以外に見られないよう、共有の設定は慎重にしてください。</p>
      </section>
      <section>
        <H>7. 問い合わせ</H>
        <p>{OPERATOR}　{CONTACT}</p>
      </section>
    </Shell>
  );
}
