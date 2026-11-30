import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demoAssembly } from '../common/assembly.fixtures.ts';
import { createDemoAssemblyService, createDemoAssemblyState } from './demo-assembly.ts';
import { createMemoryAssemblyStore } from './assembly-store.ts';

const { batchId } = demoAssembly;
const southId = '2611270000010002';
const northId = '2611270000010001';
const details = { exchangeBoxes: 0, exchangeBags: 0, departedAt: '2026-11-27T13:00+03:00', escort: 'Учебное сопровождение', credential: 'TEST-1', dispatchSeal: 'TEST-SEAL' };

function unwrap<T>(result: { ok: true; value: T } | { ok: false; error: unknown }): T {
  if (!result.ok) assert.fail(JSON.stringify(result.error));
  return result.value;
}

test('категория по содержимому попадает в снимки ярлыка и накладной', async () => {
  const service = createDemoAssemblyService(createMemoryAssemblyStore(createDemoAssemblyState()), true);
  const packet = unwrap(await service.lookupShipment({ barcode: 'I000000000016' }));
  const command = { batchId, shipmentId: packet.shipment.id, shipmentRevision: packet.shipment.revision,
    verified: { kind: 'Мелкий пакет', destinationPostalCode: '000201', weightGrams: 240 } };
  const proposal = unwrap(await service.preparePlacement(command));
  assert.equal(proposal.container.id, southId);
  unwrap(await service.confirmPlacement({ ...command, containerId: proposal.container.id, containerRevision: proposal.container.revision }));

  assert.ok((await service.closeContainer({ batchId, containerId: southId, containerRevision: 2 })).ok);
  assert.ok((await service.closeContainer({ batchId, containerId: northId, containerRevision: 1 })).ok);
  const view = unwrap(await service.generateDocuments(batchId));

  const southLabel = view.records.find(({ snapshot, current }) => current && snapshot.kind === 'label'
    && snapshot.place.containerId === southId);
  assert.ok(southLabel?.snapshot.kind === 'label');
  assert.equal(southLabel.snapshot.place.category, 'insured');
  assert.deepEqual(southLabel.snapshot.place.kinds, ['Мелкий пакет', 'Посылка']);

  const draft = (view.routeDrafts ?? []).find(({ routeId }) => routeId === 'south-route');
  assert.ok(draft);
  const saved = unwrap(await service.saveRouteManifest({ batchId, routeId: 'south-route', expectedVersion: 0, places: draft.places, details }));
  const manifest = saved.records.find(({ snapshot, current }) => current && snapshot.kind === 'manifest');
  assert.ok(manifest?.snapshot.kind === 'manifest');
  const southAssignment = manifest.snapshot.route?.assignments.find(({ containerId }) => containerId === southId);
  assert.equal(southAssignment?.column, 13);
});