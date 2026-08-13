import { contextBridge, ipcRenderer } from 'electron';
import type {
  AiSummary,
  AppSettings,
  ClipFilters,
  ClipRecord,
  CustomCommand,
  CustomCommandInput,
  OperationResult,
  PdfImportResult,
  SettingsPatch,
  TranslationResult,
} from '../shared/types';

const on = <T>(channel: string, callback: (value: T) => void) => {
  const listener = (_event: Electron.IpcRendererEvent, value: T) => callback(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

contextBridge.exposeInMainWorld('deepPaper', {
  clips: {
    list: (filters: ClipFilters): Promise<ClipRecord[]> => ipcRenderer.invoke('clips:list', filters),
    copy: (id: number): Promise<OperationResult> => ipcRenderer.invoke('clips:copy', id),
    favorite: (id: number, favorite: boolean): Promise<OperationResult> =>
      ipcRenderer.invoke('clips:favorite', id, favorite),
    trash: (id: number): Promise<OperationResult> => ipcRenderer.invoke('clips:trash', id),
    restore: (id: number): Promise<OperationResult> => ipcRenderer.invoke('clips:restore', id),
    deleteForever: (id: number): Promise<OperationResult> => ipcRenderer.invoke('clips:delete-forever', id),
    updateNote: (id: number, note: string): Promise<OperationResult> => ipcRenderer.invoke('clips:update-note', id, note),
    open: (id: number): Promise<OperationResult> => ipcRenderer.invoke('clips:open', id),
  },
  settings: {
    get: (): Promise<AppSettings> => ipcRenderer.invoke('settings:get'),
    update: (patch: SettingsPatch): Promise<AppSettings> => ipcRenderer.invoke('settings:update', patch),
    testAi: (draft: SettingsPatch): Promise<OperationResult> => ipcRenderer.invoke('settings:test-ai', draft),
  },
  ai: {
    summarize: (id: number): Promise<AiSummary> => ipcRenderer.invoke('ai:summarize', id),
    translate: (id: number): Promise<TranslationResult> => ipcRenderer.invoke('ai:translate', id),
  },
  literature: {
    importPdf: (id: number): Promise<PdfImportResult> => ipcRenderer.invoke('literature:import-pdf', id),
  },
  commands: {
    copy: (command: string): Promise<OperationResult> => ipcRenderer.invoke('commands:copy', command),
    list: (): Promise<CustomCommand[]> => ipcRenderer.invoke('commands:list'),
    save: (input: CustomCommandInput): Promise<CustomCommand> => ipcRenderer.invoke('commands:save', input),
    delete: (id: number): Promise<OperationResult> => ipcRenderer.invoke('commands:delete', id),
  },
  window: {
    ready: (): Promise<void> => ipcRenderer.invoke('window:renderer-ready'),
    hide: (): Promise<void> => ipcRenderer.invoke('window:hide'),
    setInteractionLock: (locked: boolean): Promise<void> => ipcRenderer.invoke('window:interaction-lock', locked),
  },
  onClipsChanged: (callback: () => void) => on<void>('clips:changed', callback),
  onSettingsChanged: (callback: (settings: AppSettings) => void) => on<AppSettings>('settings:changed', callback),
  onSidebarVisibility: (callback: (visible: boolean) => void) => on<boolean>('sidebar:visibility', callback),
  onOpenSettings: (callback: () => void) => on<void>('settings:open', callback),
});
