// 登録してある八段の先生のお手本動画（YouTube など）から、比べる技に合う1本を選ぶ。
// 選び方: 八段・同じ技 ＞ 八段 ＞ なければ既定（全日本剣道連盟の参考動画）
import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { EIGHTDAN_FALLBACK } from '@/lib/referenceLinks';

const is8dan = (grade?: string) => /8\s*段|八段|範士/.test(grade || '');

export interface EightDanVideo { url: string; title: string; master: string; grade: string; registered: boolean }

let cache: Promise<any[]> | null = null;
const loadList = () => (cache ||= base44.entities.ReferenceVideo.list('-created_date', 500).catch(() => []));

export function useEightDanVideo(technique?: string | null): EightDanVideo {
  const [ref8, setRef8] = useState<any>(null);
  useEffect(() => {
    let off = false;
    loadList().then((list: any[]) => {
      if (off) return;
      // スライド資料は動画ではないので除く
      const vids = (list || []).filter((v) => !(Array.isArray(v.slides) && v.slides.length) && (v.source_url || v.video_url));
      setRef8(vids.find((v) => is8dan(v.grade) && technique && v.technique_type === technique) || vids.find((v) => is8dan(v.grade)) || null);
    });
    return () => { off = true; };
  }, [technique]);
  if (!ref8) return { ...EIGHTDAN_FALLBACK, registered: false } as EightDanVideo;
  const master = ref8.master_name || '';
  const grade = ref8.grade || '八段';
  return { url: ref8.source_url || ref8.video_url, title: ref8.title || 'お手本', master: master.includes(grade) ? master : [grade, master].filter(Boolean).join('・'), grade, registered: true };
}
