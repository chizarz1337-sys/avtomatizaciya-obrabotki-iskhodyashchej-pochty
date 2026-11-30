const headers = {
  A: 'ОПС (из)', B: 'Классификация отправления', C: 'Вид отправлений', D: 'Категории отправлений',
  E: 'Разряд отправления', F: 'Способ пересылки отправления', G: 'Коды стран назначения МО',
  H: 'Диапазон индексов назначения', I: 'Направление ёмкости', J: 'Направление накладных',
} as const;

type Column = keyof typeof headers;
type Cell = { value: string | null; kind?: string; issue?: string };
export type PlanRow = { row: number; cells: Partial<Record<Column, Cell>> };
type Issue = { code: string; column: Column; sample?: string };
type Range = [number, number];

const columns = Object.keys(headers) as Column[];
const requiredColumns: readonly Column[] = ['A', 'B', 'C', 'I', 'J'];
const sixDigits = /^\d{6}$/;
const noneWord = 'нет данных';

function field(cells: PlanRow['cells'], column: Column): string | null {
  const value = cells[column]?.value?.trim();
  if (!value || value.toLocaleLowerCase('ru-RU') === noneWord) return null;
  return value;
}

export function parseIndexRanges(value: string | null): { ranges: Range[]; invalid: string[] } {
  if (value === null) return { ranges: [], invalid: [] };
  const ranges: Range[] = [];
  const invalid: string[] = [];
  for (const token of value.split(',')) {
    const part = token.trim();
    // «нет данных» встречается в колонке индексов и как самостоятельное значение, и внутри списка.
    if (!part || part.toLocaleLowerCase('ru-RU') === noneWord) continue;
    const bounds = part.split('..');
    if (bounds.length === 1 && sixDigits.test(part)) ranges.push([Number(part), Number(part)]);
    else if (bounds.length === 2 && sixDigits.test(bounds[0]) && sixDigits.test(bounds[1])
      && Number(bounds[0]) <= Number(bounds[1])) ranges.push([Number(bounds[0]), Number(bounds[1])]);
    else invalid.push(part);
  }
  return { ranges, invalid };
}

export function mergeRanges(ranges: readonly Range[]): Range[] {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: Range[] = [];
  for (const range of sorted) {
    const last = merged[merged.length - 1];
    if (last && range[0] <= last[1] + 1) last[1] = Math.max(last[1], range[1]);
    else merged.push([range[0], range[1]]);
  }
  return merged;
}

function inspect({ row, cells }: PlanRow) {
  const issues: Issue[] = [];
  const text = {} as Record<Column, string | null>;
  for (const column of columns) {
    const cell = cells[column];
    if (cell?.issue) issues.push({ code: cell.issue, column });
    text[column] = field(cells, column);
    if (requiredColumns.includes(column) && !cell?.issue && text[column] === null) {
      issues.push({ code: 'MISSING_VALUE', column });
    }
  }
  for (const column of ['A'] as Column[]) {
    const value = text[column];
    if (value && !sixDigits.test(value)) issues.push({ code: 'INVALID_OPS_INDEX', column, sample: value.slice(0, 20) });
  }
  const parsed = parseIndexRanges(text.H);
  if (parsed.invalid.length) issues.push({ code: 'INVALID_RANGE', column: 'H', sample: parsed.invalid[0].slice(0, 20) });
  if (text.B?.toLocaleLowerCase('ru-RU') === 'внутренняя' && !parsed.ranges.length && !issues.some(({ code }) => code === 'INVALID_RANGE')) {
    issues.push({ code: 'RANGE_REQUIRED', column: 'H' });
  }
  const key = columns.map((column) => text[column] ?? '').join('\u0000');
  return {
    row, opsFrom: text.A, classification: text.B, kind: text.C, category: text.D, grade: text.E,
    method: text.F, countryCodes: text.G, ranges: parsed.ranges, capacityDirection: text.I,
    manifestDirection: text.J, issues, key,
  };
}

export function importPlanRows(rows: readonly PlanRow[]) {
  const header = rows.find(({ row }) => row === 1);
  for (const column of columns) {
    if (header?.cells[column]?.value?.trim() !== headers[column]) {
      throw new Error(`Sheet1!${column}1: ожидался заголовок «${headers[column]}».`);
    }
  }
  const records = rows.filter(({ row }) => row > 1).sort((a, b) => a.row - b.row).map(inspect);

  const seen = new Map<string, number>();
  const byClassification: Record<string, number> = Object.create(null);
  const byCapacityDirection: Record<string, number> = Object.create(null);
  const kinds = new Set<string>();
  const allRanges: Range[] = [];
  const review = [];
  let resolved = 0;
  for (const record of records) {
    const repeat = seen.get(record.key);
    if (repeat !== undefined) record.issues.push({ code: 'DUPLICATE_RULE', column: 'A', sample: `строка ${repeat}` });
    else seen.set(record.key, record.row);
    byClassification[record.classification ?? '(нет)'] = (byClassification[record.classification ?? '(нет)'] ?? 0) + 1;
    byCapacityDirection[record.capacityDirection ?? '(нет)'] = (byCapacityDirection[record.capacityDirection ?? '(нет)'] ?? 0) + 1;
    if (record.kind) kinds.add(record.kind);
    allRanges.push(...record.ranges);
    if (record.issues.length) review.push(record);
    else resolved += 1;
  }
  const merged = mergeRanges(allRanges);
  const coveredIndexes = merged.reduce((sum, [from, to]) => sum + (to - from + 1), 0);
  return {
    summary: {
      read: records.length, resolved, review: review.length,
      kinds: kinds.size, directions: Object.keys(byCapacityDirection).length,
      indexIntervals: merged.length, coveredIndexes,
      byClassification, byCapacityDirection,
    },
    rules: records.map(({ key, ...record }) => record),
  };
}