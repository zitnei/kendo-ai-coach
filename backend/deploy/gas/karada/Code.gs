/**
 * 剣道AIコーチ「体」— 新体力テストの記録サイト（Google Apps Script）
 *
 * 画面（index.html）は、アプリの採点表・全国平均をそのまま写して作っています。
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
    .setTitle('剣道AIコーチ｜新体力テスト 記録シート')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/**
 * 画面の「剣道AIコーチに送る」から呼ばれる。返した内容がそのまま画面に出る。
 *   rec   … 記録と採点の結果（名前つき。スプレッドシートに残す）
 *   facts … AIに渡す事実だけ（名前は入っていない。画面で作ったものをそのまま渡す）
 */
function submit(rec, facts) {
  try {
    if (!rec || !rec.items) return { ok: false, error: '記録が届きませんでした。' };
    var res = callN8n_(rec, facts);                 // AIコメント＋本体への保存＋受検コード
    saveToSheet_(rec, res.code, res.comments);      // 記録（失敗しても検査は成立させる）
    return res;
  } catch (err) {
    return { ok: false, error: String(err && err.message ? err.message : err) };
  }
}

/**
 * アプリに置いた同じページ（kendo-ai-coach.vercel.app/karada.html）から呼ばれる。
 * そのページは Google に複数ログインしていても開けるよう、結果を n8n に直接送っている。
 * ここには受検コードだけが届くので、サーバーから本物の結果を取り出してスプレッドシートに1行書く
 * （外から適当な中身を書き込まれないため、届いた中身は使わない）。
 */
function doPost(e) {
  try {
    var b = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var code = String(b.code || '').toUpperCase();
    if (!/^[0-9A-Z]{6,8}$/.test(code)) return ContentService.createTextOutput('ng');
    var cache = CacheService.getScriptCache();
    if (cache.get('done:' + code)) return ContentService.createTextOutput('ok');   // 同じコードは1回だけ
    var base = prop_('N8N_URL', DEFAULT_N8N_URL).replace(/\/webhook\/.*$/, '');
    var res = UrlFetchApp.fetch(base + '/intake/' + code, { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return ContentService.createTextOutput('ng');
    var part = (JSON.parse(res.getContentText() || '{}') || {})['fitness'];
    if (!part || !part.data) return ContentService.createTextOutput('ng');
    saveToSheet_(part.data, code, part.comments || {});
    cache.put('done:' + code, '1', 21600);
    return ContentService.createTextOutput('ok');
  } catch (err) {
    return ContentService.createTextOutput('ng');
  }
}

/** n8n を1回呼ぶ。中で AIコメント → 本体に保存 → 受検コード まで行われる。 */
function callN8n_(rec, facts) {
  var url = prop_('N8N_URL', DEFAULT_N8N_URL);
  var payload = { kind: 'fitness', data: rec, facts: facts };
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
    var labels = (rec.items || []).map(function (i) { return i.label; });
    if (sh.getLastRow() === 0) {
      sh.appendRow(['日時', '受検コード', '名前', '性別', '年齢', '合計', '満点', '総合評価', '体力年齢']
        .concat(labels.map(function (l) { return l + '（記録）'; }))
        .concat(labels.map(function (l) { return l + '（点）'; }))
        .concat(['気になっていること', 'AIコメント（体）']));
    }
    sh.appendRow([new Date(), code || '', rec.name || '',
                  rec.sex === 'male' ? '男子' : '女子', rec.age || '',
                  rec.total || '', rec.maxTotal || '', rec.grade || '', rec.fitnessAge || '']
      .concat((rec.items || []).map(function (i) { return i.recordText || ''; }))
      .concat((rec.items || []).map(function (i) { return i.score == null ? '' : i.score; }))
      .concat([rec.note || '', (comments && comments.fitness) || '']));
  } catch (e) {
    // 記録に失敗しても、検査そのものは成立させる
  }
}
