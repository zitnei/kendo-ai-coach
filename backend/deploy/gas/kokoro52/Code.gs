/**
 * 剣道AIコーチ「心」— 心の自己チェック（52問・6領域）のサイト（Google Apps Script）
 *
 * 画面（index.html）の質問・領域・めやすは、剣道AIコーチが独自に作ったものです。
 * 採点・図1・図2は画面の中で作り、「送る」を押したときだけ、このファイルが動きます。
 *
 *   画面 → submit() → n8n を1回呼ぶ
 *                      └ n8n が「AIコメント → 剣道AIコーチ本体に保存 → 受検コードを返す」まで行う
 *                    → スプレッドシートに1行記録する
 *
 * 【設定】スクリプトのプロパティ（歯車 → プロジェクトの設定 → スクリプト プロパティ）:
 *   N8N_URL  … https://133-18-141-81.sslip.io/webhook/kendo-intake
 *   SHEET_ID … 記録用スプレッドシートのID（空にすると記録しない）
 *
 * AIのキーはここには置きません。n8n の向こう側（サーバー）だけが持っています。
 * 作り話の検査・AIの切り替えも、すべてサーバー側で必ず通ります。
 */

var DEFAULT_N8N_URL = 'https://133-18-141-81.sslip.io/webhook/kendo-intake';
var PROPS = PropertiesService.getScriptProperties();

function prop_(key, fallback) {
  var v = PROPS.getProperty(key);
  return (v && v.trim()) ? v.trim() : fallback;
}

function doGet() {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('剣道AIコーチ｜心の自己チェック')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/**
 * 画面の「剣道AIコーチに送る」から呼ばれる。返した内容がそのまま画面に出る。
 *   rec   … 答えと採点の結果（名前つき。スプレッドシートに残す）
 *   facts … AIに渡す事実だけ（名前は入っていない。画面で作ったものをそのまま渡す）
 */
function submit(rec, facts) {
  try {
    if (!rec || !rec.areas) return { ok: false, error: '答えが届きませんでした。' };
    var res = callN8n_(rec, facts);                 // AIコメント＋本体への保存＋受検コード
    saveToSheet_(rec, res.code, res.comments);      // 記録（失敗しても検査は成立させる）
    return res;
  } catch (err) {
    return { ok: false, error: String(err && err.message ? err.message : err) };
  }
}

/** n8n を1回呼ぶ。中で AIコメント → 本体に保存 → 受検コード まで行われる。 */
function callN8n_(rec, facts) {
  var url = prop_('N8N_URL', DEFAULT_N8N_URL);
  var payload = { kind: 'mental', data: rec, facts: facts };
  var res = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
    followRedirects: true
  });
  var code = res.getResponseCode();
  if (code === 429) return { ok: false, error: '混み合っています。1分ほどおいてから、もう一度送ってください。' };
  if (code !== 200) return { ok: false, error: '送れませんでした（通信エラー ' + code + '）。' };
  var body = JSON.parse(res.getContentText() || '{}');
  if (!body.ok || !body.code) return { ok: false, error: body.error || '本体に保存できませんでした。' };
  return { ok: true, code: body.code, comments: body.comments || {} };
}

/** スプレッドシートに1行ずつ記録する（SHEET_ID が空なら何もしない） */
function saveToSheet_(rec, code, comments) {
  var id = prop_('SHEET_ID', '');
  if (!id) return;
  try {
    var sh = SpreadsheetApp.openById(id).getSheets()[0];
    var names = (rec.areas || []).map(function (a) { return a.name; });
    if (sh.getLastRow() === 0) {
      sh.appendRow(['日時', '受検コード', '名前', '合計']
        .concat(names)
        .concat(['気になっていること', 'AIコメント（心）', '52問の答え']));
    }
    sh.appendRow([new Date(), code || '', rec.name || '', rec.total || '']
      .concat((rec.areas || []).map(function (a) { return a.score; }))
      .concat([rec.note || '', (comments && comments.mental) || '', (rec.answers || []).join(',')]));
  } catch (e) {
    // 記録に失敗しても、チェックそのものは成立させる
  }
}
