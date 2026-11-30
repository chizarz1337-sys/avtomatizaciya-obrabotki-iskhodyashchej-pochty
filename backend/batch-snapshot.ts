import type { BatchPlacement, GetBatchResult, ShipmentCard } from '../common/assembly.ts';
import type { AssemblyState } from './assembly-store.ts';

export async function readBatchSnapshot(
  state: AssemblyState,
  batchId: string,
  findSourceShipment: (shipmentId: string) => Promise<ShipmentCard | null>,
): Promise<GetBatchResult> {
  const batch = state.batches.find(({ id }) => id === batchId);
  if (!batch) return { ok: false, error: { code: 'BATCH_NOT_FOUND', batchId } };

  const containers = state.containers
    .filter((container) => container.batchId === batchId)
    .sort((left, right) => left.id.localeCompare(right.id));
  const containerIds = new Set(containers.map(({ id }) => id));
  const confirmedShipments = new Map(state.confirmedShipments.map((shipment) => [shipment.id, shipment]));
  const placements = await Promise.all(state.placements
    .filter((placement) => placement.batchId === batchId && containerIds.has(placement.containerId))
    .map(async (placement): Promise<BatchPlacement> => ({
      ...placement,
      // Some initial demo placements predate confirmed cards in the store.
      shipment: confirmedShipments.get(placement.shipmentId) ?? await findSourceShipment(placement.shipmentId),
    })));

  const placementsByContainer = new Map<string, BatchPlacement[]>();
  for (const placement of placements) {
    const contents = placementsByContainer.get(placement.containerId);
    if (contents) contents.push(placement);
    else placementsByContainer.set(placement.containerId, [placement]);
  }

  return {
    ok: true,
    value: {
      ...batch,
      containers: containers.map((container) => ({
        ...container,
        fillPercent: Math.round(10_000 * container.grossWeightGrams / container.maxGrossWeightGrams) / 100,
        placements: placementsByContainer.get(container.id) ?? [],
      })),
    },
  };
}
