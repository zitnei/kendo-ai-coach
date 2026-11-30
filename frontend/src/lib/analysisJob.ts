// 骨格分析を「裏で」続けるための入れ物。
// 分析の状態をページ（VideoUpload）の外に置くので、分析中に別のページへ移っても分析は止まらず、
// 進み具合・選手の確認・終わったお知らせは、どのページでも画面の下の帯（BackgroundJobBar）に出る。
// タブを閉じる・ページを読み込み直すと止まるので、そのときは確かめる（beforeunload）。
import { useSyncExternalStore } from 'react';
import type { ReidInfo } from '@/lib/poseBackend';

export interface PendingConfirm {
  url: string; title: string; reid: ReidInfo;
  resolve: (f: any[] | null, self: 0 | 1 | null) => void;
}
export interface AnalysisJob {
  running: boolean;
  status: string;
  /** 選手の確認を待っているとき */
  confirm: PendingConfirm | null;
  /** 終わった分析の ID（結果ページへ） */
  doneId: string | null;
  doneCount: number;
  error: string | null;
}

let job: AnalysisJob = { running: false, status: '', confirm: null, doneId: null, doneCount: 0, error: null };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function getJob(): AnalysisJob { return job; }
export function updateJob(patch: Partial<AnalysisJob>) { job = { ...job, ...patch }; emit(); }
export function clearJobResult() { updateJob({ doneId: null, doneCount: 0, error: null }); }
export function useAnalysisJob(): AnalysisJob {
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, getJob, getJob);
}

const warnLeave = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };

/** 分析を裏で走らせる。同時に1つだけ。終わると doneId / error が入る */
export async function runAnalysisJob(work: () => Promise<{ lastId: string | null; count: number; shown?: boolean }>): Promise<{ lastId: string | null; count: number } | null> {
  if (job.running) return null;
  updateJob({ running: true, status: '分析を準備しています…', confirm: null, doneId: null, doneCount: 0, error: null });
  window.addEventListener('beforeunload', warnLeave);
  try {
    const r = await work();
    // shown=true（結果のページへもう進めた）ときは「終わりました」のお知らせを出さない
    updateJob({ running: false, status: '', confirm: null, doneId: r.shown ? null : r.lastId, doneCount: r.shown ? 0 : r.count });
    return r;
  } catch (e: any) {
    updateJob({ running: false, status: '', confirm: null, error: e?.message || String(e) });
    throw e;
  } finally {
    window.removeEventListener('beforeunload', warnLeave);
  }
}

/** 選手の確認を、どのページにいても出せるように入れ物に置いて待つ */
export function askConfirm(c: Omit<PendingConfirm, 'resolve'>): Promise<[any[] | null, 0 | 1 | null]> {
  return new Promise((resolve) => {
    updateJob({ confirm: { ...c, resolve: (f, s) => { updateJob({ confirm: null }); resolve([f, s]); } } });
  });
}
