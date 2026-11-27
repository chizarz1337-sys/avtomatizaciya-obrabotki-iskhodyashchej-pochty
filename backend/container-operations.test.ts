import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IDBFactory } from 'fake-indexeddb';
import type { AssemblyService, ContainerSummary } from '../common/assembly.ts';
import { demoAssembly } from '../common/assembly.fixtures.ts';
import { createBrowserDemoAssemblyService, createDemoAssemblyService } from './demo-assembly.ts';

const batch = { batchId: demoAssembly.batchId };
const north = demoAssembly.containers[0];
const south = demoAssembly.containers[1];
const shipmentId = 'demo-north-preloaded';
const reference = ({ id, revision }: ContainerSummary) => ({ containerId: id, containerRevision: revision });

async function openNorth(service: AssemblyService) {
  const result = await service.openContainer({ ...batch, directionId: north.directionId, group: 'ПО', modelId: 'demo-box' });
  assert.ok(result.ok);
  return result.value.containers[0];
}

async function placeOverflow(service: AssemblyService) {
  const found = await service.lookupShipment({ barcode: 'I000000000003' });
  assert.ok(found.ok);
  const command = {
    ...batch, shipmentId: found.value.shipment.id, shipmentRevision: found.value.shipment.revision,
    verified: { kind: 'Посылка', destinationPostalCode: '000101', weightGrams: 650 },
  };
  const prepared = await service.preparePlacement(command);
  if (!prepared.ok) return prepared;
  return service.confirmPlacement({ ...command, ...reference(prepared.value.container) });
}

test('открывает тару после переполнения и сохраняет закрытие в IndexedDB', async () => {
  const options = { factory: new IDBFactory() };
  const service = createBrowserDemoAssemblyService(options);
  const overflow = await placeOverflow(service);
  assert.ok(!overflow.ok);
  assert.equal(overflow.error.code, 'CAPACITY_EXCEEDED');
  const opened = await openNorth(service);
  assert.equal(opened.id, '2611270000010003');
  assert.equal(opened.grossWeightGrams, 50);
  const empty = await service.closeContainer({ ...batch, ...reference(opened) });
  assert.ok(!empty.ok);
  assert.equal(empty.error.code, 'EMPTY_CONTAINER');

  const placed = await placeOverflow(service);
  assert.ok(placed.ok);
  assert.equal(placed.value.container.id, opened.id);
  const closed = await service.closeContainer({ ...batch, ...reference(placed.value.container), sealNumber: ' 42 ' });
  assert.ok(closed.ok);

  const reopened = createBrowserDemoAssemblyService(options);
  const read = await reopened.getBatch(batch);
  assert.ok(read.ok);
  const saved = read.value.containers.find(({ id }) => id === opened.id);
  assert.ok(saved);
  assert.equal(saved.status, 'closed');
  assert.equal(saved.grossWeightGrams, 700);
  assert.equal(saved.sealNumber, '42');
  const removed = await reopened.removePlacement({ ...batch, source: reference(saved), shipmentId: placed.value.placement.shipmentId });
  assert.ok(!removed.ok);
  assert.equal(removed.error.code, 'CONTAINER_NOT_OPEN');
});

test('переносит старое вложение туда и обратно, затем позволяет повторить вложение после удаления', async () => {
  const service = createDemoAssemblyService();
  const target = await openNorth(service);
  const moved = await service.movePlacement({ ...batch, source: reference(north), target: reference(target), shipmentId });
  assert.ok(moved.ok);
  assert.deepEqual(moved.value.containers.map(({ grossWeightGrams }) => grossWeightGrams), [50, 9600]);
  const [sourceAfter, targetAfter] = moved.value.containers;
  const returned = await service.movePlacement({
    ...batch, source: reference(targetAfter), target: reference(sourceAfter), shipmentId,
  });
  assert.ok(returned.ok);
  assert.deepEqual(returned.value.containers.map(({ grossWeightGrams }) => grossWeightGrams), [50, 9600]);
  const removed = await service.removePlacement({ ...batch, source: reference(returned.value.containers[1]), shipmentId });
  assert.ok(removed.ok);
  assert.equal(removed.value.containers[0].grossWeightGrams, 50);
  const proposal = await service.preparePlacement({
    ...batch, shipmentId, shipmentRevision: 1,
    verified: { kind: 'Посылка', destinationPostalCode: '000101', weightGrams: 9550 },
  });
  assert.ok(proposal.ok);
  assert.equal(proposal.value.projectedGrossWeightGrams, 9600);
});

test('не меняет состояние при несовместимости, переполнении и устаревшей версии', async () => {
  const service = createDemoAssemblyService();
  await openNorth(service);
  const placed = await placeOverflow(service);
  assert.ok(placed.ok);
  const before = await service.getBatch(batch);
  const base = { ...batch, source: reference(north), shipmentId };
  for (const [target, code] of [
    [reference(south), 'INCOMPATIBLE_CONTAINER'],
    [reference(placed.value.container), 'CAPACITY_EXCEEDED'],
    [{ ...reference(placed.value.container), containerRevision: 1 }, 'STATE_CHANGED'],
  ] as const) {
    const result = await service.movePlacement({ ...base, target });
    assert.ok(!result.ok);
    assert.equal(result.error.code, code);
    assert.deepEqual(await service.getBatch(batch), before);
  }
});

test('конкурирующие операции получают разные номера и могут перенести вложение только один раз', async () => {
  const options = { factory: new IDBFactory() };
  const first = createBrowserDemoAssemblyService(options);
  const second = createBrowserDemoAssemblyService(options);
  const [left, right] = await Promise.all([openNorth(first), openNorth(second)]);
  assert.notEqual(left.id, right.id);
  const move = { ...batch, source: reference(north), shipmentId };
  const results = await Promise.all([
    first.movePlacement({ ...move, target: reference(left) }),
    second.movePlacement({ ...move, target: reference(right) }),
  ]);
  assert.equal(results.filter((result) => result.ok).length, 1);
  assert.deepEqual(results.find((result) => !result.ok), {
    ok: false, error: { code: 'STATE_CHANGED', containerId: north.id },
  });
  const read = await second.getBatch(batch);
  assert.ok(read.ok);
  assert.equal(read.value.containers.flatMap(({ placements }) => placements)
    .filter((placement) => placement.shipmentId === shipmentId).length, 1);
});
