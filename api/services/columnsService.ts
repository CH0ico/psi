/**
 * Column detection service.
 * Reads CSV/TSV/JSONL file headers and returns column names.
 */
import fs from 'fs';
import path from 'path';
import { parse } from 'csv-parse/sync';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..', '..');

function isPathSafe(filePath: string): boolean {
  // Reject paths with ..
  if (filePath.includes('..')) return false;

  const absolute = path.resolve(PROJECT_ROOT, filePath);
  // Reject paths outside project root
  if (!absolute.startsWith(PROJECT_ROOT + path.sep) && absolute !== PROJECT_ROOT) {
    return false;
  }
  return true;
}

function detectFormat(filePath: string): 'csv' | 'tsv' | 'jsonl' | null {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.csv' || ext === '.txt') return 'csv';
  if (ext === '.tsv') return 'tsv';
  if (ext === '.jsonl' || ext === '.ndjson') return 'jsonl';
  return null;
}

/**
 * Detect column names from a data file.
 * Supports CSV, TSV, and JSONL (NDJSON) formats.
 *
 * @param filePath - Relative path from PROJECT_ROOT
 * @returns Array of column name strings
 * @throws Error with descriptive message on failure
 */
export async function detectColumns(filePath: string): Promise<string[]> {
  if (!isPathSafe(filePath)) {
    throw Object.assign(new Error('Invalid file path'), { statusCode: 400 });
  }

  const absolutePath = path.resolve(PROJECT_ROOT, filePath);

  if (!fs.existsSync(absolutePath)) {
    throw Object.assign(new Error(`File not found: ${filePath}`), { statusCode: 404 });
  }

  const format = detectFormat(filePath);
  if (!format) {
    throw Object.assign(
      new Error(`Unsupported file format: ${path.extname(filePath)}. Supported: .csv, .txt, .tsv, .jsonl, .ndjson`),
      { statusCode: 400 }
    );
  }

  try {
    switch (format) {
      case 'csv':
        return detectCsv(absolutePath, ',');
      case 'tsv':
        return detectCsv(absolutePath, '\t');
      case 'jsonl':
        return detectJsonl(absolutePath);
      default:
        throw Object.assign(new Error('Unable to detect columns'), { statusCode: 400 });
    }
  } catch (err: any) {
    if (err.statusCode) throw err;
    throw Object.assign(new Error(`Unable to detect columns: ${err.message}`), { statusCode: 400 });
  }
}

function detectCsv(filePath: string, delimiter: string): string[] {
  // Read only first few KB to get the header line
  const fd = fs.openSync(filePath, 'r');
  const buffer = Buffer.alloc(8192);
  const bytesRead = fs.readSync(fd, buffer, 0, 8192, 0);
  fs.closeSync(fd);

  const content = buffer.toString('utf-8', 0, bytesRead);

  // Find first newline to isolate header row
  const newlineIdx = content.indexOf('\n');
  const headerLine = newlineIdx === -1 ? content.trim() : content.substring(0, newlineIdx).trim();

  if (!headerLine) {
    throw new Error('File appears to be empty');
  }

  const records = parse(headerLine, {
    delimiter,
    columns: false,
    skipEmptyLines: true,
    relaxColumnCount: true,
  });

  if (!records || records.length === 0 || !records[0] || records[0].length === 0) {
    throw new Error('No header columns found');
  }

  // Trim whitespace and quotes from column names
  return records[0].map((col: string) => col.trim().replace(/^["']|["']$/g, ''));
}

function detectJsonl(filePath: string): string[] {
  const fd = fs.openSync(filePath, 'r');
  const buffer = Buffer.alloc(16384);
  const bytesRead = fs.readSync(fd, buffer, 0, 16384, 0);
  fs.closeSync(fd);

  const content = buffer.toString('utf-8', 0, bytesRead);
  const newlineIdx = content.indexOf('\n');
  const firstLine = newlineIdx === -1 ? content.trim() : content.substring(0, newlineIdx).trim();

  if (!firstLine) {
    throw new Error('File appears to be empty');
  }

  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(firstLine);
  } catch {
    throw new Error('First line is not valid JSON');
  }

  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    throw new Error('First line is not a JSON object');
  }

  const keys = Object.keys(obj);
  if (keys.length === 0) {
    throw new Error('JSON object has no keys');
  }

  return keys;
}
