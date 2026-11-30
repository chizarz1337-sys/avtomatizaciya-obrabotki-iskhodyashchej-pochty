import type { ContainerModel } from '../common/assembly.ts';
import type { DocumentPlace, ManifestOpenGroup } from '../common/documents.ts';
import type { AssemblyState } from './assembly-store.ts';
import type { ColumnPosition } from './manifest-columns.ts';
import type { ManifestRouteDestination } from './manifest-route-selection.ts';

import type { DispatchPlanRead } from './dispatch-remainder.ts';

export interface DispatchSettings {
  dispatchPlan?: (batchId: string) => DispatchPlanRead | undefined;
  models: readonly ContainerModel[];
  directionName(id: string): string;
  directionPostalCode?(id: string): string | undefined;
  initialShipmentBarcode?(id: string): string | undefined;
  initialShipmentKind?(id: string): string | undefined;
  shipmentGroup?(kind: string): string | undefined;
  origin: string;
  manifest?: {
    destinations: ReadonlyMap<string, ManifestRouteDestination>;
    classify(place: DocumentPlace): ColumnPosition;
    openGroups?(batchId: string, routeId: string): readonly ManifestOpenGroup[];
  };
}

export function collectPlaces(state: AssemblyState, batchId: string, settings: DispatchSettings) {
  const contents = new Map<string, string[]>();
  const confirmedBarcodes = new Map(state.confirmedShipments.map(({ id, barcode }) => [id, barcode]));
  const kinds = new Map<string, Set<string>>();
  for (const placement of state.placements) {
    if (placement.batchId !== batchId) continue;
    const barcodes = contents.get(placement.containerId) ?? [];
    barcodes.push(confirmedBarcodes.get(placement.shipmentId)
      ?? settings.initialShipmentBarcode?.(placement.shipmentId) ?? placement.shipmentId);
    contents.set(placement.containerId, barcodes);
    const kind = placement.kind ?? settings.initialShipmentKind?.(placement.shipmentId);
    if (kind) {
      const group = kinds.get(placement.containerId) ?? new Set<string>();
      group.add(kind);
      kinds.set(placement.containerId, group);
    }
  }
  const containers = state.containers.filter((container) => container.batchId === batchId && contents.has(container.id));
  const open = containers.filter(({ status }) => status === 'open').map(({ id }) => id);
  const closed: DocumentPlace[] = containers
    .filter(({ status }) => status === 'closed')
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((container) => {
      const postalCode = settings.directionPostalCode?.(container.directionId);
      const shipmentBarcodes = contents.get(container.id) ?? [];
      const shipmentKinds = [...(kinds.get(container.id) ?? [])].sort();
      const contentGroups = [...new Set(shipmentKinds.flatMap((kind) => settings.shipmentGroup?.(kind) ?? []))];
      const place: DocumentPlace = {
        containerId: container.id,
        revision: container.revision,
        directionId: container.directionId,
        directionName: settings.directionName(container.directionId),
        ...(postalCode ? { destinationPostalCode: postalCode } : {}),
        modelId: container.modelId,
        modelName: settings.models.find(({ id }) => id === container.modelId)?.name ?? container.modelId ?? 'Тара',
        groups: container.allowedGroups,
        ...(contentGroups.length ? { contentGroups } : {}),
        grossWeightGrams: container.grossWeightGrams,
        shipmentCount: shipmentBarcodes.length,
        shipmentBarcodes,
        tareNumber: container.tareNumber,
        sealNumber: container.sealNumber,
        ...(kinds.has(container.id) ? { kinds: [...(kinds.get(container.id) ?? [])].sort() } : {}),
      };
      const position = settings.manifest?.classify(place);
      return position?.kind === 'container' && (position.category || position.ems)
        ? { ...place, category: position.ems ? 'EMS' : position.category, marks: position.marks }
        : place;
    });
  const openDirections = containers.filter(({ status }) => status === 'open').map(({ directionId }) => directionId);
  return { open, openDirections, closed };
}
