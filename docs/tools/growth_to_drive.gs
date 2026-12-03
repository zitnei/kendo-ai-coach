/**
 * 剣道AIコーチ: 選手の成長の記録を、共有ドライブ「9 DX利用者用」の「個人データ」フォルダに書く。
 *
 * 置き方（1回だけ・共有ドライブに書ける Google アカウントで）:
 *  1. https://script.google.com で新しいプロジェクトを作り、このファイルの中身を貼る
 *  2. プロジェクトの設定 → スクリプト プロパティ に TOKEN（合言葉。長い文字列）を入れる
 *  3. デプロイ → 新しいデプロイ → 種類「ウェブアプリ」、実行ユーザー「自分」、アクセス「全員」
 *  4. 出てきた URL と TOKEN を、VPS の KENDO_DRIVE_GAS_URL / KENDO_DRIVE_GAS_TOKEN に入れる
 * 合言葉が合わない呼び出しは何もしない。
 *
 * 書くもの: 選手ごとに1つのスプレッドシート「<選手名>_成長記録」
 *  - シート「分析ごと」: 分析1回で1行（同じ分析IDは上書き）。日付・八段の先生との近さ・区切りごと・直す所・古文書など
 *  - シート「1年の成長」: 最新の判定（伸びた／はっきりした差はまだ無い など）と、直す所の割合の変化
 */
var FOLDER_ID = '10GBO4Op5FAUavBdjUQU-0O5hk3WEwdqf';   // 9 DX利用者用 / … / 個人データ
var HEAD = ['分析ID', '日付', '八段の先生との近さ', '構え', '振りかぶり', '打つ瞬間', '残心', '比べた打突の数',
  '次の稽古で直す所', '古文書の教え', '総合スコア', '心', '技', '体', '比べた先生', '書き出した日時'];

function doPost(e) {
  try {
    var d = JSON.parse(e.postData.contents);
    var token = PropertiesService.getScriptProperties().getProperty('TOKEN');
    if (!token || d.token !== token) return out({ ok: false, error: '合言葉が違います' });
    if (d.kind === 'backup') return out(saveBackup(d));
    var name = String(d.player || '').replace(/[\\/:*?"<>|]/g, '').slice(0, 60);
    if (!name) return out({ ok: false, error: '選手の名前がありません' });
    var ss = sheetFor(name, String(d.playerId || ''));
    var n = writeRows(ss, d.rows || []);
    writeGrowth(ss, d.growth || {}, d.by || '');
    return out({ ok: true, url: ss.getUrl(), rows: n });
  } catch (err) {
    return out({ ok: false, error: String(err) });
  }
}

/**
 * サーバーの毎日のバックアップ（データベースを gzip したもの）を、個人データの中の「サーバーのバックアップ」に置く。
 * サーバー（KAGOYA）が壊れてもデータが残るようにするため。新しい30日分を残し、古いものはゴミ箱へ（30日は戻せる）。
 */
var BACKUP_FOLDER = 'サーバーのバックアップ';
var BACKUP_KEEP = 30;
function saveBackup(d) {
  var name = String(d.name || '').replace(/[^A-Za-z0-9_.-]/g, '');
  if (!/^app-\d{8}\.db\.gz$/.test(name)) return { ok: false, error: 'ファイル名が正しくありません' };
  var parent = DriveApp.getFolderById(FOLDER_ID);
  var it = parent.getFoldersByName(BACKUP_FOLDER);
  var folder = it.hasNext() ? it.next() : parent.createFolder(BACKUP_FOLDER);
  var same = folder.getFilesByName(name);
  while (same.hasNext()) same.next().setTrashed(true);       // 同じ日のものは置き換える
  var blob = Utilities.newBlob(Utilities.base64Decode(String(d.data || '')), 'application/gzip', name);
  var f = folder.createFile(blob);
  var files = [], all = folder.getFiles();
  while (all.hasNext()) { var x = all.next(); if (/^app-\d{8}\.db\.gz$/.test(x.getName())) files.push(x); }
  files.sort(function (a, b) { return a.getName() < b.getName() ? 1 : -1; });
  for (var i = BACKUP_KEEP; i < files.length; i++) files[i].setTrashed(true);
  return { ok: true, name: name, size: f.getSize(), kept: Math.min(files.length, BACKUP_KEEP) };
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function sheetFor(name, playerId) {
  var folder = DriveApp.getFolderById(FOLDER_ID);
  var title = name + '_成長記録';
  var it = folder.getFilesByName(title);
  if (it.hasNext()) return SpreadsheetApp.open(it.next());
  var ss = SpreadsheetApp.create(title);
  DriveApp.getFileById(ss.getId()).moveTo(folder);
  var sh = ss.getSheets()[0];
  sh.setName('分析ごと');
  sh.appendRow(HEAD);
  sh.setFrozenRows(1);
  ss.insertSheet('1年の成長');
  if (playerId) ss.addDeveloperMetadata('playerId', playerId);
  return ss;
}

function writeRows(ss, rows) {
  var sh = ss.getSheetByName('分析ごと');
  var ids = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(function (r) { return String(r[0]); }) : [];
  var now = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd HH:mm');
  rows.forEach(function (r) {
    var line = [r.id, r.date, r.overall, r.kamae, r.furikaburi, r.datotsu, r.zanshin, r.strikes,
      r.main, r.teaching, r.total, r.shin, r.gi, r.tai, r.master, now].map(function (v) { return v == null ? '' : v; });
    var i = ids.indexOf(String(r.id));
    if (i >= 0) sh.getRange(i + 2, 1, 1, line.length).setValues([line]);
    else { sh.appendRow(line); ids.push(String(r.id)); }
  });
  if (sh.getLastRow() > 2) sh.getRange(2, 1, sh.getLastRow() - 1, HEAD.length).sort({ column: 2, ascending: true });
  return rows.length;
}

function writeGrowth(ss, g, by) {
  var sh = ss.getSheetByName('1年の成長');
  sh.clear();
  var rows = [
    ['判定', g.label || ''],
    ['理由', g.reason || ''],
    ['最初の時期', g.before ? g.before.from + '〜' + g.before.to + '  ' + g.before.mean + '点（' + g.before.n + '本）' : ''],
    ['最近の時期', g.after ? g.after.from + '〜' + g.after.to + '  ' + g.after.mean + '点（' + g.after.n + '本）' : ''],
    ['差', g.diff == null ? '' : g.diff],
    ['書き出した人', by],
    ['書き出した日時', Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd HH:mm')],
    [''],
    ['直す所', '最初の時期の割合(%)', '最近の割合(%)', '判定'],
  ];
  (g.issues || []).forEach(function (x) { rows.push([x.title, x.before, x.after, x.label]); });
  var w = 4;
  sh.getRange(1, 1, rows.length, w).setValues(rows.map(function (r) { while (r.length < w) r.push(''); return r; }));
  sh.autoResizeColumns(1, w);
}
