import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demoAssembly } from '../common/assembly.fixtures.ts';
import { createDemoAssemblyState } from './demo-assembly.ts';
import { readDemoDispatchPlan } from './demo-dispatch-plan.ts';
import { readDispatchRemainder } from './dispatch-remainder.ts';

const { batchId } = demoAssembly;
const route = (directionId: string) => demoAssembly.directions.find(({ id }) => id === directionId)?.routeId;

test('остаток различает маршрут, другую партию и ревизию с отменой', () => {
  const plan = readDemoDispatchPlan(batchId);
  assert.ok(plan?.status === 'ready');
  const seed = createDemoAssemblyState();
  const extra = { shipmentId: 'demo-forwarded', containerId: seed.containers[0].id, batchId };
  const foreign = { ...seed, placements: [...seed.placements, { ...extra, batchId: 'other-batch' }] };
  const initial = readDispatchRemainder(foreign, batchId, () => plan, route);
  assert.ok(initial.status === 'ready');
  assert.equal(initial.items[0].status, 'missing');
  const misplaced = readDispatchRemainder({ ...seed, placements: [...seed.placements, extra] }, batchId, () => plan, route);
  assert.ok(misplaced.status === 'ready');
  assert.equal(misplaced.items[0].status, 'route_mismatch');
  assert.notEqual(misplaced.snapshotKey, initial.snapshotKey);

  const revision = { ...plan, revision: 2, positions: [
    ...plan.positions.map((item) => item.id === 'south-forward' ? { ...item, cancelled: true } : item),
    { ...plan.positions[2], id: 'new-south-return', shipmentId: 'new-return', barcode: 'N910000000003' },
  ] };
  const updated = readDispatchRemainder(seed, batchId, () => revision, route);
  assert.ok(updated.status === 'ready');
  assert.equal(updated.items.length, initial.items.length);
  assert.equal(updated.items[0].barcode, 'N910000000003');
  assert.notEqual(updated.snapshotKey, initial.snapshotKey);
});

test('отсутствующий, недоступный и неполный план не подтверждают нулевой остаток', () => {
  const seed = createDemoAssemblyState();
  assert.deepEqual(readDispatchRemainder(seed, batchId, () => undefined, route), { status: 'unavailable' });
  assert.deepEqual(readDispatchRemainder(seed, batchId, () => { throw Error('offline'); }, route), { status: 'unavailable' });
  assert.deepEqual(readDispatchRemainder(seed, batchId, () => ({ status: 'partial' }), route), { status: 'partial' });
  assert.deepEqual(readDispatchRemainder(seed, batchId, () => ({ status: 'stale' }), route), { status: 'stale' });
});
