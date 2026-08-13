import { clipboard, nativeImage } from 'electron';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { ClipType } from '../shared/types';
import { DeepPaperDatabase } from './database';

const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.avi', '.mkv', '.webm', '.wmv', '.flv', '.m4v']);

export class ClipboardMonitor {
  private timer: NodeJS.Timeout | null = null;
  private lastSignature = '';
  private checking = false;
  private lastFileProbeSignature = '';
  private lastNativeFilePaths: string[] = [];

  constructor(
    private readonly database: DeepPaperDatabase,
    private readonly mediaDirectory: string,
    private readonly onChanged: () => void,
  ) {}

  start(): void {
    if (this.timer) return;
    void this.check();
    this.timer = setInterval(() => void this.check(), 500);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  forceCheck(): void {
    void this.check();
  }

  markInternalCopy(type: ClipType, content: string): void {
    this.lastSignature = this.signature(type, Buffer.from(content));
  }

  markInternalImage(png: Buffer): void {
    const image = nativeImage.createFromBuffer(png);
    this.lastSignature = image.isEmpty()
      ? this.signature('image', png)
      : this.imageSignature(image);
  }

  markInternalFiles(filePaths: string[]): void {
    this.lastSignature = this.fileBatchSignature(filePaths);
  }

  markInternalPlainText(content: string): void {
    this.lastSignature = this.signature(classifyText(content, ''), Buffer.from(content));
  }

  private async check(): Promise<void> {
    if (this.checking) return;
    this.checking = true;
    try {
      await this.captureCurrentClipboard();
    } catch (error) {
      console.error('[clipboard] capture failed', error);
    } finally {
      this.checking = false;
    }
  }

  private async captureCurrentClipboard(): Promise<void> {
    const formats = clipboard.availableFormats();
    let filePaths = this.extractFilePaths(formats);
    const fileFormats = formats.filter(isFileClipboardFormat);
    if (process.platform === 'win32' && fileFormats.length) {
      const probeSignature = this.fileProbeSignature(fileFormats, filePaths);
      if (probeSignature !== this.lastFileProbeSignature) {
        this.lastFileProbeSignature = probeSignature;
        const nativeFilePaths = await readWindowsFileDropList();
        this.lastNativeFilePaths = nativeFilePaths;
        if (nativeFilePaths.length) filePaths = nativeFilePaths;
      } else if (this.lastNativeFilePaths.length) {
        filePaths = this.lastNativeFilePaths;
      }
    } else {
      this.lastFileProbeSignature = '';
      this.lastNativeFilePaths = [];
    }
    if (filePaths.length) {
      this.captureFiles(filePaths);
      return;
    }

    const text = clipboard.readText().trim();
    const html = clipboard.readHTML();
    const textType = text ? classifyText(text, html) : null;
    // Preserve Word rich text as text. For ordinary browser image copies,
    // image data must win over the accompanying source URL/HTML text.
    if (text && textType === 'word') {
      this.capture('word', text);
      return;
    }

    const hasImage = formats.some((format) => /image\/(png|jpeg|jpg|bmp|gif|webp)|(^|\/)png$|bitmap/i.test(format));
    const image = hasImage ? clipboard.readImage() : nativeImage.createEmpty();
    if (hasImage && !image.isEmpty()) {
      const signature = this.imageSignature(image);
      if (signature === this.lastSignature) return;
      const png = image.toPNG();
      const filePath = path.join(this.mediaDirectory, `${Date.now()}-${signature.slice(0, 10)}.png`);
      fs.writeFileSync(filePath, png);
      this.database.insertClip({ type: 'image', content: filePath });
      this.lastSignature = signature;
      this.onChanged();
      return;
    }

    if (text && textType) {
      this.capture(textType, text);
      return;
    }

    const meaningful = formats.filter((format) => !/^(text\/|image\/)/i.test(format));
    if (meaningful.length) this.capture('other', `剪贴板格式：${meaningful.join(', ')}`);
  }

  private capture(type: ClipType, content: string): void {
    const signature = this.signature(type, Buffer.from(content));
    if (signature === this.lastSignature) return;
    this.database.insertClip({ type, content });
    this.lastSignature = signature;
    this.onChanged();
  }

  private signature(type: ClipType, data: Buffer): string {
    return crypto.createHash('sha256').update(type).update(data).digest('hex');
  }

  private imageSignature(image: Electron.NativeImage): string {
    const size = image.getSize();
    const scale = Math.min(1, 48 / Math.max(1, size.width), 48 / Math.max(1, size.height));
    const width = Math.max(1, Math.round(size.width * scale));
    const height = Math.max(1, Math.round(size.height * scale));
    const sample = scale < 1 ? image.resize({ width, height, quality: 'good' }) : image;
    return crypto
      .createHash('sha256')
      .update('image')
      .update(`${size.width}x${size.height}\0`)
      .update(sample.toBitmap())
      .digest('hex');
  }

  private fileProbeSignature(fileFormats: string[], directPaths: string[]): string {
    const hash = crypto.createHash('sha256').update(fileFormats.slice().sort().join('\0'));
    for (const format of fileFormats) {
      try {
        const data = clipboard.readBuffer(format);
        if (data.length) hash.update(data.subarray(0, 256 * 1024));
      } catch {
        // Some shell formats cannot be exposed as raw buffers by Chromium.
      }
    }
    hash.update(directPaths.join('\0'));
    return hash.digest('hex');
  }

  private captureFiles(filePaths: string[]): void {
    const signature = this.fileBatchSignature(filePaths);
    if (signature === this.lastSignature) return;
    for (const filePath of filePaths) {
      this.database.insertClip({ type: classifyFile(filePath), content: filePath });
    }
    this.lastSignature = signature;
    this.onChanged();
  }

  private fileBatchSignature(filePaths: string[]): string {
    const normalized = filePaths.map((filePath) =>
      process.platform === 'win32' ? filePath.toLowerCase() : filePath,
    );
    return this.signature('other', Buffer.from(`files\0${normalized.join('\0')}`));
  }

  private extractFilePaths(formats: string[]): string[] {
    const candidates: string[] = [];
    const text = clipboard.readText().trim();
    if (text) candidates.push(...text.split(/\r?\n/));

    const fileFormats = formats.filter(isFileClipboardFormat);
    for (const format of fileFormats) {
      try {
        const buffer = clipboard.readBuffer(format);
        if (!buffer.length) continue;
        if (/filedrop|hdrop/i.test(format)) {
          candidates.push(...decodeWindowsDropFiles(buffer));
          continue;
        }
        if (/filenamew/i.test(format)) {
          candidates.push(...buffer.toString('utf16le').split(/[\0\r\n]+/));
        } else {
          candidates.push(...buffer.toString('utf8').split(/[\0\r\n]+/));
        }
      } catch {
        // Clipboard formats are platform-specific and not all can be decoded as text.
      }
    }

    return resolveFileCandidates(candidates);
  }
}

function isFileClipboardFormat(format: string): boolean {
  return /filename|file-url|uri-list|public\.file|filedrop|hdrop|shell idlist|preferred dropeffect/i.test(format);
}

function readWindowsFileDropList(): Promise<string[]> {
  const script = String.raw`
    $ErrorActionPreference = 'Stop'
    Add-Type -AssemblyName System.Windows.Forms
    $files = [Windows.Forms.Clipboard]::GetFileDropList()
    if ($files.Count -gt 0) {
      $joined = [string]::Join([char]31, [string[]]$files)
      $bytes = [Text.Encoding]::UTF8.GetBytes($joined)
      [Console]::Out.Write([Convert]::ToBase64String($bytes))
    }
  `;

  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let settled = false;
    const child = spawn(
      'powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-STA', '-Command', script],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] },
    );
    const finish = (paths: string[] = []) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      resolve(paths);
    };
    const timeout = setTimeout(() => {
      child.kill();
      finish();
    }, 4_000);

    child.stdout.on('data', (chunk: Buffer) => {
      if (chunks.reduce((total, current) => total + current.length, 0) < 4 * 1024 * 1024) {
        chunks.push(chunk);
      }
    });
    child.on('error', () => finish());
    child.on('close', (code) => {
      if (code !== 0) return finish();
      try {
        const encoded = Buffer.concat(chunks).toString('utf8').trim();
        if (!encoded) return finish();
        const decoded = Buffer.from(encoded, 'base64').toString('utf8');
        finish(resolveFileCandidates(decoded.split('\u001f')));
      } catch {
        finish();
      }
    });
  });
}

function resolveFileCandidates(candidates: string[]): string[] {
  const resolved: string[] = [];
  const seen = new Set<string>();
  for (let candidate of candidates) {
    candidate = candidate.trim().replace(/^['"]|['"]$/g, '');
    if (!candidate || candidate.startsWith('#')) continue;
    if (candidate.startsWith('file://')) {
      try {
        candidate = decodeURIComponent(new URL(candidate).pathname);
        if (process.platform === 'win32' && /^\/[A-Za-z]:/.test(candidate)) candidate = candidate.slice(1);
      } catch {
        continue;
      }
    }
    try {
      if (!fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) continue;
      const filePath = path.resolve(candidate);
      const key = process.platform === 'win32' ? filePath.toLowerCase() : filePath;
      if (!seen.has(key)) {
        seen.add(key);
        resolved.push(filePath);
      }
    } catch {
      // A clipboard path may disappear between existence and metadata checks.
    }
  }
  return resolved;
}

function decodeWindowsDropFiles(buffer: Buffer): string[] {
  // DROPFILES is a 20-byte header followed by a double-null-terminated path list.
  if (buffer.length < 20) return [];
  try {
    const offset = buffer.readUInt32LE(0);
    const isWide = buffer.readUInt32LE(16) !== 0;
    if (offset < 20 || offset >= buffer.length) return [];
    const raw = isWide
      ? buffer.toString('utf16le', offset)
      : buffer.toString('latin1', offset);
    return raw.split('\0').map((entry) => entry.trim()).filter(Boolean);
  } catch {
    return [];
  }
}

function classifyFile(filePath: string): ClipType {
  const extension = path.extname(filePath).toLowerCase();
  if (extension === '.docx' || extension === '.doc' || extension === '.rtf') return 'word';
  if (extension === '.pdf') return 'pdf';
  if (extension === '.pptx' || extension === '.ppt') return 'ppt';
  if (VIDEO_EXTENSIONS.has(extension)) return 'video';
  if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.tiff'].includes(extension)) return 'image';
  return 'other';
}

function classifyText(text: string, html: string): ClipType {
  if (/urn:schemas-microsoft-com:office:word|class=["']?Mso|mso-/i.test(html)) return 'word';
  const normalized = text.toLowerCase();
  const signals = [
    /摘要|关键词|参考文献|研究方法|doi\s*[:：]/,
    /\babstract\b|\bkeywords?\b|\breferences\b|\bmethodology\b|\bdoi\b/,
    /\[[0-9]{1,3}\]\s+[A-Z\u4e00-\u9fff]/,
    /\bet\s+al\.\s*[,([]?\s*\d{4}/,
  ];
  const score = signals.reduce((total, pattern) => total + (pattern.test(normalized) ? 1 : 0), 0);
  if ((text.length > 160 && score >= 1) || score >= 2) return 'literature';
  return 'text';
}

export function clipboardImageFromPath(filePath: string) {
  return nativeImage.createFromPath(filePath);
}
