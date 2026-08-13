import fs from 'node:fs';
import path from 'node:path';
import { PDFParse } from 'pdf-parse';

const MAX_PDF_SIZE_BYTES = 120 * 1024 * 1024;
const MIN_EXTRACTED_TEXT_LENGTH = 120;

export interface ExtractedPdf {
  text: string;
  pageCount: number;
}

export async function extractPdfText(filePath: string): Promise<ExtractedPdf> {
  const data = await readPdfData(filePath);
  const parser = new PDFParse({ data });
  try {
    const result = await parser.getText();
    const text = normalizeExtractedText(result.text);
    if (text.replace(/\s/g, '').length < MIN_EXTRACTED_TEXT_LENGTH) {
      throw new Error('未能从 PDF 中提取到足够文字。该文件可能是扫描版，请先进行 OCR 后再导入。');
    }
    return { text, pageCount: result.total };
  } catch (error) {
    if (error instanceof Error && error.message.includes('未能从 PDF')) throw error;
    throw normalizePdfError(error, 'PDF 文字提取失败');
  } finally {
    await parser.destroy().catch(() => undefined);
  }
}

export async function renderPdfFirstPage(filePath: string, desiredWidth = 560): Promise<Buffer> {
  const data = await readPdfData(filePath);
  const parser = new PDFParse({ data });
  try {
    const result = await parser.getScreenshot({
      partial: [1],
      desiredWidth,
      imageBuffer: true,
      imageDataUrl: false,
    });
    const screenshot = result.pages[0];
    if (!screenshot?.data?.length) throw new Error('PDF 第一页没有可用画面。');
    return Buffer.from(screenshot.data);
  } catch (error) {
    throw normalizePdfError(error, 'PDF 第一页渲染失败');
  } finally {
    await parser.destroy().catch(() => undefined);
  }
}

async function readPdfData(filePath: string): Promise<Buffer> {
  if (path.extname(filePath).toLowerCase() !== '.pdf') {
    throw new Error('所选记录不是 PDF 文件。');
  }

  let stat: fs.Stats;
  try {
    stat = await fs.promises.stat(filePath);
  } catch {
    throw new Error('原 PDF 文件不存在或已被移动。');
  }
  if (!stat.isFile()) throw new Error('所选路径不是有效文件。');
  if (stat.size <= 0) throw new Error('PDF 文件为空。');
  if (stat.size > MAX_PDF_SIZE_BYTES) {
    throw new Error('PDF 文件超过 120 MB，请压缩或拆分后再导入。');
  }

  const data = await fs.promises.readFile(filePath);
  if (!data.subarray(0, 1024).includes(Buffer.from('%PDF-'))) {
    throw new Error('文件内容不是有效的 PDF。');
  }
  return data;
}

function normalizePdfError(error: unknown, prefix: string): Error {
  if (error instanceof Error) {
    if (/password|encrypted/i.test(`${error.name} ${error.message}`)) {
      return new Error('PDF 已加密或受密码保护，暂时无法读取。');
    }
    if (/invalid pdf|format/i.test(`${error.name} ${error.message}`)) {
      return new Error('PDF 文件已损坏或格式不受支持。');
    }
  }
  return new Error(`${prefix}：${error instanceof Error ? error.message : String(error)}`);
}

function normalizeExtractedText(text: string): string {
  return text
    .replace(/\0/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim();
}
