import {
  app,
  BrowserWindow,
  clipboard,
  ipcMain,
  Menu,
  nativeImage,
  powerMonitor,
  protocol,
  safeStorage,
  screen,
  shell,
  Tray,
} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { SIDEBAR_MAX_WIDTH, SIDEBAR_MIN_WIDTH } from '../shared/types';
import type {
  AppSettings,
  ClipFilters,
  ClipRecord,
  CustomCommandInput,
  OperationResult,
  SettingsPatch,
} from '../shared/types';
import { AiService, mergeAiDraft, type AiRuntimeConfig } from './ai-service';
import { ClipboardMonitor, clipboardImageFromPath } from './clipboard-monitor';
import { DeepPaperDatabase } from './database';
import {
  EdgeTriggerController,
  isPointInSidebarTriggerZone,
  sidebarVerticalBounds,
} from './edge-trigger';

// DeepPaper spends most of its lifetime in the tray. Software compositing is
// sufficient for the narrow sidebar and avoids a permanent Chromium GPU
// process while the window is asleep.
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('in-process-gpu');
app.commandLine.appendSwitch('disable-software-rasterizer');

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'deeppaper',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  },
]);

const isDevelopment = Boolean(process.env.VITE_DEV_SERVER_URL);
let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let database: DeepPaperDatabase | null = null;
let clipboardMonitor: ClipboardMonitor | null = null;
let cursorTimer: NodeJS.Timeout | null = null;
let cleanupTimer: NodeJS.Timeout | null = null;
let hibernateTimer: NodeJS.Timeout | null = null;
let outsideSince = 0;
let sidebarVisible = false;
let interactionLocked = false;
let quitting = false;
let mediaProtocolRegistered = false;
let windowReady = false;
let rendererBridgeReady = false;
let windowStartupCompleted = false;
let pendingSidebarShow: { focus: boolean; targetDisplay?: Electron.Display } | null = null;
let openSettingsWhenReady = false;

const EDGE_DWELL_MS = 100;
const EDGE_REOPEN_COOLDOWN_MS = 800;
const OUTSIDE_DWELL_MS = 220;
const SIDEBAR_TRANSITION_MS = 220;
const WINDOW_HIBERNATE_MS = 10_000;
const aiService = new AiService();
const edgeTrigger = new EdgeTriggerController(EDGE_DWELL_MS);
const importingPdfIds = new Set<number>();
const documentPreviewCache = new Map<number, { signature: string; data: Buffer | null }>();
const documentPreviewJobs = new Map<number, Promise<Buffer | null>>();
const resizedImageCache = new Map<string, { signature: string; data: Buffer | null }>();
const MAX_DOCUMENT_PREVIEWS = 8;
const MAX_RESIZED_IMAGES = 32;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showSidebar(true));
}

app.whenReady().then(async () => {
  app.setAppUserModelId('com.deeppaper.app');
  const userData = app.getPath('userData');
  const mediaDirectory = path.join(userData, 'clipboard-media');
  database = new DeepPaperDatabase(path.join(userData, 'deeppaper.sqlite3'), mediaDirectory);
  createTray();
  registerIpc();

  clipboardMonitor = new ClipboardMonitor(
    database,
    mediaDirectory,
    broadcastClipsChanged,
  );
  clipboardMonitor.start();
  startCursorMonitor();
  runCleanup();
  cleanupTimer = setInterval(runCleanup, 60 * 60 * 1000);

  // Electron has no cross-platform clipboard change event. Focus/activation and
  // resume checks supplement the canonical 500 ms poll so short-lived changes
  // around sleep and app activation are still captured immediately.
  app.on('browser-window-focus', () => clipboardMonitor?.forceCheck());
  app.on('activate', () => clipboardMonitor?.forceCheck());
  powerMonitor.on('resume', () => clipboardMonitor?.forceCheck());

  if (process.platform === 'darwin') app.dock?.hide();
}).catch((error) => {
  console.error('[startup] fatal error', error);
  app.quit();
});

app.on('before-quit', () => {
  quitting = true;
  clipboardMonitor?.stop();
  if (cursorTimer) clearInterval(cursorTimer);
  if (cleanupTimer) clearInterval(cleanupTimer);
  if (hibernateTimer) clearTimeout(hibernateTimer);
  database?.close();
});

app.on('window-all-closed', () => {
  // Keep the process and tray alive; quitting is only performed from the tray.
});

function createMainWindow(): void {
  if (!database || mainWindow) return;
  registerMediaProtocol();
  windowReady = false;
  rendererBridgeReady = false;
  windowStartupCompleted = false;
  const settings = getPublicSettings();
  const display = screen.getPrimaryDisplay();
  const bounds = sidebarBounds(display, settings.sidebarWidth);
  const window = new BrowserWindow({
    ...bounds,
    icon: path.join(__dirname, '../../assets/icon.png'),
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    backgroundColor: '#00000000',
    ...(process.platform === 'darwin' ? { vibrancy: 'under-window' as const } : {}),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: true,
    },
  });
  mainWindow = window;

  window.setAlwaysOnTop(true, 'floating');
  window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  window.setIgnoreMouseEvents(true, { forward: true });
  window.on('closed', () => {
    if (mainWindow === window) mainWindow = null;
    windowReady = false;
    rendererBridgeReady = false;
    windowStartupCompleted = false;
  });
  window.on('blur', () => {
    outsideSince = Date.now();
  });
  window.webContents.on('did-finish-load', () => {
    if (mainWindow !== window) return;
    windowReady = true;
    completeWindowStartup();
  });

  if (isDevelopment && process.env.VITE_DEV_SERVER_URL) {
    void window.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    void window.loadFile(path.join(__dirname, '../../dist/index.html'));
  }
}

function createTray(): void {
  const icon = createTrayIcon();
  tray = new Tray(icon);
  tray.setToolTip('DeepPaper · 智能剪贴板');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '显示 DeepPaper', click: () => showSidebar(true) },
      {
        label: '设置',
        click: () => openSettings(),
      },
      { type: 'separator' },
      {
        label: '退出',
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]),
  );
  tray.on('click', () => {
    clipboardMonitor?.forceCheck();
    sidebarVisible ? hideSidebar() : showSidebar(true);
  });
}

function createTrayIcon() {
  const asset = nativeImage.createFromPath(path.join(__dirname, '../../assets/tray-icon.png'));
  if (!asset.isEmpty()) {
    const resized = asset.resize({ width: process.platform === 'darwin' ? 18 : 20, height: process.platform === 'darwin' ? 18 : 20 });
    if (process.platform === 'darwin') resized.setTemplateImage(true);
    return resized;
  }
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
      <rect x="3" y="3" width="26" height="26" rx="8" fill="#799489"/>
      <path d="M10 9.5h7.2c4.7 0 7.8 2.5 7.8 6.5s-3.1 6.5-7.8 6.5H10v-13Zm6.8 9.4c2.4 0 3.8-1 3.8-2.9 0-1.9-1.4-2.9-3.8-2.9h-2.5v5.8h2.5Z" fill="white"/>
    </svg>`;
  const image = nativeImage.createFromDataURL(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`);
  return process.platform === 'darwin' ? image.resize({ width: 18, height: 18 }) : image.resize({ width: 20, height: 20 });
}

function startCursorMonitor(): void {
  cursorTimer = setInterval(() => {
    const point = screen.getCursorScreenPoint();
    const display = screen.getDisplayNearestPoint(point);
    const atSidebarEdge = isPointInSidebarTriggerZone(point, display);
    const window = mainWindow;
    const windowUnavailable = !window || window.isDestroyed();
    const canOpen = (windowUnavailable || !sidebarVisible) && !pendingSidebarShow;
    const shouldOpen = edgeTrigger.shouldOpen(atSidebarEdge, canOpen, Date.now());

    if (windowUnavailable) {
      outsideSince = 0;
      if (shouldOpen) showSidebar(false, display);
      return;
    }

    if (!sidebarVisible) {
      outsideSince = 0;
      if (shouldOpen) showSidebar(false, display);
      return;
    }

    if (interactionLocked) {
      outsideSince = 0;
      return;
    }
    const bounds = window.getBounds();
    const tolerance = 20;
    const inside =
      point.x >= bounds.x - tolerance &&
      point.x <= bounds.x + bounds.width + tolerance &&
      point.y >= bounds.y - tolerance &&
      point.y <= bounds.y + bounds.height + tolerance;
    if (inside) {
      outsideSince = 0;
    } else {
      if (!outsideSince) outsideSince = Date.now();
      if (Date.now() - outsideSince >= OUTSIDE_DWELL_MS) hideSidebar();
    }
  }, 50);
}

function showSidebar(focus = false, targetDisplay?: Electron.Display): void {
  if (!database) return;
  if (hibernateTimer) {
    clearTimeout(hibernateTimer);
    hibernateTimer = null;
  }
  if (!mainWindow || mainWindow.isDestroyed()) {
    pendingSidebarShow = { focus, targetDisplay };
    createMainWindow();
    return;
  }
  if (!windowStartupCompleted || mainWindow.webContents.isLoadingMainFrame()) {
    pendingSidebarShow = { focus, targetDisplay };
    return;
  }
  const display = targetDisplay ?? screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const width = getPublicSettings().sidebarWidth;
  mainWindow.setBounds(sidebarBounds(display, width), false);
  mainWindow.setIgnoreMouseEvents(false);
  mainWindow.showInactive();
  if (focus) mainWindow.focus();
  sidebarVisible = true;
  outsideSince = 0;
  mainWindow.webContents.send('sidebar:visibility', true);
}

function hideSidebar(): void {
  if (!mainWindow || !sidebarVisible || interactionLocked) return;
  sidebarVisible = false;
  outsideSince = 0;
  edgeTrigger.suppressUntilPointerLeaves(Date.now(), EDGE_REOPEN_COOLDOWN_MS);
  mainWindow.webContents.send('sidebar:visibility', false);
  setTimeout(() => {
    if (!mainWindow || sidebarVisible) return;
    mainWindow.setIgnoreMouseEvents(true, { forward: true });
    mainWindow.hide();
    scheduleWindowHibernate();
  }, SIDEBAR_TRANSITION_MS + 20);
}

function openSettings(): void {
  openSettingsWhenReady = true;
  showSidebar(true);
  if (mainWindow && windowStartupCompleted && !mainWindow.webContents.isLoadingMainFrame()) {
    openSettingsWhenReady = false;
    mainWindow.webContents.send('settings:open');
  }
}

function scheduleWindowHibernate(): void {
  if (hibernateTimer) clearTimeout(hibernateTimer);
  hibernateTimer = setTimeout(() => {
    hibernateTimer = null;
    if (sidebarVisible || interactionLocked || !mainWindow || mainWindow.isDestroyed()) return;
    documentPreviewCache.clear();
    resizedImageCache.clear();
    mainWindow.destroy();
  }, WINDOW_HIBERNATE_MS);
}

function completeWindowStartup(): void {
  if (
    windowStartupCompleted ||
    !windowReady ||
    !rendererBridgeReady ||
    !mainWindow ||
    mainWindow.isDestroyed()
  ) return;
  windowStartupCompleted = true;
  mainWindow.webContents.send('settings:changed', getPublicSettings());
  mainWindow.webContents.send('sidebar:visibility', false);
  const pending = pendingSidebarShow;
  pendingSidebarShow = null;
  if (pending) showSidebar(pending.focus, pending.targetDisplay);
  if (openSettingsWhenReady) {
    openSettingsWhenReady = false;
    mainWindow.webContents.send('settings:open');
  }
}

function sidebarBounds(display: Electron.Display, width: number): Electron.Rectangle {
  const vertical = sidebarVerticalBounds(display.workArea);
  return {
    x: display.workArea.x + display.workArea.width - width,
    y: vertical.y,
    width,
    height: vertical.height,
  };
}

function registerMediaProtocol(): void {
  if (mediaProtocolRegistered) return;
  mediaProtocolRegistered = true;
  protocol.handle('deeppaper', async (request) => {
    if (!database) return new Response('Unavailable', { status: 503 });
    try {
      const url = new URL(request.url);
      const id = Number(url.pathname.replace(/^\//, ''));
      if (!Number.isSafeInteger(id) || id <= 0) return new Response('Bad request', { status: 400 });
      const clip = database.getClip(id);

      if (url.hostname === 'asset' || url.hostname === 'thumb') {
        if (!clip || clip.type !== 'image' || !fs.existsSync(clip.content)) {
          return new Response('Not found', { status: 404 });
        }
        const image = await getResizedClipImage(clip, url.hostname === 'thumb' ? 112 : 640);
        if (!image) return new Response('Not found', { status: 404 });
        return new Response(new Uint8Array(image), {
          headers: {
            'Content-Type': 'image/png',
            'Cache-Control': 'private, max-age=3600',
          },
        });
      }

      if (url.hostname !== 'preview' || !clip) return new Response('Not found', { status: 404 });
      const preview = await getDocumentPreview(clip);
      if (!preview) {
        return new Response('Not found', { status: 404 });
      }
      return new Response(new Uint8Array(preview), {
        headers: {
          'Content-Type': 'image/png',
          'Cache-Control': 'no-store',
        },
      });
    } catch {
      return new Response('Bad request', { status: 400 });
    }
  });
}

async function getResizedClipImage(clip: ClipRecord, maxSize: number): Promise<Buffer | null> {
  let stat: fs.Stats;
  try {
    stat = await fs.promises.stat(clip.content);
  } catch {
    return null;
  }
  if (!stat.isFile()) return null;

  const key = `${clip.id}:${maxSize}`;
  const signature = `${clip.content}:${stat.size}:${stat.mtimeMs}`;
  const cached = resizedImageCache.get(key);
  if (cached?.signature === signature) {
    resizedImageCache.delete(key);
    resizedImageCache.set(key, cached);
    return cached.data;
  }

  const data = previewImageToPng(nativeImage.createFromPath(clip.content), maxSize, maxSize);
  resizedImageCache.set(key, { signature, data });
  while (resizedImageCache.size > MAX_RESIZED_IMAGES) {
    const oldestKey = resizedImageCache.keys().next().value as string | undefined;
    if (oldestKey === undefined) break;
    resizedImageCache.delete(oldestKey);
  }
  return data;
}

async function getDocumentPreview(clip: ClipRecord): Promise<Buffer | null> {
  const filePath = clip.originalPath ?? clip.content;
  const extension = path.extname(filePath).toLowerCase();
  if (!['.pdf', '.ppt', '.pptx'].includes(extension)) return null;

  let stat: fs.Stats;
  try {
    stat = await fs.promises.stat(filePath);
  } catch {
    return null;
  }
  if (!stat.isFile()) return null;

  const signature = `${filePath}:${stat.size}:${stat.mtimeMs}`;
  const cached = documentPreviewCache.get(clip.id);
  if (cached?.signature === signature) {
    documentPreviewCache.delete(clip.id);
    documentPreviewCache.set(clip.id, cached);
    return cached.data;
  }

  const running = documentPreviewJobs.get(clip.id);
  if (running) return running;

  const job = createDocumentPreview(filePath, extension)
    .then((data) => {
      documentPreviewCache.set(clip.id, { signature, data });
      while (documentPreviewCache.size > MAX_DOCUMENT_PREVIEWS) {
        const oldestId = documentPreviewCache.keys().next().value as number | undefined;
        if (oldestId === undefined) break;
        documentPreviewCache.delete(oldestId);
      }
      return data;
    })
    .finally(() => documentPreviewJobs.delete(clip.id));
  documentPreviewJobs.set(clip.id, job);
  return job;
}

async function createDocumentPreview(filePath: string, extension: string): Promise<Buffer | null> {
  if (extension === '.pdf') {
    try {
      const { renderPdfFirstPage } = await import('./pdf-service');
      return await renderPdfFirstPage(filePath, 560);
    } catch {
      // The operating-system thumbnail provider is a useful fallback for PDFs
      // that pdf.js cannot render (for example, uncommon encryption variants).
    }
  }

  if (extension === '.pptx') {
    const { extractPptxEmbeddedThumbnail } = await import('./document-preview');
    const embedded = await extractPptxEmbeddedThumbnail(filePath);
    if (embedded) {
      const normalized = previewImageToPng(nativeImage.createFromBuffer(embedded), 560, 400);
      if (normalized) return normalized;
    }
  }

  if (process.platform === 'win32' || process.platform === 'darwin') {
    try {
      const thumbnail = await nativeImage.createThumbnailFromPath(filePath, { width: 560, height: 400 });
      return previewImageToPng(thumbnail, 560, 400);
    } catch {
      // PPT preview requires an Office/Quick Look thumbnail provider. The UI
      // falls back to file details when one is not installed.
    }
  }
  return null;
}

function previewImageToPng(
  image: Electron.NativeImage,
  maxWidth: number,
  maxHeight: number,
): Buffer | null {
  if (image.isEmpty()) return null;
  const size = image.getSize();
  if (size.width <= 0 || size.height <= 0) return null;
  const scale = Math.min(1, maxWidth / size.width, maxHeight / size.height);
  const width = Math.max(1, Math.round(size.width * scale));
  const height = Math.max(1, Math.round(size.height * scale));
  return image.resize({ width, height, quality: 'best' }).toPNG();
}

function registerIpc(): void {
  ipcMain.handle('clips:list', (_event, filters: ClipFilters) => {
    database?.runCleanup();
    return database?.listClips(filters) ?? [];
  });
  ipcMain.handle('clips:copy', (_event, id: number) => withClip(id, (clip) => copyClip(clip)));
  ipcMain.handle('commands:copy', (_event, command: unknown): OperationResult => {
    if (typeof command !== 'string' || !command.trim() || command.length > 4_000) {
      return { ok: false, message: '指令内容无效。' };
    }
    clipboard.writeText(command);
    clipboardMonitor?.markInternalPlainText(command);
    return { ok: true, message: '指令已复制' };
  });
  ipcMain.handle('commands:list', () => database?.listCustomCommands() ?? []);
  ipcMain.handle('commands:save', (_event, value: unknown) => {
    if (!database) throw new Error('数据库尚未就绪。');
    const input = normalizeCustomCommandInput(value);
    const saved = database.saveCustomCommand(input);
    if (!saved) throw new Error('自定义指令不存在或已被删除。');
    return saved;
  });
  ipcMain.handle('commands:delete', (_event, id: unknown): OperationResult => {
    const commandId = typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? id : 0;
    if (!commandId) return { ok: false, message: '自定义指令编号无效。' };
    const ok = database?.deleteCustomCommand(commandId) ?? false;
    return { ok, message: ok ? '自定义指令已删除' : '自定义指令不存在。' };
  });
  ipcMain.handle('clips:favorite', (_event, id: number, favorite: boolean) => {
    const ok = database?.setFavorite(id, Boolean(favorite)) ?? false;
    if (ok) broadcastClipsChanged();
    return result(ok, ok ? undefined : '记录不存在。');
  });
  ipcMain.handle('clips:trash', (_event, id: number) => {
    const ok = database?.moveToTrash(id) ?? false;
    if (ok) broadcastClipsChanged();
    return result(ok, ok ? undefined : '记录不存在或已在回收站。');
  });
  ipcMain.handle('clips:restore', (_event, id: number) => {
    const ok = database?.restore(id) ?? false;
    if (ok) broadcastClipsChanged();
    return result(ok, ok ? undefined : '记录不存在。');
  });
  ipcMain.handle('clips:delete-forever', (_event, id: number) => {
    const ok = database?.deleteForever(id) ?? false;
    if (ok) broadcastClipsChanged();
    return result(ok, ok ? undefined : '记录不存在。');
  });
  ipcMain.handle('clips:update-note', (_event, id: number, note: string) => {
    const ok = database?.setNote(id, String(note ?? '')) ?? false;
    if (ok) broadcastClipsChanged();
    return result(ok, ok ? undefined : '记录不存在。');
  });
  ipcMain.handle('clips:open', (_event, id: number) =>
    withClip(id, async (clip) => {
      const filePath = clip.originalPath ?? clip.content;
      if (!fs.existsSync(filePath)) return result(false, '原文件不存在或已被移动。');
      const error = await shell.openPath(filePath);
      return result(!error, error || undefined);
    }),
  );

  ipcMain.handle('literature:import-pdf', async (_event, id: number) => {
    if (!database) throw new Error('数据库尚未就绪。');
    const clip = database.getClip(id);
    if (!clip) throw new Error('PDF 记录不存在。');
    if (clip.type !== 'pdf' || path.extname(clip.content).toLowerCase() !== '.pdf') {
      throw new Error('只有 PDF 文件记录可以导入文献库。');
    }
    if (importingPdfIds.has(id)) throw new Error('该 PDF 正在导入，请耐心等待。');
    const existing = database.findImportedLiterature(clip.content);
    if (existing) {
      return { ok: false, message: '该 PDF 已经存在于文献库中。', literatureId: existing.id };
    }

    importingPdfIds.add(id);
    try {
      const { extractPdfText } = await import('./pdf-service');
      const extracted = await extractPdfText(clip.content);
      const title = path.basename(clip.content, path.extname(clip.content));
      const summary = await aiService.summarizeDocument(getAiRuntimeConfig(), extracted.text, title);
      const literatureId = database.insertClip({
        type: 'literature',
        content: formatLiteratureContent(title, summary),
        sourceApp: `AI 文献库 · ${extracted.pageCount} 页`,
        originalPath: clip.content,
        persistent: true,
      });
      database.setNote(literatureId, `原 PDF：${path.basename(clip.content)} · ${extracted.pageCount} 页`);
      database.saveAiResult(literatureId, 'summary', summary);
      broadcastClipsChanged();
      return { ok: true, message: 'PDF 已导入文献库', literatureId, summary };
    } finally {
      importingPdfIds.delete(id);
    }
  });

  ipcMain.handle('settings:get', () => getPublicSettings());
  ipcMain.handle('settings:update', async (_event, patch: SettingsPatch) => updateSettings(patch));
  ipcMain.handle('settings:test-ai', async (_event, draft: SettingsPatch) => {
    try {
      const settings = getPublicSettings();
      await aiService.test(mergeAiDraft(settings, getApiKey(), draft));
      return result(true, '连接成功');
    } catch (error) {
      return result(false, errorMessage(error));
    }
  });

  ipcMain.handle('ai:summarize', async (_event, id: number) => {
    const clip = requireTextClip(id);
    const summary = await aiService.summarize(getAiRuntimeConfig(), clip.content);
    database?.saveAiResult(id, 'summary', summary);
    return summary;
  });
  ipcMain.handle('ai:translate', async (_event, id: number) => {
    const clip = requireTextClip(id);
    const translation = await aiService.translate(getAiRuntimeConfig(), clip.content);
    database?.saveAiResult(id, 'translation', translation);
    return translation;
  });

  ipcMain.handle('window:hide', () => hideSidebar());
  ipcMain.handle('window:renderer-ready', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    rendererBridgeReady = true;
    completeWindowStartup();
  });
  ipcMain.handle('window:interaction-lock', (_event, locked: boolean) => {
    interactionLocked = Boolean(locked);
    if (!interactionLocked) outsideSince = 0;
  });
}

async function copyClip(clip: ClipRecord): Promise<OperationResult> {
  if (clip.type === 'image' && fs.existsSync(clip.content)) {
    const image = clipboardImageFromPath(clip.content);
    if (image.isEmpty()) return result(false, '图片文件无法读取。');
    clipboard.writeImage(image);
    clipboardMonitor?.markInternalImage(image.toPNG());
  } else {
    clipboard.writeText(clip.content);
    if (fs.existsSync(clip.content)) clipboardMonitor?.markInternalFiles([clip.content]);
    else clipboardMonitor?.markInternalPlainText(clip.content);
  }
  return result(true, '已复制到剪贴板');
}

async function withClip(
  id: number,
  action: (clip: ClipRecord) => OperationResult | Promise<OperationResult>,
): Promise<OperationResult> {
  const clip = database?.getClip(id);
  if (!clip) return result(false, '记录不存在。');
  return action(clip);
}

function requireTextClip(id: number): ClipRecord {
  const clip = database?.getClip(id);
  if (!clip) throw new Error('记录不存在。');
  if (!['text', 'literature', 'word'].includes(clip.type) || fs.existsSync(clip.content)) {
    throw new Error('AI 功能当前仅支持复制出的文本或文献片段。');
  }
  return clip;
}

function formatLiteratureContent(title: string, summary: import('../shared/types').AiSummary): string {
  return [
    `《${title}》`,
    '',
    '创新点',
    summary.innovation,
    '',
    '研究方法',
    summary.method,
    '',
    '综述总结',
    summary.overview,
  ].join('\n');
}

function getPublicSettings(): AppSettings {
  if (!database) throw new Error('数据库尚未就绪。');
  return {
    autoLaunch: getAutoLaunchState(),
    retentionDays: normalizeRetention(database.getSetting('retentionDays', 7)),
    autoCleanTrash: database.getSetting('autoCleanTrash', true),
    accentColor: database.getSetting('accentColor', '#5b8def'),
    opacity: clamp(database.getSetting('opacity', 0.86), 0.6, 1),
    sidebarWidth: Math.round(clamp(database.getSetting('sidebarWidth', 420), SIDEBAR_MIN_WIDTH, SIDEBAR_MAX_WIDTH)),
    aiEnabled: database.getSetting('aiEnabled', false),
    aiProvider: database.getSetting<string>('aiProvider', 'openai') === 'custom' ? 'custom' : 'openai',
    baseUrl: database.getSetting('baseUrl', 'https://api.openai.com/v1'),
    model: database.getSetting('model', 'gpt-4o-mini'),
    hasApiKey: Boolean(database.getSetting('apiKeyCipher', '')),
    secureStorageAvailable: safeStorage.isEncryptionAvailable(),
  };
}

async function updateSettings(patch: SettingsPatch): Promise<AppSettings> {
  if (!database) throw new Error('数据库尚未就绪。');
  const oldSettings = getPublicSettings();
  if (typeof patch.autoLaunch === 'boolean') {
    await setAutoLaunch(patch.autoLaunch);
    database.setSetting('autoLaunch', patch.autoLaunch);
  }
  if (patch.retentionDays !== undefined) {
    const days = normalizeRetention(patch.retentionDays);
    database.setSetting('retentionDays', days);
    database.updateActiveExpirations(days);
  }
  if (typeof patch.autoCleanTrash === 'boolean') database.setSetting('autoCleanTrash', patch.autoCleanTrash);
  if (typeof patch.accentColor === 'string' && /^#[0-9a-f]{6}$/i.test(patch.accentColor)) {
    database.setSetting('accentColor', patch.accentColor);
  }
  if (typeof patch.opacity === 'number') database.setSetting('opacity', clamp(patch.opacity, 0.6, 1));
  if (typeof patch.sidebarWidth === 'number') {
    database.setSetting('sidebarWidth', Math.round(clamp(patch.sidebarWidth, SIDEBAR_MIN_WIDTH, SIDEBAR_MAX_WIDTH)));
  }
  if (typeof patch.aiEnabled === 'boolean') database.setSetting('aiEnabled', patch.aiEnabled);
  if (patch.aiProvider === 'openai' || patch.aiProvider === 'custom') database.setSetting('aiProvider', patch.aiProvider);
  if (typeof patch.baseUrl === 'string') database.setSetting('baseUrl', patch.baseUrl.trim());
  if (typeof patch.model === 'string') database.setSetting('model', patch.model.trim());
  if (patch.apiKey !== undefined) setApiKey(patch.apiKey.trim());

  const settings = getPublicSettings();
  if (settings.sidebarWidth !== oldSettings.sidebarWidth && mainWindow) {
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    mainWindow.setBounds(sidebarBounds(display, settings.sidebarWidth), false);
  }
  broadcastSettingsChanged(settings);
  return settings;
}

function getApiKey(): string {
  if (!database) return '';
  const cipher = database.getSetting<string>('apiKeyCipher', '');
  if (!cipher || !safeStorage.isEncryptionAvailable()) return '';
  try {
    return safeStorage.decryptString(Buffer.from(cipher, 'base64'));
  } catch {
    return '';
  }
}

function normalizeCustomCommandInput(value: unknown): CustomCommandInput {
  if (!value || typeof value !== 'object') throw new Error('自定义指令内容无效。');
  const raw = value as Partial<Record<keyof CustomCommandInput, unknown>>;
  const scope = raw.scope === 'linux' || raw.scope === 'git' ? raw.scope : null;
  const group = typeof raw.group === 'string' ? raw.group.trim() : '';
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  const command = typeof raw.command === 'string' ? raw.command.trim() : '';
  const note = typeof raw.note === 'string' ? raw.note.trim() : '';
  if (!scope) throw new Error('请选择 Linux 或 Git。');
  if (!group || group.length > 40) throw new Error('分类名称应为 1–40 个字符。');
  if (!name || name.length > 60) throw new Error('指令名称应为 1–60 个字符。');
  if (!command || command.length > 4_000) throw new Error('指令内容应为 1–4000 个字符。');
  if (note.length > 1_000) throw new Error('备注不能超过 1000 个字符。');
  const id = typeof raw.id === 'number' && Number.isSafeInteger(raw.id) && raw.id > 0 ? raw.id : undefined;
  return { id, scope, group, name, command, note };
}

function setApiKey(apiKey: string): void {
  if (!database) return;
  if (!apiKey) {
    database.setSetting('apiKeyCipher', '');
    return;
  }
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('当前系统安全存储不可用，DeepPaper 不会以明文保存 API Key。');
  }
  database.setSetting('apiKeyCipher', safeStorage.encryptString(apiKey).toString('base64'));
}

function getAiRuntimeConfig(): AiRuntimeConfig {
  const settings = getPublicSettings();
  return {
    aiEnabled: settings.aiEnabled,
    apiKey: getApiKey(),
    baseUrl: settings.baseUrl,
    model: settings.model,
  };
}

async function setAutoLaunch(enabled: boolean): Promise<void> {
  try {
    const launchArguments = app.isPackaged ? [] : [app.getAppPath()];
    if (process.platform === 'darwin') {
      app.setLoginItemSettings({ openAtLogin: enabled, openAsHidden: true });
    } else {
      app.setLoginItemSettings({
        openAtLogin: enabled,
        path: process.execPath,
        args: launchArguments,
      });
    }
  } catch (error) {
    throw new Error(`无法更新系统开机启动项：${errorMessage(error)}`);
  }
}

function getAutoLaunchState(): boolean {
  if (!database) return false;
  try {
    const launchArguments = app.isPackaged ? [] : [app.getAppPath()];
    const options = process.platform === 'darwin'
      ? undefined
      : { path: process.execPath, args: launchArguments };
    return app.getLoginItemSettings(options).openAtLogin;
  } catch {
    return database.getSetting('autoLaunch', false);
  }
}

function runCleanup(): void {
  const changes = database?.runCleanup();
  if (changes && (changes.trashed || changes.deleted)) broadcastClipsChanged();
}

function broadcastClipsChanged(): void {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('clips:changed');
}

function broadcastSettingsChanged(settings: AppSettings): void {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('settings:changed', settings);
}

function result(ok: boolean, message?: string): OperationResult {
  return { ok, message };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function normalizeRetention(value: number): 3 | 7 | 30 {
  return value === 3 || value === 30 ? value : 7;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(Number(value), minimum), maximum);
}
