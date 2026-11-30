import type { ArchiveQuery, DispatchDocument, DispatchService } from '../common/documents.ts';
import type { AssemblyStore } from './assembly-store.ts';
import type { DispatchSettings } from './dispatch-snapshot.ts';
import { documentPlaces, readDispatch } from './dispatch-snapshot.ts';
import { relatedF16Number, relatedF23Number } from './manifest-related-candidates.ts';
import type { ContainerSummary } from '../common/assembly.ts';

const officeDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit',
});

function validDate(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(date);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

export type ContainerArchiveFilters = Pick<ArchiveQuery, 'containerId' | 'directionId' | 'from' | 'to'>;

export function filterArchivedContainers<T extends ContainerSummary>(
  containers: readonly T[], { containerId, directionId, from, to }: ContainerArchiveFilters,
): readonly T[] | null {
  if ((from && !validDate(from)) || (to && !validDate(to)) || (from && to && from > to)) return null;
  return containers.filter((container) => {
    if ((containerId && container.id !== containerId.trim()) || (directionId && container.directionId !== directionId)) return false;
    if (!from && !to) return true;
    if (container.status !== 'closed' || !container.closedAt || !Number.isFinite(Date.parse(container.closedAt))) return false;
    const day = officeDate.format(new Date(container.closedAt));
    return (!from || day >= from) && (!to || day <= to);
  });
}

function matchesManifestNumber(snapshot: DispatchDocument, value: string) {
  if (snapshot.kind !== 'manifest') return false;
  const number = value.trim();
  if (snapshot.id === number) return true;
  const forms = snapshot.route?.relatedForms;
  return forms?.f23ByExchangePoint.some(({ exchangePointId }) =>
    relatedF23Number(snapshot.batchId, exchangePointId) === number)
    || forms?.f16ByGroup.some(({ exchangePointId, groupId }) =>
      relatedF16Number(snapshot.batchId, exchangePointId, groupId) === number);
}

export function createArchiveSearch(store: AssemblyStore, settings: DispatchSettings): DispatchService['searchArchive'] {
  return async ({ containerId, manifestNumber, directionId, routeId, kind, from, to, offset = 0, limit = 25 }: ArchiveQuery) => {
    if ((from !== undefined && !validDate(from)) || (to !== undefined && !validDate(to))
      || (from && to && from > to) || !Number.isSafeInteger(offset) || offset < 0
      || !Number.isSafeInteger(limit) || limit < 1 || limit > 100 || (kind && kind !== 'manifest' && kind !== 'label')) {
      return { ok: false, error: { code: 'INVALID_FILTER' } };
    }

    const state = await store.read();
    const matches = state.batches.flatMap(({ id }) => {
      const { records, transfer } = readDispatch(state, id, settings);
      return records.filter(({ snapshot }) => {
        const day = officeDate.format(new Date(snapshot.createdAt));
        if ((from && day < from) || (to && day > to) || (kind && snapshot.kind !== kind)
          || (routeId && (snapshot.kind !== 'manifest' || snapshot.route?.id !== routeId))
          || (manifestNumber && !matchesManifestNumber(snapshot, manifestNumber))) return false;
        return documentPlaces(snapshot).some((place) => (!containerId || place.containerId === containerId.trim())
          && (!directionId || place.directionId === directionId));
      }).map((record) => ({ ...record, transfer, includedInTransfer: transfer?.documents.some(({ documentId, version }) =>
        documentId === record.snapshot.id && version === record.snapshot.version) ?? false }));
    }).sort((a, b) => b.snapshot.createdAt.localeCompare(a.snapshot.createdAt)
      || a.snapshot.id.localeCompare(b.snapshot.id) || b.snapshot.version - a.snapshot.version);

    return { ok: true, value: { records: matches.slice(offset, offset + limit), total: matches.length } };
  };
}
