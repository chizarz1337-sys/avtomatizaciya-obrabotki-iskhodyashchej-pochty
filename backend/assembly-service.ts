import type {
  AssemblyService,
  ConfirmPlacementResult,
  ContainerModel,
  ContainerSummary,
  EditableShipmentFields,
  Placement,
  PlacementError,
  PreparePlacementCommand,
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

interface AssemblyOptions {
  providers: readonly ShipmentProvider[];
  store: AssemblyStore;
  directionsByPostalCode: ReadonlyMap<string, string>;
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

export function createAssemblyService(options: AssemblyOptions): AssemblyService {
  const { providers, store, directionsByPostalCode, groupsByKind, now } = options;

  function storageIssue(shipment: ShipmentCard): Extract<PlacementError, { code: 'NOT_READY' }> | undefined {
    if (shipment.type !== 'accepted') return;
    const storageEnd = shipment.storageEndsAt === null ? NaN : Date.parse(shipment.storageEndsAt);
    if (!Number.isFinite(storageEnd)) return { code: 'NOT_READY', reason: 'STORAGE_END_UNKNOWN' };
    if (storageEnd > now()) return { code: 'NOT_READY', reason: 'STORAGE_ACTIVE' };
  }

  function preparationIssue(shipment: ShipmentCard) {
    if (shipment.dataset !== 'synthetic-import') return;
    const issue = storageIssue(shipment);
    if (issue) return issue;
    const destinationPostalCode = shipment.fields.destinationPostalCode;
    if (destinationPostalCode && !directionsByPostalCode.has(destinationPostalCode)) {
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
    const shipment = confirmed ?? resolved?.shipment;
    if (!shipment) return { code: 'SHIPMENT_NOT_FOUND', shipmentId: command.shipmentId };
    if (shipment.revision !== command.shipmentRevision) return { code: 'STATE_CHANGED', entity: 'shipment' };

    const blockingConflicts = (resolved?.conflicts ?? []).filter(
      ({ field }) => field === 'type' || field === 'storageEndsAt',
    );
    if (blockingConflicts.length) return { code: 'SOURCE_CONFLICT', conflicts: blockingConflicts };

    const issue = storageIssue(shipment);
    if (issue) return issue;

    const fields = {
      kind: command.verified.kind.trim(),
      destinationPostalCode: command.verified.destinationPostalCode.trim(),
      weightGrams: command.verified.weightGrams,
    };
    const group = groupsByKind.get(fields.kind);
    const invalid: (keyof EditableShipmentFields)[] = [];
    if (!group) invalid.push('kind');
    if (!/^[0-9]{6}$/.test(fields.destinationPostalCode)) invalid.push('destinationPostalCode');
    if (!Number.isSafeInteger(fields.weightGrams) || fields.weightGrams <= 0) invalid.push('weightGrams');
    if (invalid.length || !group) return { code: 'INVALID_FIELDS', fields: invalid };

    const directionId = directionsByPostalCode.get(fields.destinationPostalCode);
    if (!directionId) return { code: 'ROUTE_NOT_FOUND', destinationPostalCode: fields.destinationPostalCode };

    return { shipment, fields, directionId, group };
  }

  function isCompatible(container: ContainerSummary, batchId: string, input: PlacementInput) {
    return container.batchId === batchId
      && container.status === 'open'
      && container.directionId === input.directionId
      && container.allowedGroups.includes(input.group);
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
    async getBatch({ batchId }) {
      const state = await store.read();
      return readBatchSnapshot(state, batchId, async (shipmentId) => {
        const resolved = await resolveShipment(providers, (provider) => provider.findById(shipmentId));
        return resolved?.shipment ?? null;
      });
    },

    async lookupShipment({ barcode: input }) {
      const barcode = normalizeBarcode(input);
      if (!barcode) return { ok: false, error: { code: 'INVALID_BARCODE' } };

      const [state, resolved] = await Promise.all([
        store.read(),
        resolveShipment(providers, (provider) => provider.findByBarcode(barcode)),
      ]);
      const confirmed = state.confirmedShipments.find((shipment) => shipment.barcode === barcode);
      if (confirmed) {
        const conflicts: readonly SourceConflict[] = [];
        return { ok: true, value: { shipment: confirmed, conflicts, preparationIssue: preparationIssue(confirmed) } };
      }
      if (resolved) return { ok: true, value: { ...resolved, preparationIssue: preparationIssue(resolved.shipment) } };
      return { ok: false, error: { code: 'SHIPMENT_NOT_FOUND', barcode } };
    },

    async preparePlacement(command) {
      const [state, resolved] = await Promise.all([
        store.read(),
        resolveShipment(providers, (provider) => provider.findById(command.shipmentId)),
      ]);
      const input = validatePlacement(state, resolved, command);
      if ('code' in input) return { ok: false, error: input };

      const candidates = state.containers
        .filter((container) => isCompatible(container, command.batchId, input))
        .sort((left, right) => left.id.localeCompare(right.id));
      const container = candidates.find(
        (candidate) => candidate.grossWeightGrams + input.fields.weightGrams <= candidate.maxGrossWeightGrams,
      );
      if (container) {
        return { ok: true, value: { container, projectedGrossWeightGrams: container.grossWeightGrams + input.fields.weightGrams } };
      }

      const first = candidates[0];
      if (first) return { ok: false, error: capacityError(first, first.grossWeightGrams + input.fields.weightGrams) };
      return { ok: false, error: { code: 'NO_COMPATIBLE_CONTAINER', directionId: input.directionId } };
    },

    async confirmPlacement(command) {
      const resolved = await resolveShipment(providers, (provider) => provider.findById(command.shipmentId));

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

        const grossWeightGrams = current.grossWeightGrams + input.fields.weightGrams;
        if (grossWeightGrams > current.maxGrossWeightGrams) {
          return { result: { ok: false, error: capacityError(current, grossWeightGrams) } };
        }

        const container = { ...current, grossWeightGrams, revision: current.revision + 1 };
        const shipment = { ...input.shipment, fields: input.fields, revision: input.shipment.revision + 1 };
        const placement: Placement = { shipmentId: shipment.id, containerId: container.id, batchId: command.batchId };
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
