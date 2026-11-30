import assert from 'node:assert/strict';
import { test } from 'node:test';
import { importPlanRows, mergeRanges, parseIndexRanges } from './plan-import.ts';
import type { PlanRow } from './plan-import.ts';

const headers: PlanRow = { row: 1, cells: {
  A: { value: 'ОПС (из)' }, B: { value: 'Классификация отправления' }, C: { value: 'Вид отправлений' },
  D: { value: 'Категории отправлений' }, E: { value: 'Разряд отправления' }, F: { value: 'Способ пересылки отправления' },
  G: { value: 'Коды стран назначения МО' }, H: { value: 'Диапазон индексов назначения' },
  I: { value: 'Направление ёмкости' }, J: { value: 'Направление накладных' },
} };

const planRow = (row: number, cells: Partial<PlanRow['cells']>): PlanRow => ({ row, cells });
const text = (value: string) => ({ value, kind: 's' });

test('диапазоны индексов парсятся из списка и интервалов включительно', () => {
  assert.deepEqual(parseIndexRanges('117036,117198..117209'), { ranges: [[117036, 117036], [117198, 117209]], invalid: [] });
  assert.deepEqual(parseIndexRanges(null), { ranges: [], invalid: [] });
  assert.deepEqual(parseIndexRanges('нет данных'), { ranges: [], invalid: [] });
  const broken = parseIndexRanges('11703,117198..117190');
  assert.deepEqual(broken.ranges, []);
  assert.deepEqual(broken.invalid, ['11703', '117198..117190']);
});

test('объединение интервалов не учитывает пересечения дважды', () => {
  assert.deepEqual(mergeRanges([[10, 12], [11, 14], [20, 21]]), [[10, 14], [20, 21]]);
});

test('импорт плана проверяет заголовок, обязательные поля, дубли и покрытие', () => {
  const good = planRow(2, { A: text('114000'), B: text('Внутренняя'), C: text('EMS оптимальное'),
    D: text('Обыкновенное'), E: text('Без разряда'), F: text('Системой ускоренной почты'),
    G: { value: '643', kind: 'n' }, H: text('117198..117209,117246'), I: text('Север'), J: text('Север') });
  const international = planRow(3, { A: text('114000'), B: text('Международная'), C: text('Посылка'),
    D: text('обыкновенное'), E: text('нет данных'), F: text('наземный'), G: text('036,056'),
    H: text('нет данных'), I: text('Запад'), J: text('Запад') });
  const duplicate = planRow(4, { ...good.cells });
  const missing = planRow(5, { A: text('114000'), B: text('Внутренняя'), C: text('Посылка'),
    D: text('простое'), E: text('Без разряда'), F: text('наземный'), G: text('643'), I: text('Юг'), J: text('Юг') });

  const report = importPlanRows([headers, good, international, duplicate, missing]);
  assert.equal(report.summary.read, 4);
  assert.equal(report.summary.resolved, 2);
  assert.equal(report.summary.review, 2);
  const rows = new Map(report.rules.map((rule) => [rule.row, rule.issues.map(({ code }) => code)]));
  assert.deepEqual(rows.get(4), ['DUPLICATE_RULE']);
  assert.deepEqual(rows.get(5), ['RANGE_REQUIRED']);
  assert.equal(report.summary.coveredIndexes, 13);
  assert.deepEqual({ ...report.summary.byCapacityDirection }, { Север: 2, Запад: 1, Юг: 1 });

  assert.throws(() => importPlanRows([{ ...headers, cells: { ...headers.cells, A: text('Индекс') } }]),
    /ожидался заголовок/);
});