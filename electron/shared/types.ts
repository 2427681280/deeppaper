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
  /** 不传或 <= 0 表示不限制返回条数 */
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

export type SettingsPatch = Partial<Omit<AppSettings, 'hasApiKey' | 'secureStorageAvailable'>> & {
  apiKey?: string;
};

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

export interface OperationResult {
  ok: boolean;
  message?: string;
}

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
