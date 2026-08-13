const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { app, clipboard, nativeImage } = require('electron');

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function runPowerShell(script, encodedPaths = '') {
  return spawnSync(
    'powershell.exe',
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-STA', '-Command', script],
    {
      encoding: 'utf8',
      windowsHide: true,
      env: { ...process.env, DEEPPAPER_TEST_PATHS: encodedPaths },
    },
  );
}

function readClipboardFiles() {
  const result = runPowerShell(`
    $ErrorActionPreference = 'Stop'
    Add-Type -AssemblyName System.Windows.Forms
    $files = [Windows.Forms.Clipboard]::GetFileDropList()
    if ($files.Count -gt 0) {
      $joined = [string]::Join([char]31, [string[]]$files)
      [Console]::Out.Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($joined)))
    }
  `);
  if (result.status !== 0 || !result.stdout.trim()) return [];
  return Buffer.from(result.stdout.trim(), 'base64').toString('utf8').split('\u001f').filter(Boolean);
}

function writeClipboardFiles(paths) {
  const encoded = Buffer.from(paths.join('\u001f'), 'utf8').toString('base64');
  const result = runPowerShell(`
    $ErrorActionPreference = 'Stop'
    Add-Type -AssemblyName System.Windows.Forms
    $raw = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:DEEPPAPER_TEST_PATHS))
    $files = New-Object System.Collections.Specialized.StringCollection
    foreach ($item in ($raw -split [char]31)) {
      if ($item) { [void]$files.Add($item) }
    }
    [Windows.Forms.Clipboard]::SetFileDropList($files)
  `, encoded);
  assert.equal(result.status, 0, result.stderr);
}

if (process.platform !== 'win32') {
  console.log('Clipboard monitor integration test skipped on non-Windows platform.');
  process.exit(0);
}

app.whenReady().then(async () => {
  const originalFormats = clipboard.availableFormats();
  const originalText = clipboard.readText();
  const originalImage = clipboard.readImage().toPNG();
  const originalFiles = readClipboardFiles();
  const testDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'deeppaper-clipboard-test-'));
  const mediaDirectory = path.join(testDirectory, 'media');
  let database;
  let monitor;

  try {
    const { DeepPaperDatabase } = require('../dist-electron/main/database.js');
    const { ClipboardMonitor } = require('../dist-electron/main/clipboard-monitor.js');
    database = new DeepPaperDatabase(path.join(testDirectory, 'test.sqlite3'), mediaDirectory);
    monitor = new ClipboardMonitor(database, mediaDirectory, () => {});

    const testImage = nativeImage.createFromBitmap(
      Buffer.from([
        0, 80, 255, 255, 40, 160, 255, 255,
        80, 200, 255, 255, 120, 240, 255, 255,
      ]),
      { width: 2, height: 2 },
    );
    assert.ok(!testImage.isEmpty(), 'Clipboard test fixture image is invalid.');
    clipboard.writeImage(testImage);
    console.log(`Clipboard image formats: ${clipboard.availableFormats().join(', ')}`);
    monitor.start();
    await delay(1_200);

    const pdfPath = path.join(testDirectory, 'paper.pdf');
    const pptPath = path.join(testDirectory, 'slides.pptx');
    fs.writeFileSync(pdfPath, '%PDF-1.4\n');
    fs.writeFileSync(pptPath, 'ppt fixture');
    writeClipboardFiles([pdfPath, pptPath]);
    monitor.forceCheck();
    await delay(1_500);

    const clips = database.listClips({ category: 'all', limit: 50 });
    const imageClips = clips.filter((clip) => clip.type === 'image');
    assert.equal(imageClips.length, 1, 'Image clipboard content was missed or duplicated.');
    assert.ok(fs.existsSync(imageClips[0].content), 'Captured PNG was not persisted.');
    assert.equal(clips.filter((clip) => clip.content === pdfPath && clip.type === 'pdf').length, 1);
    assert.equal(clips.filter((clip) => clip.content === pptPath && clip.type === 'ppt').length, 1);

    await delay(800);
    const stableClips = database.listClips({ category: 'all', limit: 50 });
    assert.equal(stableClips.filter((clip) => clip.content === pdfPath).length, 1);
    assert.equal(stableClips.filter((clip) => clip.content === pptPath).length, 1);
    console.log('Clipboard image and multi-file integration tests passed.');
  } finally {
    monitor?.stop();
    database?.close();
    try {
      if (originalFiles.length) {
        writeClipboardFiles(originalFiles);
      } else if (originalFormats.some((format) => /image/i.test(format)) && originalImage.length) {
        clipboard.writeImage(nativeImage.createFromBuffer(originalImage));
      } else if (originalText) {
        clipboard.writeText(originalText);
      } else {
        clipboard.clear();
      }
    } finally {
      fs.rmSync(testDirectory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      app.quit();
    }
  }
}).catch((error) => {
  console.error(error);
  app.exit(1);
});
