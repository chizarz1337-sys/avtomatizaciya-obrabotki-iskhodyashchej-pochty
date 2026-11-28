import assert from 'node:assert/strict';
import { test } from 'node:test';
import { manifestId } from './dispatch-snapshot.ts';
import { selectManifestRoutes } from './manifest-route-selection.ts';
import { calculateManifestWeights, formatManifestWeight } from './manifest-weights.ts';
import { createDemoAssemblyState } from './demo-assembly.ts';
import { resolveManifestColumn } from './manifest-columns.ts';
import { prepareManifestRouteDrafts } from './manifest-route-drafts.ts';
import { collectRelatedManifestCandidates } from './manifest-related-candidates.ts';

const north = { id: 'box-north', kind: 'container', revision: 2, directionId: 'demo-north' } as const;
const south = { id: 'box-south', kind: 'container', revision: 1, directionId: 'demo-south' } as const;
const plan = new Map([
  ['demo-north', { routeId: 'north-route', exchangePointId: 'north-ops' }],
  ['demo-south', { routeId: 'south-route', exchangePointId: 'south-ops' }],
]);

const settings = { models: [], directionName: (id: string) => id, origin: 'Учебное ОПС' };

test('группирует кандидаты ф. 23 по пункту, а ф. 16 по открытым РПО группы', () => {
  const places = [{ id: 'box-1', exchangePointId: 'north' }, { id: 'box-2', exchangePointId: 'north' },
    { id: 'box-3', exchangePointId: 'south' }];
  assert.deepEqual(collectRelatedManifestCandidates(places, []), {
    f23ByExchangePoint: [{ exchangePointId: 'north', placeIds: ['box-1', 'box-2'] }, { exchangePointId: 'south', placeIds: ['box-3'] }],
    f16ByGroup: [],
  });
  assert.deepEqual(collectRelatedManifestCandidates(places, [
    { id: 'rpo-1', exchangePointId: 'north', groupId: 'group-1' },
    { id: 'rpo-2', exchangePointId: 'north', groupId: 'group-1' },
    { id: 'rpo-3', exchangePointId: 'south', groupId: 'group-1' },
  ]).f16ByGroup, [
    { exchangePointId: 'north', groupId: 'group-1', shipmentIds: ['rpo-1', 'rpo-2'] },
    { exchangePointId: 'south', groupId: 'group-1', shipmentIds: ['rpo-3'] },
  ]);
});

test('готовит черновики из одной партии с отдельным брутто по маршрутам', () => {
  const initial = createDemoAssemblyState();
  const state = { ...initial, containers: initial.containers.map((item) => ({ ...item, status: 'closed' as const, revision: 2 })) };
  const result = prepareManifestRouteDrafts(state, 'demo-batch', settings, plan);
  assert.ok(result.ok);
  assert.deepEqual(result.drafts.map(({ routeId, places, totals }) => [routeId, places[0].place.revision, totals.gross]), [
    ['north-route', 2, { count: 1, grams: 9600 }],
    ['south-route', 2, { count: 1, grams: 1250 }],
  ]);
});

test('останавливает весь комплект при открытой ёмкости или неизвестном весе', () => {
  const initial = createDemoAssemblyState();
  assert.deepEqual(prepareManifestRouteDrafts(initial, 'demo-batch', settings, plan), {
    ok: false, code: 'CONTAINERS_OPEN', containerIds: initial.containers.map(({ id }) => id),
  });
  const [first, second] = initial.containers;
  const state = { ...initial, containers: [{ ...first, status: 'closed' as const }, { ...second, status: 'closed' as const, grossWeightGrams: 0 }] };
  assert.deepEqual(prepareManifestRouteDrafts(state, 'demo-batch', settings, plan), {
    ok: false, code: 'WEIGHTS_INVALID', weightIssues: [
      { routeId: 'south-route', issues: [{ code: 'WEIGHT_MISSING', id: second.id, section: 'gross' }] },
    ],
  });
});

test('направляет EMS и открытые РПО в разные графы', () => {
  assert.deepEqual(resolveManifestColumn({ kind: 'container', ems: true, category: 'simple', marks: ['government'] }), { ok: true, column: 10 });
  assert.deepEqual(resolveManifestColumn({ kind: 'rpo-group', ems: true }), { ok: true, column: 10 });
  assert.deepEqual(resolveManifestColumn({ kind: 'rpo-group', ems: false }), { ok: true, column: 18 });
  assert.deepEqual(resolveManifestColumn({ kind: 'open-rpo' }), { ok: true, column: 20 });
  assert.deepEqual(resolveManifestColumn({ kind: 'open-rpo' }, 10), { ok: false, code: 'COLUMN_INVALID', applicable: [20] });
});

test('требует выбрать одну применимую графу для нескольких отметок', () => {
  const place = { kind: 'container', ems: false, category: 'collective', marks: ['government', 'first-class'] } as const;
  assert.deepEqual(resolveManifestColumn(place), { ok: false, code: 'COLUMN_CHOICE_REQUIRED', applicable: [9, 11] });
  assert.deepEqual(resolveManifestColumn(place, 11), { ok: true, column: 11 });
  assert.deepEqual(resolveManifestColumn(place, 13), { ok: false, code: 'COLUMN_INVALID', applicable: [9, 11] });
  assert.deepEqual(resolveManifestColumn({ ...place, marks: [] }), { ok: true, column: 13 });
  assert.deepEqual(resolveManifestColumn({ ...place, category: undefined }), { ok: false, code: 'COLUMN_UNDETERMINED' });
});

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
