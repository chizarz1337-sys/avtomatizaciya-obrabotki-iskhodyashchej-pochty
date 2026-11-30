const specialColumns = {
  'first-class': 9, government: 11, international: 12,
} as const;

const categoryColumns = {
  collective: 13, insured: 13, registered: 14, simple: 15, 'inventory-goods': 13, 'bills-or-direct-mail': 15,
  'printed-matter': 16, 'empty-packaging': 17,
} as const;

type SpecialMark = keyof typeof specialColumns;
type Category = keyof typeof categoryColumns;
export type { Category as ManifestCategory, SpecialMark as ManifestSpecialMark };
type ManifestColumn = typeof specialColumns[SpecialMark] | typeof categoryColumns[Category] | 10 | 18 | 20;
export type ColumnPosition =
  | { kind: 'open-rpo' }
  | { kind: 'rpo-group'; ems: boolean }
  | { kind: 'container'; ems: boolean; category?: Category; marks: readonly SpecialMark[] };

export function applicableColumns(position: ColumnPosition): readonly ManifestColumn[] {
  if (position.kind === 'open-rpo') return [20];
  if (position.ems) return [10];
  if (position.kind === 'rpo-group') return [18];
  const { category, marks } = position;
  if (!category) return [];
  if ((category === 'collective' || category === 'simple' || category === 'insured') && marks.length) {
    return [...new Set(marks.map((mark) => specialColumns[mark]))].sort((a, b) => a - b);
  }
  return [categoryColumns[category]];
}

export function resolveManifestColumn(position: ColumnPosition, confirmedColumn?: number) {
  const applicable = applicableColumns(position);
  if (!applicable.length) return { ok: false as const, code: 'COLUMN_UNDETERMINED' as const };
  if (confirmedColumn !== undefined) {
    const chosen = applicable.find((column) => column === confirmedColumn);
    if (chosen === undefined) return { ok: false as const, code: 'COLUMN_INVALID' as const, applicable };
    return { ok: true as const, column: chosen };
  }
  if (applicable.length > 1) return { ok: false as const, code: 'COLUMN_CHOICE_REQUIRED' as const, applicable };
  return { ok: true as const, column: applicable[0] };
}
