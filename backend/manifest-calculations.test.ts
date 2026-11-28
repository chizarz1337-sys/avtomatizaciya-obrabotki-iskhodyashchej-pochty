import assert from 'node:assert/strict';
import { test } from 'node:test';
import { manifestId } from './dispatch-snapshot.ts';
import { selectManifestRoutes } from './manifest-route-selection.ts';
import { calculateManifestWeights, formatManifestWeight } from './manifest-weights.ts';

const north = { id: 'box-north', kind: 'container', revision: 2, directionId: 'demo-north' } as const;
const south = { id: 'box-south', kind: 'container', revision: 1, directionId: 'demo-south' } as const;
const plan = new Map([
  ['demo-north', { routeId: 'north-route', exchangePointId: 'north-ops' }],
  ['demo-south', { routeId: 'south-route', exchangePointId: 'south-ops' }],
]);

test('разделяет места на два маршрута и сохраняет версии и пункты обмена', () => {
  assert.deepEqual(selectManifestRoutes('demo-batch', [north, south], plan), { ok: true, routes: [
    { routeId: 'north-route', documentId: 'F23A:route:demo-batch:north-route', positions: [{ position: north, exchangePointId: 'north-ops' }] },
    { routeId: 'south-route', documentId: 'F23A:route:demo-batch:south-route', positions: [{ position: south, exchangePointId: 'south-ops' }] },
  ] });
  assert.equal(manifestId('demo-batch'), 'F23A-demo-batch');
});

test('блокирует выборку при повторе места и при неизвестном направлении', () => {
  const unknown = { ...south, directionId: 'unknown' };
  assert.deepEqual(selectManifestRoutes('demo-batch', [north, north, unknown], plan), { ok: false, issues: [
    { code: 'DUPLICATE_POSITION', position: north }, { code: 'ROUTE_MISSING', position: unknown },
  ] });
});

test('считает брутто, нетто групп и открытые РПО отдельно', () => {
  assert.deepEqual(calculateManifestWeights([
    { id: 'box-1', section: 'gross', actualGrossGrams: 9600, declaredGrossGrams: 9999 },
    { id: 'box-2', section: 'gross', actualGrossGrams: 0, declaredGrossGrams: 1250 },
    { id: 'group-1', section: 'group-net', netGrams: 500 },
    { id: 'open-1', section: 'open-rpo', weightGrams: 300 },
  ]), { ok: true, totals: {
    gross: { count: 2, grams: 10850 }, 'group-net': { count: 1, grams: 500 }, 'open-rpo': { count: 1, grams: 300 },
  } });
  assert.equal(formatManifestWeight(10850), '10,850');
  assert.equal(formatManifestWeight(1), '0,001');
  assert.equal(formatManifestWeight(0), '');
});

test('сообщает позиции без применимой массы и повтор в одной секции', () => {
  assert.deepEqual(calculateManifestWeights([
    { id: 'box', section: 'gross', declaredGrossGrams: 0 },
    { id: 'group', section: 'group-net', netGrams: null },
    { id: 'item', section: 'open-rpo', weightGrams: 1.5 },
    { id: 'item', section: 'open-rpo', weightGrams: 15 },
  ]), { ok: false, issues: [
    { code: 'WEIGHT_MISSING', id: 'box', section: 'gross' },
    { code: 'WEIGHT_MISSING', id: 'group', section: 'group-net' },
    { code: 'WEIGHT_MISSING', id: 'item', section: 'open-rpo' },
    { code: 'DUPLICATE_POSITION', id: 'item', section: 'open-rpo' },
  ] });
});
