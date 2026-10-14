// Lightbox2（https://lokeshdhakar.com/projects/lightbox2/ ・MIT）を使う準備。
// <a href="絵のURL" data-lightbox="まとまりの名前" data-title="説明"> を押すと、ライトボックスで開く。
// 同じ data-lightbox の絵は、左右の矢印で行き来できる。
// このファイルを import すると、ページのどこでも使えるようになる（Lightbox2 は押されたときに a を探す）。
import lightbox from 'lightbox2';
import 'lightbox2/dist/css/lightbox.min.css';

lightbox.option({
  albumLabel: '%1 / %2',        // 「1 / 2」
  wrapAround: true,             // 最後の次は最初へ
  fitImagesInViewport: true,    // 画面に収まる大きさで出す
  resizeDuration: 600,          // 枠もゆっくり広がる（絵の「にゅーっ」は index.css）
  fadeDuration: 300,
  imageFadeDuration: 0,         // 絵の出方は index.css のアニメーションに任せる
  // 絵の下の説明が長いとき（スマホ）、下まで読めるようにページを動かせるままにする
  disableScrolling: false,
  sanitizeTitle: false,         // 説明は HTML（アプリの固定の文だけを入れている）
});

export default lightbox;
