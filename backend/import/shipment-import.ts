import { normalizeBarcode } from '../shipment-sources.ts';

const headers = {
  A: 'Штриховой идентификатор отправления',
  B: 'Вид отправления',
  C: 'Вес, г',
  D: 'Сокращенное наименование',
  E: 'Категория отправления',
  F: 'Способ пересылки',
  G: 'Признак происхождения',
};
const origins = new Map<string, 'accepted' | 'returned' | 'forwarded'>([
  ['Приём', 'accepted'],
  ['Возврат', 'returned'],
  ['Досылка почты', 'forwarded'],
]);

type Column = keyof typeof headers;
type Cell = { value: string | null; kind?: string; issue?: string };
export type WorkbookRow = { row: number; cells: Partial<Record<Column, Cell>> };
type Issue = { code: string; column: Column };
const columns = Object.keys(headers) as Column[];

function inspect({ row, cells }: WorkbookRow) {
  const issues: Issue[] = [];
  const rawBarcode = cells.A?.value ?? null;
  const lookupKey = rawBarcode?.trim().toUpperCase();
  const barcode = lookupKey ? normalizeBarcode(lookupKey) : null;
  const field = (column: Column) => cells[column]?.value?.trim() || null;

  for (const column of columns) {
    const issue = cells[column]?.issue;
    if (issue) issues.push({ code: issue, column });
    else if (!field(column)) issues.push({ code: 'MISSING_VALUE', column });
  }
  if (lookupKey && /^IN[0-9]{12}$/.test(lookupKey)) issues.push({ code: 'UNSUPPORTED_IN_PREFIX', column: 'A' });
  else if (lookupKey && (!barcode || cells.A?.kind === 'n')) issues.push({ code: 'INVALID_BARCODE', column: 'A' });

  const rawWeight = field('C');
  const weightGrams = rawWeight === null ? null : Number(rawWeight);
  if (weightGrams !== null && (!Number.isSafeInteger(weightGrams) || weightGrams <= 0)) {
    issues.push({ code: 'INVALID_WEIGHT', column: 'C' });
  }
  const kind = field('B');
  if (kind?.toLocaleLowerCase('ru-RU') === 'не определено') issues.push({ code: 'UNKNOWN_KIND', column: 'B' });
  const origin = field('G');
  const type = origin ? origins.get(origin) ?? null : null;
  if (origin && !type) issues.push({ code: 'UNKNOWN_ORIGIN', column: 'G' });

  return {
    row, rawBarcode, barcode, lookupKey, kind, weightGrams: Number.isSafeInteger(weightGrams) ? weightGrams : null,
    shortName: field('D'), category: field('E'), shippingMethod: field('F'), origin, type, issues,
  };
}

export function importShipmentRows(rows: readonly WorkbookRow[]) {
  const header = rows.find(({ row }) => row === 1);
  for (const column of columns) {
    if (header?.cells[column]?.value?.trim() !== headers[column]) {
      throw new Error(`Sheet1!${column}1: ожидался заголовок «${headers[column]}».`);
    }
  }
  const records = rows.filter(({ row }) => row > 1).sort((a, b) => a.row - b.row).map(inspect);
  const indexes = new Map<string, number[]>();
  for (const { lookupKey, row } of records) {
    if (!lookupKey) continue;
    const group = indexes.get(lookupKey) ?? [];
    group.push(row);
    indexes.set(lookupKey, group);
  }

  const byOrigin: Record<string, number> = Object.create(null);
  const byIssue: Record<string, number> = Object.create(null);
  const searchable = [];
  const review = [];
  for (const { lookupKey, ...record } of records) {
    const duplicates = lookupKey ? indexes.get(lookupKey) : undefined;
    if (duplicates && duplicates.length > 1) record.issues.push({ code: 'DUPLICATE_BARCODE', column: 'A' });
    const originLabel = record.origin ?? '(нет значения)';
    byOrigin[originLabel] = (byOrigin[originLabel] ?? 0) + 1;
    for (const { code } of record.issues) byIssue[code] = (byIssue[code] ?? 0) + 1;
    if (record.issues.length) review.push({ ...record, relatedRows: duplicates && duplicates.length > 1 ? duplicates : undefined });
    else searchable.push(record);
  }

  return { summary: { read: records.length, searchable: searchable.length, review: review.length, byOrigin, byIssue },
    searchable, review };
}
