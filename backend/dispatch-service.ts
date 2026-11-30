import type { DispatchDocument, DispatchError, DispatchResult, DispatchService, DispatchView, PrintAttempt, TransferReceipt } from '../common/documents.ts';
import type { AssemblyStore } from './assembly-store.ts';
import { createArchiveSearch } from './dispatch-archive.ts';
import { collectPlaces, isCurrent, labelId, manifestId, readDispatch } from './dispatch-snapshot.ts';
import type { DispatchSettings } from './dispatch-snapshot.ts';
import { prepareManifestRouteDrafts } from './manifest-route-drafts.ts';
import { resolveManifestColumn } from './manifest-columns.ts';
import { normalizeManifestDetails } from './manifest-details.ts';
import { collectRelatedManifestCandidates } from './manifest-related-candidates.ts';
import { manifestMatrixTotals } from './manifest-matrix.ts';

type ErrorCode = Exclude<DispatchError['code'], 'NOT_READY'>;
const reject = (code: ErrorCode) => ({ result: { ok: false, error: { code } } as const });
const ok = <T>(value: T): DispatchResult<T> => ({ ok: true, value });


export function createDispatchService(store: AssemblyStore, now: () => number, settings: DispatchSettings): DispatchService {
  const timestamp = () => new Date(now()).toISOString();

  return {
    async getDispatch(batchId) {
      const state = await store.read();
      if (!state.batches.some(({ id }) => id === batchId)) return reject('BATCH_NOT_FOUND').result;
      return ok(readDispatch(state, batchId, settings));
    },

    generateDocuments(batchId) {
      return store.update<DispatchResult<DispatchView>>((state) => {
        const batch = state.batches.find(({ id }) => id === batchId);
        if (!batch) return reject('BATCH_NOT_FOUND');
        if (batch.status !== 'open') return reject('TRANSFERRED');
        const places = collectPlaces(state, batchId, settings);
        const documents = [...(state.documents ?? [])];
        const initialCount = documents.length;
        const createdAt = timestamp();

        function append(id: string, toCreate: Pick<Extract<DispatchDocument, {kind: 'label'}>, 'kind' | 'place'>
          | Pick<Extract<DispatchDocument, {kind: 'manifest'}>, 'kind' | 'places' | 'grossWeightGrams' | 'shipmentCount'>) {
          const versions = documents.filter((document) => document.id === id);
          if (versions.some((document) => isCurrent(document, places))) return;
          const version = versions.reduce((latest, document) => Math.max(latest, document.version), 0) + 1;
          documents.push({ ...toCreate, id, version, batchId, createdAt, origin: settings.origin });
        }

        for (const place of places.closed) append(labelId(place.containerId), { kind: 'label', place });
        if (!settings.manifest && !places.open.length && places.closed.length) append(manifestId(batchId), {
          kind: 'manifest',
          places: places.closed,
          grossWeightGrams: places.closed.reduce((sum, place) => sum + place.grossWeightGrams, 0),
          shipmentCount: places.closed.reduce((sum, place) => sum + place.shipmentCount, 0),
        });

        const nextState = { ...state, documents };
        return { result: ok(readDispatch(nextState, batchId, settings)),
          nextState: documents.length === initialCount ? undefined : nextState };
      });
    },

    saveRouteManifest(command) {
      return store.update<DispatchResult<DispatchView>>((state) => {
        const { batchId, routeId } = command;
        const batch = state.batches.find(({ id }) => id === batchId);
        if (!batch) return reject('BATCH_NOT_FOUND');
        if (batch.status !== 'open') return reject('TRANSFERRED');
        const manifest = settings.manifest;
        if (!manifest) return reject('STATE_CHANGED');
        const prepared = prepareManifestRouteDrafts(state, batchId, settings, manifest.destinations);
        const draft = prepared.ok ? prepared.drafts.find((item) => item.routeId === routeId) : undefined;
        if (!draft || command.places.length !== draft.places.length) return reject('STATE_CHANGED');
        const received = new Map(command.places.map((item) => [item.containerId, item]));
        const assignments = [];
        for (const { place, exchangePointId } of draft.places) {
          const proposed = received.get(place.containerId);
          if (!proposed || proposed.revision !== place.revision) return reject('STATE_CHANGED');
          const choice = resolveManifestColumn(manifest.classify(place), proposed.column);
          if (!choice.ok) return reject('MANIFEST_COLUMN_INVALID');
          assignments.push({ containerId: place.containerId, exchangePointId, column: choice.column });
        }
        const details = normalizeManifestDetails(command.details);
        if (!details) return reject('MANIFEST_FIELDS_INVALID');
        const places = draft.places.map(({ place }) => place);
        const openGroups = manifest.openGroups?.(batchId, routeId) ?? [];
        const relatedForms = collectRelatedManifestCandidates(assignments.map(({ containerId, exchangePointId }) =>
          ({ id: containerId, exchangePointId })), openGroups.flatMap(({ exchangePointId, groupId, shipments }) =>
          shipments.map(({ id }) => ({ id, exchangePointId, groupId }))));
        const route = { id: routeId, details, assignments, relatedForms, ...(openGroups.length ? { openGroups } : {}) };
        const matrix = manifestMatrixTotals(places, new Map(assignments.map(({ containerId, column }) => [containerId, column])), openGroups);
        const documents = state.documents ?? [];
        const previous = documents.filter(({ id }) => id === draft.documentId)
          .reduce<DispatchDocument | undefined>((latest, item) => !latest || item.version > latest.version ? item : latest, undefined);
        if (previous?.kind === 'manifest' && previous.origin === settings.origin
          && JSON.stringify(previous.route) === JSON.stringify(route)
          && JSON.stringify(previous.places) === JSON.stringify(places)) {
          return { result: ok(readDispatch(state, batchId, settings)) };
        }
        if ((previous?.version ?? 0) !== command.expectedVersion) return reject('STATE_CHANGED');
        const snapshot: DispatchDocument = {
          kind: 'manifest', id: draft.documentId, batchId, route, places, origin: settings.origin,
          version: command.expectedVersion + 1, createdAt: timestamp(), grossWeightGrams: matrix.all.grams,
          shipmentCount: places.reduce((sum, item) => sum + item.shipmentCount, 0) + (matrix.open?.count ?? 0),
        };
        const nextState = { ...state, documents: [...documents, snapshot] };
        return { result: ok(readDispatch(nextState, batchId, settings)), nextState };
      });
    },

    reopenForCorrection(batchId, { containerId, containerRevision }) {
      return store.update<DispatchResult<DispatchView>>((state) => {
        const batch = state.batches.find(({ id }) => id === batchId);
        if (!batch) return reject('BATCH_NOT_FOUND');
        if (batch.status !== 'open') return reject('TRANSFERRED');
        const container = state.containers.find(({ id, batchId: owner }) => id === containerId && owner === batchId);
        if (!container || container.revision !== containerRevision || container.status !== 'closed') return reject('STATE_CHANGED');

        const nextState = {
          ...state,
          containers: state.containers.map((item) => item === container
            ? { ...container, status: 'open' as const, closedAt: undefined, revision: container.revision + 1, sealNumber: undefined }
            : item),
        };
        return { result: ok(readDispatch(nextState, batchId, settings)), nextState };
      });
    },

    startPrint({ documentId, version }) {
      return store.update<DispatchResult<PrintAttempt>>((state) => {
        const document = state.documents?.find((item) => item.id === documentId && item.version === version);
        if (!document) return reject('DOCUMENT_STALE');
        if (state.batches.find(({ id }) => id === document.batchId)?.status !== 'open') return reject('TRANSFERRED');
        if (!readDispatch(state, document.batchId, settings).records.some(({ snapshot, current }) => snapshot === document && current)) {
          return reject('DOCUMENT_STALE');
        }

        const attempts = state.printAttempts ?? [];
        const pending = attempts.find((attempt) => attempt.documentId === documentId
          && attempt.version === version && attempt.status === 'pending');
        if (pending) return { result: ok(pending) };
        const attempt: PrintAttempt = { id: `PRINT-${attempts.length + 1}`, documentId, version,
          status: 'pending', startedAt: timestamp() };
        return { result: ok(attempt), nextState: { ...state, printAttempts: [...attempts, attempt] } };
      });
    },

    finishPrint(attemptId, outcome) {
      return store.update<DispatchResult<PrintAttempt>>((state) => {
        const attempts = state.printAttempts ?? [];
        const attempt = attempts.find(({ id }) => id === attemptId);
        if (!attempt) return reject('ATTEMPT_NOT_FOUND');
        if (attempt.status === outcome) return { result: ok(attempt) };
        if (attempt.status !== 'pending') return reject('ATTEMPT_FINISHED');
        const completed = { ...attempt, status: outcome, finishedAt: timestamp() };
        return { result: ok(completed),
          nextState: { ...state, printAttempts: attempts.map((item) => item === attempt ? completed : item) } };
      });
    },

    searchArchive: createArchiveSearch(store, settings),

    transferBatch(batchId, expectedDocuments, remainderConfirmation) {
      return store.update<DispatchResult<TransferReceipt>>((state) => {
        if (!state.batches.some(({ id }) => id === batchId)) return reject('BATCH_NOT_FOUND');
        const { records, blockers, transfer, remainder } = readDispatch(state, batchId, settings);
        if (transfer) return { result: ok(transfer) };
        if (blockers.length) return { result: { ok: false, error: { code: 'NOT_READY', blockers } } };
        const documents = records.filter(({ current }) => current).map(({ snapshot }) =>
          ({ documentId: snapshot.id, version: snapshot.version }));
        if (expectedDocuments) {
          // A different tab can replace and print a document before this confirmation reaches the store.
          const expected = new Map(expectedDocuments.map(({ documentId, version }) => [documentId, version]));
          if (expected.size !== documents.length || expected.size !== expectedDocuments.length
            || documents.some(({ documentId, version }) => expected.get(documentId) !== version)) {
            return reject('STATE_CHANGED');
          }
        }
        if (remainder && remainder.status !== 'ready') return reject('PLAN_UNAVAILABLE');
        if (remainder && remainderConfirmation && remainder.snapshotKey !== remainderConfirmation.snapshotKey) {
          return reject('REMAINDER_CHANGED');
        }
        const reason = remainderConfirmation?.reason?.trim();
        if (remainder?.items.length && !reason) return reject('REMAINDER_UNRESOLVED');
        const remainderOverride = remainder?.items.length && reason
          ? { reason, revision: remainder.revision, checkedAt: remainder.checkedAt, items: remainder.items }
          : undefined;
        const receipt: TransferReceipt = { id: `TRANSFER-${batchId}`, batchId, transferredAt: timestamp(), documents,
          ...(remainderOverride ? { remainderOverride } : {}) };
        return { result: ok(receipt), nextState: {
          ...state,
          batches: state.batches.map((batch) => batch.id === batchId ? { ...batch, status: 'closed' } : batch),
          transfers: [...(state.transfers ?? []), receipt],
        } };
      });
    },
  };
}
