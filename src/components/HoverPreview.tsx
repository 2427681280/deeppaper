import { File, FileImage, FileText, Film, LoaderCircle, Presentation } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useState } from 'react';
import type { ClipRecord } from '../types';

interface HoverPreviewProps {
  clip: ClipRecord;
  x: number;
  y: number;
  onEnter: () => void;
  onLeave: () => void;
}

export function HoverPreview({ clip, x, y, onEnter, onLeave }: HoverPreviewProps) {
  const width = 310;
  const left = Math.max(12, Math.min(x + 15, window.innerWidth - width - 12));
  const top = Math.max(12, Math.min(y - 18, window.innerHeight - 330));
  const isText = clip.type === 'text' || clip.type === 'literature' || (clip.type === 'word' && !clip.fileName);
  const documentPath = clip.originalPath ?? (clip.fileName ? clip.content : '');
  const isDocument = /\.(pdf|ppt|pptx)$/i.test(documentPath);

  return createPortal((
    <aside
      className="preview-popover no-drag"
      style={{ left, top, width }}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      aria-label="内容预览"
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <span className="text-[11px] font-semibold tracking-[.12em] text-slate-500">QUICK LOOK</span>
        <span className="max-w-[185px] truncate text-[11px] text-slate-400">{clip.fileName || labelForType(clip.type)}</span>
      </div>
      {isDocument ? (
        <DocumentFirstPagePreview key={clip.id} clip={clip} />
      ) : clip.type === 'image' ? (
        <div className="overflow-hidden rounded-2xl border border-white/60 bg-white/35">
          <img src={`deeppaper://asset/${clip.id}`} alt="剪贴板图片预览" className="max-h-[270px] w-full object-contain" />
        </div>
      ) : isText ? (
        <div className="preview-text max-h-[260px] overflow-auto whitespace-pre-wrap text-[12px] leading-6 text-slate-700">
          {clip.content.split(/\r?\n/).slice(0, 20).join('\n')}
        </div>
      ) : (
        <FilePreview clip={clip} />
      )}
    </aside>
  ), document.body);
}

function DocumentFirstPagePreview({ clip }: { clip: ClipRecord }) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  if (failed) return <FilePreview clip={clip} previewUnavailable />;

  return (
    <div className="relative flex min-h-[190px] items-center justify-center overflow-hidden rounded-2xl border border-white/60 bg-white/35">
      {!loaded && (
        <div className="absolute inset-0 grid place-items-center text-[var(--accent)]">
          <LoaderCircle className="animate-spin" size={24} strokeWidth={1.7} />
        </div>
      )}
      <img
        src={`deeppaper://preview/${clip.id}`}
        alt={`${clip.fileName || '文档'} 第一页预览`}
        className={`max-h-[270px] w-full object-contain transition-opacity duration-200 ${loaded ? 'opacity-100' : 'opacity-0'}`}
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
      />
      {loaded && (
        <span className="absolute bottom-2 right-2 rounded-full border border-white/60 bg-white/75 px-2.5 py-1 text-[9px] font-medium tracking-wide text-slate-500 shadow-sm backdrop-blur-md">
          {clip.type === 'ppt' ? 'PPT · 第一面' : 'PDF · 第一页'}
        </span>
      )}
    </div>
  );
}

function FilePreview({ clip, previewUnavailable = false }: { clip: ClipRecord; previewUnavailable?: boolean }) {
  const Icon = clip.type === 'video'
    ? Film
    : clip.type === 'ppt'
      ? Presentation
      : clip.type === 'word'
        ? FileText
        : clip.type === 'image'
          ? FileImage
          : File;
  return (
    <div className="flex min-h-[190px] flex-col items-center justify-center rounded-2xl border border-white/55 bg-white/30 px-5 text-center">
      <span className="mb-4 grid h-16 w-16 place-items-center rounded-[22px] bg-white/70 text-[var(--accent)] shadow-sm">
        <Icon size={30} strokeWidth={1.5} />
      </span>
      <p className="max-w-full truncate text-sm font-medium text-slate-700">{clip.fileName || clip.content}</p>
      <p className="mt-1 text-xs text-slate-400">
        {previewUnavailable ? '首屏预览不可用 · 双击可打开文件' : `${formatBytes(clip.fileSize)} · 点击列表中的打开按钮`}
      </p>
    </div>
  );
}

function labelForType(type: ClipRecord['type']): string {
  return ({
    text: '文字内容', image: '图片', word: 'Word 内容', pdf: 'PDF 文件', ppt: 'PPT 文件',
    video: '视频文件', literature: '文献片段', other: '其他内容',
  })[type];
}

export function formatBytes(bytes?: number): string {
  if (bytes === undefined) return '大小未知';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
