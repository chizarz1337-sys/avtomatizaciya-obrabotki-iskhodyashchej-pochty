import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IDBFactory } from 'fake-indexeddb';
import type { AssemblyService } from '../common/assembly.ts';
import type { DispatchResult, DocumentRecord } from '../common/documents.ts';
import { demoAssembly } from '../common/assembly.fixtures.ts';
import { createBrowserDemoAssemblyService, createDemoAssemblyService, createDemoAssemblyState } from './demo-assembly.ts';
import { createAssemblyService } from './assembly-service.ts';
import { createMemoryAssemblyStore } from './assembly-store.ts';

const { batchId } = demoAssembly;
const [north, south] = demoAssembly.containers;
const reference = ({ id, revision }: { id: string; revision: number }) => ({ containerId: id, containerRevision: revision });
const documentRef = ({ snapshot }: DocumentRecord) => ({ documentId: snapshot.id, version: snapshot.version });

function value<T>(result: DispatchResult<T>): T {
  if (!result.ok) assert.fail(JSON.stringify(result.error));
  return result.value;
}

async function closeContainers(service: AssemblyService) {
  for (const container of [north, south]) {
    assert.equal((await service.closeContainer({ batchId, ...reference(container) })).ok, true);
  }
}

async function markPrinted(service: AssemblyService, record: DocumentRecord) {
  const attempt = value(await service.startPrint(documentRef(record)));
  return value(await service.finishPrint(attempt.id, 'printed'));
}

test('forms snapshot closed places once, sum gross mass once and persist attempts across reopening', async () => {
  const options = { factory: new IDBFactory() };
  const service = createBrowserDemoAssemblyService(options);
  assert.deepEqual(value(await service.generateDocuments(batchId)).records, []);
  assert.equal((await service.closeContainer({ batchId, ...reference(north) })).ok, true);
  assert.deepEqual(value(await service.generateDocuments(batchId)).records.map(({ snapshot }) => snapshot.kind), ['label']);
  assert.equal((await service.closeContainer({ batchId, ...reference(south) })).ok, true);
  const view = value(await service.generateDocuments(batchId));
  const manifest = view.records.find(({ snapshot }) => snapshot.kind === 'manifest');
  assert.ok(manifest && manifest.snapshot.kind === 'manifest');
  assert.equal(manifest.snapshot.places.length, 2);
  assert.equal(manifest.snapshot.shipmentCount, 2);
  assert.equal(manifest.snapshot.grossWeightGrams, 10_850);
  assert.deepEqual(value(await service.generateDocuments(batchId)), view);

  const pending = value(await service.startPrint(documentRef(manifest)));
  const reopened = createBrowserDemoAssemblyService(options);
  assert.deepEqual(value(await reopened.startPrint(documentRef(manifest))), pending);
  assert.equal(value(await reopened.finishPrint(pending.id, 'failed')).status, 'failed');
  assert.notEqual((await markPrinted(reopened, manifest)).id, pending.id);
  const cancelled = value(await reopened.startPrint(documentRef(manifest)));
  value(await reopened.finishPrint(cancelled.id, 'cancelled'));
  const printed = value(await reopened.getDispatch(batchId)).records.find(({ snapshot }) => snapshot.kind === 'manifest');
  assert.ok(printed?.printed);
  assert.deepEqual(printed.snapshot, manifest.snapshot);
  assert.deepEqual(printed.attempts.map(({ status }) => status), ['failed', 'printed', 'cancelled']);
});

test('correction preserves old forms, requires new prints and transfer is permanent and idempotent', async () => {
  const options = { factory: new IDBFactory() };
  const service = createBrowserDemoAssemblyService(options);
  const initial = await service.transferBatch(batchId);
  assert.equal(!initial.ok && initial.error.code, 'NOT_READY');
  await closeContainers(service);
  const original = value(await service.generateDocuments(batchId)).records;
  for (const document of original) await markPrinted(service, document);
  assert.deepEqual(value(await service.getDispatch(batchId)).blockers, []);

  value(await service.reopenForCorrection(batchId, { containerId: north.id, containerRevision: 2 }));
  const blocked = await service.transferBatch(batchId);
  assert.ok(!blocked.ok && blocked.error.code === 'NOT_READY'
    && blocked.error.blockers.some(({ code }) => code === 'CONTAINER_OPEN'));
  assert.equal((await service.closeContainer({ batchId, containerId: north.id, containerRevision: 3, sealNumber: 'A' })).ok, true);
  const corrected = value(await service.generateDocuments(batchId));
  const newVersions = corrected.records.filter(({ current, printed }) => current && !printed);
  assert.equal(newVersions.length, 2);
  assert.ok(newVersions.every(({ snapshot }) => snapshot.version === 2));
  assert.equal(corrected.records.filter(({ current, printed }) => !current && printed).length, 2);
  const unprinted = await service.transferBatch(batchId);
  assert.ok(!unprinted.ok && unprinted.error.code === 'NOT_READY');
  assert.deepEqual(unprinted.error.blockers.map(({ code }) => code), ['PRINT_REQUIRED', 'PRINT_REQUIRED']);
  const stale = await service.startPrint(documentRef(original[0]));
  assert.ok(!stale.ok && stale.error.code === 'DOCUMENT_STALE');
  for (const document of newVersions) await markPrinted(service, document);

  const reopened = createBrowserDemoAssemblyService(options);
  const staleConfirmation = await reopened.transferBatch(batchId, original.map(documentRef));
  assert.deepEqual(staleConfirmation, { ok: false, error: { code: 'STATE_CHANGED' } });
  const reviewed = corrected.records.filter(({ current }) => current).map(documentRef);
  const receipts = await Promise.all([service.transferBatch(batchId, reviewed), reopened.transferBatch(batchId, reviewed)]);
  assert.deepEqual(receipts[0], receipts[1]);
  const receipt = value(receipts[0]);
  assert.equal(receipt.documents.length, 3);
  const archived = value(await reopened.searchArchive({ containerId: north.id, directionId: north.directionId }));
  assert.equal(archived.total, 4);
  assert.ok(archived.records.every(({ transfer }) => transfer?.id === receipt.id));
  const deniedPrint = await reopened.startPrint(documentRef(newVersions[0]));
  assert.ok(!deniedPrint.ok && deniedPrint.error.code === 'TRANSFERRED');
  const deniedCorrection = await reopened.reopenForCorrection(batchId, { containerId: north.id, containerRevision: 4 });
  assert.ok(!deniedCorrection.ok && deniedCorrection.error.code === 'TRANSFERRED');
  const deniedOpening = await reopened.openContainer({ batchId, directionId: north.directionId, group: 'ПО', modelId: 'demo-box' });
  assert.ok(!deniedOpening.ok && deniedOpening.error.code === 'BATCH_NOT_OPEN');
});

test('archive filters and paginates using inclusive Moscow dates', async () => {
  const service = createAssemblyService({
    providers: [],
    store: createMemoryAssemblyStore(createDemoAssemblyState()),
    directionsByPostalCode: new Map(),
    groupsByKind: new Map(),
    now: () => Date.parse('2026-11-27T21:00:00Z'),
    containerModels: [{ id: 'demo-box', name: 'Коробка', allowedGroups: ['ПК', 'ПО'], tareWeightGrams: 50, maxGrossWeightGrams: 10_000 }],
    initialPlacements: new Map(demoAssembly.shipments.map((shipment) => [shipment.id, shipment])),
  });
  await closeContainers(service);
  const forms = value(await service.generateDocuments(batchId));
  const manifest = forms.records.find(({ snapshot }) => snapshot.kind === 'manifest');
  assert.ok(manifest);
  assert.equal(value(await service.searchArchive({ manifestNumber: manifest.snapshot.id })).total, 1);
  assert.equal(value(await service.searchArchive({ to: '2026-11-27' })).total, 0);
  const page = value(await service.searchArchive({ from: '2026-11-28', to: '2026-11-28', offset: 1, limit: 1 }));
  assert.equal(page.total, 3);
  assert.equal(page.records.length, 1);
  assert.deepEqual(await service.searchArchive({ from: '2026-02-30' }), { ok: false, error: { code: 'INVALID_FILTER' } });
});

test('empty places are excluded from the manifest and never get a label', async () => {
  const service = createDemoAssemblyService();
  const opened = await service.openContainer({ batchId, directionId: north.directionId, group: 'ПО', modelId: 'demo-box' });
  assert.ok(opened.ok);
  await closeContainers(service);
  const { records } = value(await service.generateDocuments(batchId));
  assert.ok(records.every(({ snapshot }) => snapshot.kind !== 'label' || snapshot.place.containerId !== opened.value.containers[0].id));
  const manifest = records.find(({ snapshot }) => snapshot.kind === 'manifest')?.snapshot;
  assert.ok(manifest?.kind === 'manifest' && manifest.places.length === 2);
});
