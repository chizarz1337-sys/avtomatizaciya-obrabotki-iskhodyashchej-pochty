import type {
  AssemblyService,
  ConfirmPlacementResult,
  ContainerModel,
  ContainerSummary,
  EditableShipmentFields,
  Placement,
  PlacementError,
  PreparePlacementCommand,
  RegisterShipmentResult,
  SaveShipmentDataResult,
  ShipmentCard,
  ShipmentGroup,
  SourceConflict,
} from '../common/assembly.ts';
import type { AssemblyState, AssemblyStore } from './assembly-store.ts';
import { readBatchSnapshot } from './batch-snapshot.ts';
import { createContainerOperations } from './container-operations.ts';
import { createDispatchService } from './dispatch-service.ts';
import type { DispatchSettings } from './dispatch-snapshot.ts';
import { normalizeBarcode, resolveShipment } from './shipment-sources.ts';
import type { ShipmentProvider } from './shipment-sources.ts';
import { isStorageDeadline, shipmentReadinessIssue } from './shipment-readiness.ts';
import { normalizeKind } from './shipment-kinds.ts';
import { fitsDirectionAndGroup, projectContainerGross } from './container-placement-rules.ts';
import { readDispatchRemainder } from './dispatch-remainder.ts';
import { assignPlannedPlacements } from './placement-preassignment.ts';

interface AssemblyOptions {
  providers: readonly ShipmentProvider[];
  store: AssemblyStore;
  directionsByPostalCode: ReadonlyMap<string, string>;
  resolveDirection?: (postalCode: string, kind: string) => string | undefined;
  groupsByKind: ReadonlyMap<string, ShipmentGroup>;
  now: () => number;
  containerModels?: readonly ContainerModel[];
  initialPlacements?: ReadonlyMap<string, ShipmentCard>;
  dispatchSettings?: DispatchSettings;
}

interface PlacementInput {
  shipment: ShipmentCard;
  fields: EditableShipmentFields;
  directionId: string;
  group: ShipmentGroup;
}

type ResolvedShipment = Awaited<ReturnType<typeof resolveShipment>>;

function placementShipment(confirmed: ShipmentCard | undefined, resolved: ResolvedShipment) {
  const current = resolved?.shipment;
  let base: ShipmentCard | undefined;
  if (current?.incomingOperation !== undefined) base = current;
  // A confirmed snapshot is useful for history, but cannot establish that an operation still exists.
  else if (confirmed?.incomingOperation !== undefined) base = { ...confirmed, incomingOperation: null };
  else base = confirmed ?? current;
  if (!base || !confirmed) return base;
  return {
    ...base,
    fields: confirmed.fields,
    revision: confirmed.revision,
    ...(confirmed.operatorConfirmation ? { operatorConfirmation: confirmed.operatorConfirmation } : {}),
  };
}

export function createAssemblyService(options: AssemblyOptions): AssemblyService {
  const { providers, store, directionsByPostalCode, groupsByKind, now } = options;
  const directionFor = (postalCode: string, kind: string) =>
    options.resolveDirection ? options.resolveDirection(postalCode, normalizeKind(kind)) : directionsByPostalCode.get(postalCode);
  const findById = (id: string) => resolveShipment(providers, (provider) => provider.findById(id)).catch(() => undefined);

  function findByBarcode(barcode: string) {
    return resolveShipment(providers, (provider) => provider.findByBarcode(barcode)).catch(() => undefined);
  }

  function validateFields(input: EditableShipmentFields) {
    // Варианты названий видов из справочника («Письмо 1 класса») приводятся к каноническому виду.
    const fields = { kind: normalizeKind(input.kind), destinationPostalCode: input.destinationPostalCode.trim(), weightGrams: input.weightGrams };
    const group = groupsByKind.get(fields.kind);
    const invalid: (keyof EditableShipmentFields)[] = [];
    if (!group) invalid.push('kind');
    if (!/^[0-9]{6}$/.test(fields.destinationPostalCode)) invalid.push('destinationPostalCode');
    if (!Number.isSafeInteger(fields.weightGrams) || fields.weightGrams <= 0) invalid.push('weightGrams');
    return { fields, group, invalid };
  }

  function preparationIssue(shipment: ShipmentCard, resolved: ResolvedShipment) {
    const issue = shipmentReadinessIssue(shipment, resolved, now());
    if (issue) return issue;
    if (shipment.dataset !== 'synthetic-import' && !shipment.incomingOperation) return;
    const destinationPostalCode = shipment.fields.destinationPostalCode;
    if (destinationPostalCode && shipment.fields.kind && !directionFor(destinationPostalCode, shipment.fields.kind)) {
      return { code: 'ROUTE_NOT_FOUND' as const, destinationPostalCode };
    }
  }

  function validatePlacement(
    state: AssemblyState,
    resolved: ResolvedShipment,
    command: PreparePlacementCommand,
  ): PlacementInput | PlacementError {
    const placement = state.placements.find(({ shipmentId }) => shipmentId === command.shipmentId);
    if (placement) return { code: 'ALREADY_PLACED', placement };

    if (!state.batches.some(({ id, status }) => id === command.batchId && status === 'open')) {
      return { code: 'BATCH_NOT_OPEN', batchId: command.batchId };
    }

    const confirmed = state.confirmedShipments.find(({ id }) => id === command.shipmentId);
    const shipment = placementShipment(confirmed, resolved)
      ?? state.registeredShipments?.find(({ id }) => id === command.shipmentId);
    if (!shipment) return { code: 'SHIPMENT_NOT_FOUND', shipmentId: command.shipmentId };
    if (shipment.revision !== command.shipmentRevision) return { code: 'STATE_CHANGED', entity: 'shipment' };

    const issue = shipmentReadinessIssue(shipment, resolved, now());
    if (issue) return issue;

    const { incomingOperation } = shipment;
    const seen = command.incomingOperation;
    if (incomingOperation?.id !== seen?.id || incomingOperation?.revision !== seen?.revision
      || incomingOperation?.destinationPostalCode !== seen?.destinationPostalCode) {
      return { code: 'STATE_CHANGED', entity: 'shipment' };
    }

    const { fields, group, invalid } = validateFields(command.verified);
    if (invalid.length || !group) return { code: 'INVALID_FIELDS', fields: invalid };

    const directionId = directionFor(fields.destinationPostalCode, fields.kind);
    if (!directionId) return { code: 'ROUTE_NOT_FOUND', destinationPostalCode: fields.destinationPostalCode };

    return { shipment, fields, directionId, group };
  }

  function isCompatible(container: ContainerSummary, batchId: string, input: PlacementInput) {
    return container.batchId === batchId
      && container.status === 'open'
      && fitsDirectionAndGroup(container, input.directionId, input.group);
  }

  function capacityError(container: ContainerSummary, projectedGrossWeightGrams: number): PlacementError {
    return {
      code: 'CAPACITY_EXCEEDED',
      containerId: container.id,
      projectedGrossWeightGrams,
      maxGrossWeightGrams: container.maxGrossWeightGrams,
    };
  }

  return {
    ...createContainerOperations(options),
    ...createDispatchService(store, now, options.dispatchSettings ?? {
      models: options.containerModels ?? [], directionName: (id) => id, origin: 'ОПС',
    }),
    async getPreassignments({ batchId }) {
      const readPlan = options.dispatchSettings?.dispatchPlan;
      const destinations = options.dispatchSettings?.manifest?.destinations;
      if (!readPlan || !destinations) return [];
      const state = await store.read();
      if (!state.batches.some((batch) => batch.id === batchId && batch.status === 'open')) return [];
      const routeForDirection = (directionId: string) => destinations.get(directionId)?.routeId;
      let plan;
      try { plan = readPlan(batchId); } catch { return []; }
      if (plan?.status !== 'ready') return [];
      const remainder = readDispatchRemainder(state, batchId, () => plan, routeForDirection);
      if (remainder.status !== 'ready') return [];
      const shipmentIds = new Map(plan.positions.filter(({ cancelled }) => !cancelled)
        .map(({ id, shipmentId }) => [id, shipmentId]));
      const placed = new Set(state.placements.map(({ shipmentId }) => shipmentId));
      const confirmed = new Map(state.confirmedShipments.map((shipment) => [shipment.barcode, shipment]));
      const positions = await Promise.all(remainder.items.filter(({ status }) => status === 'missing')
        .map(async ({ id, barcode, routeId }) => {
          const resolved = await findByBarcode(barcode);
          if (!resolved || resolved.incomplete || resolved.conflicts.length) return [];
          const shipment = placementShipment(confirmed.get(barcode), resolved);
          if (!shipment || shipment.id !== shipmentIds.get(id)
            || placed.has(shipment.id) || preparationIssue(shipment, resolved)) return [];
          const { kind, destinationPostalCode, weightGrams } = shipment.fields;
          if (!kind || !destinationPostalCode || weightGrams == null) return [];
          const { fields, invalid, group } = validateFields({ kind, destinationPostalCode, weightGrams });
          if (invalid.length || !group) return [];
          const directionId = directionFor(fields.destinationPostalCode, fields.kind);
          return directionId && routeForDirection(directionId) === routeId
            ? [{ barcode, directionId, group, weightGrams }] : [];
        }));
      return assignPlannedPlacements(
        state.containers.filter((container) => container.batchId === batchId && container.status === 'open'),
        positions.flat(),
      );
    },

    async getBatch({ batchId }) {
      const state = await store.read();
      return readBatchSnapshot(state, batchId, async (shipmentId) => {
        const resolved = await findById(shipmentId);
        return resolved?.shipment ?? null;
      });
    },

    async lookupShipment({ barcode: input }) {
      const barcode = normalizeBarcode(input);
      if (!barcode) return { ok: false, error: { code: 'INVALID_BARCODE' } };

      const [state, resolved] = await Promise.all([
        store.read(),
        findByBarcode(barcode),
      ]);
      if (resolved === undefined) return { ok: false, error: { code: 'SOURCE_UNAVAILABLE' } };
      const confirmed = state.confirmedShipments.find((shipment) => shipment.barcode === barcode);
      const shipment = placementShipment(confirmed, resolved)
        ?? state.registeredShipments?.find((item) => item.barcode === barcode);
      if (shipment) {
        const issue = resolved?.incomplete ? { code: 'SOURCE_UNAVAILABLE' as const } : preparationIssue(shipment, resolved);
        if (shipment === resolved?.shipment) return { ok: true, value: { shipment, conflicts: resolved.conflicts, preparationIssue: issue } };
        const conflicts: readonly SourceConflict[] = issue?.code === 'SOURCE_CONFLICT' ? issue.conflicts : [];
        return { ok: true, value: { shipment, conflicts, preparationIssue: issue } };
      }
      return { ok: false, error: { code: 'SHIPMENT_NOT_FOUND', barcode } };
    },

    async registerShipment({ barcode: originalBarcode, fields: input, confirmed }) {
      const barcode = normalizeBarcode(originalBarcode);
      if (!barcode) return { ok: false, error: { code: 'INVALID_BARCODE' } };
      if (!confirmed) return { ok: false, error: { code: 'CONFIRMATION_REQUIRED' } };
      const { fields, invalid } = validateFields(input);
      if (invalid.length) return { ok: false, error: { code: 'INVALID_FIELDS', fields: invalid } };
      const resolved = await findByBarcode(barcode);
      if (resolved === undefined || resolved?.incomplete) return { ok: false, error: { code: 'SOURCE_UNAVAILABLE' } };

      return store.update<RegisterShipmentResult>((state) => {
        const registered = state.registeredShipments ?? [];
        const existing = state.confirmedShipments.find((item) => item.barcode === barcode)
          ?? resolved?.shipment ?? registered.find((item) => item.barcode === barcode);
        if (existing) return { result: { ok: true, value: { shipment: existing, created: false } } };

        const shipment: ShipmentCard = {
          id: `manual:${barcode}`, barcode, revision: 1, type: 'unverified', sources: ['manual'],
          fields, storageEndsAt: null, manualRegistration: { originalBarcode, confirmedAt: new Date(now()).toISOString() },
        };
        return {
          result: { ok: true, value: { shipment, created: true } },
          nextState: { ...state, registeredShipments: [...registered, shipment] },
        };
      });
    },

    async saveShipmentData(command) {
      const resolved = await findById(command.shipmentId);
      if (resolved === undefined || resolved?.incomplete) return { ok: false, error: { code: 'SOURCE_UNAVAILABLE' } };
      const { fields, invalid } = validateFields(command.verified);
      const invalidFields: (keyof EditableShipmentFields | 'storageEndsAt' | 'reason')[] = [...invalid];
      const confirmation = command.confirmation;
      if (confirmation?.storageEndsAt !== undefined && confirmation.storageEndsAt !== null
        && !isStorageDeadline(confirmation.storageEndsAt)) invalidFields.push('storageEndsAt');
      else if (confirmation?.storageEndsAt && !confirmation.reason?.trim()) invalidFields.push('reason');
      if (invalidFields.length) return { ok: false, error: { code: 'INVALID_FIELDS', fields: invalidFields } };

      return store.update<SaveShipmentDataResult>((state) => {
        const confirmed = state.confirmedShipments.find(({ id }) => id === command.shipmentId);
        const base = placementShipment(confirmed, resolved ?? null)
          ?? state.registeredShipments?.find(({ id }) => id === command.shipmentId);
        if (!base) {
          return { result: { ok: false, error: { code: 'SHIPMENT_NOT_FOUND', shipmentId: command.shipmentId } } };
        }
        if (base.revision !== command.shipmentRevision) {
          return { result: { ok: false, error: { code: 'STATE_CHANGED', entity: 'shipment' } } };
        }
        const placement = state.placements.find(({ shipmentId }) => shipmentId === base.id);
        if (placement && (fields.weightGrams !== base.fields.weightGrams || fields.kind !== base.fields.kind
          || fields.destinationPostalCode !== base.fields.destinationPostalCode)) {
          return { result: { ok: false, error: { code: 'ALREADY_PLACED', placement } } };
        }
        const operatorConfirmation = confirmation === undefined ? base.operatorConfirmation
          : confirmation === null ? undefined : {
            ...confirmation,
            previousStorageEndsAt: confirmation.storageEndsAt
              ? resolved?.shipment.storageEndsAt ?? base.storageEndsAt : undefined,
            confirmedAt: new Date(now()).toISOString(),
          };
        const shipment: ShipmentCard = {
          ...base,
          fields,
          type: operatorConfirmation?.type ?? resolved?.shipment.type ?? (base.manualRegistration ? 'unverified' : base.type),
          revision: base.revision + 1,
          operatorConfirmation,
        };
        return {
          result: { ok: true, value: { shipment } },
          nextState: {
            ...state,
            confirmedShipments: [...state.confirmedShipments.filter(({ id }) => id !== shipment.id), shipment],
          },
        };
      });
    },

    async preparePlacement(command) {
      const [state, resolved] = await Promise.all([
        store.read(),
        findById(command.shipmentId),
      ]);
      if (resolved === undefined || resolved?.incomplete) return { ok: false, error: { code: 'SOURCE_UNAVAILABLE' } };
      const input = validatePlacement(state, resolved, command);
      if ('code' in input) return { ok: false, error: input };

      const candidates = state.containers
        .filter((container) => isCompatible(container, command.batchId, input))
        .sort((left, right) => left.id.localeCompare(right.id));
      const preferred = candidates.find(({ id }) => id === command.preferredContainerId);
      const current = input.shipment.fields;
      if (preferred && !resolved?.conflicts.length
        && current.kind === input.fields.kind && current.destinationPostalCode === input.fields.destinationPostalCode
        && current.weightGrams === input.fields.weightGrams) {
        const projection = projectContainerGross(preferred, input.fields.weightGrams);
        if (projection.fits) return { ok: true, value: { container: preferred, projectedGrossWeightGrams: projection.grossWeightGrams } };
      }
      for (const container of candidates) {
        const projection = projectContainerGross(container, input.fields.weightGrams);
        if (projection.fits) return { ok: true, value: { container, projectedGrossWeightGrams: projection.grossWeightGrams } };
      }

      const first = candidates[0];
      if (first) return { ok: false, error: capacityError(first, projectContainerGross(first, input.fields.weightGrams).grossWeightGrams) };
      return { ok: false, error: { code: 'NO_COMPATIBLE_CONTAINER', directionId: input.directionId } };
    },

    async confirmPlacement(command) {
      const resolved = await findById(command.shipmentId);
      if (resolved === undefined || resolved?.incomplete) return { ok: false, error: { code: 'SOURCE_UNAVAILABLE' } };

      return store.update<ConfirmPlacementResult>((state) => {
        const input = validatePlacement(state, resolved, command);
        if ('code' in input) return { result: { ok: false, error: input } };

        const current = state.containers.find(({ id }) => id === command.containerId);
        if (!current || current.revision !== command.containerRevision) {
          return { result: { ok: false, error: { code: 'STATE_CHANGED', entity: 'container' } } };
        }
        if (!isCompatible(current, command.batchId, input)) {
          return { result: { ok: false, error: { code: 'NO_COMPATIBLE_CONTAINER', directionId: input.directionId } } };
        }

        const { grossWeightGrams, fits } = projectContainerGross(current, input.fields.weightGrams);
        if (!fits) {
          return { result: { ok: false, error: capacityError(current, grossWeightGrams) } };
        }

        const container = { ...current, grossWeightGrams, revision: current.revision + 1 };
        const shipment = { ...input.shipment, fields: input.fields, revision: input.shipment.revision + 1 };
        const placement: Placement = { shipmentId: shipment.id, containerId: container.id, batchId: command.batchId,
          kind: input.fields.kind };
        return {
          result: { ok: true, value: { placement, container } },
          nextState: {
            ...state,
            containers: state.containers.map((existing) => existing.id === container.id ? container : existing),
            placements: [...state.placements, placement],
            confirmedShipments: [...state.confirmedShipments.filter(({ id }) => id !== shipment.id), shipment],
          },
        };
      });
    },
  };
}
