import React from 'react';
import { Trash2, CheckCircle, Ruler, Loader2, Link2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import VideoThumbnail, { isSlideFile } from '@/components/kendo/VideoThumbnail';

export default function VideoCard({ video, techniqueLabel, onDelete, onMakeTemplate, templateBusy, templateLines }) {
  const url = video.source_url || video.video_url;
  const hasTemplate = templateLines && templateLines.length > 0;
  // スライド資料（pptx等）は骨格抽出・基準テンプレの対象外なので、それ用のUIは出さない
  const isSlide = isSlideFile(video.video_url) || isSlideFile(video.source_url);

  return (
    <div className="bg-white rounded-xl border border-stone-100 overflow-hidden flex flex-col">
      <VideoThumbnail url={url} title={video.title} />
      <div className="p-3 flex-1 flex flex-col">
        <div className="flex items-start justify-between gap-1">
          <h3 className="font-medium text-stone-900 text-sm leading-tight">{video.title}</h3>
          {onDelete && (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => onDelete(video.id)}
              className="h-6 w-6 text-stone-300 hover:text-red-500 flex-shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
        <div className="flex items-center flex-wrap gap-1.5 mt-1.5">
          <span className="text-xs bg-brand-50 text-brand-700 px-1.5 py-0.5 rounded">
            {isSlide ? 'スライド資料' : techniqueLabel}
          </span>
          {video.grade && (
            <span className="text-xs bg-stone-50 text-stone-600 px-1.5 py-0.5 rounded">
              {video.grade}
            </span>
          )}
          {!isSlide && (
            <span className={`text-xs px-1.5 py-0.5 rounded flex items-center gap-0.5
              ${video.status === 'ready' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
              {video.status === 'ready' && <CheckCircle className="h-3 w-3" />}
              {video.status === 'ready' ? '完了' : '未抽出'}
            </span>
          )}
          {hasTemplate && (
            <span className="text-xs bg-brand-600 text-white px-1.5 py-0.5 rounded flex items-center gap-0.5">
              <Ruler className="h-3 w-3" />基準テンプレ有
            </span>
          )}
        </div>
        {video.description && (
          <p className="text-xs text-stone-400 mt-1 line-clamp-2">{video.description}</p>
        )}

        {url && (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            title={url}
            className="mt-1.5 flex items-center gap-1 text-[11px] text-brand-600 hover:underline"
          >
            <Link2 className="h-3 w-3 shrink-0" />
            <span className="truncate">参照URL: {url}</span>
          </a>
        )}

        {onMakeTemplate && !isSlide && (
          <div className="mt-2.5">
            <Button
              variant="outline"
              size="sm"
              onClick={() => onMakeTemplate(video)}
              disabled={templateBusy}
              className="w-full h-8 text-xs gap-1.5 border-brand-200 text-brand-700 hover:bg-brand-50"
            >
              {templateBusy ? (
                <><Loader2 className="h-3.5 w-3.5 animate-spin" />骨格を解析中…</>
              ) : (
                <><Ruler className="h-3.5 w-3.5" />{hasTemplate ? '基準テンプレを再作成' : '基準テンプレを作成'}</>
              )}
            </Button>
            {hasTemplate && (
              <div className="mt-2 bg-brand-50/60 border border-brand-100 rounded-lg p-2 space-y-0.5">
                {templateLines.map((l, i) => (
                  <p key={i} className="text-[11px] leading-relaxed text-stone-600">{l}</p>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
