import type { DispatchDocument, DispatchError, DispatchResult, DispatchService, DispatchView, PrintAttempt, TransferReceipt } from '../common/documents.ts';
import type { AssemblyStore } from './assembly-store.ts';
import { createArchiveSearch } from './dispatch-archive.ts';
import { collectPlaces, isCurrent, labelId, manifestId, readDispatch } from './dispatch-snapshot.ts';
import type { DispatchSettings } from './dispatch-snapshot.ts';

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
        if (!places.open.length && places.closed.length) append(manifestId(batchId), {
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
            ? { ...container, status: 'open' as const, revision: container.revision + 1, sealNumber: undefined }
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
        if (!isCurrent(document, collectPlaces(state, document.batchId, settings))) return reject('DOCUMENT_STALE');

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

    transferBatch(batchId, expectedDocuments) {
      return store.update<DispatchResult<TransferReceipt>>((state) => {
        if (!state.batches.some(({ id }) => id === batchId)) return reject('BATCH_NOT_FOUND');
        const { records, blockers, transfer } = readDispatch(state, batchId, settings);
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
        const receipt = { id: `TRANSFER-${batchId}`, batchId, transferredAt: timestamp(), documents };
        return { result: ok(receipt), nextState: {
          ...state,
          batches: state.batches.map((batch) => batch.id === batchId ? { ...batch, status: 'closed' } : batch),
          transfers: [...(state.transfers ?? []), receipt],
        } };
      });
    },
  };
}
