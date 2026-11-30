import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IDBFactory } from 'fake-indexeddb';
import type { AssemblyService, ConfirmPlacementCommand } from '../common/assembly.ts';
import { demoAssembly } from '../common/assembly.fixtures.ts';
import { createBrowserDemoAssemblyService, createDemoAssemblyState } from './demo-assembly.ts';
import { createIndexedDbAssemblyStore } from './indexeddb-assembly-store.ts';

async function prepareLetter(service: AssemblyService): Promise<ConfirmPlacementCommand> {
  const found = await service.lookupShipment({ barcode: 'I000000000001' });
  assert.ok(found.ok);
  const shipment = found.value.shipment;
  const command = {
    batchId: demoAssembly.batchId,
    shipmentId: shipment.id,
    shipmentRevision: shipment.revision,
    verified: { kind: 'Письмо', destinationPostalCode: '000101', weightGrams: 330 },
  };
  const prepared = await service.preparePlacement(command);
  assert.ok(prepared.ok);

  return {
    ...command,
    containerId: prepared.value.container.id,
    containerRevision: prepared.value.container.revision,
  };
}

test('сохраняет одну ручную регистрацию при повторах из двух вкладок', async () => {
  const options = { factory: new IDBFactory() };
  const [first, second] = [createBrowserDemoAssemblyService(options), createBrowserDemoAssemblyService(options)];
  const originalBarcode = ' in000000000099 ';
  const fields = { kind: 'Посылка', destinationPostalCode: '000201', weightGrams: 210 };
  const init = { barcode: originalBarcode, fields, confirmed: true };
  const results = await Promise.all([first.registerShipment(init), second.registerShipment(init)]);
  assert.ok(results[0].ok && results[1].ok);
  assert.equal(results.filter((result) => result.ok && result.value.created).length, 1);
  assert.equal(results[0].value.shipment.id, results[1].value.shipment.id);

  const reopened = createBrowserDemoAssemblyService(options);
  const found = await reopened.lookupShipment({ barcode: 'IN000000000099' });
  assert.ok(found.ok);
  const { shipment, preparationIssue } = found.value;
  assert.deepEqual(shipment.sources, ['manual']);
  assert.equal(shipment.manualRegistration?.originalBarcode, originalBarcode);
  assert.deepEqual(shipment.fields, fields);
  assert.deepEqual(preparationIssue, { code: 'NOT_READY', reason: 'MANUAL_REGISTRATION_UNVERIFIED' });

  const placement = { batchId: demoAssembly.batchId, shipmentId: shipment.id, shipmentRevision: shipment.revision, verified: fields };
  assert.deepEqual(await reopened.preparePlacement(placement), { ok: false, error: preparationIssue });
  assert.deepEqual(await reopened.confirmPlacement({ ...placement, containerId: demoAssembly.containers[1].id, containerRevision: 1 }),
    { ok: false, error: preparationIssue });
  const state = await createIndexedDbAssemblyStore(createDemoAssemblyState(), options).read();
  assert.equal(state.registeredShipments?.length, 1);
  assert.deepEqual(state.placements, demoAssembly.placements);
  assert.deepEqual(state.containers, demoAssembly.containers);
});

test('новый экземпляр сервиса открывает сохранённую партию без повторного заполнения', async () => {
  const options = { factory: new IDBFactory() };
  const service = createBrowserDemoAssemblyService(options);
  const command = await prepareLetter(service);
  const confirmed = await service.confirmPlacement(command);
  assert.ok(confirmed.ok);

  const reopened = createBrowserDemoAssemblyService(options);
  const batch = await reopened.getBatch({ batchId: command.batchId });
  assert.ok(batch.ok);
  const container = batch.value.containers.find(({ id }) => id === command.containerId);
  assert.ok(container);
  assert.equal(container.grossWeightGrams, 9930);
  assert.equal(container.fillPercent, 99.3);
  assert.equal(container.placements.find(({ shipmentId }) => shipmentId === command.shipmentId)
    ?.shipment?.fields.weightGrams, 330);

  const found = await reopened.lookupShipment({ barcode: 'I000000000001' });
  assert.ok(found.ok);
  assert.equal(found.value.shipment.fields.weightGrams, 330);
  assert.equal(found.value.shipment.revision, command.shipmentRevision + 1);
  assert.deepEqual(await reopened.confirmPlacement(command), {
    ok: false,
    error: { code: 'ALREADY_PLACED', placement: confirmed.value.placement },
  });

  const otherSeed = { ...createDemoAssemblyState(), placements: [] };
  const reopenedStore = createIndexedDbAssemblyStore(otherSeed, options);
  const state = await reopenedStore.read();
  assert.equal(state.placements.length, demoAssembly.placements.length + 1);
  assert.equal(state.containers.find(({ id }) => id === command.containerId)?.grossWeightGrams, 9930);
});

test('читает старый снимок досыла без операции и списка ручной регистрации', async () => {
  const options = { factory: new IDBFactory() };
  const seed = createDemoAssemblyState();
  const legacy = demoAssembly.shipments.find(({ id }) => id === 'demo-forwarded');
  const south = seed.containers.find(({ directionId }) => directionId === 'demo-south');
  assert.ok(legacy && south);
  assert.equal('incomingOperation' in legacy, false);
  const placement = { batchId: demoAssembly.batchId, shipmentId: legacy.id, containerId: south.id };
  const oldSnapshot = {
    ...seed,
    containers: seed.containers.map((container) => container.id === south.id
      ? { ...container, grossWeightGrams: 1950 }
      : container),
    placements: [...seed.placements, placement],
    confirmedShipments: [legacy],
  };
  const store = createIndexedDbAssemblyStore(oldSnapshot, options);
  assert.equal((await store.read()).registeredShipments, undefined);

  const service = createBrowserDemoAssemblyService(options);
  const found = await service.lookupShipment({ barcode: legacy.barcode });
  assert.ok(found.ok);
  assert.deepEqual(found.value.shipment, legacy);
  const batch = await service.getBatch({ batchId: demoAssembly.batchId });
  assert.ok(batch.ok);
  const restored = batch.value.containers.find(({ id }) => id === south.id);
  assert.equal(restored?.grossWeightGrams, 1950);
  assert.deepEqual(restored?.placements.find(({ shipmentId }) => shipmentId === legacy.id)?.shipment, legacy);

  const registered = await service.registerShipment({
    barcode: 'I000000000099',
    fields: { kind: 'Посылка', destinationPostalCode: '000201', weightGrams: 100 },
    confirmed: true,
  });
  assert.ok(registered.ok && registered.value.created);
  const { registeredShipments, ...snapshotAfterRegistration } = await store.read();
  assert.equal(registeredShipments?.length, 1);
  assert.deepEqual(snapshotAfterRegistration, oldSnapshot);
});

test('два экземпляра сервиса не добавляют одно вложение дважды', async () => {
  const options = { factory: new IDBFactory() };
  const services = [createBrowserDemoAssemblyService(options), createBrowserDemoAssemblyService(options)];
  const command = await prepareLetter(services[0]);
  const results = await Promise.all(services.map((service) => service.confirmPlacement(command)));
  const successes = results.filter((result) => result.ok);
  const failures = results.filter((result) => !result.ok);

  assert.equal(successes.length, 1);
  assert.deepEqual(failures, [{
    ok: false,
    error: { code: 'ALREADY_PLACED', placement: successes[0].value.placement },
  }]);

  const state = await createIndexedDbAssemblyStore(createDemoAssemblyState(), options).read();
  assert.equal(state.placements.filter(({ shipmentId }) => shipmentId === command.shipmentId).length, 1);
  assert.equal(state.containers.find(({ id }) => id === command.containerId)?.grossWeightGrams, 9930);
});

test('ошибка записи откатывает изменение снимка', async () => {
  const initial = createDemoAssemblyState();
  const store = createIndexedDbAssemblyStore(initial, { factory: new IDBFactory() });

  await assert.rejects(store.update((state) => ({
    result: true,
    nextState: {
      ...state,
      containers: [],
      // An uncloneable field makes IndexedDB reject the write.
      invalid: () => true,
    },
  })), { name: 'DataCloneError' });
  assert.deepEqual(await store.read(), initial);
});
