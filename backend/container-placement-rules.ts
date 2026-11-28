import type { ContainerModel, ContainerSummary, ShipmentGroup } from '../common/assembly.ts';

export function fitsDirectionAndGroup(container: ContainerSummary, directionId: string, group: ShipmentGroup) {
  return container.directionId === directionId && container.allowedGroups.includes(group);
}

export function projectContainerGross(container: ContainerSummary, weightGrams: number) {
  const grossWeightGrams = container.grossWeightGrams + weightGrams;
  return { grossWeightGrams, fits: grossWeightGrams <= container.maxGrossWeightGrams };
}

export function modelAllowsGroups(model: ContainerModel, groups: readonly ShipmentGroup[]) {
  return groups.every((group) => model.allowedGroups.includes(group));
}

export function projectModelGross(model: ContainerModel, netGrams: number) {
  const grossWeightGrams = model.tareWeightGrams + netGrams;
  return { grossWeightGrams, fits: grossWeightGrams <= model.maxGrossWeightGrams };
}
