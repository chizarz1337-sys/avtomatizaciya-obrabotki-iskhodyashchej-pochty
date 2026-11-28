type GrossWeight = { actualGrossGrams?: number | null; declaredGrossGrams?: number | null };

export type ManifestWeightPosition = { id: string } & (
  | ({ section: 'gross' } & GrossWeight)
  | { section: 'group-net'; netGrams?: number | null }
  | { section: 'open-rpo'; weightGrams?: number | null }
);

function positiveGrams(value: number | null | undefined): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

function weightOf(position: ManifestWeightPosition): number | undefined {
  switch (position.section) {
    case 'gross': return positiveGrams(position.actualGrossGrams) ?? positiveGrams(position.declaredGrossGrams);
    case 'group-net': return positiveGrams(position.netGrams);
    case 'open-rpo': return positiveGrams(position.weightGrams);
  }
}

export function calculateManifestWeights(positions: readonly ManifestWeightPosition[]) {
  type Issue = { code: 'WEIGHT_MISSING' | 'DUPLICATE_POSITION' | 'WEIGHT_TOTAL_OUT_OF_RANGE'; id: string; section: ManifestWeightPosition['section'] };
  const issues: Issue[] = [];
  const seen = new Set<string>();
  // Open shipments can also be part of a group. The caller uses each total in its own section.
  const totals = { gross: { count: 0, grams: 0 }, 'group-net': { count: 0, grams: 0 }, 'open-rpo': { count: 0, grams: 0 } };
  for (const position of positions) {
    const { id, section } = position;
    const key = `${section}:${id}`;
    if (seen.has(key)) {
      issues.push({ code: 'DUPLICATE_POSITION', id, section });
      continue;
    }
    seen.add(key);
    const grams = weightOf(position);
    if (grams === undefined) {
      issues.push({ code: 'WEIGHT_MISSING', id, section });
      continue;
    }
    const next = totals[section].grams + grams;
    if (!Number.isSafeInteger(next)) {
      issues.push({ code: 'WEIGHT_TOTAL_OUT_OF_RANGE', id, section });
      continue;
    }
    totals[section] = { count: totals[section].count + 1, grams: next };
  }
  return issues.length ? { ok: false as const, issues } : { ok: true as const, totals };
}

export function formatManifestWeight(grams: number): string {
  return grams === 0 ? '' : `${Math.floor(grams / 1000)},${String(grams % 1000).padStart(3, '0')}`;
}
