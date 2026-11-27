import type { ContainerModel } from '../common/assembly.ts';
import type {
  DispatchBlocker, DispatchDocument, DispatchView, DocumentPlace, DocumentRecord,
} from '../common/documents.ts';
import type { AssemblyState } from './assembly-store.ts';

export interface DispatchSettings {
  models: readonly ContainerModel[];
  directionName(id: string): string;
  origin: string;
}

export const manifestId = (batchId: string) => `F23A-${batchId}`;

export function labelId(containerId: string) {
  return `LABEL-${containerId}`;
}

export function collectPlaces(state: AssemblyState, batchId: string, settings: DispatchSettings) {
  const counts = new Map<string, number>();
  for (const placement of state.placements) {
    if (placement.batchId !== batchId) continue;
    counts.set(placement.containerId, (counts.get(placement.containerId) ?? 0) + 1);
  }
  const containers = state.containers.filter((container) => container.batchId === batchId && counts.has(container.id));
  const open = containers.filter(({ status }) => status === 'open').map(({ id }) => id);
  const closed: DocumentPlace[] = containers
    .filter(({ status }) => status === 'closed')
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((container) => ({
      containerId: container.id,
      revision: container.revision,
      directionId: container.directionId,
      directionName: settings.directionName(container.directionId),
      modelName: settings.models.find(({ id }) => id === container.modelId)?.name ?? container.modelId ?? 'Тара',
      groups: container.allowedGroups,
      grossWeightGrams: container.grossWeightGrams,
      shipmentCount: counts.get(container.id) ?? 0,
      sealNumber: container.sealNumber,
    }));
  return { open, closed };
}

export function documentPlaces(document: DispatchDocument): readonly DocumentPlace[] {
  return document.kind === 'label' ? [document.place] : document.places;
}

export function isCurrent(document: DispatchDocument, places: ReturnType<typeof collectPlaces>) {
  if (document.kind === 'label') {
    return places.closed.some(({ containerId, revision }) =>
      document.place.containerId === containerId && document.place.revision === revision);
  }
  return places.open.length === 0 && document.places.length === places.closed.length
    && document.places.every((place, index) => place.containerId === places.closed[index].containerId
      && place.revision === places.closed[index].revision);
}

export function readDispatch(state: AssemblyState, batchId: string, settings: DispatchSettings): DispatchView {
  const places = collectPlaces(state, batchId, settings);
  const attemptsByVersion = new Map<string, DocumentRecord['attempts'][number][]>();
  for (const attempt of state.printAttempts ?? []) {
    const key = `${attempt.documentId}:${attempt.version}`;
    const group = attemptsByVersion.get(key) ?? [];
    group.push(attempt);
    attemptsByVersion.set(key, group);
  }
  const records = (state.documents ?? []).filter((document) => document.batchId === batchId).map((snapshot) => {
    const attempts = attemptsByVersion.get(`${snapshot.id}:${snapshot.version}`) ?? [];
    return { snapshot, current: isCurrent(snapshot, places), printed: attempts.some(({ status }) => status === 'printed'), attempts };
  });
  const blockers: DispatchBlocker[] = places.open.map((containerId) => ({ code: 'CONTAINER_OPEN', containerId }));
  if (!places.open.length && !places.closed.length) blockers.push({ code: 'EMPTY_BATCH' });
  const required = places.closed.map(({ containerId }) => labelId(containerId));
  if (!places.open.length && places.closed.length) required.push(manifestId(batchId));
  for (const documentId of required) {
    const record = records.find(({ snapshot, current }) => snapshot.id === documentId && current);
    if (!record) blockers.push({ code: 'DOCUMENT_MISSING', documentId });
    else if (!record.printed) blockers.push({ code: 'PRINT_REQUIRED', documentId });
  }
  return { records, blockers, transfer: state.transfers?.find((transfer) => transfer.batchId === batchId) };
}
