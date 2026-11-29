import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { importPlanRows } from './plan-import.ts';
import type { PlanRow } from './plan-import.ts';

const input = process.argv[2];
const outputDir = fileURLToPath(new URL('../../.local-import/', import.meta.url));

function saveReport(report: ReturnType<typeof importPlanRows>) {
  mkdirSync(outputDir, { recursive: true, mode: 0o700 });
  const temporaryDir = mkdtempSync(join(outputDir, 'write-'));
  const reportFile = join(temporaryDir, 'plan.json');
  try {
    writeFileSync(reportFile, JSON.stringify(report) + '\n', { mode: 0o600 });
    renameSync(reportFile, join(outputDir, 'plan.json'));
  } finally {
    if (existsSync(reportFile)) unlinkSync(reportFile);
    rmdirSync(temporaryDir);
  }
}

try {
  if (!input || process.argv.length !== 3) throw new Error('Укажи один путь к XLSX: npm run import:plan -- <файл.xlsx>');
  const reader = fileURLToPath(new URL('./read-workbook.py', import.meta.url));
  const contents = execFileSync('python3', [reader, input], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const report = importPlanRows(JSON.parse(contents) as PlanRow[]);
  saveReport(report);
  console.log(JSON.stringify(report.summary, null, 2));
  console.log('Отчёт: .local-import/plan.json');
} catch (error) {
  console.error(error instanceof Error ? error.message.split('\n')[0] : 'Не удалось выполнить импорт.');
  process.exitCode = 1;
}