import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IDBFactory } from 'fake-indexeddb';
import type { AssemblyService } from '../common/assembly.ts';
import type { DispatchResult, DocumentRecord } from '../common/documents.ts';
import { demoAssembly } from '../common/assembly.fixtures.ts';
import { createBrowserDemoAssemblyService, createDemoAssemblyService, createDemoAssemblyState } from './demo-assembly.ts';
import { createAssemblyService } from './assembly-service.ts';
import { createMemoryAssemblyStore } from './assembly-store.ts';
import { createIndexedDbAssemblyStore } from './indexeddb-assembly-store.ts';
import { createDispatchService } from './dispatch-service.ts';
import { readDemoDispatchPlan } from './demo-dispatch-plan.ts';
import { collectPlaces, isCurrent } from './dispatch-snapshot.ts';
import type { DispatchSettings } from './dispatch-snapshot.ts';
import type { DispatchDocument } from '../common/documents.ts';
import { filterArchivedContainers } from './dispatch-archive.ts';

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

test('архив находит ёмкость до ярлыка по дате закрытия в Москве и направлению', async () => {
  const options = { factory: new IDBFactory() };
  const service = createBrowserDemoAssemblyService(options);
  assert.ok((await service.closeContainer({ batchId, ...reference(north) })).ok);
  const reopenedService = createBrowserDemoAssemblyService(options);
  const batch = await reopenedService.getBatch({ batchId });
  assert.ok(batch.ok);
  const legacy = { ...south, status: 'closed' as const, closedAt: undefined };
  const containers = [...batch.value.containers.filter(({ id }) => id !== south.id), legacy];
  const closed = containers.find(({ id }) => id === north.id);
  assert.ok(closed?.closedAt);
  assert.deepEqual(filterArchivedContainers(containers, { directionId: north.directionId, from: '2026-11-27', to: '2026-11-27' }),
    [closed]);
  assert.deepEqual(filterArchivedContainers(containers, { from: '2026-11-28' }), []);
  assert.deepEqual(filterArchivedContainers(containers, { directionId: south.directionId }), [legacy]);
  assert.equal(filterArchivedContainers(containers, { from: '2026-11-28', to: '2026-11-27' }), null);
  assert.deepEqual(filterArchivedContainers([{ ...closed, closedAt: '2026-11-26T21:30:00Z' }], { from: '2026-11-27' })?.map(({ id }) => id),
    [north.id]);
  const correction = value(await reopenedService.reopenForCorrection(batchId, reference(closed)));
  assert.equal(correction.records.length, 0);
  const after = await reopenedService.getBatch({ batchId });
  assert.ok(after.ok);
  assert.deepEqual(filterArchivedContainers(after.value.containers, { from: '2026-11-27' }), []);
});

test('смена пункта обмена, графы или ОПС делает сохранённый маршрут устаревшим', () => {
  const initial = createDemoAssemblyState();
  const state = { ...initial, containers: initial.containers.map((item) => ({ ...item, status: 'closed' as const })) };
  const settings: DispatchSettings = {
    origin: 'Учебное ОПС', models: [], directionName: (id) => id,
    manifest: { destinations: new Map([['demo-north', { routeId: 'north', exchangePointId: 'point-1' }]]),
      classify: () => ({ kind: 'container', category: 'collective', ems: false, marks: [] }) },
  };
  const places = collectPlaces(state, batchId, settings);
  const document: DispatchDocument = {
    kind: 'manifest', id: 'MANIFEST-TEST', version: 1, batchId, createdAt: demoAssembly.now, origin: settings.origin,
    places: [places.closed[0]], grossWeightGrams: 9600, shipmentCount: 1,
    route: { id: 'north', assignments: [{ containerId: north.id, exchangePointId: 'point-1', column: 13 }],
      details: { exchangeBoxes: 0, exchangeBags: 0, departedAt: '', escort: '', credential: '', dispatchSeal: '' } },
  };
  assert.equal(isCurrent(document, places, settings), true);
  assert.equal(isCurrent(document, places, { ...settings, origin: 'Другое ОПС' }), false);
  assert.ok(settings.manifest);
  const moved = { ...settings, manifest: { ...settings.manifest,
    destinations: new Map([['demo-north', { routeId: 'north', exchangePointId: 'point-2' }]]) } };
  assert.equal(isCurrent(document, places, moved), false);
  const recategorized: DispatchSettings = { ...settings, manifest: { ...settings.manifest,
    classify: () => ({ kind: 'container', category: 'registered', ems: false, marks: [] }) } };
  assert.equal(isCurrent(document, places, recategorized), false);
});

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

test('маршрутные версии независимы, реквизиты и графы сохраняются, вывоз требует весь комплект', async () => {
  const options = { factory: new IDBFactory() };
  const service = createBrowserDemoAssemblyService(options, true);
  await closeContainers(service);
  const initial = value(await service.generateDocuments(batchId));
  const [northDraft, southDraft] = initial.routeDrafts ?? [];
  assert.equal(initial.records.length, 2);
  assert.equal(northDraft?.routeId, 'north-route');
  assert.equal(southDraft?.routeId, 'south-route');
  const details = { exchangeBoxes: 2, exchangeBags: 0, departedAt: '2026-11-27T13:00+03:00', escort: 'Учебное сопровождение', credential: 'TEST-1', dispatchSeal: 'TEST-SEAL' };
  const northSave = { batchId, routeId: northDraft.routeId, expectedVersion: 0, places: northDraft.places, details };
  assert.deepEqual(await service.saveRouteManifest({ ...northSave, details: { ...details, exchangeBoxes: -1 } }),
    { ok: false, error: { code: 'MANIFEST_FIELDS_INVALID' } });
  assert.deepEqual(await service.saveRouteManifest({ ...northSave, places: northDraft.places.map((item) => ({ ...item, column: 10 })) }),
    { ok: false, error: { code: 'MANIFEST_COLUMN_INVALID' } });
  const northSaved = value(await service.saveRouteManifest(northSave));
  assert.deepEqual(value(await service.saveRouteManifest(northSave)), northSaved);
  const northV1 = northSaved.records.find(({ snapshot }) => snapshot.id === northDraft.id);
  assert.ok(northV1?.snapshot.kind === 'manifest');
  assert.deepEqual(northV1.snapshot.route?.details, details);
  assert.equal(northV1.snapshot.route?.assignments[0].column, 13);
  assert.deepEqual(northV1.snapshot.route?.relatedForms, {
    f23ByExchangePoint: [{ exchangePointId: 'north-ops', placeIds: [north.id] }], f16ByGroup: [],
  });
  await markPrinted(service, northV1);
  assert.equal((await service.transferBatch(batchId)).ok, false);
  value(await service.saveRouteManifest({ batchId, routeId: southDraft.routeId, expectedVersion: 0, places: southDraft.places, details }));
  const changed = { ...details, dispatchSeal: 'TEST-2' };
  const updated = value(await service.saveRouteManifest({ ...northSave, expectedVersion: 1, details: changed }));
  assert.deepEqual(await service.saveRouteManifest(northSave), { ok: false, error: { code: 'STATE_CHANGED' } });
  assert.deepEqual(await service.startPrint(documentRef(northV1)), { ok: false, error: { code: 'DOCUMENT_STALE' } });
  assert.deepEqual(updated.records.filter(({ current, snapshot }) => current && snapshot.kind === 'manifest').map(({ snapshot }) => [snapshot.id, snapshot.version]),
    [[southDraft.id, 1], [northDraft.id, 2]]);
  for (const item of updated.records.filter(({ current }) => current)) await markPrinted(service, item);
  const receipt = value(await service.transferBatch(batchId));
  assert.equal(receipt.documents.length, 4);
  assert.ok(receipt.documents.some(({ documentId, version }) => documentId === northDraft.id && version === 2));
  const reopened = createBrowserDemoAssemblyService(options, true);
  const archive = value(await reopened.searchArchive({ manifestNumber: northDraft.id }));
  assert.deepEqual(archive.records.map(({ snapshot, current }) => [snapshot.version, current]), [[2, true], [1, false]]);
  assert.deepEqual(archive.records.map(({ includedInTransfer }) => includedInTransfer), [true, false]);
  assert.deepEqual(value(await reopened.searchArchive({ routeId: northDraft.routeId, kind: 'manifest' })), archive);
  assert.equal(value(await reopened.searchArchive({ kind: 'label' })).total, 2);
  assert.equal(value(await reopened.searchArchive({ routeId: northDraft.routeId, directionId: south.directionId })).total, 0);
  assert.deepEqual(value(await reopened.transferBatch(batchId)), receipt);
});

test('учебный мешок проходит в маршрутную накладную на общих основаниях (D-23)', async () => {
  const service = createBrowserDemoAssemblyService({ factory: new IDBFactory() }, true);
  value(await service.getDispatch(batchId));
  const changed = await service.changeContainerModel({ batchId, ...reference(south), modelId: 'demo-canvas-bag' });
  assert.ok(changed.ok);
  assert.ok((await service.closeContainer({ batchId, ...reference(changed.value.containers[0]), tareNumber: 'TEST-BAG' })).ok);
  assert.ok((await service.closeContainer({ batchId, ...reference(north) })).ok);
  const view = value(await service.generateDocuments(batchId));
  const northDraft = view.routeDrafts?.find(({ routeId }) => routeId === 'north-route');
  const southDraft = view.routeDrafts?.find(({ routeId }) => routeId === 'south-route');
  assert.ok(northDraft && southDraft);
  assert.equal(view.blockers.some(({ code }) => code === 'MANIFEST_CATEGORY'), false);
  const details = { exchangeBoxes: 0, exchangeBags: 0, departedAt: '', escort: '', credential: '', dispatchSeal: '' };
  const southSaved = value(await service.saveRouteManifest({ batchId, routeId: southDraft.routeId, expectedVersion: 0, places: southDraft.places, details }));
  const southManifest = southSaved.records.find(({ snapshot, current }) => current && snapshot.kind === 'manifest');
  assert.ok(southManifest?.snapshot.kind === 'manifest');
  const bagAssignment = southManifest.snapshot.route?.assignments.find(({ containerId }) => containerId === south.id);
  assert.equal(bagAssignment?.column, 13);
  assert.ok((await service.saveRouteManifest({ batchId, routeId: northDraft.routeId, expectedVersion: 0, places: northDraft.places, details })).ok);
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
  assert.equal(archived.records.filter(({ includedInTransfer }) => includedInTransfer).length, 2);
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

test('снимок ярлыка содержит категорию классификации и пустой список отметок', async () => {
  const service = createDemoAssemblyService(createMemoryAssemblyStore(createDemoAssemblyState()), true);
  await closeContainers(service);
  const view = value(await service.generateDocuments(batchId));
  const labels = view.records.filter(({ snapshot }) => snapshot.kind === 'label');
  assert.equal(labels.length, 2);
  for (const { snapshot } of labels) {
    assert.ok(snapshot.kind === 'label');
    assert.equal(snapshot.place.category, 'collective');
    assert.deepEqual(snapshot.place.marks, []);
  }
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

test('остаток меняется только после записи и возвращается после извлечения', async () => {
  const service = createDemoAssemblyService(undefined, true, true);
  const read = async () => {
    const plan = value(await service.getDispatch(batchId)).remainder;
    assert.ok(plan?.status === 'ready');
    return plan;
  };
  assert.deepEqual((await read()).items.map(({ barcode }) => barcode), ['I000000000004']);
  const found = await service.lookupShipment({ barcode: 'I000000000004' });
  assert.ok(found.ok);
  const command = { batchId, shipmentId: found.value.shipment.id, shipmentRevision: found.value.shipment.revision,
    verified: { kind: 'Посылка', destinationPostalCode: '000201', weightGrams: 700 } };
  const offer = await service.preparePlacement(command);
  assert.ok(offer.ok);
  assert.equal((await read()).items.length, 1);
  const confirmation = await service.confirmPlacement({ ...command, ...reference(offer.value.container) });
  assert.ok(confirmation.ok);
  assert.equal((await read()).items.length, 0);
  const removed = await service.removePlacement({
    batchId, shipmentId: command.shipmentId, source: reference(confirmation.value.container),
  });
  assert.ok(removed.ok);
  assert.equal((await read()).items.length, 1);
});

test('остаток препятствует вывозу, а точное подтверждение сохраняет причину в архиве', async () => {
  const options = { factory: new IDBFactory() };
  const store = createIndexedDbAssemblyStore(createDemoAssemblyState(), options);
  const service = createDemoAssemblyService(store, true, true);
  await closeContainers(service);
  const generated = value(await service.generateDocuments(batchId));
  assert.ok(generated.routeDrafts?.length);
  for (const draft of generated.routeDrafts) {
    value(await service.saveRouteManifest({ batchId, routeId: draft.routeId, expectedVersion: 0, places: draft.places,
      details: { exchangeBoxes: 0, exchangeBags: 0, departedAt: '', escort: '', credential: '', dispatchSeal: '' } }));
  }
  const view = value(await service.getDispatch(batchId));
  const plan = view.remainder;
  assert.ok(plan?.status === 'ready');
  const expected = view.records.map(documentRef);
  const override = { snapshotKey: plan.snapshotKey, reason: 'Учебная проверка полки' };
  const unprinted = await service.transferBatch(batchId, expected, override);
  assert.ok(!unprinted.ok && unprinted.error.code === 'NOT_READY');
  for (const item of view.records) await markPrinted(service, item);
  assert.deepEqual(await service.transferBatch(batchId, expected), { ok: false, error: { code: 'REMAINDER_UNRESOLVED' } });
  assert.deepEqual(await service.transferBatch(batchId, expected, { ...override, snapshotKey: 'previous' }),
    { ok: false, error: { code: 'REMAINDER_CHANGED' } });
  assert.deepEqual(await service.transferBatch(batchId, expected, { ...override, reason: '  ' }),
    { ok: false, error: { code: 'REMAINDER_UNRESOLVED' } });
  const initialPlan = readDemoDispatchPlan(batchId);
  assert.ok(initialPlan?.status === 'ready');
  const alternateDispatch = (dispatchPlan: DispatchSettings['dispatchPlan']) => createDispatchService(store,
    () => Date.parse(demoAssembly.now), {
      origin: 'Учебное ОПС 000001', models: [], directionName: (id) => id, dispatchPlan,
      manifest: {
        destinations: new Map(demoAssembly.directions.map(({ id, routeId, exchangePointId }) =>
          [id, { routeId, exchangePointId }])),
        classify: () => ({ kind: 'container', ems: false, category: 'collective', marks: [] }),
      },
    });
  assert.deepEqual(await alternateDispatch(() => undefined).transferBatch(batchId, expected, override),
    { ok: false, error: { code: 'PLAN_UNAVAILABLE' } });
  assert.deepEqual(await alternateDispatch(() => ({ ...initialPlan, revision: 2 })).transferBatch(batchId, expected, override),
    { ok: false, error: { code: 'REMAINDER_CHANGED' } });
  assert.equal((await store.read()).transfers?.length ?? 0, 0);
  const receipt = value(await service.transferBatch(batchId, expected, override));
  assert.equal(receipt.remainderOverride?.reason, override.reason);
  assert.equal(receipt.remainderOverride?.revision, 1);
  assert.deepEqual(receipt.remainderOverride?.items, plan.items);
  const reopened = createBrowserDemoAssemblyService(options, true, true);
  assert.deepEqual(value(await reopened.transferBatch(batchId)), receipt);
  const archive = value(await reopened.searchArchive({ kind: 'manifest' }));
  assert.equal(archive.records[0]?.transfer?.remainderOverride?.reason, override.reason);
});
