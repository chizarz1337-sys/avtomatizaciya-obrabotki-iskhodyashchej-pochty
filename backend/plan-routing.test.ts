import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demoAssembly } from '../common/assembly.fixtures.ts';
import { createDemoAssemblyService, createDemoAssemblyState } from './demo-assembly.ts';
import { createMemoryAssemblyStore } from './assembly-store.ts';

const { batchId } = demoAssembly;
const details = { exchangeBoxes: 0, exchangeBags: 0, departedAt: '2026-11-27T13:00+03:00', escort: 'Учебное сопровождение', credential: 'TEST-1', dispatchSeal: 'TEST-SEAL' };

function unwrap<T>(result: { ok: true; value: T } | { ok: false; error: unknown }): T {
  if (!result.ok) assert.fail(JSON.stringify(result.error));
  return result.value;
}

test('индекс из интервала плана ведёт отправление в новое направление и отдельную накладную', async () => {
  const service = createDemoAssemblyService(createMemoryAssemblyStore(createDemoAssemblyState()), true);

  const east = unwrap(await service.lookupShipment({ barcode: 'I000000000014' }));
  const eastCommand = { batchId, shipmentId: east.shipment.id, shipmentRevision: east.shipment.revision,
    verified: { kind: 'Посылка', destinationPostalCode: '301000', weightGrams: 640 } };
  const beforeOpen = await service.preparePlacement(eastCommand);
  assert.deepEqual(beforeOpen.ok ? null : beforeOpen.error, { code: 'NO_COMPATIBLE_CONTAINER', directionId: 'demo-east' });

  const eastBox = unwrap(await service.openContainer({ batchId, directionId: 'demo-east', group: 'ПО', modelId: 'demo-box' })).containers[0];
  const preparedEast = unwrap(await service.preparePlacement(eastCommand));
  assert.equal(preparedEast.container.id, eastBox.id);
  for (const destinationPostalCode of ['214000', '301001', '416550']) {
    const boundary = await service.preparePlacement({ ...eastCommand, verified: { ...eastCommand.verified, destinationPostalCode } });
    assert.equal(unwrap(boundary).container.id, eastBox.id);
  }
  const outside = await service.preparePlacement({ ...eastCommand,
    verified: { ...eastCommand.verified, destinationPostalCode: '416551' } });
  assert.equal(!outside.ok && outside.error.code, 'ROUTE_NOT_FOUND');
  const placedEast = unwrap(await service.confirmPlacement({ ...eastCommand,
    containerId: eastBox.id, containerRevision: eastBox.revision }));
  assert.equal(placedEast.container.grossWeightGrams, 690);

  const west = unwrap(await service.lookupShipment({ barcode: 'I000000000015' }));
  const westBox = unwrap(await service.openContainer({ batchId, directionId: 'demo-west', group: 'ПК', modelId: 'demo-firstclass-box' })).containers[0];
  const westCommand = { batchId, shipmentId: west.shipment.id, shipmentRevision: west.shipment.revision,
    verified: { kind: 'Письмо 1 класса', destinationPostalCode: '190150', weightGrams: 90 } };
  const preparedWest = unwrap(await service.preparePlacement(westCommand));
  assert.equal(preparedWest.container.id, westBox.id);
  for (const destinationPostalCode of ['187000', '200996']) {
    const boundary = await service.preparePlacement({ ...westCommand, verified: { ...westCommand.verified, destinationPostalCode } });
    assert.equal(unwrap(boundary).container.id, westBox.id);
  }
  const withoutRule = await service.preparePlacement({ ...westCommand,
    verified: { ...westCommand.verified, destinationPostalCode: '301001', kind: 'Мелкий пакет' } });
  assert.equal(!withoutRule.ok && withoutRule.error.code, 'ROUTE_NOT_FOUND');
  unwrap(await service.confirmPlacement({ ...westCommand, containerId: westBox.id, containerRevision: westBox.revision }));

  const batch = unwrap(await service.getBatch({ batchId }));
  for (const container of batch.containers) {
    assert.ok((await service.closeContainer({ batchId, containerId: container.id, containerRevision: container.revision })).ok,
      `не удалось закрыть ${container.id}`);
  }
  const drafts = unwrap(await service.generateDocuments(batchId)).routeDrafts ?? [];
  assert.deepEqual(drafts.map(({ routeId }) => routeId).sort(), ['east-route', 'north-route', 'south-route', 'west-route']);

  const columns = new Map<string, number>();
  for (const draft of drafts) {
    const saved = unwrap(await service.saveRouteManifest({ batchId, routeId: draft.routeId, expectedVersion: 0, places: draft.places, details }));
    for (const record of saved.records) {
      if (record.current && record.snapshot.kind === 'manifest' && record.snapshot.route) {
        for (const assignment of record.snapshot.route.assignments) columns.set(assignment.containerId, assignment.column);
      }
    }
  }
  assert.equal(columns.get(eastBox.id), 13);
  assert.equal(columns.get(westBox.id), 9);
});
