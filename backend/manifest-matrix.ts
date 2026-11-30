import type { DocumentPlace, ManifestOpenGroup } from '../common/documents.ts';

export interface MatrixTotal { count: number; grams: number }

// Итоги матрицы ф. 23-а: графы по назначенным колонкам, «Всего емкостей» (графа 19)
// и «Всего РПО, пересылаемых открыто» (графа 20). Открытые РПО не входят в категорийные графы.
export function manifestMatrixTotals(places: readonly DocumentPlace[], columns: ReadonlyMap<string, number>,
  openGroups: readonly ManifestOpenGroup[] = []) {
  const byColumn = new Map<number, MatrixTotal>();
  let all: MatrixTotal = { count: 0, grams: 0 };
  function addColumn(column: number, count: number, grams: number) {
    const total = byColumn.get(column) ?? { count: 0, grams: 0 };
    byColumn.set(column, { count: total.count + count, grams: total.grams + grams });
  }
  for (const place of places) {
    const column = columns.get(place.containerId);
    if (column !== undefined) addColumn(column, 1, place.grossWeightGrams);
    if (column === 20) continue;
    all = { count: all.count + 1, grams: all.grams + place.grossWeightGrams };
  }
  for (const { shipments } of openGroups) {
    const grams = shipments.reduce((sum, item) => sum + item.weightGrams, 0);
    addColumn(18, 1, grams);
    addColumn(20, shipments.length, grams);
    all = { count: all.count + 1, grams: all.grams + grams };
  }
  return { byColumn, all, open: byColumn.get(20) };
}
