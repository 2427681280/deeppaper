import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const MAX_THUMBNAIL_BYTES = 8 * 1024 * 1024;
const PROCESS_TIMEOUT_MS = 8_000;
const PPTX_THUMBNAIL_ENTRIES = [
  'docProps/thumbnail.jpeg',
  'docProps/thumbnail.jpg',
  'docProps/thumbnail.png',
];

export async function extractPptxEmbeddedThumbnail(filePath: string): Promise<Buffer | null> {
  if (path.extname(filePath).toLowerCase() !== '.pptx' || !fs.existsSync(filePath)) return null;
  try {
    if (process.platform === 'win32') return await extractPptxThumbnailOnWindows(filePath);
    for (const entry of PPTX_THUMBNAIL_ENTRIES) {
      try {
        const data = await runProcess('/usr/bin/unzip', ['-p', filePath, entry]);
        if (data.length) return data;
      } catch {
        // Try the next standard Office thumbnail entry.
      }
    }
  } catch {
    // The caller will fall back to the operating system thumbnail provider.
  }
  return null;
}

async function extractPptxThumbnailOnWindows(filePath: string): Promise<Buffer | null> {
  const script = String.raw`
    $ErrorActionPreference = 'Stop'
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = [IO.Compression.ZipFile]::OpenRead($env:DEEPPAPER_PREVIEW_FILE)
    try {
      $entry = $archive.Entries |
        Where-Object { $_.FullName -imatch '^docProps[\\/]thumbnail\.(jpeg|jpg|png)$' } |
        Select-Object -First 1
      if ($null -eq $entry) { exit 3 }
      $stream = $entry.Open()
      $memory = [IO.MemoryStream]::new()
      try {
        $stream.CopyTo($memory)
        [Console]::Out.Write([Convert]::ToBase64String($memory.ToArray()))
      } finally {
        $memory.Dispose()
        $stream.Dispose()
      }
    } finally {
      $archive.Dispose()
    }
  `;
  try {
    const output = await runProcess('powershell.exe', [
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      script,
    ], { DEEPPAPER_PREVIEW_FILE: filePath });
    const data = Buffer.from(output.toString('utf8').trim(), 'base64');
    return data.length ? data : null;
  } catch {
    return null;
  }
}

function runProcess(command: string, args: string[], environment?: NodeJS.ProcessEnv): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: environment ? { ...process.env, ...environment } : process.env,
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let stdoutBytes = 0;
    let settled = false;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, PROCESS_TIMEOUT_MS);

    child.stdout.on('data', (chunk: Buffer) => {
      stdoutBytes += chunk.length;
      if (stdoutBytes > MAX_THUMBNAIL_BYTES * 2) {
        child.kill();
        return;
      }
      stdout.push(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => stderr.push(chunk));
    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (timedOut) return reject(new Error('PPT 缩略图读取超时。'));
      if (stdoutBytes > MAX_THUMBNAIL_BYTES * 2) return reject(new Error('PPT 缩略图过大。'));
      if (code !== 0) return reject(new Error(Buffer.concat(stderr).toString('utf8') || `进程退出码 ${code}`));
      resolve(Buffer.concat(stdout));
    });
  });
}
