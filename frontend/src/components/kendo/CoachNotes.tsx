// 指導者（管理者・スタッフ）の補足コメント。AIコメントや練習メニューの下に出す。
// 書けるのは管理者とスタッフだけ（サーバーも同じ決まり）。親・子どもは読むだけ。
// 見本の分析や、ログインしていないとき（端末の中だけの分析）は出さない。
import React, { useEffect, useState } from 'react';
import { UserCheck, Pencil, Trash2, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/lib/AuthContext';
import { notes as notesApi, ROLE_LABEL, type AnalysisNote, type NoteSection, type Role } from '@/lib/api';

const TITLE: Record<NoteSection, string> = { ai_comment: 'AIコメント', practice_menu: '練習メニュー' };
const fmt = (iso: string) => new Date(iso).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export default function CoachNotes({ analysisId, section }: { analysisId?: string; section: NoteSection }) {
  const { user, isAuthenticated, isAdmin, isStaff } = useAuth();
  const { toast } = useToast();
  const [list, setList] = useState<AnalysisNote[] | null>(null);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [busy, setBusy] = useState(false);
  const canWrite = isAdmin || isStaff;
  const serverAnalysis = isAuthenticated && !!analysisId && !analysisId.startsWith('demo');

  const load = () => { if (serverAnalysis) notesApi.list(analysisId!).then(setList).catch(() => setList([])); };
  useEffect(load, [analysisId, serverAnalysis]);

  if (!serverAnalysis || !list) return null;
  const mine = list.filter((n) => n.section === section);
  if (!canWrite && mine.length === 0) return null;   // 親・子どもは、コメントがあるときだけ見える

  const run = async (f: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await f(); toast({ title: ok }); load(); }
    catch (e: any) { toast({ title: 'できませんでした', description: e.message, variant: 'destructive' }); }
    finally { setBusy(false); }
  };

  return (
    <div className="rounded-2xl border-2 border-emerald-200 bg-emerald-50/60 p-4 sm:p-5 space-y-3">
      <div className="flex items-center gap-2">
        <UserCheck className="h-5 w-5 text-emerald-700" />
        <h3 className="font-semibold text-emerald-900">指導者の補足コメント（{TITLE[section]}）</h3>
      </div>

      {mine.length === 0 && <p className="text-sm text-stone-500">まだ補足コメントはありません。</p>}
      {mine.map((n) => {
        const own = isAdmin || n.author_id === user?.id;
        return (
          <div key={n.id} className="bg-white rounded-xl border border-emerald-100 p-3">
            <div className="flex items-center gap-2 text-xs text-stone-500 mb-1">
              <span className="font-bold text-stone-800">{n.author_name || '指導者'}</span>
              <span>（{ROLE_LABEL[n.author_role as Role] || '指導者'}）</span>
              <span>{fmt(n.updated_date)}{n.updated_date !== n.created_date && '（直しました）'}</span>
              <div className="flex-1" />
              {canWrite && own && editing !== n.id && (
                <>
                  <button onClick={() => { setEditing(n.id); setEditText(n.body); }} aria-label="コメントを直す" className="hover:text-stone-800"><Pencil className="h-3.5 w-3.5" /></button>
                  <button onClick={() => { if (window.confirm('この補足コメントを消しますか？')) run(() => notesApi.remove(analysisId!, n.id), '消しました'); }}
                    aria-label="コメントを消す" className="hover:text-red-600"><Trash2 className="h-3.5 w-3.5" /></button>
                </>
              )}
            </div>
            {editing === n.id ? (
              <div className="space-y-2">
                <Textarea rows={3} value={editText} onChange={(e) => setEditText(e.target.value)} maxLength={2000} />
                <div className="flex gap-2">
                  <Button size="sm" disabled={busy || !editText.trim()} onClick={() => run(async () => { await notesApi.edit(analysisId!, n.id, editText); setEditing(null); }, '直しました')}>保存</Button>
                  <Button size="sm" variant="outline" onClick={() => setEditing(null)}>やめる</Button>
                </div>
              </div>
            ) : (
              <p className="text-sm text-stone-800 whitespace-pre-wrap leading-relaxed">{n.body}</p>
            )}
          </div>
        );
      })}

      {canWrite && (
        <div className="space-y-2">
          <Textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} maxLength={2000}
            placeholder={section === 'practice_menu'
              ? '例：素振りは右手の力を抜いて。週2回、切り返しを10本足しましょう。'
              : '例：AIの言う「踏み込み」は、左足の引き付けを先に直すとよくなります。'} />
          <div className="flex items-center gap-2">
            <Button size="sm" disabled={busy || !text.trim()}
              onClick={() => run(async () => { await notesApi.add(analysisId!, section, text); setText(''); }, '補足コメントを付けました')}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : '補足コメントを付ける'}
            </Button>
            <span className="text-xs text-stone-500">選手本人とご家族も読めます。</span>
          </div>
        </div>
      )}
    </div>
  );
}
