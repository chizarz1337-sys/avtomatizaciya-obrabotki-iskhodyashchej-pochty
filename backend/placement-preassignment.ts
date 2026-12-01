import type { ContainerSummary, PlacementPreassignment, ShipmentGroup } from '../common/assembly.ts';
import { fitsDirectionAndGroup, projectContainerGross } from './container-placement-rules.ts';

interface PlannedPlacement {
  barcode: string;
  directionId: string;
  group: ShipmentGroup;
  weightGrams: number;
}

export function assignPlannedPlacements(
  openContainers: readonly ContainerSummary[],
  shipments: readonly PlannedPlacement[],
): PlacementPreassignment[] {
  // Forecast against copies so actual mass and revisions stay untouched.
  const projected = openContainers.map((container) => ({ ...container }))
    .sort((a, b) => a.id.localeCompare(b.id));
  return shipments.map(({ barcode, directionId, group, weightGrams }) => {
    const container = projected.find((candidate) => fitsDirectionAndGroup(candidate, directionId, group)
      && projectContainerGross(candidate, weightGrams).fits);
    if (!container) return { barcode };
    container.grossWeightGrams = projectContainerGross(container, weightGrams).grossWeightGrams;
    return { barcode, containerId: container.id };
  });
}
