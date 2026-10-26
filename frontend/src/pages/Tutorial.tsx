// チュートリアル（サイドの「チュートリアル」）。アプリの全部の機能を、画面の写真と番号つきで、小学生にも分かるように案内する。
// 章ごとに分け、1ステップ＝1枚。上は短いやさしい説明（lines）、下は「できること」（その画面のボタン・機能を全部）。
// 「やってみる」でその画面に飛べる。立場（親・子ども／管理者・スタッフ）で一部のステップを出し分ける。
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Sparkles, LayoutDashboard, KeyRound, House, Users, IdCard, FileText, Wand2, Camera, SlidersHorizontal,
  Brain, Dumbbell, Film, Play, ListChecks, Trophy, ScanEye, Swords, CalendarCheck, Video, Presentation,
  Scroll, PersonStanding, Lightbulb, MessageCircle, ClipboardList, ShieldCheck, Tags, Lock, PartyPopper,
  ChevronLeft, ChevronRight, Upload, type LucideIcon,
} from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import Kenta from '@/components/kendo/Kenta';
import { SHOTS } from '@/lib/tutorialShots';

type Step = {
  key: string;
  chapter: string;
  icon: LucideIcon;
  color: string;
  title: string;
  lines: string[];                               // やさしい説明（短く）
  can?: string[];                                // できること（その画面の機能を全部）
  menu?: { label: string; icon: LucideIcon };    // 左のメニューのどれを押すか
  go?: { to: string; label: string };            // 「やってみる」の行き先
  parent?: string;                               // おうちの方へ
  roles?: string[];                              // この立場の人にだけ出す
};

const CHAPTERS = ['はじめに', '家族と選手', '動画で分析', '結果を見る', 'お手本と学び', 'AIとみんな', '管理者・スタッフ', 'さいごに'];

const STEPS: Step[] = [
  // ---- はじめに ----
  {
    key: 'start', chapter: 'はじめに', icon: Sparkles, color: 'bg-amber-500', title: '剣道AIコーチって なに？',
    lines: [
      '稽古や試合の動画を入れると、AIが体の動き（骨格）を読み取ります。',
      '「心・技・体」の3つで、いまの自分がわかります。',
      'AIコーチが、よいところと、次にがんばることを教えてくれます。',
    ],
    can: [
      '技：動画の骨格から、構え・振りかぶり・打突などを点数にし、八段のお手本と比べます。',
      '心：「心の自己チェック（52問）」や「メンタル12項目」で、心の強みと伸びしろがわかります。',
      '体：「新体力テスト」の記録から、点数・体力年齢・A〜Eの評価を出し、全国平均と比べます。',
      'AIコーチのコメントと、その人に合った練習メニューが出ます。',
    ],
    parent: '動画と結果は、ご家族と、管理者・担当のスタッフだけが見られます。ほかの家族には見えません。',
  },
  {
    key: 'screen', chapter: 'はじめに', icon: LayoutDashboard, color: 'bg-stone-600', title: '画面の見かた',
    lines: [
      '左がメニューです。行きたいページの名前を押します。',
      'スマホでは、メニューは絵だけになります。絵は名前と同じです。',
      '右上に、あなたの名前と立場（親・子どもなど）が出ます。',
    ],
    can: [
      '左上のロゴを押すと「ホーム」にもどります。',
      '右上の「こども」を押すと、小学生向けのかわいい見た目になります。「おとな」を押すと元にもどります（この端末に覚えます）。こどもモードでも「デザイン」で色を選べます（金＝おひさま、黒＝よぞら、加賀五彩）。',
      '「デザイン」ボタンで、画面の色を「元の色・金・黒・加賀五彩」から選べます（この端末に覚えます）。',
      '右上の ⇥ マークで ログアウト します。',
      '「家族」は親と子どもだけ、「管理者」は管理者だけに出ます。',
    ],
    go: { to: '/home', label: 'ホームを開く' },
  },
  {
    key: 'login', chapter: 'はじめに', icon: KeyRound, color: 'bg-slate-600', title: 'ログインとアカウント',
    lines: [
      'ログインは「メールアドレス」か「ID」と、パスワードで入ります。',
      'パスワードは8文字以上で、英字と数字と、大文字を1つ以上入れます。',
      'パスワードを忘れたら、ログイン画面の「パスワードを忘れた」を押します。',
    ],
    can: [
      'パスワードのらんの右にある「目」のマークを押すと、入れた文字が見えます（もう一度押すと かくれます）。',
      'IDと名前には、ひらがな・カタカナ・漢字も使えます。',
      '名前とIDは、あとから「家族」のページで変えられます。',
      'メールが届かないときは、管理者に「仮のパスワード」を決めてもらえます。',
      'ログインしないで使うと、結果はその端末の中だけに残ります（あとでログインすると引きつがれます）。',
    ],
  },

  // ---- 家族と選手 ----
  {
    key: 'family', chapter: '家族と選手', icon: House, color: 'bg-emerald-500', title: '家族をつなごう',
    roles: ['parent', 'child'],
    menu: { label: '家族', icon: House },
    lines: [
      '「家族」のページに、家族コード（例: K7Q3-XP9M）が出ています。',
      '親と子どもが同じコードでつながると、おたがいの結果が見られます。',
      'あとから登録する人は、登録のときにこのコードを入れます。',
    ],
    can: [
      '「コピー」で家族コードをコピーできます。',
      '「家族の人」に、つながっている人の名前・ID・立場がならびます。',
      '「別の家族コードでつなぐ」で、あとから家族に入れます。',
      '「あなたの名前」「あなたのID」を変えられます。',
    ],
    parent: '家族コードは、家族の外の人には教えないでください。',
    go: { to: '/family', label: '家族のページを開く' },
  },
  {
    key: 'player', chapter: '家族と選手', icon: Users, color: 'bg-violet-500', title: '選手を登録しよう',
    menu: { label: '選手管理', icon: Users },
    lines: [
      '子ども（選手）として登録すると、自分の選手カードが自動でできます。',
      '「新規登録」を押すと、選手カードを作れます。名前だけでもOKです。',
      '身長・体重・段位などを入れるほど、その人に合った分析になります。',
    ],
    can: [
      '入れられること：名前・段位・身長・体重・年齢・性別・剣道経験年数・利き手・得意な技・課題・怪我の履歴。',
      '身長と体重を入れると、BMIが自動で出ます。',
      '管理者は、上のプルダウン「表示する選手（管理者）」で選手を切りかえられます。',
    ],
    go: { to: '/players', label: '選手管理を開く' },
  },
  {
    key: 'card', chapter: '家族と選手', icon: IdCard, color: 'bg-violet-500', title: '選手カードで できること',
    menu: { label: '選手管理', icon: Users },
    lines: [
      'カードには、身長・体重・年齢・BMIと、心・体の記録が出ます。',
      '「アップロード（骨格分析）」で、その選手の動画をすぐ入れられます。',
      '「心技体の結果」で、その選手のまとめ（カルテ）が開きます。',
    ],
    can: [
      'えんぴつの絵で 編集、ごみ箱の絵で 削除 します。',
      '「心 ○%」「体 ○点・A〜E」のしるしで、答えたかどうかがわかります（まだなら「未回答」）。',
      '得意な技（強み）と課題を入れていれば、カードに出ます。',
    ],
    go: { to: '/players', label: '選手管理を開く' },
  },
  {
    key: 'karte', chapter: '家族と選手', icon: FileText, color: 'bg-violet-500', title: '心技体の結果（カルテ）',
    lines: [
      '選手ひとりの「心・技・体」を、1まいにまとめたページです。',
      '「印刷」ボタンで、紙にできます。',
      '「期間」で、見たい月の分析だけにしぼれます。',
    ],
    can: [
      '心：心の自己チェックの結果とAIコーチのことば。',
      '技：動画（3本まで）、AIの分析、八段のお手本・古文書、課題（低い3つ）、試合分析。',
      '体：新体力テストの結果（小学生・中高生・一般）とAIのことば。',
      '右の「総合評価」に、心・技・体の点数と総合点が出ます。3つそろうと練習メニューも出ます。',
    ],
    go: { to: '/players', label: '選手管理から開く' },
  },
  {
    key: 'demo', chapter: '家族と選手', icon: Wand2, color: 'bg-fuchsia-500', title: 'サンプルとデモで ためす',
    lines: [
      '「（例）」がついた選手は、使い方を見せるための見本です。',
      '「デモを作る」で、心・技・体がそろった見本の選手を作れます。',
    ],
    can: [
      'デモは、小学生・中学生・高校生・一般と、男子・女子を選んで作ります。',
      '「分析一覧」の「本格分析（サンプル選手）」（小太郎・三郎・小次郎）は、「骨格分析」を押すと本物の流れを試せます。',
      '見本の点数は、それらしく作ったもので、本物の選手の記録ではありません。',
    ],
    go: { to: '/players', label: '選手管理を開く' },
  },

  // ---- 動画で分析 ----
  {
    key: 'shoot', chapter: '動画で分析', icon: Camera, color: 'bg-sky-500', title: '動画の とりかた',
    lines: [
      '横から とろう。頭から足まで、ぜんぶ入るように。',
      'スマホは動かさないで、明るい場所で。',
      '長さは30秒〜3分くらい。2人で打ち合う動画もOK（2人まで）。',
    ],
    can: [
      '審判やほかの人が前を横切ると、選手を見失うことがあります。',
      '2人が重なっているところは、骨格を「推定」や「見えない」として出します（まちがった線は出しません）。',
    ],
    parent: '三脚や台に置いてとると、骨格がきれいに読み取れます。動画はこの端末の中だけで使い、ほかの人には送りません。',
  },
  {
    key: 'setup', chapter: '動画で分析', icon: SlidersHorizontal, color: 'bg-orange-500', title: 'アップロード：はじめの設定',
    menu: { label: '動画アップロード', icon: Upload },
    lines: [
      '「年齢区分」で、大人か子供（小学生以下）を選びます。',
      '「技」で、面・小手・胴・突きを選びます。わからなければ「選択しない」でOK。',
      '「骨格モデル」は、ふつうは「バランス」のままで大丈夫です。',
    ],
    can: [
      '技を選ぶと、その技の八段のお手本と比べます。',
      '骨格モデル：超軽量・軽量・バランス・高精度・最高精度（★の数が 正確さ と 速さ）。',
      '選手管理から来たときは、上に「選手: ○○ さん」と出ます。「選択を外す」でやめられます。',
    ],
    go: { to: '/upload', label: '動画アップロードを開く' },
  },
  {
    key: 'mind', chapter: '動画で分析', icon: Brain, color: 'bg-pink-500', title: '心のチェック（入れなくてもOK）',
    menu: { label: '動画アップロード', icon: Upload },
    lines: [
      '面をつけていると、心は動画ではわかりません。だから質問に答えます。',
      '「心の自己チェック（52問）を開く」で答えると、記録に残ります。',
      '答えたあとの「受検コード」を入れて「取り込む」を押します。',
    ],
    can: [
      '52問の結果は、ねばり強さ・攻める気持ち・落ち着き・自信と決断・読みと工夫・仲間と礼 の6つで出ます。',
      '「この端末だけで答える」は、記録に残さずに答えられます。',
      '12項目の簡単版：「Googleフォーム」「共有ドライブから取り込む」「回答（CSV）を取り込む」「その場で答える」（1〜5で答える）。',
      '答えがない項目は「判定不能」と出ます。答えを取り込むと、動画があればそのまま分析が始まります。',
    ],
    go: { to: '/upload', label: '動画アップロードを開く' },
  },
  {
    key: 'body', chapter: '動画で分析', icon: Dumbbell, color: 'bg-lime-600', title: '体のチェック（新体力テスト）',
    menu: { label: '動画アップロード', icon: Upload },
    lines: [
      '学校でやる「新体力テスト」の記録を入れると、体の点数が出ます。',
      '測ったままの数字を入れればOK。計算はアプリがします。',
    ],
    can: [
      '「新体力テストの記録シートを開く」で入れると記録に残ります。「受検コード」で取り込めます。',
      'ここで直接入れることもできます：名前・年齢（4月1日時点）・性別・測定日と、握力・上体起こし・長座体前屈・反復横とび・50m走・立ち幅とび・ボール投げ・持久走など。',
      '合計点・体力年齢・総合評価（A〜E）が出ます。「この記録を分析に使う」で保存します。',
      '6〜64歳に対応。文部科学省の表で点数を出します。',
    ],
    go: { to: '/upload', label: '動画アップロードを開く' },
  },
  {
    key: 'video', chapter: '動画で分析', icon: Film, color: 'bg-orange-500', title: '動画を入れて 選手をえらぶ',
    menu: { label: '動画アップロード', icon: Upload },
    lines: [
      '「クリックして動画を選択」を押して、動画を選びます（何本でもOK）。',
      '右の「追加した動画」に出ます。名前やタイトルを入れておくと わかりやすいです。',
      '止めた動画の中で選手をタップすると、その人を分析します（2人まで）。',
    ],
    can: [
      'タップしなければ、AIが自動で選手を選びます。「選択解除」でやり直せます。',
      '「骨格を抽出」で、骨格の線を先に出せます（あとの分析で自動でもやります）。',
      '「残り約○分」と出ます。うまくいかないときは「再試行」を押します。',
      '× で動画を取り消せます。',
    ],
    go: { to: '/upload', label: '動画アップロードを開く' },
  },
  {
    key: 'run', chapter: '動画で分析', icon: Play, color: 'bg-orange-600', title: '分析スタート！',
    menu: { label: '動画アップロード', icon: Upload },
    lines: [
      '「○件を骨格から分析する」を押します。',
      '終わると、自動で結果のページが開きます。',
    ],
    can: [
      '左の選手（選手①）と右の選手（選手②）を、それぞれ分析します。',
      '心のチェック・体力テストを入れていれば、いっしょに入ります。',
      '技を選んでいれば、八段のお手本と比べます。',
      '動画と骨格は、この端末の中に残ります（ほかの端末で結果を開くと、動画は出ません）。',
    ],
    go: { to: '/upload', label: '動画アップロードを開く' },
  },

  // ---- 結果を見る ----
  {
    key: 'list', chapter: '結果を見る', icon: ListChecks, color: 'bg-rose-500', title: '分析一覧',
    menu: { label: '分析一覧', icon: ListChecks },
    lines: [
      'これまでの結果がならびます。押すと、くわしい結果が開きます。',
      '上のカードに、総合・心・技・体の いちばん新しい点数と、前からの上がり下がり（↑↓）が出ます。',
      '2回以上やると「スコア推移」のグラフで、伸びがわかります。',
    ],
    can: [
      '「すべて・大人・子供」のタブで分けて見られます。',
      'えんぴつの絵で名前を変え、ごみ箱の絵で消せます。',
      '「リセット」は、全部の分析を消します（気をつけて！）。',
    ],
    go: { to: '/analyses', label: '分析一覧を開く' },
  },
  {
    key: 'score', chapter: '結果を見る', icon: Trophy, color: 'bg-rose-500', title: '結果①：点数とAIコーチ',
    lines: [
      'いちばん上に「総合スコア」（100点まん点）が出ます。',
      '心・技・体のそれぞれの点数と、その理由が出ます。',
      '「AIコーチコメント（総合）」に、アドバイスが出ます。',
    ],
    can: [
      '心：52問の結果（いちばん高い・低い領域）、心理的競技能力診断（表と図）、メンタル12項目、AIコーチ（メンタル）。',
      '技：骨格分析の項目ごとの点数。',
      '体：総合評価A〜E・体力年齢・項目ごとの記録と全国平均。',
      '入れていない分野は「未入力」。総合点は、入っている分野の平均です。',
    ],
    go: { to: '/analyses', label: '分析一覧を開く' },
  },
  {
    key: 'compare', chapter: '結果を見る', icon: ScanEye, color: 'bg-rose-500', title: '結果②：お手本と くらべる',
    lines: [
      '「良いところ・よくないところ」が、八段の基準で数字になって出ます。',
      '「お手本・古文書と見比べる」で、八段のお手本・昔の名人の教え・あなたの動きを ならべて見られます。',
    ],
    can: [
      '「お手本との比較」：一致度と、構え・振りかぶり・打突ごとのバーとヒント。',
      '八段のお手本は「参考サイトで見る」で動画も見られます。',
      'スライド資料があれば「このスライドを見る」で大きく開きます。',
      '「骨格の取得精度」：骨格がとれたか、重なって見えないかなどを、選手ごとに出します。',
    ],
    go: { to: '/analyses', label: '分析一覧を開く' },
  },
  {
    key: 'match', chapter: '結果を見る', icon: Swords, color: 'bg-rose-600', title: '結果③：試合の分析',
    lines: [
      '試合の動画なら、2人の選手それぞれのことがわかります（動画からの推定です）。',
      '何回打ったか、どんな技か、どのチャンスで打ったかが出ます。',
    ],
    can: [
      'できていたことチェック。',
      '4つの争い：中心・距離・タイミング・心。',
      '技の3分類（仕掛け技・応じ技・引き技）× 面・小手・胴。',
      '打突の好機（5つのチャンス）：出頭・居つき・受け止め・打った後・下がり。',
      '5つの力：観る力・攻める力・打つ力・決める力・守る力。',
      '「選手別カウント（左右）」の表と、「選手の顔（自動検出）」。わからないところは「判定困難」と出ます。',
    ],
    go: { to: '/analyses', label: '分析一覧を開く' },
  },
  {
    key: 'menu', chapter: '結果を見る', icon: CalendarCheck, color: 'bg-rose-500', title: '練習メニュー',
    lines: [
      '結果のいちばん下に、あなただけの練習メニューが出ます。',
      'がんばるところ・おすすめの練習・1週間の予定・コーチからのアドバイス。',
    ],
    can: [
      'おすすめ練習ドリルには、セット数と回数（頻度）がついています。',
      '先生（管理者・スタッフ）が「指導者の補足コメント」を付けていれば、練習メニューとAIコメントの下に出ます。選手とおうちの人は読むだけです。',
    ],
    go: { to: '/analyses', label: '分析一覧を開く' },
  },

  // ---- お手本と学び ----
  {
    key: 'ref', chapter: 'お手本と学び', icon: Video, color: 'bg-indigo-500', title: 'お手本動画',
    menu: { label: 'お手本動画/スライド資料', icon: Video },
    lines: [
      '八段の先生のお手本動画が見られます。',
      '「強豪校・監督」のタブでは、強い大学・高校の稽古や試合が見られます。',
    ],
    can: [
      '「お手本動画」：先生ごと、「大会・審査」（八段選抜大会・八段審査など）ごとに見られます。',
      '「強豪校・監督」：大学・高校・監督ごと。稽古・試合・紹介・話・ニュースでしぼれます。',
      '親と子どもは「わたしの師匠動画」のタブで、自分の先生や目標の選手の動画（ファイルか YouTube）を登録できます。見られるのは自分の家族だけです。',
      '管理者は「新規登録」で、お手本動画やスライドを登録できます（タイトル・段位・技・先生の名前・URL・ファイル）。',
      '登録した動画は「基準テンプレを作成」で、八段のお手本として比べる基準にできます（管理者）。',
    ],
    go: { to: '/reference-videos', label: 'お手本を開く' },
  },
  {
    key: 'slide', chapter: 'お手本と学び', icon: Presentation, color: 'bg-indigo-500', title: 'スライド資料',
    menu: { label: 'お手本動画/スライド資料', icon: Video },
    lines: [
      '「スライド資料」のタブで、剣道の勉強のスライドが見られます。',
      'カードを押すと、画面いっぱいに開きます。',
    ],
    can: ['← → で ページをめくり、Esc で閉じます。'],
    go: { to: '/reference-videos', label: 'お手本を開く' },
  },
  {
    key: 'kengo', chapter: 'お手本と学び', icon: Scroll, color: 'bg-yellow-700', title: '剣豪・古文書',
    menu: { label: '剣豪・古文書', icon: Scroll },
    lines: [
      '宮本武蔵など、むかしの名人のお話と教えが読めます。',
      '名人が残した本（古文書・兵法書）も紹介しています。',
    ],
    can: [
      '宮本武蔵・柳生宗矩・柳生石舟斎・上泉信綱・塚原卜伝・伊東一刀斎・沢庵 の7人。',
      'エピソード・心得・残っている古文書と、「もっと知る（外部サイト）」のリンク。',
      '「お手本動画/スライド資料」の「剣豪・古文書」タブからも見られます。',
    ],
    go: { to: '/kengo', label: '剣豪・古文書を開く' },
  },
  {
    key: 'byage', chapter: 'お手本と学び', icon: PersonStanding, color: 'bg-yellow-600', title: 'イラストでわかる年代別剣道',
    menu: { label: 'イラストでわかる年代別剣道', icon: PersonStanding },
    lines: [
      '小学生・中学生・高校生・一般で、練習のポイントを絵で見られます。',
      '絵の 1〜9 の番号を押すと、大きくなって説明が出ます。',
    ],
    can: [
      '説明には「稽古でやってみよう」がついています。← → でとなりの番号へ。',
      '「絵を大きく表示」で、絵ぜんたいを大きく見られます。',
      '年代ごとの決まり（竹刀の長さ・重さ、試合時間、突き、段位）の表もあります。',
    ],
    go: { to: '/by-age', label: '年代別剣道を開く' },
  },
  {
    key: 'trivia', chapter: 'お手本と学び', icon: Lightbulb, color: 'bg-amber-500', title: '豆知識とホーム',
    menu: { label: '豆知識', icon: Lightbulb },
    lines: [
      '「豆知識」で、剣道の ちょっとした知識が読めます。',
      '「ホーム」にも、剣豪の教えと豆知識が日がわりで出ます。',
    ],
    can: [
      'ホームの「別の豆知識」で、ほかの豆知識が出ます。',
      'ホームの大きなボタンから、よく使うページにすぐ行けます。',
      '「彩士館 公式サイト」へのリンクもあります。',
    ],
    go: { to: '/trivia', label: '豆知識を開く' },
  },

  // ---- AIとみんな ----
  {
    key: 'chat', chapter: 'AIとみんな', icon: MessageCircle, color: 'bg-teal-500', title: 'AIチャット',
    menu: { label: 'AIチャット', icon: MessageCircle },
    lines: [
      '剣道のことを、AIコーチに質問できます。',
      '下の らんに書いて、Enter か 送信ボタンで送ります。',
      '1日に聞ける回数に かぎりがあります（「今日あと○回」と出ます）。',
    ],
    can: [
      '質問の例のボタン：「面打ちのコツを教えて」「初心者向けの練習メニューは？」「試合で緊張しない方法は？」「有効打突の条件は？」。',
      'どの画面でも、右下の「AIに質問」（こどもモードは「けんたくんに きく」）を押すと、チャットが開きます。もう一度押すと閉じます。',
      'こどもモードでは「けんたくん」が、小学生向けのやさしい言葉で答えます。',
      'ログインしていれば、会話はあなた専用に残り、次に開いたときも続きから話せます。「覚えてほしいこと」に書いたことも、毎回AIに伝わります。',
      'Shift + Enter で改行できます。「リセット」で会話をはじめからにします。',
      'AIの答えは まちがうこともあります。大事なことは先生に たしかめましょう。',
    ],
    go: { to: '/chat', label: 'AIチャットを開く' },
  },
  {
    key: 'proposal', chapter: 'AIとみんな', icon: ClipboardList, color: 'bg-stone-500', title: '提案',
    menu: { label: '提案', icon: ClipboardList },
    lines: [
      '「こうなったら使いやすい」と思ったら、「提案する」から書けます。',
      'ほかの人の提案に、コメントをつけられます。',
    ],
    can: [
      '題名・内容・提案者の名前を入れて「提案を出す」。',
      '状態（提案中・検討中・採用・見送り）を選べて、状態ごとにしぼって見られます。',
      '「コメント」を開いて、名前と文を入れて「コメントする」。',
      '提案やコメントを消せるのは、出した（書いた）本人と管理者だけです。',
    ],
    go: { to: '/proposals', label: '提案を開く' },
  },

  // ---- 管理者・スタッフ ----
  {
    key: 'admin', chapter: '管理者・スタッフ', icon: ShieldCheck, color: 'bg-emerald-600', title: '管理者のページ',
    roles: ['admin'],
    menu: { label: '管理者', icon: ShieldCheck },
    lines: [
      '「利用者」「スタッフ」「家族」「利用状況」の4つのタブがあります。',
      '「利用者」で、立場（管理者・スタッフ・親・子ども）を変えられます。',
      'スタッフは「スタッフ」のタブにまとまっています。「スタッフを追加」で作り、担当の選手を選びます。',
    ],
    can: [
      '「利用者を追加」で、立場（親・子ども・管理者）を選んで、アカウントを作れます。最初のパスワードは本人に直接伝えます。',
      '「利用者」のタブでは、「すべて・管理者・親・子ども」のボタンで、立場ごとにしぼって見られます。',
      '名前・ID・メール・家族コードで探せます。',
      '「くわしく」：家族コードでつなぎ直す・担当の選手・IDを変える・仮のパスワードを決める・アカウントを消す（選手カードと分析は残ります）。',
      '「停止」で、その人をログインできなくします（データは消えません）。「再開」でもとにもどります。',
      '「家族」タブ：家族ごとの人と選手カード。「利用状況」タブ：人数や分析の数。',
      '自分の立場は変えられません。',
    ],
    go: { to: '/admin', label: '管理者のページを開く' },
  },
  {
    key: 'staff', chapter: '管理者・スタッフ', icon: Users, color: 'bg-emerald-600', title: 'スタッフの見え方',
    roles: ['admin', 'staff'],
    lines: [
      'スタッフは、管理者が割り当てた「担当の選手」だけが見られます（情報・点数・成長の記録）。',
      '分析結果のAIコメントと練習メニューの下に、「指導者の補足コメント」を書けます。選手とおうちの人も読めます。',
    ],
    can: [
      '担当の選手の動画を入れて分析し、結果を見られます。',
      '補足コメントは、書いた本人があとから直したり消したりできます（管理者はすべて直せます）。',
      '担当を変えたいときは、管理者に頼んでください。',
    ],
    go: { to: '/players', label: '選手管理を開く' },
  },
  {
    key: 'label', chapter: '管理者・スタッフ', icon: Tags, color: 'bg-emerald-700', title: '正解データづくり（/label）',
    roles: ['admin', 'staff'],
    lines: [
      'AIの正しさを測るための「正解データ」を、人の目で作るページです（大学生などにお願いします）。',
      'メニューにはありません。アドレス /label から開きます。ログインはいりません。',
    ],
    can: [
      '① 骨格の判定：骨格が正しい選手についているかを80コマで判定。',
      '② 打突の印付け：打った瞬間・技・分類・好機・残心に印をつける（YouTube の動画でもできる）。',
      '骨格を直す：選手を指し直して、骨格を追い直す。',
      '師範の実演の正解表を確かめる。',
      '③ チェック：2人以上の答えをくらべて、正解データを作る。動画はその人のPCの中で開くだけです。',
    ],
  },

  // ---- さいごに ----
  {
    key: 'safe', chapter: 'さいごに', icon: Lock, color: 'bg-slate-600', title: '安心して使うために',
    lines: [
      'パスワードと家族コードは、ほかの人に教えないでください。',
      '使い終わったら、右上の ⇥ マークでログアウトしましょう。',
      'こまったら、管理者に聞いてください。',
    ],
    can: [
      'ほかの家族の動画や結果は見えません。見られるのは、家族と、管理者・担当のスタッフだけです。',
      '動画そのものは、この端末の中に残ります。',
    ],
  },
  {
    key: 'done', chapter: 'さいごに', icon: PartyPopper, color: 'bg-amber-500', title: 'じゅんび OK！',
    lines: [
      'やることは「動画をとる → 入れる → 結果を見る」のくり返しです。',
      '続けるほど、うまくなったところが 見えてきます。',
      'このチュートリアルは、左の「チュートリアル」からいつでも見られます。',
    ],
    go: { to: '/upload', label: 'さっそく動画を入れる' },
  },
];

// どのステップに、どの画面の写真を出すか（public/tutorial-img/〇〇.jpg）
const SHOT_OF: Record<string, string[]> = {
  screen: ['screen'], login: ['login', 'register'], family: ['family'], player: ['player-form'], card: ['players'],
  karte: ['karte'], demo: ['sample'], setup: ['upload-setup'], mind: ['mind'], body: ['body'], video: ['video'],
  list: ['list', 'history'], score: ['score'], compare: ['compare'], match: ['match'], menu: ['menu'],
  ref: ['ref'], slide: ['slide'], kengo: ['kengo'], byage: ['byage'], trivia: ['home', 'trivia'],
  chat: ['chat'], proposal: ['proposal'], admin: ['admin'], label: ['label'],
};

// けんたくんのひとこと
const SAY: Record<string, string> = {
  start: 'ぼく、けんた！ いっしょに 使い方を見ていこう！', screen: 'まずは 画面のどこに なにがあるか 見てみよう。',
  login: 'IDは ひらがなでも 作れるよ！', family: 'おうちの人と つながろう！', player: 'まずは 選手カードを 作ろう。',
  card: 'カードから すぐに動画を入れられるよ。', karte: '心・技・体が 1まいに まとまるよ！', demo: '見本で 先に ためしてみよう。',
  shoot: '横から、頭から足まで とるのが コツだよ！', setup: 'わからなければ そのままでも 大丈夫！', mind: '心は 質問に答えて はかるんだ。',
  body: '学校の 体力テストの 記録を 入れてね。', video: '分析したい人を タップしてね。', run: 'ボタンを押したら 少し待ってね。',
  list: '前より 伸びたかな？', score: '点数と アドバイスを 見てみよう！', compare: '八段の先生と くらべられるよ！',
  match: '試合の ようすも わかるよ。', menu: '今日から この練習を やってみよう！', ref: '先生の 動きを よく見てね。',
  slide: '← → で ページを めくれるよ。', kengo: 'むかしの名人の 教えだよ。', byage: '番号を押すと 大きくなるよ！',
  trivia: '剣道の ちょっとした お話だよ。', chat: 'わからないことは 聞いてみよう！', proposal: 'アイデアを 教えてね！',
  admin: '管理者の人の ページだよ。', staff: 'スタッフの人は 担当の選手を 見られるよ。', label: '正解データづくりの ページだよ。',
  safe: 'パスワードは ひみつだよ！', done: 'さあ、動画を 入れてみよう！',
};

// むずかしい漢字に ふりがなを付ける（ステップの中で はじめて出たときだけ）
const RUBY: Record<string, string> = {
  骨格: 'こっかく', 稽古: 'けいこ', 分析: 'ぶんせき', 登録: 'とうろく', 選手: 'せんしゅ', 動画: 'どうが', 家族: 'かぞく', 結果: 'けっか',
  総合: 'そうごう', 八段: 'はちだん', 段位: 'だんい', 区分: 'くぶん', 推移: 'すいい', 剣豪: 'けんごう', 古文書: 'こもんじょ',
  兵法書: 'へいほうしょ', 提案: 'ていあん', 管理者: 'かんりしゃ', 画面: 'がめん', 印刷: 'いんさつ', 期間: 'きかん', 自己: 'じこ',
  受検: 'じゅけん', 記録: 'きろく', 体力: 'たいりょく', 年齢: 'ねんれい', 身長: 'しんちょう', 体重: 'たいじゅう', 質問: 'しつもん',
  試合: 'しあい', 打突: 'だとつ', 練習: 'れんしゅう', 予定: 'よてい', 評価: 'ひょうか', 端末: 'たんまつ', 名人: 'めいじん',
  経験: 'けいけん', 必須: 'ひっす', 推定: 'すいてい', 一致: 'いっち', 機能: 'きのう', 削除: 'さくじょ', 編集: 'へんしゅう',
};
const RUBY_RE = new RegExp(Object.keys(RUBY).sort((a, b) => b.length - a.length).join('|'), 'g');

function Furigana({ text, seen }: { text: string; seen: Set<string> }) {
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(RUBY_RE)) {
    const w = m[0], at = m.index ?? 0;
    if (seen.has(w)) continue;
    seen.add(w);
    out.push(text.slice(last, at), <ruby key={at}>{w}<rt className="text-[0.55em] text-stone-500">{RUBY[w]}</rt></ruby>);
    last = at + w.length;
  }
  out.push(text.slice(last));
  return <>{out}</>;
}

// 画面の写真と、番号の丸（指す物を隠さないよう、少し左に置く）。下に番号ごとの説明
function Shot({ name }: { name: string }) {
  const sh = SHOTS[name];
  if (!sh) return null;
  return (
    <figure className="rounded-2xl border-4 border-[#f0e3c8] bg-[#fffaf0] p-2 sm:p-3 shadow-[0_6px_0_#ead9b5]">
      <div className="relative">
        <img src={`/tutorial-img/${name}.jpg`} alt="" width={sh.w} height={sh.h} loading="lazy"
          className="w-full h-auto rounded-xl border border-[#e3dac7] bg-white" />
        {sh.points.map((p) => (
          <span key={p.n} aria-hidden="true"
            className="absolute -translate-x-1/2 -translate-y-1/2 w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-[#e8553d] text-white font-black text-base sm:text-lg flex items-center justify-center ring-4 ring-white shadow-lg"
            style={{ left: `max(16px, calc(${p.x * 100}% - 30px))`, top: `${p.y * 100}%` }}>
            {p.n}
          </span>
        ))}
      </div>
      {sh.points.length > 0 && (
        <figcaption className="mt-3 grid sm:grid-cols-2 gap-x-4 gap-y-1.5 px-1">
          {sh.points.map((p) => (
            <div key={p.n} className="flex items-center gap-2 text-[15px] text-stone-800">
              <span className="w-6 h-6 shrink-0 rounded-full bg-[#e8553d] text-white text-sm font-black flex items-center justify-center">{p.n}</span>
              {p.label}
            </div>
          ))}
        </figcaption>
      )}
    </figure>
  );
}

export default function Tutorial() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const steps = useMemo(() => STEPS.filter((s) => !s.roles || (user && s.roles.includes(user.role))), [user]);
  const chapters = CHAPTERS.filter((c) => steps.some((s) => s.chapter === c));
  const [i, setI] = useState(0);
  const s = steps[Math.min(i, steps.length - 1)];
  const last = i >= steps.length - 1;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') setI((v) => Math.min(v + 1, steps.length - 1));
      if (e.key === 'ArrowLeft') setI((v) => Math.max(v - 1, 0));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [steps.length]);
  useEffect(() => { window.scrollTo({ top: 0 }); }, [i]);

  const Icon = s.icon;
  const inChapter = steps.filter((t) => t.chapter === s.chapter);
  const seen = new Set<string>();
  const shots = SHOT_OF[s.key] || [];
  return (
    <div className="max-w-4xl mx-auto space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-stone-900">チュートリアル</h1>
        <p className="text-sm text-stone-500">剣道AIコーチ ver10.26 の使い方を、写真で ぜんぶ説明します。「つぎへ」で進むか、見たい章を押してください。</p>
      </div>

      {/* 章（押すとその章のはじめへ） */}
      <div className="flex flex-wrap gap-1.5">
        {chapters.map((c, n) => {
          const first = steps.findIndex((t) => t.chapter === c);
          const on = s.chapter === c;
          return (
            <button key={c} onClick={() => setI(first)}
              className={`rounded-full px-3 py-1.5 text-sm font-semibold border-2 ${
                on ? 'bg-stone-900 border-stone-900 text-white' : 'bg-white border-[#e6dcc8] text-stone-600 hover:border-brand-400'}`}>
              {n + 1}. {c}
            </button>
          );
        })}
      </div>

      {/* ぜんたいの進み */}
      <div className="h-3 rounded-full bg-[#ece3d1] overflow-hidden" aria-hidden="true">
        <div className="h-full bg-gradient-to-r from-amber-400 to-[#e8553d]" style={{ width: `${((i + 1) / steps.length) * 100}%` }} />
      </div>

      <section key={s.key} className="bg-white rounded-[2rem] border-4 border-[#f0e3c8] shadow-[0_8px_0_#ead9b5] p-5 sm:p-8">
        <div className="flex items-center gap-4">
          <div className={`w-14 h-14 sm:w-16 sm:h-16 shrink-0 rounded-2xl ${s.color} flex items-center justify-center shadow`}>
            <Icon className="w-7 h-7 sm:w-8 sm:h-8 text-white" />
          </div>
          <div>
            <div className="text-sm font-semibold text-stone-400">
              {s.chapter}（{inChapter.indexOf(s) + 1}/{inChapter.length}）・ぜんぶで {i + 1}/{steps.length}
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-stone-900 leading-snug"><Furigana text={s.title} seen={seen} /></h2>
          </div>
        </div>

        {/* けんたくんの ひとこと */}
        <div className="mt-5 flex items-end gap-2">
          <Kenta className="w-20 h-20 sm:w-24 sm:h-24 shrink-0" />
          <div className="relative mb-4 rounded-2xl bg-[#fff4d6] border-2 border-[#f2d58a] px-4 py-2.5 text-base sm:text-lg font-bold text-stone-800">
            <span className="absolute -left-2 bottom-3 w-4 h-4 rotate-45 bg-[#fff4d6] border-l-2 border-b-2 border-[#f2d58a]" aria-hidden="true" />
            {SAY[s.key]}
          </div>
        </div>

        {s.menu && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-base text-stone-700">
            左のメニューの
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-stone-800 text-white px-3 py-1.5 font-semibold">
              <s.menu.icon className="w-4 h-4" />{s.menu.label}
            </span>
            を押します。
          </div>
        )}

        <ol className="mt-4 space-y-3">
          {s.lines.map((l, n) => (
            <li key={n} className="flex gap-3 text-lg leading-loose text-stone-800">
              <span className="mt-2 w-7 h-7 shrink-0 rounded-full bg-[#f3ead8] text-brand-800 text-sm font-bold flex items-center justify-center">{n + 1}</span>
              <span><Furigana text={l} seen={seen} /></span>
            </li>
          ))}
        </ol>

        {shots.length > 0 && (
          <div className="mt-6 space-y-5">
            {shots.map((n) => <Shot key={n} name={n} />)}
          </div>
        )}

        {s.can && (
          <div className="mt-6 rounded-2xl border-2 border-dashed border-[#e2d3b3] p-4">
            <div className="text-sm font-bold text-stone-900 mb-2">この画面で できること（ぜんぶ）</div>
            <ul className="space-y-1.5">
              {s.can.map((c, n) => (
                <li key={n} className="flex gap-2 text-[15px] leading-relaxed text-stone-700">
                  <span className="text-[#e8553d]">●</span><span>{c}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {s.parent && (
          <div className="mt-4 rounded-xl bg-[#f7f2e8] border border-[#e9dfc9] p-4 text-sm text-stone-700">
            <span className="font-bold text-stone-900">おうちの方へ：</span>{s.parent}
          </div>
        )}

        {s.go && (
          <div className="mt-6">
            <button onClick={() => navigate(s.go!.to)}
              className="rounded-2xl bg-[#e8553d] hover:bg-[#d4472f] text-white font-bold px-6 py-3 text-lg shadow-[0_4px_0_#b23a26]">
              {s.go.label} →
            </button>
          </div>
        )}
      </section>

      <div className="flex items-center justify-between gap-3 pb-4">
        <button onClick={() => setI((v) => Math.max(v - 1, 0))} disabled={i === 0}
          className="inline-flex items-center gap-1 rounded-2xl border-2 border-[#ddd2bf] bg-white px-5 py-3 font-bold text-stone-700 disabled:opacity-40">
          <ChevronLeft className="w-5 h-5" />もどる
        </button>
        {last ? (
          <button onClick={() => setI(0)}
            className="inline-flex items-center gap-1 rounded-2xl border-2 border-[#ddd2bf] bg-white px-5 py-3 font-bold text-stone-700">
            はじめから見る
          </button>
        ) : (
          <button onClick={() => setI((v) => Math.min(v + 1, steps.length - 1))}
            className="inline-flex items-center gap-1 rounded-2xl bg-stone-900 px-7 py-3 text-lg font-bold text-white shadow-[0_4px_0_#000]">
            つぎへ<ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>
    </div>
  );
}
