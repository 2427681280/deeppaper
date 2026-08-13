import { create } from 'zustand';
import type {
  AiSummary,
  AppSettings,
  ClipFilters,
  ClipRecord,
  SettingsPatch,
  TranslationResult,
} from '../types';

export type Category = NonNullable<ClipFilters['category']> | 'commands';

interface AiDialogState {
  open: boolean;
  mode: 'summary' | 'translation' | 'import';
  clip: ClipRecord | null;
  loading: boolean;
  summary?: AiSummary;
  translation?: TranslationResult;
  error?: string;
}

interface AppState {
  clips: ClipRecord[];
  settings: AppSettings;
  category: Category;
  query: string;
  loading: boolean;
  visible: boolean;
  settingsOpen: boolean;
  toast: string;
  aiDialog: AiDialogState;
  initialize: () => Promise<void>;
  refreshClips: () => Promise<void>;
  setCategory: (category: Category) => void;
  setQuery: (query: string) => void;
  setVisible: (visible: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setSettings: (settings: AppSettings) => void;
  updateSettings: (patch: SettingsPatch) => Promise<AppSettings>;
  copyClip: (clip: ClipRecord) => Promise<void>;
  toggleFavorite: (clip: ClipRecord) => Promise<void>;
  trashClip: (clip: ClipRecord) => Promise<void>;
  restoreClip: (clip: ClipRecord) => Promise<void>;
  deleteForever: (clip: ClipRecord) => Promise<void>;
  updateNote: (clip: ClipRecord, note: string) => Promise<void>;
  openClip: (clip: ClipRecord) => Promise<void>;
  runAi: (clip: ClipRecord, mode: 'summary' | 'translation') => Promise<void>;
  importPdfToLibrary: (clip: ClipRecord) => Promise<void>;
  closeAiDialog: () => void;
  showToast: (message: string) => void;
}

const defaultSettings: AppSettings = {
  autoLaunch: false,
  retentionDays: 7,
  autoCleanTrash: true,
  accentColor: '#5b8def',
  opacity: 0.86,
  sidebarWidth: 420,
  aiEnabled: false,
  aiProvider: 'openai',
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-4o-mini',
  hasApiKey: false,
  secureStorageAvailable: true,
};

let searchTimer: number | undefined;
let toastTimer: number | undefined;

export const useAppStore = create<AppState>((set, get) => ({
  clips: [],
  settings: defaultSettings,
  category: 'all',
  query: '',
  loading: true,
  visible: false,
  settingsOpen: false,
  toast: '',
  aiDialog: { open: false, mode: 'summary', clip: null, loading: false },

  initialize: async () => {
    try {
      const settings = await window.deepPaper.settings.get();
      set({ settings });
      await get().refreshClips();
    } catch (error) {
      get().showToast(friendlyError(error));
    } finally {
      set({ loading: false });
    }
  },

  refreshClips: async () => {
    const { category, query } = get();
    if (category === 'commands') {
      set({ clips: [], loading: false });
      return;
    }
    try {
      const clips = await window.deepPaper.clips.list({ category, query });
      set({ clips });
    } catch (error) {
      get().showToast(friendlyError(error));
    }
  },

  setCategory: (category) => {
    if (category === 'commands') {
      set({ category, clips: [], loading: false });
      return;
    }
    set({ category, loading: true });
    void get().refreshClips().finally(() => set({ loading: false }));
  },

  setQuery: (query) => {
    set({ query });
    if (get().category === 'commands') return;
    if (searchTimer) window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => void get().refreshClips(), 180);
  },

  setVisible: (visible) => {
    set(visible ? { visible } : { visible, clips: [] });
    if (visible && get().category !== 'commands') void get().refreshClips();
  },

  setSettingsOpen: (open) => {
    set({ settingsOpen: open });
    void window.deepPaper.window.setInteractionLock(open || get().aiDialog.open);
  },

  setSettings: (settings) => set({ settings }),

  updateSettings: async (patch) => {
    const settings = await window.deepPaper.settings.update(patch);
    set({ settings });
    return settings;
  },

  copyClip: async (clip) => {
    const response = await window.deepPaper.clips.copy(clip.id);
    get().showToast(response.message || (response.ok ? '已复制' : '复制失败'));
  },

  toggleFavorite: async (clip) => {
    const response = await window.deepPaper.clips.favorite(clip.id, !clip.favorite);
    if (!response.ok) return get().showToast(response.message || '操作失败');
    set((state) => ({
      clips: state.clips.map((item) => item.id === clip.id ? { ...item, favorite: !clip.favorite } : item),
    }));
    get().showToast(clip.favorite ? '已取消收藏' : '已收藏');
  },

  trashClip: async (clip) => {
    const response = await window.deepPaper.clips.trash(clip.id);
    get().showToast(response.ok ? '已移至回收站' : response.message || '操作失败');
    if (response.ok) await get().refreshClips();
  },

  restoreClip: async (clip) => {
    const response = await window.deepPaper.clips.restore(clip.id);
    get().showToast(response.ok ? '已恢复' : response.message || '恢复失败');
    if (response.ok) await get().refreshClips();
  },

  deleteForever: async (clip) => {
    const response = await window.deepPaper.clips.deleteForever(clip.id);
    get().showToast(response.ok ? '已永久删除' : response.message || '删除失败');
    if (response.ok) await get().refreshClips();
  },

  updateNote: async (clip, note) => {
    const response = await window.deepPaper.clips.updateNote(clip.id, note);
    if (!response.ok) return get().showToast(response.message || '备注保存失败');
    set((state) => ({
      clips: state.clips.map((item) => item.id === clip.id ? { ...item, note } : item),
    }));
    get().showToast('备注已保存');
  },

  openClip: async (clip) => {
    const response = await window.deepPaper.clips.open(clip.id);
    get().showToast(response.ok ? '已交给系统打开' : response.message || '无法打开');
  },

  runAi: async (clip, mode) => {
    set({ aiDialog: { open: true, mode, clip, loading: true } });
    void window.deepPaper.window.setInteractionLock(true);
    try {
      if (mode === 'summary') {
        const summary = await window.deepPaper.ai.summarize(clip.id);
        set({ aiDialog: { open: true, mode, clip, loading: false, summary } });
      } else {
        const translation = await window.deepPaper.ai.translate(clip.id);
        set({ aiDialog: { open: true, mode, clip, loading: false, translation } });
      }
    } catch (error) {
      set({ aiDialog: { open: true, mode, clip, loading: false, error: friendlyError(error) } });
    }
  },

  importPdfToLibrary: async (clip) => {
    set({ aiDialog: { open: true, mode: 'import', clip, loading: true } });
    void window.deepPaper.window.setInteractionLock(true);
    try {
      const response = await window.deepPaper.literature.importPdf(clip.id);
      if (!response.ok || !response.summary) {
        throw new Error(response.message || 'PDF 导入文献库失败。');
      }
      set({
        query: '',
        aiDialog: { open: true, mode: 'import', clip, loading: false, summary: response.summary },
      });
      get().setCategory('literature');
      get().showToast(response.message || 'PDF 已导入文献库');
    } catch (error) {
      set({
        aiDialog: { open: true, mode: 'import', clip, loading: false, error: friendlyError(error) },
      });
    }
  },

  closeAiDialog: () => {
    set({ aiDialog: { open: false, mode: 'summary', clip: null, loading: false } });
    void window.deepPaper.window.setInteractionLock(get().settingsOpen);
  },

  showToast: (message) => {
    set({ toast: message });
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => set({ toast: '' }), 2200);
  },
}));

export function friendlyError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/^Error invoking remote method '[^']+': Error:\s*/, '').replace(/^Error:\s*/, '');
}
