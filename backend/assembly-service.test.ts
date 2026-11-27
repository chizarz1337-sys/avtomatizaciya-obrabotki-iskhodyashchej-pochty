import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assemblyExamples, demoAssembly } from '../common/assembly.fixtures.ts';
import type { AssemblyService, PreparePlacementCommand, ShipmentCard } from '../common/assembly.ts';
import { createAssemblyService } from './assembly-service.ts';
import { createMemoryAssemblyStore } from './assembly-store.ts';
import { createDemoAssemblyService, createDemoAssemblyState } from './demo-assembly.ts';
import { createMockShipmentProvider, normalizeBarcode } from './shipment-sources.ts';

function placementCommand(shipment: ShipmentCard): PreparePlacementCommand {
  const { kind, destinationPostalCode, weightGrams } = shipment.fields;
  assert.ok(kind !== null && destinationPostalCode !== null && weightGrams !== null);
  return {
    batchId: demoAssembly.batchId,
    shipmentId: shipment.id,
    shipmentRevision: shipment.revision,
    verified: { kind, destinationPostalCode, weightGrams },
  };
}

async function findShipment(service: AssemblyService, barcode: string) {
  const found = await service.lookupShipment({ barcode });
  assert.ok(found.ok);
  return found.value.shipment;
}

for (const example of assemblyExamples) {
  test(`сценарий сборки для ШИ ${example.barcode}`, async () => {
    const store = createMemoryAssemblyStore(createDemoAssemblyState());
    const service = createDemoAssemblyService(store);
    const lookup = await service.lookupShipment({ barcode: example.barcode });

    if (example.stage === 'lookup') {
      assert.deepEqual(lookup, { ok: false, error: example.expected });
      return;
    }

    assert.ok(lookup.ok);
    const command = placementCommand(lookup.value.shipment);
    const before = await store.read();
    const proposal = await service.preparePlacement(command);
    assert.deepEqual(await store.read(), before);

    if (example.stage === 'prepare') {
      assert.deepEqual(proposal, { ok: false, error: example.expected });
      return;
    }

    assert.ok(proposal.ok);
    const { container } = proposal.value;
    assert.equal(container.id, example.expected.containerId);
    assert.equal(proposal.value.projectedGrossWeightGrams, example.expected.grossWeightGrams);

    const confirmed = await service.confirmPlacement({
      ...command,
      containerId: container.id,
      containerRevision: container.revision,
    });
    assert.ok(confirmed.ok);
    assert.equal(confirmed.value.container.grossWeightGrams, example.expected.grossWeightGrams);
    const after = await store.read();
    assert.equal(after.placements.length, before.placements.length + 1);
    assert.deepEqual(after.placements.at(-1), confirmed.value.placement);
  });
}

test('нормализует маски внутренних, международных и EMS-отправлений', () => {
  assert.equal(normalizeBarcode(' i000000000001\r\n'), 'I000000000001');
  assert.equal(normalizeBarcode('ra000000001xru'), 'RA000000001XRU');
  assert.equal(normalizeBarcode('еa000000001хru'), 'ЕA000000001ХRU');
  assert.equal(normalizeBarcode('I0000 00000001'), null);
});

test('при переполнении предлагает следующую совместимую ёмкость', async () => {
  const initial = createDemoAssemblyState();
  const north = initial.containers[0];
  const fallback = { ...north, id: '2611270000010003', grossWeightGrams: 50 };
  const store = createMemoryAssemblyStore({ ...initial, containers: [fallback, ...initial.containers] });
  const service = createDemoAssemblyService(store);
  const shipment = await findShipment(service, 'I000000000003');
  const proposal = await service.preparePlacement(placementCommand(shipment));

  assert.ok(proposal.ok);
  assert.equal(proposal.value.container.id, fallback.id);
  assert.equal(proposal.value.projectedGrossWeightGrams, 700);
});

test('повторное подтверждение возвращает существующее вложение и не увеличивает массу', async () => {
  const store = createMemoryAssemblyStore(createDemoAssemblyState());
  const service = createDemoAssemblyService(store);
  const shipment = await findShipment(service, 'I000000000001');
  const command = placementCommand(shipment);
  const prepared = await service.preparePlacement(command);
  assert.ok(prepared.ok);
  const { id, revision } = prepared.value.container;
  const confirmation = { ...command, containerId: id, containerRevision: revision };
  const [first, second] = await Promise.all([
    service.confirmPlacement(confirmation),
    service.confirmPlacement(confirmation),
  ]);

  const successes = [first, second].filter((result) => result.ok);
  assert.equal(successes.length, 1);
  const [success] = successes;
  assert.deepEqual([first, second].find((result) => !result.ok), {
    ok: false,
    error: { code: 'ALREADY_PLACED', placement: success.value.placement },
  });
  const state = await store.read();
  assert.equal(state.containers.find((container) => container.id === id)?.grossWeightGrams, 9900);
  assert.equal(state.placements.filter(({ shipmentId }) => shipmentId === shipment.id).length, 1);
});

test('отклоняет устаревшее предложение для другого отправления', async () => {
  const service = createDemoAssemblyService();
  const letter = placementCommand(await findShipment(service, 'I000000000001'));
  const parcel = placementCommand(await findShipment(service, 'I000000000003'));
  parcel.verified.weightGrams = 100;

  const [letterProposal, parcelProposal] = await Promise.all([
    service.preparePlacement(letter),
    service.preparePlacement(parcel),
  ]);
  assert.ok(letterProposal.ok && parcelProposal.ok);
  const { id, revision } = letterProposal.value.container;
  assert.equal(parcelProposal.value.container.id, id);
  assert.ok((await service.confirmPlacement({ ...letter, containerId: id, containerRevision: revision })).ok);
  assert.deepEqual(await service.confirmPlacement({ ...parcel, containerId: id, containerRevision: revision }), {
    ok: false,
    error: { code: 'STATE_CHANGED', entity: 'container' },
  });
});

test('показывает расхождение источников и сохраняет подтверждённый вес', async () => {
  const { sources: _sources, ...shipment } = demoAssembly.shipments[0];
  const service = createAssemblyService({
    store: createMemoryAssemblyStore(createDemoAssemblyState()),
    providers: [
      createMockShipmentProvider([{ ...shipment, source: 'registration' }]),
      createMockShipmentProvider([{
        ...shipment,
        source: 'incoming',
        fields: { ...shipment.fields, weightGrams: 350 },
      }]),
    ],
    directionsByPostalCode: new Map(demoAssembly.directions.map(({ postalCode, id }) => [postalCode, id])),
    groupsByKind: new Map(Object.entries(demoAssembly.groupsByKind)),
    now: () => Date.parse(demoAssembly.now),
  });

  const found = await service.lookupShipment({ barcode: shipment.barcode });
  assert.ok(found.ok);
  assert.deepEqual(found.value.shipment.sources, ['registration', 'incoming']);
  assert.equal(found.value.shipment.fields.weightGrams, null);
  assert.deepEqual(found.value.conflicts, [{
    field: 'weightGrams',
    values: [{ source: 'registration', value: 300 }, { source: 'incoming', value: 350 }],
  }]);

  const command = {
    ...placementCommand({ ...shipment, sources: [] }),
    verified: { ...shipment.fields, weightGrams: 330 },
  };
  const proposal = await service.preparePlacement(command);
  assert.ok(proposal.ok);
  const { id, revision } = proposal.value.container;
  assert.ok((await service.confirmPlacement({ ...command, containerId: id, containerRevision: revision })).ok);
  const confirmed = await findShipment(service, shipment.barcode);
  assert.equal(confirmed.fields.weightGrams, 330);
  assert.equal(confirmed.revision, shipment.revision + 1);
});
