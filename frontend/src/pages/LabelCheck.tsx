// チェック（/label/check）: 同じ動画に付けた複数人の印を突き合わせ、正解データを作る。
//
// 全員一致した所はそのまま正解にし、食い違った所だけを人が動画で見て決める。
// 1人の付け間違いがそのまま正解データに混ざるのを防ぐため。
// 1人分だけ読み込んだときは、その人の印を1つずつ全部確かめる。
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Download, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import LabelSetup, { type LabelSource } from '@/components/labeling/LabelSetup';
import PoseVideo, { type PoseVideoHandle } from '@/components/labeling/PoseVideo';
import TrackFrame from '@/components/labeling/TrackFrame';
import YoutubeVideo from '@/components/labeling/YoutubeVideo';
import { Shell } from '@/pages/LabelStrikes';
import LabelSubmitAction from '@/components/labeling/LabelSubmitAction';
import {
  parseStrikeLabels, parseTrackLabels, parsePositionLabels, positionsAgree, clusterStrikes, buildCheckedStrikes, rowsForTracking,
  DETAIL_FIELDS, detailConsensus, detailText, hasDetailConflict, type StrikeDetail, type DetailField,
  buildCheckedTracking, spansTotal, stem, downloadJson, loadDraft, saveDraft, trackingReport,
  VERDICT_TEXT, causeText, STRIKE_TOL,
  type StrikeLabels, type TrackLabels, type PositionLabels, type PositionItem, type StrikeDecision, type TrackItem,
} from '@/lib/labeling';

type Kind = 'strikes' | 'tracking' | 'positions';

export default function LabelCheck() {
  const [kind, setKind] = useState<Kind | null>(null);
  const [strikeFiles, setStrikeFiles] = useState<StrikeLabels[]>([]);
  const [trackFiles, setTrackFiles] = useState<TrackLabels[]>([]);
  const [positionFiles, setPositionFiles] = useState<PositionLabels[]>([]);
  const [error, setError] = useState('');
  const [src, setSrc] = useState<LabelSource | null>(null);

  const loadFiles = async (list: FileList | null) => {
    if (!list || !kind) return;
    setError('');
    try {
      const texts = await Promise.all([...list].map(async (f) => ({ name: f.name, text: await f.text() })));
      const fallback = (n: string) => n.replace(/\.json$/i, '').split('__')[1] || n;
      if (kind === 'strikes') {
        const files = texts.map((x) => parseStrikeLabels(x.text, fallback(x.name)));
        checkSame(files.map((f) => f.video_name));
        setStrikeFiles(files);
      } else if (kind === 'tracking') {
        const files = texts.map((x) => parseTrackLabels(x.text, fallback(x.name)));
        checkSame(files.map((f) => f.video_name));
        setTrackFiles(files);
      } else {
        const files = texts.map((x) => parsePositionLabels(x.text, fallback(x.name)));
        if (files.length < 2) throw new Error('位置のチェックは2人分以上を選んでください');
        const sha = files[0].manifest.sha256;
        if (files.some((f) => f.manifest.sha256 !== sha)) throw new Error('違う動画のファイルが混ざっています（SHA-256 が違います）');
        setPositionFiles(files);
      }
    } catch (e) {
      setError(String(e?.message || e));
    }
  };

  const files = kind === 'strikes' ? strikeFiles : kind === 'tracking' ? trackFiles : positionFiles;

  if (!kind) {
    return (
      <Shell>
        <div className="max-w-2xl mx-auto space-y-4">
          <h2 className="text-lg font-bold">チェック（正解データを作る）</h2>
          <p className="text-sm">同じ動画に、2人以上が別々に付けた印を読み込みます。全員一致した所はそのまま正解にし、
            食い違った所だけを動画で見て決めます。</p>
          <div className="grid sm:grid-cols-3 gap-3">
            <Button className="h-16" onClick={() => setKind('positions')}>選手位置をチェック</Button>
            <Button className="h-16" onClick={() => setKind('strikes')}>打突の印をチェック</Button>
            <Button className="h-16" variant="outline" onClick={() => setKind('tracking')}>骨格の判定をチェック</Button>
          </div>
        </div>
      </Shell>
    );
  }

  if (!files.length) {
    return (
      <Shell>
        <div className="max-w-2xl mx-auto space-y-4">
          <h2 className="text-lg font-bold">{kind === 'strikes' ? '打突の印' : '骨格の判定'}のファイルを選ぶ</h2>
          <p className="text-sm">同じ動画のファイルを<b>まとめて</b>選んでください（Ctrl を押しながらクリックで複数選べます）。
            2人以上がおすすめです。1人分だけなら、その人の印を全部1つずつ確かめます。</p>
          <input type="file" accept=".json" multiple onChange={(e) => loadFiles(e.target.files)} />
          {error && <p className="text-sm text-red-600">{error}</p>}
          <Button variant="ghost" onClick={() => setKind(null)}>戻る</Button>
        </div>
      </Shell>
    );
  }

  if (kind === 'positions') return <PositionCheck files={positionFiles} />;

  // YouTube で付けた印は、動画ファイルも骨格も要らない。チェックする人の名前だけ聞く
  const ytId = kind === 'strikes' && strikeFiles[0]?.video_name?.startsWith('yt_') ? strikeFiles[0].video_name.slice(3) : null;
  if (!src && ytId) {
    return (
      <Shell>
        <div className="max-w-2xl mx-auto space-y-3">
          <div className="text-sm border rounded-lg p-3">
            読み込んだ印: {files.map((f) => f.labeler).join('、')}（YouTube {ytId}）
          </div>
          <form className="space-y-2" onSubmit={(e) => {
            e.preventDefault();
            const name = String(new FormData(e.currentTarget).get('checker') || '').trim();
            if (name) setSrc({ labeler: name, videoName: `yt_${ytId}`, videoUrl: '', skelName: '', skel: { frames: [], pose_fps: 10 } } as LabelSource);
          }}>
            <label className="block text-sm font-semibold">チェックする人の名前
              <input name="checker" className="mt-1 w-full border rounded-md px-3 py-2 bg-background font-normal" placeholder="例: 佐藤 花子" />
            </label>
            <Button type="submit" className="w-full">はじめる</Button>
          </form>
        </div>
      </Shell>
    );
  }

  if (!src) {
    return (
      <Shell>
        <div className="max-w-2xl mx-auto mb-4 text-sm border rounded-lg p-3">
          読み込んだ印: {files.map((f) => f.labeler).join('、')}（動画 {files[0].video_name}）
        </div>
        <LabelSetup title="チェックする人の名前と、その動画・骨格を選ぶ" onReady={(s) => {
          if (stem(s.videoName) !== stem(files[0].video_name)) {
            setError(`印は「${files[0].video_name}」のものですが、動画は「${s.videoName}」です。同じ動画を選んでください。`);
            return;
          }
          setError('');
          setSrc(s);
        }} />
        {error && <p className="max-w-2xl mx-auto text-sm text-red-600 mt-2">{error}</p>}
      </Shell>
    );
  }

  return kind === 'strikes'
    ? <CheckStrikes files={strikeFiles} src={src} />
    : <CheckTracking files={trackFiles} src={src} />;
}

function PositionCheck({ files }: { files: PositionLabels[] }) {
  const [decisions, setDecisions] = useState<Record<string, PositionItem>>({});
  const times = [...new Set(files.flatMap((f) => Object.keys(f.items)))].sort((a, b) => Number(a) - Number(b));
  const conflicts = times.filter((t) => (['p1', 'p2'] as const).some((p) => {
    const vals = files.map((f) => f.items[t]?.[p]).filter(Boolean);
    return vals.length !== files.length || vals.slice(1).some((v) => !positionsAgree(vals[0], v));
  }) || (['maai','center'] as const).some(field => {
    const vals=files.map(f=>f.items[t]?.[field]); return vals.some(v=>v!==vals[0]);
  }));
  const choose = (t: string, from: PositionLabels) => setDecisions((d) => ({ ...d, [t]: from.items[t] }));
  const checked = () => {
    const items: Record<string, PositionItem> = {};
    for (const t of times) {
      if (decisions[t]) items[t] = decisions[t];
      else if (!conflicts.includes(t)) items[t] = files[0].items[t];
    }
    return { ...files[0], items, labeler: 'checked', labelers: files.map((f) => f.labeler), checked_by: 'checker' } as PositionLabels;
  };
  const out = checked();
  const exportChecked = () => downloadJson(`${stem(out.video_name)}__位置_チェック済み.json`, out);
  return <Shell><div className="max-w-3xl mx-auto space-y-4"><h1 className="text-xl font-bold">選手位置のチェック</h1>
    <p className="text-sm">枠の中心が正解枠の高さの15%以内で、状態も同じなら一致です。食い違いは元の回答から正しいものを選びます。</p>
    <p className="text-sm">一致 {times.length - conflicts.length} / 食い違い {conflicts.length} / 決定済み {Object.keys(decisions).length}</p>
    <div className="space-y-2 max-h-[60vh] overflow-auto">{conflicts.map((t) => <div key={t} className="border rounded-lg p-3"><b>{Number(t).toFixed(2)}秒</b>
      <div className="flex flex-wrap gap-2 mt-2">{files.map((f) => <Button key={f.labeler} variant={decisions[t] === f.items[t] ? 'default' : 'outline'} disabled={!f.items[t]} onClick={() => choose(t, f)}>{f.labeler}: ①{f.items[t]?.p1.status || 'なし'} / ②{f.items[t]?.p2.status || 'なし'} / 間合 {f.items[t]?.maai||'未回答'} / 中心 {f.items[t]?.center||'未回答'}</Button>)}</div></div>)}</div>
    <div className="flex flex-wrap gap-2"><LabelSubmitAction data={out} disabled={conflicts.some((t) => !decisions[t])} /><Button variant="outline" disabled={conflicts.some((t) => !decisions[t])} onClick={exportChecked}>チェック済みを書き出す</Button></div></div></Shell>;
}

function checkSame(names: string[]) {
  const set = new Set(names.map(stem));
  if (set.size > 1) throw new Error(`別々の動画の印が混ざっています: ${[...set].join(' / ')}。1つの動画の分だけを選んでください。`);
}

// ---- 打突 ----

function CheckStrikes({ files, src }: { files: StrikeLabels[]; src: LabelSource }) {
  const { clusters, common } = useMemo(() => clusterStrikes(files), [files]);
  const key = `check-strikes:${src.videoName}:${files.map((f) => f.labeler).join(',')}`;
  const [decisions, setDecisions] = useState<Record<string, StrikeDecision>>(() => loadDraft(key) || {});
  const [sel, setSel] = useState<string | null>(null);
  const player = useRef<PoseVideoHandle>(null);
  // 中身（技・分類・好機・残心）でチェックした人が決めたもの
  const [details, setDetails] = useState<Record<string, StrikeDetail>>(() => loadDraft(`${key}:details`) || {});

  useEffect(() => { saveDraft(key, decisions); }, [key, decisions]);
  useEffect(() => { saveDraft(`${key}:details`, details); }, [key, details]);

  const setDetail = (id: string, f: DetailField, v: string) =>
    setDetails((x) => {
      const cur = { ...(x[id] || {}) } as any;
      if (cur[f] === v) delete cur[f]; else cur[f] = v;
      return { ...x, [id]: cur };
    });
  const detailConflicts = clusters.filter((c) => c.inCommon && hasDetailConflict(c)
    && DETAIL_FIELDS.some((f) => detailConsensus(c, f.key) === 'conflict' && !details[c.id]?.[f.key]));

  const used = clusters.filter((c) => c.inCommon);
  const toCheck = used.filter((c) => !c.agreed);
  const left = toCheck.filter((c) => !decisions[c.id]);
  const outside = clusters.length - used.length;
  const agreedN = used.length - toCheck.length;
  const selected = clusters.find((c) => c.id === sel) ?? null;

  const show = (id: string) => {
    const c = clusters.find((x) => x.id === id);
    if (!c) return;
    setSel(id);
    player.current?.playRange(c.t - 1.5, c.t + 0.8);
  };
  const decide = (d: StrikeDecision) => {
    if (!selected) return;
    setDecisions((x) => ({ ...x, [selected.id]: d }));
    // 次の未決定へ進む
    const next = toCheck.find((c) => c.id !== selected.id && !decisions[c.id]);
    if (next) show(next.id);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      const p = player.current;
      if (!p) return;
      if (e.key === ' ') p.toggle();
      else if (e.key === ',') p.step(-1);
      else if (e.key === '.') p.step(1);
      else if (e.key === 'r' && selected) show(selected.id);
      else if (e.key === 'y') decide('yes');
      else if (e.key === 'n') decide('no');
      else if (e.key === '0') decide('unsure');
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const exportFile = () => {
    const out = buildCheckedStrikes(files, clusters, common, decisions, src.labeler, undefined, details);
    downloadJson(`${stem(src.videoName)}.json`, out);
  };
  const output = buildCheckedStrikes(files, clusters, common, decisions, src.labeler, undefined, details);

  const label = (d: StrikeDecision | undefined) =>
    d === 'yes' ? '打突' : d === 'no' ? '打突ではない' : d === 'unsure' ? '分からない（採点から外す）' : '未決定';

  return (
    <Shell>
      <div className="grid lg:grid-cols-[1fr_340px] gap-4">
        <div className="space-y-2">
          <div className="text-sm flex flex-wrap gap-x-4">
            <b>{src.videoName}</b>
            <span>印を付けた人: {files.map((f) => f.labeler).join('、')}</span>
            <span>全員が見た範囲 {spansTotal(common).toFixed(0)}秒</span>
          </div>
          {src.videoName.startsWith('yt_') ? (
            <YoutubeVideo
              ref={player} youtubeId={src.videoName.slice(3)} reviewed={common}
              marks={used.map((c) => ({ t: c.t, side: c.side }))} highlight={selected?.t ?? null}
            />
          ) : (
            <PoseVideo
              ref={player} src={src.videoUrl} skel={src.skel} reviewed={common}
              marks={used.map((c) => ({ t: c.t, side: c.side }))} highlight={selected?.t ?? null}
            />
          )}
          {selected ? (
            <div className="border rounded-lg p-3 space-y-2">
              <div className="font-bold">
                {selected.t.toFixed(2)}秒　{selected.side === 'L' ? '左' : '右'}の選手
                <span className="font-normal text-sm ml-2">いま: {label(decisions[selected.id] ?? (selected.agreed ? 'yes' : undefined))}</span>
              </div>
              <div className="text-sm">
                {files.map((f, i) => (
                  <span key={i} className="mr-3">{f.labeler}: {selected.times[i] != null ? `印あり（${selected.times[i]!.toFixed(2)}秒）` : '印なし'}</span>
                ))}
              </div>
              <div className="grid grid-cols-3 gap-2">
                <Button onClick={() => decide('yes')}>y　打突だった</Button>
                <Button variant="outline" onClick={() => decide('no')}>n　打突ではない</Button>
                <Button variant="outline" onClick={() => decide('unsure')}>0　分からない</Button>
              </div>
              <div className="flex gap-2 text-sm">
                <Button size="sm" variant="ghost" onClick={() => show(selected.id)}>r　もう一度見る</Button>
                <Button size="sm" variant="ghost" onClick={() => player.current?.step(-1)}>, 1コマ戻る</Button>
                <Button size="sm" variant="ghost" onClick={() => player.current?.step(1)}>. 1コマ進む</Button>
              </div>
              <p className="text-xs text-muted-foreground">
                「分からない」にすると、その前後は打突とも打突でないとも数えません（採点の対象から外します）。
              </p>
              {/* 中身（技・分類・好機・残心）。付けた人の答えを並べ、食い違いはここで決める */}
              <div className="border-t pt-2 space-y-1.5">
                <div className="font-semibold text-sm">打突の中身</div>
                {DETAIL_FIELDS.map((f) => {
                  const cons = detailConsensus(selected, f.key);
                  const chosen = details[selected.id]?.[f.key];
                  const answers = files.map((fl, i) => `${fl.labeler}: ${detailText(f.key, selected.details[i]?.[f.key]) || (selected.details[i] ? '答えなし' : '印なし')}`);
                  return (
                    <div key={f.key} className="text-sm">
                      <div className="flex flex-wrap items-center gap-x-2">
                        <span className="w-10 font-semibold">{f.title}</span>
                        <span className="text-xs text-muted-foreground">{answers.join(' ／ ')}</span>
                        {cons === 'conflict' && !chosen && <span className="text-xs text-orange-600">食い違い（決めないと「分からない」）</span>}
                      </div>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {f.options.map(([k, text]) => {
                          const on = chosen ? chosen === k : cons === k;
                          return (
                            <Button key={k} size="sm" variant={on ? 'default' : 'outline'} className="h-7 text-xs"
                              onClick={() => setDetail(selected.id, f.key, k)}>{text}</Button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className="text-sm">右の一覧から、食い違った印を選んでください。選ぶとその場面を再生します。</p>
          )}
        </div>

        <aside className="space-y-3 text-sm">
          <div className="border rounded-lg p-3 space-y-1">
            <div className="font-bold">まとめ</div>
            <div>全員一致 {agreedN} 本 / 食い違い {toCheck.length} 本（残り <b>{left.length}</b>）</div>
            {files.length >= 2 && used.length > 0 && (
              <div>一致した割合 {Math.round((agreedN / used.length) * 100)}%</div>
            )}
            {outside > 0 && (
              <div className="text-muted-foreground">誰かが見ていない範囲の印 {outside} 本は使いません</div>
            )}
            {detailConflicts.length > 0 && (
              <div className="text-orange-600">中身（技・分類・好機・残心）の食い違い {detailConflicts.length} 本。決めないものは「分からない」になります</div>
            )}
            <LabelSubmitAction data={output} disabled={left.length > 0} />
            <Button variant="outline" className="w-full mt-2" disabled={left.length > 0} onClick={exportFile}>
              <Download className="w-4 h-4 mr-1" />{left.length > 0 ? `あと ${left.length} 本決めてください` : '正解データを書き出す'}
            </Button>
          </div>
          <div className="border rounded-lg p-3">
            <div className="font-bold mb-1">印の一覧</div>
            <ul className="max-h-[28rem] overflow-auto divide-y">
              {[...toCheck, ...used.filter((c) => c.agreed)].map((c) => {
                const d = decisions[c.id];
                return (
                  <li key={c.id}>
                    <button
                      className={`w-full flex items-center justify-between py-1 px-1 text-left ${sel === c.id ? 'bg-muted' : ''}`}
                      onClick={() => show(c.id)}
                    >
                      <span className="tabular-nums">{c.t.toFixed(2)}秒 {c.side === 'L' ? '左' : '右'}
                        {detailConflicts.includes(c) && <span className="ml-1 text-[10px] text-orange-600">中身△</span>}
                      </span>
                      <span className="text-xs">
                        {c.agreed && !d ? <span className="text-green-600">全員一致</span>
                          : d ? <span className="inline-flex items-center gap-1"><CheckCircle2 className="w-3 h-3 text-green-600" />{label(d)}</span>
                            : <span className="inline-flex items-center gap-1 text-orange-600"><AlertTriangle className="w-3 h-3" />
                              {c.times.filter((x) => x != null).length}/{files.length}人</span>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
          <p className="text-xs text-muted-foreground">
            ±{STRIKE_TOL}秒以内の同じ側の印を、同じ打突とみなしています。書き出したファイルは、
            まとめ役のPCの <code>strike_labels</code> に置くと精度を測れます。
          </p>
        </aside>
      </div>
    </Shell>
  );
}

// ---- 骨格の判定 ----

const answerText = (a: TrackItem | null) => {
  if (!a) return '未判定';
  const causes = [a.cause?.p1 !== undefined ? `P1=${causeText(a.cause.p1)}` : '', a.cause?.p2 !== undefined ? `P2=${causeText(a.cause.p2)}` : '']
    .filter(Boolean).join(' ');
  return `${VERDICT_TEXT[a.verdict]}${causes ? `（${causes}）` : ''}`;
};

function CheckTracking({ files, src }: { files: TrackLabels[]; src: LabelSource }) {
  const rows = useMemo(() => rowsForTracking(files), [files]);
  const key = `check-tracking:${src.videoName}:${files.map((f) => f.labeler).join(',')}`;
  const [decisions, setDecisions] = useState<Record<string, TrackItem>>(() => loadDraft(key) || {});
  const [sel, setSel] = useState<string | null>(null);
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null);

  useEffect(() => { saveDraft(key, decisions); }, [key, decisions]);

  const toCheck = rows.filter((r) => !r.agreed);
  const left = toCheck.filter((r) => !decisions[r.key]);
  const selected = rows.find((r) => r.key === (sel ?? left[0]?.key)) ?? null;

  // 選べる答え: 誰かが付けた答え（重複なし）と「分からない」
  const options = useMemo(() => {
    if (!selected) return [];
    const seen = new Map<string, TrackItem>();
    for (const a of selected.answers) if (a) seen.set(answerText(a), a);
    const base = selected.answers.find((a) => a)!;
    const unsure: TrackItem = { ...base, verdict: 'unsure', cause: {} };
    seen.set(answerText(unsure), unsure);
    return [...seen.values()];
  }, [selected]);

  const decide = (a: TrackItem) => {
    if (!selected) return;
    setDecisions((x) => ({ ...x, [selected.key]: a }));
    const next = toCheck.find((r) => r.key !== selected.key && !decisions[r.key]);
    setSel(next?.key ?? null);
  };

  const final = buildCheckedTracking(files, rows, decisions, src.labeler);
  const rep = trackingReport(Object.values(final.items));

  return (
    <Shell>
      <video ref={setVideoEl} src={src.videoUrl} muted playsInline preload="auto" className="hidden" />
      <div className="grid lg:grid-cols-[1fr_340px] gap-4">
        <div className="space-y-3">
          <div className="text-sm flex flex-wrap gap-x-4">
            <b>{src.videoName}</b>
            <span>判定した人: {files.map((f) => f.labeler).join('、')}</span>
          </div>
          {selected ? (
            <>
              <div className="max-w-[640px]">
                <TrackFrame video={videoEl} skel={src.skel} frameIndex={Number(selected.key)} />
              </div>
              <div className="border rounded-lg p-3 space-y-2">
                <div className="font-bold">{selected.t.toFixed(1)}秒のコマ</div>
                <ul className="text-sm">
                  {files.map((f, i) => <li key={i}>{f.labeler}: {answerText(selected.answers[i])}</li>)}
                </ul>
                <div className="text-sm font-semibold">どれが正しいですか？</div>
                <div className="grid gap-2">
                  {options.map((a) => (
                    <Button key={answerText(a)} variant="outline" className="justify-start h-auto py-2 whitespace-normal text-left" onClick={() => decide(a)}>
                      {answerText(a)}
                    </Button>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <div className="border rounded-lg p-6">食い違いはすべて決まりました。右の「正解データを書き出す」を押してください。</div>
          )}
        </div>
        <aside className="space-y-3 text-sm">
          <div className="border rounded-lg p-3 space-y-1">
            <div className="font-bold">まとめ</div>
            <div>全員一致 {rows.length - toCheck.length} コマ / 食い違い {toCheck.length} コマ（残り <b>{left.length}</b>）</div>
            {rep.uniform && (
              <div>正しい人物に乗っている骨格 {rep.uniform.tot - rep.uniform.wrong} / {rep.uniform.tot}
                （{Math.round(((rep.uniform.tot - rep.uniform.wrong) / Math.max(1, rep.uniform.tot)) * 100)}%）</div>
            )}
            <LabelSubmitAction data={final} disabled={left.length > 0} />
            <Button variant="outline" className="w-full mt-2" disabled={left.length > 0}
              onClick={() => downloadJson(`${stem(src.videoName)}.json`, final)}>
              <Download className="w-4 h-4 mr-1" />{left.length > 0 ? `あと ${left.length} コマ決めてください` : '正解データを書き出す'}
            </Button>
          </div>
          <div className="border rounded-lg p-3">
            <div className="font-bold mb-1">食い違ったコマ</div>
            <ul className="max-h-[28rem] overflow-auto divide-y">
              {toCheck.map((r) => (
                <li key={r.key}>
                  <button className={`w-full flex justify-between py-1 px-1 ${selected?.key === r.key ? 'bg-muted' : ''}`} onClick={() => setSel(r.key)}>
                    <span className="tabular-nums">{r.t.toFixed(1)}秒</span>
                    <span className="text-xs">{decisions[r.key] ? answerText(decisions[r.key]) : <span className="text-orange-600">未決定</span>}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <p className="text-xs text-muted-foreground">書き出したファイルは、まとめ役のPCの <code>tracking_labels</code> に置いてください。</p>
        </aside>
      </div>
    </Shell>
  );
}
