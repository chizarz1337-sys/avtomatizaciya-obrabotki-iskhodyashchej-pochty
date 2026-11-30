import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demoAssembly } from '../common/assembly.fixtures.ts';
import { createDemoAssemblyService, createDemoAssemblyState } from './demo-assembly.ts';
import { createMemoryAssemblyStore } from './assembly-store.ts';
import type { AssemblyService } from '../common/assembly.ts';

const { batchId } = demoAssembly;
const details = { exchangeBoxes: 0, exchangeBags: 0, departedAt: '2026-11-27T13:00+03:00', escort: 'Учебное сопровождение', credential: 'TEST-1', dispatchSeal: 'TEST-SEAL' };

function unwrap<T>(result: { ok: true; value: T } | { ok: false; error: unknown }): T {
  if (!result.ok) assert.fail(JSON.stringify(result.error));
  return result.value;
}

async function placeInto(service: AssemblyService, barcode: string, verified: { kind: string; destinationPostalCode: string; weightGrams: number },
  opening: { directionId: string; group: 'ПК' | 'ПО' | 'EMS'; modelId: string }) {
  const found = unwrap(await service.lookupShipment({ barcode }));
  const container = unwrap(await service.openContainer({ batchId, ...opening })).containers[0];
  const command = { batchId, shipmentId: found.shipment.id, shipmentRevision: found.shipment.revision,
    incomingOperation: found.shipment.incomingOperation ?? undefined, verified };
  const prepared = unwrap(await service.preparePlacement(command));
  assert.ok(prepared.container.id);
  return unwrap(await service.confirmPlacement({ ...command, containerId: container.id, containerRevision: container.revision }));
}

test('EMS и варианты названий проходят путь до граф 9, 10 и 14 в маршрутных накладных', async () => {
  const service = createDemoAssemblyService(createMemoryAssemblyStore(createDemoAssemblyState()), true);

  const ems = unwrap(await service.lookupShipment({ barcode: 'ЕA0123456789RU' }));
  assert.equal(ems.shipment.fields.kind, 'Отправление EMS');
  const noEmsYet = await service.preparePlacement({
    batchId, shipmentId: ems.shipment.id, shipmentRevision: ems.shipment.revision,
    verified: { kind: 'EMS', destinationPostalCode: '000201', weightGrams: 500 },
  });
  assert.equal(!noEmsYet.ok && noEmsYet.error.code, 'NO_COMPATIBLE_CONTAINER');

  await placeInto(service, 'ЕA0123456789RU', { kind: 'ems', destinationPostalCode: '000201', weightGrams: 500 },
    { directionId: 'demo-south', group: 'EMS', modelId: 'demo-ems-box' });
  // Вариант названия вида «Письмо 1 класса» нормализуется сервисом в канонический вид.
  const firstclass = await placeInto(service, 'I000000000012', { kind: 'Письмо 1 класса', destinationPostalCode: '000101', weightGrams: 80 },
    { directionId: 'demo-north', group: 'ПК', modelId: 'demo-firstclass-box' });
  assert.equal(firstclass.placement.shipmentId, 'demo-firstclass');
  await placeInto(service, 'I000000000013', { kind: 'Бандероль', destinationPostalCode: '000101', weightGrams: 120 },
    { directionId: 'demo-north', group: 'ПК', modelId: 'demo-registered-box' });

  const batch = unwrap(await service.getBatch({ batchId }));
  for (const container of batch.containers) {
    assert.ok((await service.closeContainer({ batchId, containerId: container.id, containerRevision: container.revision })).ok);
  }
  const view = unwrap(await service.generateDocuments(batchId));
  const drafts = view.routeDrafts ?? [];
  assert.equal(drafts.length, 2);

  const savedColumns = new Map<string, number>();
  for (const draft of drafts) {
    const saved = unwrap(await service.saveRouteManifest({ batchId, routeId: draft.routeId, expectedVersion: 0, places: draft.places, details }));
    for (const record of saved.records) {
      if (record.current && record.snapshot.kind === 'manifest') {
        for (const assignment of record.snapshot.route?.assignments ?? []) savedColumns.set(assignment.containerId, assignment.column);
      }
    }
  }

  const emsBox = batch.containers.find(({ modelId }) => modelId === 'demo-ems-box');
  const firstclassBox = batch.containers.find(({ modelId }) => modelId === 'demo-firstclass-box');
  const registeredBox = batch.containers.find(({ modelId }) => modelId === 'demo-registered-box');
  assert.ok(emsBox && firstclassBox && registeredBox);
  const emsLabel = view.records.map(({ snapshot }) => snapshot).find(
    (document) => document.kind === 'label' && document.place.containerId === emsBox.id,
  );
  assert.ok(emsLabel?.kind === 'label');
  assert.equal(emsLabel.place.category, 'EMS');
  assert.deepEqual(emsLabel.place.contentGroups, ['EMS']);
  assert.equal(savedColumns.get(emsBox.id), 10);
  assert.equal(savedColumns.get(firstclassBox.id), 9);
  assert.equal(savedColumns.get(registeredBox.id), 14);
  assert.equal(savedColumns.get('2611270000010001'), 13);
  assert.equal(savedColumns.get('2611270000010002'), 13);
});
