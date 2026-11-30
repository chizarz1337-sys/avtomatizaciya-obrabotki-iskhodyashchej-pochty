import type { RelatedManifestForms } from '../common/documents.ts';

export const relatedF23Number = (batchId: string, exchangePointId: string) => `F23:${batchId}:${exchangePointId}`;
export const relatedF16Number = (batchId: string, exchangePointId: string, groupId: string) =>
  `F16:${batchId}:${exchangePointId}:${groupId}`;

interface AddressedPlace {
  id: string;
  exchangePointId: string;
}

export interface OpenRpoForManifest extends AddressedPlace {
  groupId: string;
}

// A candidate describes the scope of a form. Numbering, printable format, and codes are assigned later.
export function collectRelatedManifestCandidates(
  places: readonly AddressedPlace[],
  openRpo: readonly OpenRpoForManifest[],
): RelatedManifestForms {
  const byPoint = new Map<string, string[]>();
  const groupsByPoint = new Map<string, Map<string, string[]>>();
  for (const { id, exchangePointId } of places) {
    const group = byPoint.get(exchangePointId) ?? [];
    group.push(id);
    byPoint.set(exchangePointId, group);
  }
  for (const { id, exchangePointId, groupId } of openRpo) {
    const groups = groupsByPoint.get(exchangePointId) ?? new Map<string, string[]>();
    const shipments = groups.get(groupId) ?? [];
    shipments.push(id);
    groups.set(groupId, shipments);
    groupsByPoint.set(exchangePointId, groups);
  }
  return {
    f23ByExchangePoint: [...byPoint].map(([exchangePointId, placeIds]) => ({ exchangePointId, placeIds })),
    f16ByGroup: [...groupsByPoint].flatMap(([exchangePointId, groups]) =>
      [...groups].map(([groupId, shipmentIds]) => ({ exchangePointId, groupId, shipmentIds }))),
  };
}
