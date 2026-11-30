import type {
  DispatchBlocker, DispatchDocument, DispatchView, DocumentPlace, DocumentRecord,
} from '../common/documents.ts';
import type { AssemblyState } from './assembly-store.ts';
import { collectPlaces } from './dispatch-places.ts';
import type { DispatchSettings } from './dispatch-places.ts';
import { prepareManifestRouteDrafts } from './manifest-route-drafts.ts';
import { applicableColumns } from './manifest-columns.ts';

import { readDispatchRemainder } from './dispatch-remainder.ts';

export { collectPlaces };
export type { DispatchSettings };

export const manifestId = (batchId: string) => `F23A-${batchId}`;

export function labelId(containerId: string) {
  return `LABEL-${containerId}`;
}

export function documentPlaces(document: DispatchDocument): readonly DocumentPlace[] {
  return document.kind === 'label' ? [document.place] : document.places;
}

export function isCurrent(document: DispatchDocument, places: ReturnType<typeof collectPlaces>, settings?: DispatchSettings) {
  if (document.kind === 'label') {
    return places.closed.some(({ containerId, revision }) =>
      document.place.containerId === containerId && document.place.revision === revision);
  }
  const { route } = document;
  const manifest = settings?.manifest;
  if (!route && manifest) return false;
  if (route && (!manifest || document.origin !== settings.origin)) return false;
  const closed = route && manifest
    ? places.closed.filter(({ directionId }) => manifest.destinations.get(directionId)?.routeId === route.id)
    : places.closed;
  const hasOpen = route && manifest
    ? places.openDirections.some((directionId) => manifest.destinations.get(directionId)?.routeId === route.id)
    : places.open.length > 0;
  const samePlaces = !hasOpen && document.places.length === closed.length
    && document.places.every((place, index) => place.containerId === closed[index].containerId
      && place.revision === closed[index].revision);
  if (!samePlaces || !route || !manifest) return samePlaces;
  const openGroups = manifest.openGroups?.(document.batchId, route.id) ?? [];
  if (JSON.stringify(route.openGroups ?? []) !== JSON.stringify(openGroups)) return false;
  const byContainer = new Map(route.assignments.map((assignment) => [assignment.containerId, assignment]));
  return byContainer.size === closed.length && closed.every((place) => {
    const assignment = byContainer.get(place.containerId);
    if (!assignment || assignment.exchangePointId !== manifest.destinations.get(place.directionId)?.exchangePointId) return false;
    return applicableColumns(manifest.classify(place)).some((column) => column === assignment.column);
  });
}

export function readDispatch(state: AssemblyState, batchId: string, settings: DispatchSettings): DispatchView {
  const places = collectPlaces(state, batchId, settings);
  const transfer = state.transfers?.find((item) => item.batchId === batchId);
  const snapshots = (state.documents ?? []).filter((document) => document.batchId === batchId);
  const latestVersions = new Map<string, number>();
  for (const { id, version } of snapshots) latestVersions.set(id, Math.max(latestVersions.get(id) ?? 0, version));
  const attemptsByVersion = new Map<string, DocumentRecord['attempts'][number][]>();
  for (const attempt of state.printAttempts ?? []) {
    const key = `${attempt.documentId}:${attempt.version}`;
    const group = attemptsByVersion.get(key) ?? [];
    group.push(attempt);
    attemptsByVersion.set(key, group);
  }
  const records = snapshots.map((snapshot) => {
    const attempts = attemptsByVersion.get(`${snapshot.id}:${snapshot.version}`) ?? [];
    const current = transfer
      ? transfer.documents.some(({ documentId, version }) => documentId === snapshot.id && version === snapshot.version)
      : latestVersions.get(snapshot.id) === snapshot.version && isCurrent(snapshot, places, settings);
    return { snapshot, current, printed: attempts.some(({ status }) => status === 'printed'), attempts };
  });
  const blockers: DispatchBlocker[] = places.open.map((containerId) => ({ code: 'CONTAINER_OPEN', containerId }));
  if (!places.open.length && !places.closed.length) blockers.push({ code: 'EMPTY_BATCH' });
  const required = places.closed.map(({ containerId }) => labelId(containerId));
  let routeDrafts: DispatchView['routeDrafts'];
  if (!transfer && settings.manifest && !places.open.length && places.closed.length) {
    const manifest = settings.manifest;
    const prepared = prepareManifestRouteDrafts(state, batchId, settings, manifest.destinations);
    if (prepared.ok) {
      routeDrafts = prepared.drafts.map(({ routeId, documentId, places: routed }) => ({
        id: documentId, routeId, latestVersion: latestVersions.get(documentId) ?? 0,
        name: [...new Set(routed.map(({ place }) => place.directionName))].join(', '),
        places: routed.map(({ place }) => ({ containerId: place.containerId, revision: place.revision,
          applicableColumns: applicableColumns(manifest.classify(place)) })),
      }));
      for (const draft of routeDrafts) {
        const unclassified = draft.places.filter(({ applicableColumns }) => !applicableColumns.length);
        if (unclassified.length) blockers.push(...unclassified.map(({ containerId }) => ({ code: 'MANIFEST_CATEGORY' as const,
          containerId, documentId: draft.id })));
        else required.push(draft.id);
      }
    } else if (prepared.code === 'ROUTE_SELECTION_FAILED') {
      blockers.push(...prepared.issues.map(({ position }) => ({ code: 'MANIFEST_DATA' as const, containerId: position.id })));
    } else if (prepared.code === 'WEIGHTS_INVALID') {
      blockers.push(...prepared.weightIssues.flatMap(({ issues }) => issues.map(({ id }) => ({ code: 'MANIFEST_DATA' as const, containerId: id }))));
    }
  } else if (!settings.manifest && !places.open.length && places.closed.length) required.push(manifestId(batchId));
  for (const documentId of required) {
    const record = records.find(({ snapshot, current }) => snapshot.id === documentId && current);
    if (!record) blockers.push({ code: 'DOCUMENT_MISSING', documentId });
    else if (!record.printed) blockers.push({ code: 'PRINT_REQUIRED', documentId });
  }
  const remainder = !transfer && settings.dispatchPlan
    ? readDispatchRemainder(state, batchId, settings.dispatchPlan,
      (directionId) => settings.manifest?.destinations.get(directionId)?.routeId)
    : undefined;
  return { records, blockers, transfer, ...(routeDrafts ? { routeDrafts } : {}), ...(remainder ? { remainder } : {}) };
}
