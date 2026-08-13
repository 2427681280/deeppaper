const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const packagedApp = process.env.DEEPPAPER_PACKAGED_APP;
const fromApp = (relativePath) => packagedApp
  ? path.join(packagedApp, relativePath)
  : path.join(__dirname, '..', relativePath);
const Database = packagedApp
  ? require(fromApp('node_modules/better-sqlite3'))
  : require('better-sqlite3');
const { DeepPaperDatabase } = require(fromApp('dist-electron/main/database.js'));
const { extractPptxEmbeddedThumbnail } = require(fromApp('dist-electron/main/document-preview.js'));
const { extractPdfText, renderPdfFirstPage } = require(fromApp('dist-electron/main/pdf-service.js'));

function createTextPdf(text) {
  const escaped = text.replace(/([\\()])/g, '\\$1');
  const stream = `BT\n/F1 14 Tf\n72 720 Td\n(${escaped}) Tj\nET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 5000 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  offsets.slice(1).forEach((offset) => {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  });
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf);
}

(async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'deeppaper-pdf-test-'));
  const pdfPath = path.join(directory, 'research-paper.pdf');
  const databasePath = path.join(directory, 'deeppaper.sqlite3');
  const text = 'DeepPaper PDF literature import extraction test. '.repeat(12);
  fs.writeFileSync(pdfPath, createTextPdf(text));
  const legacyDatabase = new Database(databasePath);
  legacyDatabase.exec(`
    CREATE TABLE clips (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      content TEXT NOT NULL,
      source_app TEXT NOT NULL DEFAULT '系统剪贴板',
      timestamp INTEGER NOT NULL,
      expired_at INTEGER NOT NULL,
      favorite INTEGER NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT '',
      deleted_at INTEGER DEFAULT NULL
    );
  `);
  const legacyLiteratureId = Number(legacyDatabase.prepare(`
    INSERT INTO clips (type, content, source_app, timestamp, expired_at)
    VALUES ('literature', 'Legacy literature entry', 'Legacy test', ?, ?)
  `).run(Date.now(), Date.now() + 60_000).lastInsertRowid);
  legacyDatabase.close();

  let database;
  try {
    const extracted = await extractPdfText(pdfPath);
    assert.equal(extracted.pageCount, 1);
    assert.match(extracted.text, /DeepPaper PDF literature import/);
    const firstPage = await renderPdfFirstPage(pdfPath, 320);
    assert.ok(firstPage.length > 100);
    assert.deepEqual([...firstPage.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);

    if (process.platform === 'win32') {
      const pptxSource = path.join(directory, 'pptx-source');
      const pptxPath = path.join(directory, 'slides.pptx');
      const pptxArchivePath = path.join(directory, 'slides.zip');
      fs.mkdirSync(path.join(pptxSource, 'docProps'), { recursive: true });
      fs.writeFileSync(path.join(pptxSource, 'docProps', 'thumbnail.png'), firstPage);
      const archive = spawnSync('powershell.exe', [
        '-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
        "$source = Join-Path $env:DEEPPAPER_TEST_PPTX_SOURCE '*'; Compress-Archive -Path $source -DestinationPath $env:DEEPPAPER_TEST_PPTX_DESTINATION -Force",
      ], {
        encoding: 'utf8',
        windowsHide: true,
        env: {
          ...process.env,
          DEEPPAPER_TEST_PPTX_SOURCE: pptxSource,
          DEEPPAPER_TEST_PPTX_DESTINATION: pptxArchivePath,
        },
      });
      assert.equal(archive.status, 0, archive.stderr);
      fs.renameSync(pptxArchivePath, pptxPath);
      const pptThumbnail = await extractPptxEmbeddedThumbnail(pptxPath);
      assert.ok(pptThumbnail && pptThumbnail.length > 100);
      assert.deepEqual([...pptThumbnail.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    }

    database = new DeepPaperDatabase(databasePath, path.join(directory, 'media'));
    assert.equal(database.getClip(legacyLiteratureId).expiredAt, Number.MAX_SAFE_INTEGER);
    const literatureId = database.insertClip({
      type: 'literature',
      content: 'AI summary',
      sourceApp: 'AI 文献库 · 1 页',
      originalPath: pdfPath,
      persistent: true,
    });
    const imported = database.getClip(literatureId);
    assert.equal(imported.originalPath, pdfPath);
    assert.equal(imported.fileName, 'research-paper.pdf');
    assert.equal(imported.expiredAt, Number.MAX_SAFE_INTEGER);
    assert.equal(database.findImportedLiterature(pdfPath).id, literatureId);

    const copiedLiteratureId = database.insertClip({
      type: 'literature',
      content: 'A literature excerpt copied from a PDF.',
      sourceApp: 'Clipboard test',
    });
    assert.equal(database.getClip(copiedLiteratureId).expiredAt, Number.MAX_SAFE_INTEGER);

    database.updateActiveExpirations(3);
    assert.equal(database.getClip(literatureId).expiredAt, Number.MAX_SAFE_INTEGER);
    assert.equal(database.getClip(copiedLiteratureId).expiredAt, Number.MAX_SAFE_INTEGER);
    database.moveToTrash(literatureId);
    database.restore(literatureId);
    assert.equal(database.getClip(literatureId).expiredAt, Number.MAX_SAFE_INTEGER);
    console.log('PDF extraction and literature database tests passed.');
  } finally {
    database?.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
