import {
  BookPlus,
  Clipboard,
  ExternalLink,
  File,
  FileImage,
  FileText,
  Film,
  Heart,
  Languages,
  Library,
  MessageSquareText,
  Presentation,
  RotateCcw,
  Sparkles,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useAppStore } from '../store/useAppStore';
import type { ClipRecord } from '../types';
import { formatBytes, HoverPreview } from './HoverPreview';

export function ClipCard({ clip }: { clip: ClipRecord }) {
  const category = useAppStore((state) => state.category);
  const settings = useAppStore((state) => state.settings);
  const copyClip = useAppStore((state) => state.copyClip);
  const toggleFavorite = useAppStore((state) => state.toggleFavorite);
  const trashClip = useAppStore((state) => state.trashClip);
  const restoreClip = useAppStore((state) => state.restoreClip);
  const deleteForever = useAppStore((state) => state.deleteForever);
  const updateNote = useAppStore((state) => state.updateNote);
  const openClip = useAppStore((state) => state.openClip);
  const runAi = useAppStore((state) => state.runAi);
  const importPdfToLibrary = useAppStore((state) => state.importPdfToLibrary);
  const [preview, setPreview] = useState<{ x: number; y: number } | null>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState(clip.note);
  const hoverTimer = useRef<number>();
  const leaveTimer = useRef<number>();
  const pointer = useRef({ x: 0, y: 0 });
  const isText = clip.type === 'text' || clip.type === 'literature' || (clip.type === 'word' && !clip.fileName);
  const isFile = Boolean(clip.fileName);
  const isTrash = category === 'trash';

  useEffect(() => () => {
    window.clearTimeout(hoverTimer.current);
    window.clearTimeout(leaveTimer.current);
  }, []);

  const startPreview = (event: React.MouseEvent) => {
    pointer.current = { x: event.clientX, y: event.clientY };
    window.clearTimeout(leaveTimer.current);
    window.clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(() => setPreview(pointer.current), 1000);
  };
  const movePreview = (event: React.MouseEvent) => {
    pointer.current = { x: event.clientX, y: event.clientY };
  };
  const scheduleClose = () => {
    window.clearTimeout(hoverTimer.current);
    leaveTimer.current = window.setTimeout(() => setPreview(null), 300);
  };

  return (
    <article
      className="clip-card group no-drag"
      onMouseEnter={startPreview}
      onMouseMove={movePreview}
      onMouseLeave={scheduleClose}
      onDoubleClick={(event) => {
        if ((event.target as HTMLElement).closest('button, input')) return;
        if (isFile) void openClip(clip);
        else void copyClip(clip);
      }}
    >
      <div className="flex gap-3">
        <ClipVisual clip={clip} />
        <div className="min-w-0 flex-1">
          <div className="mb-1.5 flex items-center gap-2">
            <span className="type-badge">{typeLabel(clip.type)}</span>
            <span className="truncate text-[11px] text-slate-400">{clip.sourceApp}</span>
            <span className="ml-auto shrink-0 text-[10px] text-slate-400">{relativeTime(clip.timestamp)}</span>
          </div>
          <p className={`text-[13px] leading-[1.55] text-slate-700 ${isText ? 'line-clamp-3 whitespace-pre-wrap' : 'truncate font-medium'}`}>
            {isText ? clip.content : clip.fileName || clip.content}
          </p>
          {!isText && clip.fileSize !== undefined && (
            <p className="mt-1 text-[10px] text-slate-400">{formatBytes(clip.fileSize)}</p>
          )}
          {clip.note && !noteOpen && (
            <p className="mt-2 line-clamp-1 rounded-lg bg-white/45 px-2 py-1 text-[10px] text-slate-500">备注 · {clip.note}</p>
          )}
        </div>
      </div>

      {noteOpen && (
        <form
          className="mt-3 flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void updateNote(clip, note).then(() => setNoteOpen(false));
          }}
        >
          <input
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={2000}
            autoFocus
            placeholder="为这条内容添加备注…"
            className="field h-9 min-w-0 flex-1 px-3 text-xs"
          />
          <button className="mini-button px-3 text-xs" type="submit">保存</button>
          <button className="icon-button h-9 w-9" type="button" onClick={() => setNoteOpen(false)}><X size={14} /></button>
        </form>
      )}

      <div className="mt-3 flex items-center gap-1 border-t border-white/45 pt-2.5 opacity-70 transition-opacity group-hover:opacity-100">
        {isTrash ? (
          <>
            <Action icon={RotateCcw} label="恢复" onClick={() => void restoreClip(clip)} />
            <Action icon={Trash2} label="永久删除" danger onClick={() => void deleteForever(clip)} />
          </>
        ) : (
          <>
            <Action icon={Clipboard} label="复制" onClick={() => void copyClip(clip)} />
            <Action icon={Heart} label={clip.favorite ? '取消收藏' : '收藏'} active={clip.favorite} onClick={() => void toggleFavorite(clip)} />
            {isText && <Action icon={Languages} label="中英互译" onClick={() => void runAi(clip, 'translation')} />}
            {isText && <Action icon={Sparkles} label={settings.aiEnabled ? 'AI 总结' : 'AI 总结（需配置）'} onClick={() => void runAi(clip, 'summary')} />}
            {clip.type === 'pdf' && isFile && (
              <Action
                icon={BookPlus}
                label={settings.aiEnabled ? '导入文献库' : '导入文献库（需启用 AI）'}
                onClick={() => void importPdfToLibrary(clip)}
              />
            )}
            {isFile && <Action icon={ExternalLink} label="打开" onClick={() => void openClip(clip)} />}
            <Action icon={MessageSquareText} label="备注" onClick={() => setNoteOpen((open) => !open)} />
            <span className="flex-1" />
            <Action icon={Trash2} label="回收" danger onClick={() => void trashClip(clip)} />
          </>
        )}
      </div>

      {preview && (
        <HoverPreview
          clip={clip}
          x={preview.x}
          y={preview.y}
          onEnter={() => window.clearTimeout(leaveTimer.current)}
          onLeave={scheduleClose}
        />
      )}
    </article>
  );
}

function ClipVisual({ clip }: { clip: ClipRecord }) {
  if (clip.type === 'image') {
    return (
      <div className="h-14 w-14 shrink-0 overflow-hidden rounded-2xl border border-white/70 bg-white/50">
        <img src={`deeppaper://thumb/${clip.id}`} alt="" className="h-full w-full object-cover" loading="lazy" />
      </div>
    );
  }
  const Icon = ({
    text: Type,
    word: FileText,
    pdf: File,
    ppt: Presentation,
    video: Film,
    literature: Library,
    other: FileImage,
  } as const)[clip.type];
  return (
    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-white/50 text-[var(--accent)] shadow-[inset_0_0_0_1px_rgba(255,255,255,.55)]">
      <Icon size={19} strokeWidth={1.65} />
    </span>
  );
}

function Action({
  icon: Icon,
  label,
  onClick,
  active,
  danger,
  disabled,
}: {
  icon: typeof Clipboard;
  label: string;
  onClick: () => void;
  active?: boolean;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      className={`card-action ${active ? 'card-action-active' : ''} ${danger ? 'card-action-danger' : ''}`}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
    >
      <Icon size={14} strokeWidth={1.8} />
    </button>
  );
}

function typeLabel(type: ClipRecord['type']): string {
  return ({ text: '文字', image: '图片', word: 'WORD', pdf: 'PDF', ppt: 'PPT', video: '视频', literature: '文献', other: '其他' })[type];
}

function relativeTime(timestamp: number): string {
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (seconds < 60) return '刚刚';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分钟前`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)} 小时前`;
  if (seconds < 604_800) return `${Math.floor(seconds / 86_400)} 天前`;
  return new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric' }).format(timestamp);
}
