import type { PlacementError, ShipmentCard } from '../common/assembly.ts';
import type { resolveShipment } from './shipment-sources.ts';

type ResolvedShipment = Awaited<ReturnType<typeof resolveShipment>>;
type ReadinessIssue = Extract<PlacementError, { code: 'SOURCE_CONFLICT' | 'NOT_READY' }>;

function storageDeadline(value: string | null): number {
  // A calendar date without a time and offset cannot establish the deadline at the post office.
  const parts = value?.match(/^(\d{4})-(\d{2})-(\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/);
  if (!parts || value === null) return NaN;
  const [, year, month, day] = parts;
  const date = new Date(`${year}-${month}-${day}T00:00:00Z`);
  return date.getUTCDate() === Number(day) ? Date.parse(value) : NaN;
}

export function shipmentReadinessIssue(
  shipment: ShipmentCard,
  resolved: ResolvedShipment,
  now: number,
): ReadinessIssue | undefined {
  if (shipment.type === 'unverified') return { code: 'NOT_READY', reason: 'MANUAL_REGISTRATION_UNVERIFIED' };
  const conflicts = resolved?.conflicts.filter(({ field }) =>
    field === 'type' || field === 'storageEndsAt' || field === 'readiness',
  );
  if (conflicts?.length) return { code: 'SOURCE_CONFLICT', conflicts };
  const current = resolved?.shipment ?? shipment;
  if (shipment.incomingOperation !== undefined && (current.incomingOperation == null
    || current.incomingOperation.type !== current.type)) {
    return { code: 'NOT_READY', reason: resolved?.hasCancellation ? 'OPERATION_CANCELLED' : 'INCOMING_OPERATION_REQUIRED' };
  }
  if (resolved?.readiness === 'ready') return;
  if (resolved?.readiness === 'not-ready') return { code: 'NOT_READY', reason: 'SOURCE_NOT_READY' };

  if (current.incomingOperation) return;
  const deadline = storageDeadline(current.storageEndsAt);
  if (current.type === 'accepted' && deadline <= now) return;
  if (resolved?.hasCancellation) return { code: 'NOT_READY', reason: 'OPERATION_CANCELLED' };
  if (current.type !== 'accepted') return;
  return { code: 'NOT_READY', reason: Number.isFinite(deadline) ? 'STORAGE_ACTIVE' : 'STORAGE_END_UNKNOWN' };
}
