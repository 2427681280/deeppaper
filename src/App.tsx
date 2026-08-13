import { ChevronDown, ChevronRight, ClipboardList, Command, Search, Settings, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AiDialog } from './components/AiDialog';
import { BottomLibraryNav, CategoryBar } from './components/CategoryBar';
import { ClipCard } from './components/ClipCard';
import { CommandLibrary } from './components/CommandLibrary';
import { SettingsModal } from './components/SettingsModal';
import { COMMAND_COUNT } from './data/commandCatalog';
import { useAppStore } from './store/useAppStore';
import type { ClipRecord } from './types';

export default function App() {
  const clips = useAppStore((state) => state.clips);
  const settings = useAppStore((state) => state.settings);
  const category = useAppStore((state) => state.category);
  const query = useAppStore((state) => state.query);
  const loading = useAppStore((state) => state.loading);
  const visible = useAppStore((state) => state.visible);
  const settingsOpen = useAppStore((state) => state.settingsOpen);
  const toast = useAppStore((state) => state.toast);
  const initialize = useAppStore((state) => state.initialize);
  const refreshClips = useAppStore((state) => state.refreshClips);
  const setQuery = useAppStore((state) => state.setQuery);
  const setVisible = useAppStore((state) => state.setVisible);
  const setSettings = useAppStore((state) => state.setSettings);
  const setSettingsOpen = useAppStore((state) => state.setSettingsOpen);

  useEffect(() => {
    void initialize();
    const cleanups = [
      window.deepPaper.onClipsChanged(() => void refreshClips()),
      window.deepPaper.onSettingsChanged(setSettings),
      window.deepPaper.onSidebarVisibility(setVisible),
      window.deepPaper.onOpenSettings(() => setSettingsOpen(true)),
    ];
    void window.deepPaper.window.ready();
    return () => cleanups.forEach((cleanup) => cleanup());
  }, [initialize, refreshClips, setSettings, setSettingsOpen, setVisible]);

  useEffect(() => {
    document.documentElement.style.setProperty('--accent', settings.accentColor);
    document.documentElement.style.setProperty('--panel-opacity', String(settings.opacity));
  }, [settings.accentColor, settings.opacity]);

  const dayGroups = useMemo(() => groupClipsByDay(clips), [clips]);

  const [collapsedDays, setCollapsedDays] = useState<ReadonlySet<string>>(loadCollapsedDays);
  const toggleDay = useCallback((key: string) => {
    setCollapsedDays((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      try {
        window.localStorage.setItem(COLLAPSED_DAYS_STORAGE_KEY, JSON.stringify([...next]));
      } catch {
        // 持久化失败不影响折叠功能本身
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (settingsOpen) setSettingsOpen(false);
      else void window.deepPaper.window.hide();
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [settingsOpen, setSettingsOpen]);

  return (
    <main className={`sidebar-stage ${visible ? 'is-visible' : ''}`}>
      <section className="glass-panel">
        <header className="drag-region flex items-center gap-3 px-4 pb-3 pt-4">
          <div className="logo-mark">D</div>
          <div className="min-w-0 flex-1">
            <h1 className="text-[15px] font-semibold tracking-[-.02em] text-slate-800">DeepPaper</h1>
            <p className="mt-0.5 text-[9px] font-medium tracking-[.17em] text-slate-400">THINK BEYOND CLIPBOARD</p>
          </div>
          <div className="no-drag flex gap-1">
            <button type="button" className="icon-button" onClick={() => setSettingsOpen(true)} aria-label="打开设置">
              <Settings size={16} />
            </button>
            <button type="button" className="icon-button" onClick={() => void window.deepPaper.window.hide()} aria-label="隐藏">
              <X size={16} />
            </button>
          </div>
        </header>

        <div className="no-drag px-4 pb-3">
          <label className="search-box">
            <Search size={15} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={category === 'commands' ? '搜索指令、功能或说明…' : '搜索内容、备注或来源…'}
            />
            <span><Command size={10} /> K</span>
          </label>
        </div>

        <CategoryBar />

        <div className="mx-4 flex items-center justify-between border-t border-white/45 py-2.5 text-[10px] text-slate-400">
          <span>{categoryName(category)}</span>
          <span>{category === 'commands' ? `${COMMAND_COUNT} 条内置指令` : `${clips.length} 条记录`}</span>
        </div>

        <div className="content-scroll no-drag flex-1 overflow-y-auto px-3 pb-4">
          {category === 'commands' ? (
            <CommandLibrary query={query} />
          ) : loading ? (
            <div className="space-y-2 px-1 pt-1">
              {[0, 1, 2, 3].map((item) => <div key={item} className="skeleton-card" />)}
            </div>
          ) : clips.length ? (
            <div className="space-y-3 px-1 pt-1">
              {dayGroups.map((group) => {
                const collapsed = collapsedDays.has(group.key);
                return (
                  <section key={group.key}>
                    <button
                      type="button"
                      className="clip-day-header sticky top-0 z-10 w-full"
                      onClick={() => toggleDay(group.key)}
                      aria-expanded={!collapsed}
                    >
                      <span className="flex items-center gap-1.5">
                        {collapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                        {group.label}
                      </span>
                      <span className="opacity-70">{group.items.length} 条</span>
                    </button>
                    {!collapsed && (
                      <div className="space-y-2">
                        {group.items.map((clip) => <ClipCard key={clip.id} clip={clip} />)}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          ) : (
            <EmptyState query={query} category={category} />
          )}
        </div>

        <BottomLibraryNav />

        <footer className="pointer-events-none flex items-center justify-center gap-2 border-t border-white/40 py-2.5 text-[9px] tracking-wide text-slate-400">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--accent)]" />
          {category === 'commands' ? '点击指令快速复制 · 危险操作请先确认' : '剪贴板监听中 · 双击条目快速复制'}
        </footer>

        {settingsOpen && <SettingsModal />}
        <AiDialog />
        {toast && <div className="toast-message no-drag">{toast}</div>}
      </section>
    </main>
  );
}

interface DayGroup {
  key: string;
  label: string;
  items: ClipRecord[];
}

const COLLAPSED_DAYS_STORAGE_KEY = 'deeppaper.collapsedDays';

function loadCollapsedDays(): ReadonlySet<string> {
  try {
    const raw = window.localStorage.getItem(COLLAPSED_DAYS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? new Set(parsed.filter((item): item is string => typeof item === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function dayLabel(date: Date): string {
  const now = new Date();
  const diffDays = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  const week = `星期${WEEKDAYS[date.getDay()]}`;
  if (diffDays === 0) return `今天 · ${week}`;
  if (diffDays === 1) return `昨天 · ${week}`;
  const datePart = date.getFullYear() === now.getFullYear()
    ? `${date.getMonth() + 1}月${date.getDate()}日`
    : `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
  return `${datePart} · ${week}`;
}

function groupClipsByDay(clips: ClipRecord[]): DayGroup[] {
  const groups: DayGroup[] = [];
  const byKey = new Map<string, DayGroup>();
  for (const clip of clips) {
    const date = new Date(clip.timestamp);
    const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
    let group = byKey.get(key);
    if (!group) {
      group = { key, label: dayLabel(date), items: [] };
      byKey.set(key, group);
      groups.push(group);
    }
    group.items.push(clip);
  }
  return groups;
}

function EmptyState({ query, category }: { query: string; category: string }) {
  return (
    <div className="grid h-full min-h-[270px] place-items-center px-8 text-center">
      <div>
        <span className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-[24px] border border-white/65 bg-white/35 text-[var(--accent)] shadow-sm">
          <ClipboardList size={27} strokeWidth={1.35} />
        </span>
        <h2 className="text-sm font-medium text-slate-600">{query ? '没有匹配的内容' : category === 'trash' ? '回收站是空的' : '等待你的下一次复制'}</h2>
        <p className="mx-auto mt-2 max-w-[220px] text-[11px] leading-5 text-slate-400">
          {query ? '尝试更短的关键词，或切换到“全部”分类。' : '文字、图片与文档会在复制后自动整理到这里。'}
        </p>
      </div>
    </div>
  );
}

function categoryName(category: string): string {
  return ({ all: '最近内容', favorite: '我的收藏', text: '文字', image: '图片', word: 'Word', pdf: 'PDF', ppt: 'PPT', video: '视频', literature: '文献库', commands: '指令库', trash: '回收站' } as Record<string, string>)[category] || '最近内容';
}
