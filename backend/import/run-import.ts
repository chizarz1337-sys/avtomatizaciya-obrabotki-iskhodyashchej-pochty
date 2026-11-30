import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { importShipmentRows } from './shipment-import.ts';
import type { WorkbookRow } from './shipment-import.ts';

const input = process.argv[2];
const outputDir = fileURLToPath(new URL('../../.local-import/', import.meta.url));

function saveReport(report: ReturnType<typeof importShipmentRows>) {
  mkdirSync(outputDir, { recursive: true, mode: 0o700 });
  const temporaryDir = mkdtempSync(join(outputDir, 'write-'));
  const reportFile = join(temporaryDir, 'shipments.json');
  try {
    writeFileSync(reportFile, JSON.stringify(report) + '\n', { mode: 0o600 });
    renameSync(reportFile, join(outputDir, 'shipments.json'));
  } finally {
    if (existsSync(reportFile)) unlinkSync(reportFile);
    rmdirSync(temporaryDir);
  }
}

try {
  if (!input || process.argv.length !== 3) throw new Error('Укажи один путь к XLSX: npm run import:shipments -- <файл.xlsx>');
  const reader = fileURLToPath(new URL('./read-workbook.py', import.meta.url));
  const contents = execFileSync('python3', [reader, input], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const report = importShipmentRows(JSON.parse(contents) as WorkbookRow[]);
  saveReport(report);
  console.log(JSON.stringify(report.summary, null, 2));
  console.log('Отчёт: .local-import/shipments.json');
} catch (error) {
  console.error(error instanceof Error ? error.message.split('\n')[0] : 'Не удалось выполнить импорт.');
  process.exitCode = 1;
}
