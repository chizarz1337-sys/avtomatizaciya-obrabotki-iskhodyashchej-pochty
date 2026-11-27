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
