import type { DispatchRemainder, DispatchRemainderItem } from '../common/documents.ts';
import type { AssemblyState } from './assembly-store.ts';

export interface ExpectedShipment {
  id: string;
  shipmentId: string;
  barcode: string;
  routeId: string;
  routeName: string;
  basis: string;
  shelf?: string;
  cancelled?: boolean;
}

export type DispatchPlanRead =
  | { status: 'unavailable' | 'stale' | 'partial'; checkedAt?: string }
  | { status: 'ready'; revision: number; checkedAt: string; positions: readonly ExpectedShipment[] };

export function readDispatchRemainder(
  state: AssemblyState,
  batchId: string,
  readPlan: (batchId: string) => DispatchPlanRead | undefined,
  routeForDirection: (directionId: string) => string | undefined,
): DispatchRemainder {
  let plan: DispatchPlanRead | undefined;
  try {
    plan = readPlan(batchId);
  } catch {
    return { status: 'unavailable' };
  }
  if (!plan) return { status: 'unavailable' };
  if (plan.status !== 'ready') return plan;

  const containers = new Map(state.containers.filter((item) => item.batchId === batchId).map((item) => [item.id, item]));
  const placements = state.placements.filter((item) => item.batchId === batchId)
    .sort((a, b) => a.shipmentId.localeCompare(b.shipmentId) || a.containerId.localeCompare(b.containerId));
  const placementsByShipment = new Map(placements.map((item) => [item.shipmentId, item]));
  const items: DispatchRemainderItem[] = [];
  const ids = new Set<string>();
  const shipmentIds = new Set<string>();
  for (const { id, shipmentId, barcode, routeId, routeName, basis, shelf, cancelled } of plan.positions) {
    if (cancelled) continue;
    // One active planned operation per shipment is supported in the demo.
    if (ids.has(id) || shipmentIds.has(shipmentId)) return { status: 'partial', checkedAt: plan.checkedAt };
    ids.add(id);
    shipmentIds.add(shipmentId);
    const placement = placementsByShipment.get(shipmentId);
    const container = placement && containers.get(placement.containerId);
    if (container && routeForDirection(container.directionId) === routeId) continue;
    items.push({ id, barcode, routeId, routeName, basis, shelf, status: container ? 'route_mismatch' : 'missing' });
  }
  items.sort((a, b) => a.routeId.localeCompare(b.routeId) || a.id.localeCompare(b.id));
  // Bind the confirmation to this batch, plan, remainder and actual contents.
  const snapshotKey = JSON.stringify([batchId, plan.revision, items, placements.map(({ shipmentId, containerId }) => {
    const container = containers.get(containerId);
    return [shipmentId, containerId, container?.directionId, container?.revision];
  })]);
  return { status: 'ready', revision: plan.revision, checkedAt: plan.checkedAt, snapshotKey, items };
}
