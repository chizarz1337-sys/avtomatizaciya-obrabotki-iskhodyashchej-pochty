import type { ContainerSummary, ShipmentGroup } from '../common/assembly.ts';

export function fitsDirectionAndGroup(container: ContainerSummary, directionId: string, group: ShipmentGroup) {
  return container.directionId === directionId && container.allowedGroups.includes(group);
}

export function projectContainerGross(container: ContainerSummary, weightGrams: number) {
  const grossWeightGrams = container.grossWeightGrams + weightGrams;
  return { grossWeightGrams, fits: grossWeightGrams <= container.maxGrossWeightGrams };
}
