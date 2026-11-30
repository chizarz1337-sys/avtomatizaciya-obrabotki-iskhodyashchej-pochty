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

export function isStorageDeadline(value: string): boolean {
  return Number.isFinite(storageDeadline(value));
}

export function shipmentReadinessIssue(
  shipment: ShipmentCard,
  resolved: ResolvedShipment,
  now: number,
): ReadinessIssue | undefined {
  if (shipment.type === 'unverified' && shipment.operatorConfirmation?.readiness !== 'ready') {
    return { code: 'NOT_READY', reason: 'MANUAL_REGISTRATION_UNVERIFIED' };
  }
  // D-18: подтверждённые оператором поля больше не считаются спором источников.
  const confirmation = shipment.operatorConfirmation;
  const conflicts = resolved?.conflicts.filter(({ field }) => {
    if (field === 'type') return confirmation?.type === undefined;
    if (field === 'storageEndsAt') return !confirmation?.storageEndsAt || !confirmation.reason?.trim();
    if (field === 'readiness') return confirmation?.readiness === undefined;
    return false;
  });
  if (conflicts?.length) return { code: 'SOURCE_CONFLICT', conflicts };
  const current = resolved?.shipment ?? shipment;
  const type = confirmation?.type ?? current.type;
  const correctedDeadline = confirmation?.reason?.trim() ? confirmation.storageEndsAt : undefined;
  const deadline = storageDeadline(correctedDeadline ?? current.storageEndsAt);
  const acceptedInSource = current.type === 'accepted' || resolved?.conflicts.some(
    ({ field, values }) => field === 'type' && values.some(({ value }) => value === 'accepted'),
  );
  const readiness = confirmation?.readiness ?? resolved?.readiness;
  if (readiness === 'not-ready') return { code: 'NOT_READY', reason: 'SOURCE_NOT_READY' };
  if (readiness === 'cancelled') return { code: 'NOT_READY', reason: 'OPERATION_CANCELLED' };
  // Ручная смена типа или готовности не заменяет действующую операцию источника.
  if ((acceptedInSource || type === 'accepted') && deadline > now && !current.incomingOperation) {
    return { code: 'NOT_READY', reason: 'STORAGE_ACTIVE' };
  }
  if (confirmation?.type && confirmation.type !== 'accepted' && confirmation.type !== resolved?.shipment.type
    && current.incomingOperation?.type !== confirmation.type) {
    return { code: 'NOT_READY', reason: 'INCOMING_OPERATION_REQUIRED' };
  }
  if (confirmation?.readiness === undefined && shipment.incomingOperation !== undefined
    && (current.incomingOperation == null || current.incomingOperation.type !== type)) {
    return { code: 'NOT_READY', reason: resolved?.hasCancellation ? 'OPERATION_CANCELLED' : 'INCOMING_OPERATION_REQUIRED' };
  }
  if (readiness === 'ready') return;

  if (current.incomingOperation) return;
  if (type === 'accepted' && deadline <= now) return;
  if (confirmation?.readiness === undefined && resolved?.hasCancellation) return { code: 'NOT_READY', reason: 'OPERATION_CANCELLED' };
  if (type !== 'accepted') return;
  return { code: 'NOT_READY', reason: Number.isFinite(deadline) ? 'STORAGE_ACTIVE' : 'STORAGE_END_UNKNOWN' };
}
