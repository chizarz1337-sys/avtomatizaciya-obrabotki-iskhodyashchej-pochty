import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demoAssembly } from '../common/assembly.fixtures.ts';
import { createDemoAssemblyService, createDemoAssemblyState } from './demo-assembly.ts';
import { createMemoryAssemblyStore } from './assembly-store.ts';

const { batchId } = demoAssembly;
const northId = '2611270000010001';
const southId = '2611270000010002';
const details = { exchangeBoxes: 0, exchangeBags: 0, departedAt: '2026-11-27T13:00+03:00', escort: 'Учебное сопровождение', credential: 'TEST-1', dispatchSeal: 'TEST-SEAL' };

function unwrap<T>(result: { ok: true; value: T } | { ok: false; error: unknown }): T {
  if (!result.ok) assert.fail(JSON.stringify(result.error));
  return result.value;
}

test('стык D-18 × вложение × плановый маршрут: сохранение после вложения безопасно, вывоз с остатком проходит', async () => {
  const service = createDemoAssemblyService(createMemoryAssemblyStore(createDemoAssemblyState()), true, true);

  const found = unwrap(await service.lookupShipment({ barcode: 'I000000000014' }));
  const verified = { kind: 'Посылка', destinationPostalCode: '301000', weightGrams: 640 };
  const eastBox = unwrap(await service.openContainer({ batchId, directionId: 'demo-east', group: 'ПО', modelId: 'demo-box' })).containers[0];
  const command = { batchId, shipmentId: found.shipment.id, shipmentRevision: found.shipment.revision, verified };
  const proposal = unwrap(await service.preparePlacement(command));
  assert.equal(proposal.container.id, eastBox.id);
  unwrap(await service.confirmPlacement({ ...command, containerId: eastBox.id, containerRevision: eastBox.revision }));

  const reread = unwrap(await service.lookupShipment({ barcode: 'I000000000014' }));
  const rejectedEdit = await service.saveShipmentData({
    shipmentId: reread.shipment.id, shipmentRevision: reread.shipment.revision,
    verified: { ...verified, weightGrams: 740 },
  });
  assert.equal(!rejectedEdit.ok && rejectedEdit.error.code, 'ALREADY_PLACED');
  const saved = unwrap(await service.saveShipmentData({
    shipmentId: reread.shipment.id, shipmentRevision: reread.shipment.revision, verified,
  }));
  const afterSave = unwrap(await service.lookupShipment({ barcode: 'I000000000014' }));
  assert.equal(saved.shipment.revision, afterSave.shipment.revision);
  const again = await service.preparePlacement({ batchId, shipmentId: afterSave.shipment.id,
    shipmentRevision: afterSave.shipment.revision, verified });
  assert.equal(!again.ok && again.error.code, 'ALREADY_PLACED');
  const batch = unwrap(await service.getBatch({ batchId }));
  assert.equal(batch.containers.find(({ id }) => id === eastBox.id)?.grossWeightGrams, 690);

  for (const [containerId, revision] of [[northId, 1], [southId, 1], [eastBox.id, 2]] as const) {
    assert.ok((await service.closeContainer({ batchId, containerId, containerRevision: revision })).ok, `закрытие ${containerId}`);
  }
  const view = unwrap(await service.generateDocuments(batchId));
  const drafts = view.routeDrafts ?? [];
  assert.deepEqual(drafts.map(({ routeId }) => routeId).sort(), ['east-route', 'north-route', 'south-route']);
  for (const draft of drafts) {
    unwrap(await service.saveRouteManifest({ batchId, routeId: draft.routeId, expectedVersion: 0, places: draft.places, details }));
  }

  const dispatch = unwrap(await service.getDispatch(batchId));
  assert.equal(dispatch.remainder?.status, 'ready');
  assert.equal(dispatch.remainder?.items.length, 1); // I000000000004 по плану на Юг не вложен
  const currentRefs = dispatch.records.filter(({ current }) => current).map(({ snapshot }) => ({ documentId: snapshot.id, version: snapshot.version }));
  for (const reference of currentRefs) {
    const attempt = unwrap(await service.startPrint(reference));
    unwrap(await service.finishPrint(attempt.id, 'printed'));
  }
  const receipt = unwrap(await service.transferBatch(batchId, currentRefs,
    { snapshotKey: dispatch.remainder?.snapshotKey ?? '', reason: 'Учебный вывоз: досыл прибудет следующим рейсом' }));
  assert.equal(receipt.remainderOverride?.reason, 'Учебный вывоз: досыл прибудет следующим рейсом');

  const archive = unwrap(await service.searchArchive({ routeId: 'east-route', kind: 'manifest' }));
  assert.equal(archive.total, 1);
  assert.equal(archive.records[0].includedInTransfer, true);
  const { snapshot } = archive.records[0];
  assert.equal(snapshot.kind, 'manifest');
  assert.equal(snapshot.grossWeightGrams, 990);
  assert.equal(snapshot.shipmentCount, 3);
  assert.deepEqual(snapshot.places[0].shipmentBarcodes, ['I000000000014']);
  assert.deepEqual(snapshot.route?.relatedForms?.f16ByGroup[0].shipmentIds, ['I000000000901', 'I000000000902']);
  for (const manifestNumber of ['F23:demo-batch:east-ops', 'F16:demo-batch:east-ops:demo-open-east']) {
    const found = unwrap(await service.searchArchive({ manifestNumber }));
    assert.equal(found.total, 1);
    assert.equal(found.records[0].snapshot.id, snapshot.id);
  }
});
