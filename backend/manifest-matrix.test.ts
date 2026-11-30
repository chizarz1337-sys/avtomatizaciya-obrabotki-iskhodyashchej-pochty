import assert from 'node:assert/strict';
import { test } from 'node:test';
import { manifestMatrixTotals } from './manifest-matrix.ts';
import { collectPlaces } from './dispatch-places.ts';
import { createDemoAssemblyState } from './demo-assembly.ts';
import { demoAssembly, demoContainerModels } from '../common/assembly.fixtures.ts';
import type { DocumentPlace } from '../common/documents.ts';

const place = (containerId: string, grossWeightGrams: number): DocumentPlace => ({
  containerId, revision: 1, directionId: 'demo-north', directionName: 'Север',
  modelName: 'Коробка', groups: ['ПО'], grossWeightGrams, shipmentCount: 1,
});

test('итоги матрицы: графы, всего емкостей и открытые РПО считаются отдельно', () => {
  const columns = new Map([['box-1', 13], ['box-2', 13]]);
  const totals = manifestMatrixTotals(
    [place('box-1', 9600), place('box-2', 1250)], columns,
    [{ exchangePointId: 'point', groupId: 'group', shipments: [
      { id: 'open-1', weightGrams: 300 }, { id: 'open-2', weightGrams: 200 },
    ] }]);
  assert.deepEqual(totals.byColumn.get(13), { count: 2, grams: 10850 });
  assert.deepEqual(totals.byColumn.get(18), { count: 1, grams: 500 });
  assert.deepEqual(totals.all, { count: 3, grams: 11350 });
  assert.deepEqual(totals.open, { count: 2, grams: 500 });
});

test('место без назначенной графы входит только в общий итог', () => {
  const totals = manifestMatrixTotals([place('box-1', 100)], new Map());
  assert.deepEqual(totals.all, { count: 1, grams: 100 });
  assert.equal(totals.byColumn.size, 0);
  assert.equal(totals.open, undefined);
});

test('место документа несёт индекс направления для печати «В адрес»', () => {
  const state = createDemoAssemblyState();
  const closed = { ...state, containers: state.containers.map((item) => ({ ...item, status: 'closed' as const })) };
  const { closed: places } = collectPlaces(closed, 'demo-batch', {
    models: demoContainerModels,
    directionName: (id) => demoAssembly.directions.find((direction) => direction.id === id)?.name ?? id,
    directionPostalCode: (id) => demoAssembly.directions.find((direction) => direction.id === id)?.postalCode,
    origin: 'Учебное ОПС 000001',
  });
  assert.ok(places.length > 0);
  for (const item of places) {
    assert.equal(item.destinationPostalCode,
      demoAssembly.directions.find((direction) => direction.id === item.directionId)?.postalCode);
  }
});
