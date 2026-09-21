/**
 * 剣道AIコーチ「心」— 心理的競技能力診断検査（52問）の入力サイト（Google Apps Script）
 *
 * 画面（index.html）は、アプリの mental-check.html をそのまま使っています。
 * 採点表・図1・図2は今までどおり画面の中で作り、「送る」を押したときだけ、このファイルが動きます。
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
    .setTitle('剣道AIコーチ｜心理的競技能力診断検査')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

// アプリと同じ並び・同じ名前（12尺度）
var KEYS = ['nintai', 'toso', 'jitsugen', 'shori', 'control', 'relax',
            'shuchu', 'jishin', 'ketsudan', 'yosoku', 'handan', 'kyocho'];
var LABELS = {
  nintai: '忍耐力', toso: '闘争心', jitsugen: '自己実現', shori: '勝利志向性',
  control: '自己コントロール', relax: 'リラックス', shuchu: '集中力',
  jishin: '自信', ketsudan: '決断力', yosoku: '予測力', handan: '判断力', kyocho: '協調性'
};
// 5因子（画面の図2と同じまとまり）
var FACTORS = [
  ['競技意欲', ['nintai', 'toso', 'jitsugen', 'shori']],
  ['精神の安定・集中', ['control', 'relax', 'shuchu']],
  ['自信', ['jishin', 'ketsudan']],
  ['作戦能力', ['yosoku', 'handan']],
  ['協調性', ['kyocho']]
];

/** 画面の「剣道AIコーチに送る」から呼ばれる。返した内容がそのまま画面に出る。 */
function submit(rec) {
  try {
    if (!rec || !rec.values) return { ok: false, error: '回答が届きませんでした。' };
    var res = callN8n_(rec);                        // AIコメント＋本体への保存＋受検コード
    saveToSheet_(rec, res.code, res.comments);      // 記録（失敗しても検査は成立させる）
    return res;
  } catch (err) {
    return { ok: false, error: String(err && err.message ? err.message : err) };
  }
}

/** AIに渡す「事実」。名前は渡さない（アプリ側と同じ決まり） */
function buildFacts_(rec) {
  var items = [], byKey = {};
  for (var i = 0; i < KEYS.length; i++) {
    var k = KEYS[i], v = rec.values[k];
    if (typeof v !== 'number') continue;
    byKey[k] = v;
    items.push({ 項目: LABELS[k], 点: v });
  }
  var factors = [];
  for (var f = 0; f < FACTORS.length; f++) {
    var name = FACTORS[f][0], keys = FACTORS[f][1], sum = 0, n = 0;
    for (var j = 0; j < keys.length; j++) {
      if (typeof byKey[keys[j]] === 'number') { sum += byKey[keys[j]]; n++; }
    }
    if (n) factors.push({ 因子: name, 点: Math.round(sum / n), 答えた項目数: n });
  }
  var byPoint = function (a, b) { return b.点 - a.点; };
  var sortedF = factors.slice().sort(byPoint);
  var sortedI = items.slice().sort(byPoint);

  return {
    心: {
      検査: '心理的競技能力診断検査（52問）',
      満点: 100,
      因子: factors,
      項目: items,
      いちばん高い因子: sortedF[0],
      いちばん低い因子: sortedF[sortedF.length - 1],
      いちばん高い項目: sortedI[0],
      いちばん低い項目: sortedI[sortedI.length - 1]
    },
    技: '未入力（骨格分析の点数なし）',
    体: '未入力（新体力テストの記録なし）'
  };
}

/** n8n を1回呼ぶ。中で AIコメント → 本体に保存 → 受検コード まで行われる。 */
function callN8n_(rec) {
  var url = prop_('N8N_URL', DEFAULT_N8N_URL);
  var payload = { kind: 'mental', data: rec, facts: buildFacts_(rec) };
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
    if (sh.getLastRow() === 0) {
      sh.appendRow(['日時', '受検コード', '名前', '合計', 'Lie'].concat(
        KEYS.map(function (k) { return LABELS[k]; }),
        ['自由記述', 'AIコメント（心）', '52問の回答']));
    }
    sh.appendRow([new Date(), code || '', rec.name || '', rec.total || '', rec.lie || ''].concat(
      KEYS.map(function (k) { return (rec.raw && rec.raw[k]) || ''; }),
      [rec.note || '', (comments && comments.mental) || '', (rec.answers || []).join(',')]));
  } catch (e) {
    // 記録に失敗しても、検査そのものは成立させる
  }
}
