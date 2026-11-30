import assert from 'node:assert/strict';
import { test } from 'node:test';
import { importShipmentRows } from './shipment-import.ts';
import type { WorkbookRow } from './shipment-import.ts';

const header: WorkbookRow = { row: 1, cells: {
  A: { value: 'Штриховой идентификатор отправления' },
  B: { value: 'Вид отправления' },
  C: { value: 'Вес, г' },
  D: { value: 'Сокращенное наименование' },
  E: { value: 'Категория отправления' },
  F: { value: 'Способ пересылки' },
  G: { value: 'Признак происхождения' },
} };
function row(number: number, barcode: string, overrides: WorkbookRow['cells'] = {}): WorkbookRow {
  return { row: number, cells: {
    A: { value: barcode, kind: 'str' },
    B: { value: ' Письмо ' },
    C: { value: '250', kind: 'n' },
    D: { value: 'Письмо' },
    E: { value: 'Учебная категория' },
    F: { value: 'Наземный' },
    G: { value: ' Приём ' },
    ...overrides,
  } };
}

test('импорт сохраняет ШИ и распределяет строки без потерь', () => {
  const report = importShipmentRows([
    header,
    row(2, 'N000000000001'),
    row(3, 'IN000000000001', { C: { value: '0' }, B: { value: 'Не определено' } }),
    row(4, ' ee0000000000ru '),
    row(5, 'EE0000000000RU'),
    row(6, '2611270000010001'),
    row(7, 'I000000000007', { C: { value: null, issue: 'FORMULA_CACHE_MISSING' } }),
    row(8, ' in000000000002 '),
  ]);
  assert.equal(report.summary.read, report.summary.searchable + report.summary.review);
  assert.equal(report.searchable[0].barcode, 'N000000000001');
  assert.equal(report.searchable[0].type, 'accepted');
  assert.equal(report.searchable[1].barcode, 'IN000000000002');
  assert.equal(report.searchable[1].rawBarcode, ' in000000000002 ');
  assert.equal(report.review[0].rawBarcode, 'IN000000000001');
  assert.deepEqual(report.review[0].issues.map(({ code }) => code), ['INVALID_WEIGHT', 'UNKNOWN_KIND']);
  assert.deepEqual(report.review[1].relatedRows, [4, 5]);
  assert.deepEqual(report.review[2].relatedRows, [4, 5]);
  assert.equal(report.review[3].issues[0].code, 'INVALID_BARCODE');
  assert.deepEqual(report.review[4].issues, [{ code: 'FORMULA_CACHE_MISSING', column: 'C' }]);
});

test('неверный заголовок останавливает импорт', () => {
  assert.throws(() => importShipmentRows([{ row: 1, cells: {} }]), /Sheet1!A1/);
});

test('синтетические ШИ проходят текущую маску и не пересекаются с прежним демо', async () => {
  const { syntheticImportShipments } = await import('./shipment-import.fixtures.ts');
  const { demoAssembly } = await import('../../common/assembly.fixtures.ts');
  const { normalizeBarcode } = await import('../shipment-sources.ts');
  const existing = new Set<string>(demoAssembly.shipments.map(({ barcode }) => barcode));
  const types = new Set<string>();
  for (const { barcode, type } of syntheticImportShipments) {
    assert.equal(normalizeBarcode(barcode), barcode);
    assert.ok(!existing.has(barcode));
    types.add(type);
  }
  assert.deepEqual([...types].sort(), ['accepted', 'forwarded', 'returned']);
});
