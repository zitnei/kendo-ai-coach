// わたしの師匠動画（親・子ども専用）。自分の先生や目標の選手の動画を登録して、いつでも見返す。
// 見られるのは自分の家族だけ（サーバーも同じ決まり）。動画のファイルか YouTube のアドレスで登録する。
import React, { useEffect, useState } from 'react';
import { Upload, Loader2, Trash2, Lock, Youtube } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import { myRefs, uploadFile } from '@/lib/api';
import { getYouTubeId } from '@/components/kendo/VideoThumbnail';

const TECH: Record<string, string> = { men: '面', kote: '小手', do: '胴', tsuki: '突き', other: 'そのほか' };
const MAX_MB = 300;

function Player({ v }: { v: any }) {
  const yt = getYouTubeId(v.source_url || '');
  if (yt) {
    return <iframe className="w-full aspect-video rounded-xl bg-black" src={`https://www.youtube-nocookie.com/embed/${yt}`}
      title={v.title} allow="encrypted-media; picture-in-picture" allowFullScreen />;
  }
  return <video className="w-full aspect-video rounded-xl bg-black" src={v.video_url} controls playsInline preload="metadata" />;
}

export default function MyMentorVideos() {
  const { toast } = useToast();
  const [list, setList] = useState<any[] | null>(null);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [teacher, setTeacher] = useState('');
  const [tech, setTech] = useState('men');
  const [memo, setMemo] = useState('');
  const [url, setUrl] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () => myRefs.list().then(setList).catch(() => setList([]));
  useEffect(() => { load(); }, []);

  const reset = () => { setTitle(''); setTeacher(''); setTech('men'); setMemo(''); setUrl(''); setFile(null); };
  const save = async () => {
    if (!title.trim()) { toast({ title: 'タイトルを入れてください', variant: 'destructive' }); return; }
    if (!file && !getYouTubeId(url)) { toast({ title: '動画のファイルを選ぶか、YouTube のアドレスを入れてください', variant: 'destructive' }); return; }
    if (file && file.size > MAX_MB * 1024 * 1024) { toast({ title: `動画が大きすぎます（${MAX_MB}MBまで）`, variant: 'destructive' }); return; }
    setBusy(true);
    try {
      const video_url = file ? (await uploadFile(file)).file_url : undefined;
      await myRefs.create({ title: title.trim(), teacher: teacher.trim(), technique_type: tech, memo: memo.trim(),
        ...(video_url ? { video_url } : { source_url: url.trim() }) });
      toast({ title: '師匠動画を登録しました' });
      reset(); setOpen(false); load();
    } catch (e: any) { toast({ title: '登録できませんでした', description: e.message, variant: 'destructive' }); }
    finally { setBusy(false); }
  };
  const remove = async (v: any) => {
    if (!window.confirm(`「${v.title}」を消しますか？`)) return;
    try { await myRefs.remove(v.id); toast({ title: '消しました' }); load(); }
    catch (e: any) { toast({ title: '消せませんでした', description: e.message, variant: 'destructive' }); }
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-start gap-3">
        <p className="flex-1 min-w-[16rem] text-sm text-stone-600">
          自分の先生や、目標にしている選手の動画を「わたしの師匠動画」として登録できます。
          <span className="inline-flex items-center gap-1 font-semibold text-stone-800"><Lock className="h-3.5 w-3.5" />見られるのは、あなたの家族だけです。</span>
        </p>
        <Button size="sm" onClick={() => setOpen(!open)} className="gap-1.5"><Upload className="h-4 w-4" />{open ? '閉じる' : '師匠動画を追加'}</Button>
      </div>

      {open && (
        <div className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-5 space-y-3 text-sm">
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="space-y-1"><span className="font-semibold">タイトル</span>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={60} placeholder="例: 先生の面打ち（正面から）" /></label>
            <label className="space-y-1"><span className="font-semibold">師匠（先生）のお名前</span>
              <Input value={teacher} onChange={(e) => setTeacher(e.target.value)} maxLength={30} placeholder="例: 山田先生" /></label>
            <label className="space-y-1"><span className="font-semibold">技</span>
              <select value={tech} onChange={(e) => setTech(e.target.value)} className="w-full border rounded-md px-3 py-2 bg-white">
                {Object.entries(TECH).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select></label>
            <label className="space-y-1"><span className="font-semibold">動画のファイル（{MAX_MB}MBまで）</span>
              <Input type="file" accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.m4v,.webm"
                onChange={(e) => { setFile(e.target.files?.[0] || null); if (e.target.files?.[0]) setUrl(''); }} /></label>
            <label className="space-y-1 sm:col-span-2"><span className="font-semibold">または YouTube のアドレス</span>
              <Input value={url} onChange={(e) => { setUrl(e.target.value); if (e.target.value) setFile(null); }} placeholder="https://www.youtube.com/watch?v=..." disabled={!!file} /></label>
            <label className="space-y-1 sm:col-span-2"><span className="font-semibold">メモ（気をつけて見るところなど）</span>
              <Textarea rows={2} value={memo} onChange={(e) => setMemo(e.target.value)} maxLength={500} placeholder="例: 打つ前に左足を引き付けているところを見る" /></label>
          </div>
          <Button onClick={save} disabled={busy}>{busy ? <><Loader2 className="h-4 w-4 mr-1.5 animate-spin" />登録しています…</> : '登録する'}</Button>
          <p className="text-xs text-stone-500">ほかの人が写っている動画は、その人に許可をもらってから登録してください。</p>
        </div>
      )}

      {!list ? (
        <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-stone-300" /></div>
      ) : list.length === 0 ? (
        <div className="text-center py-10 bg-white rounded-2xl border border-stone-100 text-stone-400 text-sm">
          まだ師匠動画はありません。「師匠動画を追加」から登録できます。
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {list.map((v) => (
            <article key={v.id} className="bg-white rounded-2xl border border-stone-200 p-3 space-y-2">
              <Player v={v} />
              <div className="flex items-start gap-2">
                <div className="flex-1">
                  <div className="font-bold text-stone-900">{v.title}</div>
                  <div className="text-xs text-stone-500">
                    {v.teacher && <>{v.teacher}・</>}{TECH[v.technique_type] || 'そのほか'}
                    {v.source_url && <span className="ml-1 inline-flex items-center gap-0.5"><Youtube className="h-3 w-3" />YouTube</span>}
                  </div>
                </div>
                <button onClick={() => remove(v)} aria-label="この師匠動画を消す" className="text-stone-400 hover:text-red-600"><Trash2 className="h-4 w-4" /></button>
              </div>
              {v.memo && <p className="text-sm text-stone-700 whitespace-pre-wrap bg-stone-50 rounded-lg p-2">{v.memo}</p>}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
