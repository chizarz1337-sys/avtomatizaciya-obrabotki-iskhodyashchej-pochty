import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assemblyExamples, demoAssembly } from '../common/assembly.fixtures.ts';
import type { AssemblyService, IncomingOperation, PreparePlacementCommand, ShipmentCard } from '../common/assembly.ts';
import { createAssemblyService } from './assembly-service.ts';
import { createMemoryAssemblyStore } from './assembly-store.ts';
import { createDemoAssemblyService, createDemoAssemblyState } from './demo-assembly.ts';
import { createMockShipmentProvider, normalizeBarcode } from './shipment-sources.ts';
import type { SourceShipment } from './shipment-sources.ts';

function placementCommand(shipment: ShipmentCard): PreparePlacementCommand {
  const { kind, destinationPostalCode, weightGrams } = shipment.fields;
  assert.ok(kind !== null && destinationPostalCode !== null && weightGrams !== null);
  return {
    batchId: demoAssembly.batchId,
    shipmentId: shipment.id,
    shipmentRevision: shipment.revision,
    incomingOperation: shipment.incomingOperation ?? undefined,
    verified: { kind, destinationPostalCode, weightGrams },
  };
}

test('неполный ответ источников показывает карточку и блокирует запись до восстановления', async () => {
  const base = demoAssembly.shipments[0];
  const provider = createMockShipmentProvider([{ ...base, source: 'registration' }]);
  let available = false;
  const checkIncoming = async () => {
    if (!available) throw new Error('Incoming offline');
    return null;
  };
  const service = createAssemblyService({
    providers: [provider, { findById: checkIncoming, findByBarcode: checkIncoming }],
    store: createMemoryAssemblyStore(createDemoAssemblyState()),
    now: () => Date.parse(demoAssembly.now),
    directionsByPostalCode: new Map([['000101', 'demo-north']]),
    groupsByKind: new Map([['Письмо', 'ПК']]),
  });
  const found = await service.lookupShipment({ barcode: base.barcode });
  assert.ok(found.ok);
  assert.deepEqual(found.value.preparationIssue, { code: 'SOURCE_UNAVAILABLE' });
  const command = placementCommand(found.value.shipment);
  assert.deepEqual(await service.preparePlacement(command), { ok: false, error: { code: 'SOURCE_UNAVAILABLE' } });
  assert.deepEqual(await service.saveShipmentData(command), { ok: false, error: { code: 'SOURCE_UNAVAILABLE' } });
  available = true;
  const proposal = await service.preparePlacement(command);
  assert.ok(proposal.ok);
  const { container } = proposal.value;
  const confirmation = { ...command, containerId: container.id, containerRevision: container.revision };
  assert.ok((await service.confirmPlacement(confirmation)).ok);
  const repeated = await service.confirmPlacement(confirmation);
  assert.equal(!repeated.ok && repeated.error.code, 'ALREADY_PLACED');
});

test('исходный индекс досыла сохраняется отдельно от подтверждённого индекса', async () => {
  const store = createMemoryAssemblyStore(createDemoAssemblyState());
  const service = createDemoAssemblyService(store);
  const shipment = await findShipment(service, 'N900000000004');
  assert.equal(shipment.fields.destinationPostalCode, '000201');
  assert.equal(shipment.incomingOperation?.destinationPostalCode, '000201');
  const command = placementCommand(shipment);
  command.verified.destinationPostalCode = '000101';
  const prepared = await service.preparePlacement(command);
  assert.ok(prepared.ok);
  const { id, revision, directionId } = prepared.value.container;
  assert.equal(directionId, 'demo-north');
  const result = await service.confirmPlacement({ ...command, containerId: id, containerRevision: revision });
  assert.ok(result.ok);
  const saved = (await store.read()).confirmedShipments.at(-1);
  assert.deepEqual(saved?.incomingOperation, shipment.incomingOperation);
  assert.equal(saved?.fields.destinationPostalCode, '000101');
});

test('смена индекса операции после подбора требует нового подтверждения даже при ручной правке', async () => {
  const operation: IncomingOperation = {
    id: 'forward-test', type: 'forwarded', revision: 2, occurredAt: demoAssembly.now, destinationPostalCode: '000201',
  };
  let record: SourceShipment = {
    id: 'forward-test', barcode: 'N900000000004', revision: 1, source: 'incoming', type: 'forwarded',
    fields: { kind: 'Посылка', weightGrams: 200, destinationPostalCode: '000201' },
    storageEndsAt: null, incomingOperation: operation,
  };
  const store = createMemoryAssemblyStore(createDemoAssemblyState());
  const service = createAssemblyService({
    providers: [{ findByBarcode: async () => record, findById: async () => record }], store,
    directionsByPostalCode: new Map([['000101', 'demo-north'], ['000201', 'demo-south']]),
    groupsByKind: new Map([['Посылка', 'ПО']]), now: () => Date.parse(demoAssembly.now),
  });
  const before = await store.read();
  const command = placementCommand(await findShipment(service, record.barcode));
  command.verified.destinationPostalCode = '000101';
  const prepared = await service.preparePlacement(command);
  assert.ok(prepared.ok);
  const { id, revision } = prepared.value.container;
  const confirmation = { ...command, containerId: id, containerRevision: revision };

  record = { ...record, incomingOperation: { ...operation, destinationPostalCode: '000101' } };
  assert.deepEqual(await service.confirmPlacement(confirmation), { ok: false, error: { code: 'STATE_CHANGED', entity: 'shipment' } });
  const fresh = await findShipment(service, record.barcode);
  assert.equal(fresh.fields.destinationPostalCode, '000101');
  assert.ok((await service.preparePlacement(placementCommand(fresh))).ok);

  record = { ...record, readiness: 'cancelled' };
  assert.deepEqual(await service.confirmPlacement(confirmation), { ok: false, error: { code: 'NOT_READY', reason: 'OPERATION_CANCELLED' } });
  assert.deepEqual(await store.read(), before);
});

test('действующая операция допускает возврат, отсутствие операции блокирует досыл', async () => {
  const service = createDemoAssemblyService();
  const returned = await findShipment(service, 'N900000000003');
  assert.equal(returned.incomingOperation?.type, 'returned');
  const command = placementCommand({ ...returned, fields: { ...returned.fields, weightGrams: 400 } });
  assert.ok((await service.preparePlacement(command)).ok);
  assert.deepEqual(await service.preparePlacement({ ...command, incomingOperation: undefined }), {
    ok: false, error: { code: 'STATE_CHANGED', entity: 'shipment' },
  });

  const noOperation = await service.lookupShipment({ barcode: 'N900000000007' });
  assert.ok(noOperation.ok);
  const missing = { code: 'NOT_READY', reason: 'INCOMING_OPERATION_REQUIRED' };
  assert.deepEqual(noOperation.value.preparationIssue, missing);
  assert.deepEqual(await service.preparePlacement(placementCommand(noOperation.value.shipment)), { ok: false, error: missing });
});

test('готовность учитывает границу срока, полное время и независимое основание', async () => {
  const at = Date.parse(demoAssembly.now);
  const source = {
    id: 'readiness-test', barcode: 'I000000000008', revision: 1, type: 'accepted', source: 'registration',
    fields: { kind: 'Посылка', destinationPostalCode: '000201', weightGrams: 100 }, storageEndsAt: demoAssembly.now,
  } satisfies SourceShipment;
  const examples = [
    { time: at - 1, reason: 'STORAGE_ACTIVE' },
    { time: at },
    { time: at + 1 },
    { time: at, record: { storageEndsAt: '2026-11-27' }, reason: 'STORAGE_END_UNKNOWN' },
    { time: at, record: { storageEndsAt: '2026-02-30T12:00:00+03:00' }, reason: 'STORAGE_END_UNKNOWN' },
    { time: at, record: { readiness: 'cancelled' }, reason: 'OPERATION_CANCELLED' },
    { time: at, record: { readiness: 'cancelled' }, other: { readiness: 'ready', storageEndsAt: null } },
  ] satisfies readonly { time: number; record?: Partial<SourceShipment>; other?: Partial<SourceShipment>; reason?: string }[];

  for (const example of examples) {
    const registration = createMockShipmentProvider([{ ...source, ...example.record }]);
    const incoming = createMockShipmentProvider(example.other ? [{ ...source, source: 'incoming', ...example.other }] : []);
    const service = createAssemblyService({
      providers: [registration, incoming], store: createMemoryAssemblyStore(createDemoAssemblyState()),
      directionsByPostalCode: new Map([['000201', 'demo-south']]), groupsByKind: new Map([['Посылка', 'ПО']]),
      now: () => example.time,
    });
    const shipment = await findShipment(service, source.barcode);
    const prepared = await service.preparePlacement(placementCommand(shipment));
    if (example.reason) assert.deepEqual(prepared, { ok: false, error: { code: 'NOT_READY', reason: example.reason } });
    else assert.ok(prepared.ok, JSON.stringify(prepared));
  }
});

test('перечитывает оба источника перед подтверждением и не записывает отказ', async () => {
  let primary: SourceShipment = {
    id: 'readiness-test', barcode: 'I000000000009', revision: 1, type: 'accepted', source: 'registration',
    fields: { kind: 'Посылка', destinationPostalCode: '000201', weightGrams: 100 }, storageEndsAt: null, readiness: 'ready',
  };
  let secondary: SourceShipment | null = null;
  const store = createMemoryAssemblyStore(createDemoAssemblyState());
  const service = createAssemblyService({
    providers: [
      { findByBarcode: async () => primary, findById: async () => primary },
      { findByBarcode: async () => secondary, findById: async () => secondary },
    ], store, directionsByPostalCode: new Map([['000201', 'demo-south']]), groupsByKind: new Map([['Посылка', 'ПО']]),
    now: () => Date.parse(demoAssembly.now),
  });

  const before = await store.read();
  const command = placementCommand(await findShipment(service, primary.barcode));
  const prepared = await service.preparePlacement(command);
  assert.ok(prepared.ok, JSON.stringify(prepared));
  const { id, revision } = prepared.value.container;
  const confirmation = { ...command, containerId: id, containerRevision: revision };
  secondary = { ...primary, source: 'incoming', readiness: 'not-ready' };
  const disputed = await service.confirmPlacement(confirmation);
  const expectedConflict = { field: 'readiness', values: [
    { source: 'registration', value: 'ready' }, { source: 'incoming', value: 'not-ready' },
  ] };
  assert.deepEqual(disputed, { ok: false, error: { code: 'SOURCE_CONFLICT', conflicts: [expectedConflict] } });
  const lookup = await service.lookupShipment({ barcode: primary.barcode });
  assert.ok(lookup.ok);
  assert.deepEqual(lookup.value.conflicts, [expectedConflict]);
  secondary = null;
  primary = { ...primary, readiness: 'cancelled' };
  assert.deepEqual(await service.confirmPlacement(confirmation), {
    ok: false, error: { code: 'NOT_READY', reason: 'OPERATION_CANCELLED' },
  });
  assert.deepEqual(await store.read(), before);
});

async function findShipment(service: AssemblyService, barcode: string) {
  const found = await service.lookupShipment({ barcode });
  assert.ok(found.ok);
  return found.value.shipment;
}

test('ручная регистрация требует подтверждения и успешного поиска по источникам', async () => {
  let unavailable = true;
  let source: SourceShipment | null = null;
  const store = createMemoryAssemblyStore(createDemoAssemblyState());
  const service = createAssemblyService({
    providers: [{
      findByBarcode: async () => { if (unavailable) throw new Error('Offline'); return source; },
      findById: async () => source,
    }], store, directionsByPostalCode: new Map([['000201', 'demo-south']]),
    groupsByKind: new Map([['Посылка', 'ПО']]), now: () => Date.parse(demoAssembly.now),
  });
  const barcode = 'I000000000099';
  const fields = { kind: 'Посылка', destinationPostalCode: '000201', weightGrams: 210 };
  assert.deepEqual(await service.registerShipment({ barcode, fields, confirmed: false }),
    { ok: false, error: { code: 'CONFIRMATION_REQUIRED' } });
  assert.deepEqual(await service.lookupShipment({ barcode }), { ok: false, error: { code: 'SOURCE_UNAVAILABLE' } });
  assert.deepEqual(await service.registerShipment({ barcode, fields, confirmed: true }),
    { ok: false, error: { code: 'SOURCE_UNAVAILABLE' } });
  assert.equal((await store.read()).registeredShipments, undefined);

  unavailable = false;
  const created = await service.registerShipment({ barcode, fields, confirmed: true });
  assert.ok(created.ok && created.value.created);
  source = { id: 'source-id', barcode, revision: 1, source: 'registration', type: 'accepted', readiness: 'ready',
    storageEndsAt: null, fields: { ...fields, weightGrams: 220 } };
  const found = await findShipment(service, barcode);
  assert.equal(found.id, source.id);
  assert.ok((await service.preparePlacement(placementCommand(found))).ok);
  const duplicate = await service.registerShipment({ barcode, fields, confirmed: true });
  assert.ok(duplicate.ok && !duplicate.value.created);
  assert.equal(duplicate.value.shipment.id, source.id);
  assert.equal((await store.read()).registeredShipments?.[0].fields.weightGrams, 210);
});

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
  assert.equal(normalizeBarcode(' in000000000001 '), 'IN000000000001');
  assert.equal(normalizeBarcode('IN00000000001'), null);
  assert.equal(normalizeBarcode('IN0000000000001'), null);
  assert.equal(normalizeBarcode('ra000000001xru'), 'RA000000001XRU');
  assert.equal(normalizeBarcode('еa000000001хru'), 'ЕA000000001ХRU');
  assert.equal(normalizeBarcode('I0000 00000001'), null);
});

test('поиск и подбор сохраняют партию до явного подтверждения', async () => {
  const store = createMemoryAssemblyStore(createDemoAssemblyState());
  const service = createDemoAssemblyService(store);
  const before = await store.read();

  const shipment = await findShipment(service, 'I000000000001');
  const overflow = await findShipment(service, 'I000000000003');
  const command = placementCommand(shipment);
  const prepared = await service.preparePlacement(command);
  assert.ok(prepared.ok);
  assert.equal(prepared.value.projectedGrossWeightGrams, 9900);
  assert.deepEqual(await service.preparePlacement(command), prepared);
  const rejected = await service.preparePlacement(placementCommand(overflow));
  assert.ok(!rejected.ok && rejected.error.code === 'CAPACITY_EXCEEDED');
  assert.deepEqual(await store.read(), before);

  const { id, revision } = prepared.value.container;
  const confirmation = { ...command, containerId: id, containerRevision: revision };
  assert.ok((await service.confirmPlacement(confirmation)).ok);
  const after = await store.read();
  assert.equal(after.placements.length, before.placements.length + 1);
  assert.equal(after.containers.find((container) => container.id === id)?.grossWeightGrams, 9900);
  const duplicate = await service.confirmPlacement(confirmation);
  assert.ok(!duplicate.ok && duplicate.error.code === 'ALREADY_PLACED');
  assert.deepEqual(await store.read(), after);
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
  const service = createDemoAssemblyService();
  const found = await service.lookupShipment({ barcode: 'I000000000007' });
  assert.ok(found.ok);
  const { shipment } = found.value;
  assert.deepEqual(shipment.sources, ['registration', 'incoming']);
  assert.equal(shipment.fields.weightGrams, null);
  assert.deepEqual(found.value.conflicts, [{
    field: 'weightGrams',
    values: [{ source: 'registration', value: 500 }, { source: 'incoming', value: 600 }],
  }]);

  const batchQuery = { batchId: demoAssembly.batchId };
  const before = await service.getBatch(batchQuery);
  assert.ok(before.ok);
  assert.equal(before.value.id, demoAssembly.batchId);
  assert.equal(before.value.status, 'open');
  assert.equal(before.value.containers.length, 2);
  const initialSouth = before.value.containers.find(({ directionId }) => directionId === 'demo-south');
  assert.ok(initialSouth);
  assert.equal(initialSouth.grossWeightGrams, 1250);
  assert.equal(initialSouth.fillPercent, 12.5);
  assert.equal(initialSouth.placements[0].shipment?.barcode, 'I000000000002');

  const command = placementCommand({ ...shipment, fields: { ...shipment.fields, weightGrams: 550 } });
  const proposal = await service.preparePlacement(command);
  assert.ok(proposal.ok);
  const { id, revision } = proposal.value.container;
  assert.equal(id, initialSouth.id);
  assert.ok((await service.confirmPlacement({ ...command, containerId: id, containerRevision: revision })).ok);

  const confirmed = await findShipment(service, shipment.barcode);
  assert.equal(confirmed.fields.weightGrams, 550);
  assert.equal(confirmed.revision, shipment.revision + 1);

  const after = await service.getBatch(batchQuery);
  assert.ok(after.ok);
  const updatedSouth = after.value.containers.find((container) => container.id === id);
  assert.ok(updatedSouth);
  assert.equal(updatedSouth.grossWeightGrams, 1800);
  assert.equal(updatedSouth.fillPercent, 18);
  assert.equal(updatedSouth.placements.length, 2);
  assert.deepEqual(updatedSouth.placements.at(-1)?.shipment, confirmed);
});

test('показывает закрытую партию и сохраняет вложения без карточек в источнике', async () => {
  const initial = createDemoAssemblyState();
  const anotherBatch = { id: 'another-batch', status: 'open' } as const;
  const service = createAssemblyService({
    store: createMemoryAssemblyStore({
      ...initial,
      batches: [{ id: demoAssembly.batchId, status: 'closed' }, anotherBatch],
      containers: [...initial.containers, { ...initial.containers[0], id: 'another-container', batchId: anotherBatch.id }],
    }),
    providers: [],
    directionsByPostalCode: new Map(),
    groupsByKind: new Map(),
    now: () => Date.parse(demoAssembly.now),
  });

  const batch = await service.getBatch({ batchId: demoAssembly.batchId });
  assert.ok(batch.ok);
  assert.equal(batch.value.status, 'closed');
  assert.deepEqual(batch.value.containers.map(({ id }) => id), initial.containers.map(({ id }) => id));
  assert.equal(batch.value.containers[0].grossWeightGrams, 9600);
  assert.deepEqual(batch.value.containers[0].placements, [{ ...initial.placements[1], shipment: null }]);
  assert.deepEqual(await service.getBatch({ batchId: 'missing' }), {
    ok: false,
    error: { code: 'BATCH_NOT_FOUND', batchId: 'missing' },
  });
});

test('сохранение данных без вложения не меняет партию и разрешает спор готовности по D-18', async () => {
  const service = createDemoAssemblyService();
  const batchQuery = { batchId: demoAssembly.batchId };
  const before = await service.getBatch(batchQuery);
  assert.ok(before.ok);
  const found = await service.lookupShipment({ barcode: 'I000000000010' });
  assert.ok(found.ok);
  assert.equal(found.value.preparationIssue?.code, 'SOURCE_CONFLICT');

  const saved = await service.saveShipmentData({
    shipmentId: found.value.shipment.id,
    shipmentRevision: found.value.shipment.revision,
    verified: { kind: 'Посылка', destinationPostalCode: '000201', weightGrams: 100 },
    confirmation: { readiness: 'ready' },
  });
  assert.ok(saved.ok);
  assert.equal(saved.value.shipment.operatorConfirmation?.readiness, 'ready');
  assert.ok(saved.value.shipment.operatorConfirmation?.confirmedAt);
  assert.deepEqual(await service.getBatch(batchQuery), before);

  const reread = await service.lookupShipment({ barcode: 'I000000000010' });
  assert.ok(reread.ok);
  assert.equal(reread.value.preparationIssue, undefined);
  assert.equal(reread.value.shipment.fields.weightGrams, 100);
  const command = placementCommand(reread.value.shipment);
  const prepared = await service.preparePlacement(command);
  assert.ok(prepared.ok);
  const confirmed = await service.confirmPlacement({
    ...command, containerId: prepared.value.container.id, containerRevision: prepared.value.container.revision,
  });
  assert.ok(confirmed.ok);
});

test('подтверждение оператора проверяет ревизию, поля и формат срока хранения', async () => {
  const service = createDemoAssemblyService();
  const found = await service.lookupShipment({ barcode: 'I000000000005' });
  assert.ok(found.ok);
  const { shipment } = found.value;
  const verified = { kind: 'Письмо', destinationPostalCode: '000101', weightGrams: 130 };
  assert.deepEqual(await service.saveShipmentData({
    shipmentId: shipment.id, shipmentRevision: shipment.revision + 5, verified,
  }), { ok: false, error: { code: 'STATE_CHANGED', entity: 'shipment' } });
  assert.deepEqual(await service.saveShipmentData({
    shipmentId: shipment.id, shipmentRevision: shipment.revision, verified: { ...verified, weightGrams: 0 },
  }), { ok: false, error: { code: 'INVALID_FIELDS', fields: ['weightGrams'] } });
  assert.deepEqual(await service.saveShipmentData({
    shipmentId: shipment.id, shipmentRevision: shipment.revision, verified,
    confirmation: { storageEndsAt: '2026-11-28' },
  }), { ok: false, error: { code: 'INVALID_FIELDS', fields: ['storageEndsAt'] } });

  const blocked = await service.saveShipmentData({
    shipmentId: shipment.id, shipmentRevision: shipment.revision, verified,
    confirmation: { readiness: 'not-ready' },
  });
  assert.ok(blocked.ok);
  const blockedRead = await service.lookupShipment({ barcode: 'I000000000005' });
  assert.ok(blockedRead.ok);
  assert.equal(blockedRead.value.preparationIssue?.code, 'NOT_READY');
  assert.equal(blockedRead.value.preparationIssue?.code === 'NOT_READY' && blockedRead.value.preparationIssue.reason, 'SOURCE_NOT_READY');

  const ready = await service.saveShipmentData({
    shipmentId: blocked.value.shipment.id, shipmentRevision: blocked.value.shipment.revision, verified,
    confirmation: { readiness: 'ready' },
  });
  assert.ok(ready.ok);
  const prepared = await service.preparePlacement(placementCommand(ready.value.shipment));
  assert.deepEqual(prepared, { ok: false, error: { code: 'NOT_READY', reason: 'STORAGE_ACTIVE' } });
  const forged = await service.saveShipmentData({
    shipmentId: shipment.id, shipmentRevision: ready.value.shipment.revision, verified,
    confirmation: { type: 'forwarded', readiness: 'ready' },
  });
  assert.ok(forged.ok);
  assert.deepEqual(await service.preparePlacement(placementCommand(forged.value.shipment)),
    { ok: false, error: { code: 'NOT_READY', reason: 'STORAGE_ACTIVE' } });
  const corrected = await service.saveShipmentData({
    shipmentId: shipment.id, shipmentRevision: forged.value.shipment.revision, verified,
    confirmation: { storageEndsAt: demoAssembly.now, reason: 'Срок сверён с журналом' },
  });
  assert.ok(corrected.ok);
  assert.equal(corrected.value.shipment.operatorConfirmation?.previousStorageEndsAt, shipment.storageEndsAt);
  assert.ok((await service.preparePlacement(placementCommand(corrected.value.shipment))).ok);
  const cleared = await service.saveShipmentData({
    shipmentId: shipment.id, shipmentRevision: corrected.value.shipment.revision, verified, confirmation: null,
  });
  assert.ok(cleared.ok);
  const restored = await service.lookupShipment({ barcode: shipment.barcode });
  assert.ok(restored.ok);
  assert.equal(restored.value.shipment.operatorConfirmation, undefined);
  assert.deepEqual(restored.value.preparationIssue, { code: 'NOT_READY', reason: 'STORAGE_ACTIVE' });
});

test('подтверждённая готовность открывает вложение ручной регистрации', async () => {
  const service = createDemoAssemblyService();
  const registered = await service.registerShipment({
    barcode: 'IN000000000099', confirmed: true,
    fields: { kind: 'Посылка', destinationPostalCode: '000201', weightGrams: 210 },
  });
  assert.ok(registered.ok);
  const blocked = await service.preparePlacement(placementCommand(registered.value.shipment));
  assert.equal(!blocked.ok && blocked.error.code, 'NOT_READY');
  const saved = await service.saveShipmentData({
    shipmentId: registered.value.shipment.id, shipmentRevision: registered.value.shipment.revision,
    verified: { kind: 'Посылка', destinationPostalCode: '000201', weightGrams: 210 },
    confirmation: { readiness: 'ready', type: 'accepted' },
  });
  assert.ok(saved.ok);
  const prepared = await service.preparePlacement(placementCommand(saved.value.shipment));
  assert.ok(prepared.ok);
});
