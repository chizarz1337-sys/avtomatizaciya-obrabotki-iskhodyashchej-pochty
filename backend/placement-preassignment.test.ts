import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoAssembly } from '../common/assembly.fixtures.ts';
import { createDemoAssemblyService, createDemoAssemblyState } from './demo-assembly.ts';
import { createMemoryAssemblyStore } from './assembly-store.ts';
import { assignPlannedPlacements } from './placement-preassignment.ts';

test('forecast accounts for other planned shipments without changing actual capacity', () => {
  const [north] = demoAssembly.containers;
  const planned = { directionId: north.directionId, group: north.allowedGroups[0], weightGrams: 250 };
  const expected = [{ ...planned, barcode: 'first' }, { ...planned, barcode: 'second' }];
  assert.deepEqual(assignPlannedPlacements([north], expected), [
    { barcode: 'first', containerId: north.id },
    { barcode: 'second' },
  ]);
  assert.equal(north.grossWeightGrams, 9600);
});

test('plan before scanning and fallback after closing the suggested container', async () => {
  const store = createMemoryAssemblyStore(createDemoAssemblyState());
  const service = createDemoAssemblyService(store, true, true);
  const batchId = demoAssembly.batchId;
  const before = structuredClone(await store.read());
  const [planned] = await service.getPreassignments({ batchId });
  assert.equal(planned.barcode, 'I000000000004');
  const container = before.containers.find(({ id }) => id === planned.containerId);
  assert.ok(container);
  assert.deepEqual(await store.read(), before);
  const lookup = await service.lookupShipment({ barcode: planned.barcode });
  assert.ok(lookup.ok);
  const { shipment } = lookup.value;
  const command = {
    batchId, shipmentId: shipment.id, shipmentRevision: shipment.revision,
    incomingOperation: shipment.incomingOperation ?? undefined,
    verified: { kind: 'Посылка', destinationPostalCode: '000201', weightGrams: 700 },
    preferredContainerId: container.id,
  };
  const prepared = await service.preparePlacement(command);
  assert.ok(prepared.ok);
  assert.equal(prepared.value.container.id, container.id);
  assert.equal(prepared.value.projectedGrossWeightGrams, 1950);
  assert.ok((await service.closeContainer({ batchId, containerId: container.id, containerRevision: container.revision })).ok);
  assert.deepEqual(await service.getPreassignments({ batchId }), [{ barcode: planned.barcode }]);
  assert.deepEqual(await service.preparePlacement(command), {
    ok: false, error: { code: 'NO_COMPATIBLE_CONTAINER', directionId: container.directionId },
  });
});
