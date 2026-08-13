export type ClipType = 'text' | 'image' | 'word' | 'pdf' | 'ppt' | 'video' | 'literature' | 'other';

export interface ClipRecord {
  id: number;
  type: ClipType;
  content: string;
  sourceApp: string;
  timestamp: number;
  expiredAt: number;
  favorite: boolean;
  note: string;
  deletedAt: number | null;
  fileName?: string;
  fileSize?: number;
  originalPath?: string;
}

export interface ClipFilters {
  category?: ClipType | 'all' | 'trash' | 'favorite';
  query?: string;
  limit?: number;
  offset?: number;
}

export type AiProvider = 'openai' | 'custom';
export const SIDEBAR_MIN_WIDTH = 340;
export const SIDEBAR_MAX_WIDTH = 500;

export interface AppSettings {
  autoLaunch: boolean;
  retentionDays: 3 | 7 | 30;
  autoCleanTrash: boolean;
  accentColor: string;
  opacity: number;
  sidebarWidth: number;
  aiEnabled: boolean;
  aiProvider: AiProvider;
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
  secureStorageAvailable: boolean;
}

export type SettingsPatch = Partial<Omit<AppSettings, 'hasApiKey' | 'secureStorageAvailable'>> & { apiKey?: string };

export interface AiSummary {
  innovation: string;
  method: string;
  overview: string;
}

export interface PdfImportResult extends OperationResult {
  literatureId?: number;
  summary?: AiSummary;
}

export interface TranslationResult {
  sourceLanguage: 'zh' | 'en';
  targetLanguage: 'zh' | 'en';
  translation: string;
}

export interface OperationResult { ok: boolean; message?: string }

export type CommandScope = 'linux' | 'git';

export interface CustomCommand {
  id: number;
  scope: CommandScope;
  group: string;
  name: string;
  command: string;
  note: string;
  createdAt: number;
  updatedAt: number;
}

export interface CustomCommandInput {
  id?: number;
  scope: CommandScope;
  group: string;
  name: string;
  command: string;
  note: string;
}

export interface DeepPaperApi {
  clips: {
    list: (filters: ClipFilters) => Promise<ClipRecord[]>;
    copy: (id: number) => Promise<OperationResult>;
    favorite: (id: number, favorite: boolean) => Promise<OperationResult>;
    trash: (id: number) => Promise<OperationResult>;
    restore: (id: number) => Promise<OperationResult>;
    deleteForever: (id: number) => Promise<OperationResult>;
    updateNote: (id: number, note: string) => Promise<OperationResult>;
    open: (id: number) => Promise<OperationResult>;
  };
  settings: {
    get: () => Promise<AppSettings>;
    update: (patch: SettingsPatch) => Promise<AppSettings>;
    testAi: (draft: SettingsPatch) => Promise<OperationResult>;
  };
  ai: {
    summarize: (id: number) => Promise<AiSummary>;
    translate: (id: number) => Promise<TranslationResult>;
  };
  literature: {
    importPdf: (id: number) => Promise<PdfImportResult>;
  };
  commands: {
    copy: (command: string) => Promise<OperationResult>;
    list: () => Promise<CustomCommand[]>;
    save: (input: CustomCommandInput) => Promise<CustomCommand>;
    delete: (id: number) => Promise<OperationResult>;
  };
  window: {
    ready: () => Promise<void>;
    hide: () => Promise<void>;
    setInteractionLock: (locked: boolean) => Promise<void>;
  };
  onClipsChanged: (callback: () => void) => () => void;
  onSettingsChanged: (callback: (settings: AppSettings) => void) => () => void;
  onSidebarVisibility: (callback: (visible: boolean) => void) => () => void;
  onOpenSettings: (callback: () => void) => () => void;
}
