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
  resizeDuration: 350,
  fadeDuration: 300,
  imageFadeDuration: 300,
  disableScrolling: true,       // 開いている間は後ろのページを動かさない
});

export default lightbox;
