import type {
  AssemblyService, ContainerModel, ContainerOperationError, ContainerOperationResult,
  ContainerReference, ContainerSummary, RemovePlacementCommand, ShipmentCard, ShipmentGroup,
} from '../common/assembly.ts';
import type { AssemblyState, AssemblyStore } from './assembly-store.ts';
import { fitsDirectionAndGroup, projectContainerGross, modelAllowsGroups, projectModelGross } from './container-placement-rules.ts';
import { allocateContainerNumber, rememberContainerNumber } from './container-numbering.ts';

interface ContainerOptions {
  store: AssemblyStore;
  directionsByPostalCode: ReadonlyMap<string, string>;
  groupsByKind: ReadonlyMap<string, ShipmentGroup>;
  now: () => number;
  containerModels?: readonly ContainerModel[];
  initialPlacements?: ReadonlyMap<string, ShipmentCard>;
}

type ContainerOperations = Pick<AssemblyService, 'openContainer' | 'movePlacement' | 'removePlacement' | 'closeContainer' | 'changeContainerModel' | 'deleteEmptyContainer'>;

function openedContainer(state: AssemblyState, batchId: string, reference: ContainerReference) {
  const { containerId, containerRevision } = reference;
  const container = state.containers.find(({ id, batchId: owner }) => id === containerId && owner === batchId);
  if (!container || container.revision !== containerRevision) {
    return { code: 'STATE_CHANGED', containerId } as const;
  }
  if (container.status !== 'open') return { code: 'CONTAINER_NOT_OPEN', containerId } as const;
  return container;
}

function rejected(error: ContainerOperationError) {
  return { result: { ok: false, error } as const };
}

function saved(state: AssemblyState, changed: readonly ContainerSummary[]) {
  const byId = new Map(changed.map((container) => [container.id, container]));
  return {
    result: { ok: true, value: { containers: changed } } as const,
    nextState: {
      ...state,
      containers: state.containers.map((container) => byId.get(container.id) ?? container),
    },
  };
}

export function createContainerOperations({
  store, directionsByPostalCode, groupsByKind, now, containerModels = [], initialPlacements = new Map(),
}: ContainerOptions): ContainerOperations {
  const directions = new Set(directionsByPostalCode.values());
  const placedShipment = (state: AssemblyState, id: string) =>
    state.confirmedShipments.find((shipment) => shipment.id === id) ?? initialPlacements.get(id);

  const contentsOf = (state: AssemblyState, container: ContainerSummary) => state.placements.filter(({ containerId, batchId }) =>
    containerId === container.id && batchId === container.batchId);

  function netWeight(state: AssemblyState, contents: ReturnType<typeof contentsOf>) {
    let grams = 0;
    for (const { shipmentId } of contents) {
      const weight = placedShipment(state, shipmentId)?.fields.weightGrams;
      if (weight == null || !Number.isSafeInteger(weight) || weight <= 0) {
        return { code: 'PLACEMENT_WEIGHT_UNKNOWN', shipmentId } as const;
      }
      grams += weight;
    }
    return grams;
  }

  function update(
    batchId: string,
    change: (state: AssemblyState) => { result: ContainerOperationResult; nextState?: AssemblyState },
  ) {
    return store.update<ContainerOperationResult>((state) => {
      if (!state.batches.some((batch) => batch.id === batchId && batch.status === 'open')) {
        return rejected({ code: 'BATCH_NOT_OPEN', batchId });
      }
      return change(state);
    });
  }

  function changePlacement(command: RemovePlacementCommand, destination?: ContainerReference) {
    return update(command.batchId, (state) => {
      const source = openedContainer(state, command.batchId, command.source);
      if ('code' in source) return rejected(source);
      const placement = state.placements.find((item) =>
        item.shipmentId === command.shipmentId && item.containerId === source.id && item.batchId === command.batchId);
      if (!placement) return rejected({ code: 'PLACEMENT_NOT_FOUND', shipmentId: command.shipmentId });

      // Old demo snapshots can contain preloaded shipments without confirmed cards.
      const shipment = placedShipment(state, command.shipmentId);
      const weight = shipment?.fields.weightGrams;
      if (weight == null || !Number.isSafeInteger(weight) || weight <= 0) {
        return rejected({ code: 'PLACEMENT_WEIGHT_UNKNOWN', shipmentId: command.shipmentId });
      }
      if (source.grossWeightGrams - weight < (source.tareWeightGrams ?? 0)) {
        return rejected({ code: 'INVALID_CONTAINER_WEIGHT', containerId: source.id });
      }

      const changed = [{ ...source, grossWeightGrams: source.grossWeightGrams - weight, revision: source.revision + 1 }];
      let placements = state.placements.filter((item) => item !== placement);
      if (destination) {
        const target = openedContainer(state, command.batchId, destination);
        if ('code' in target) return rejected(target);
        const group = groupsByKind.get(shipment?.fields.kind ?? '');
        if (source.id === target.id || !group || !fitsDirectionAndGroup(target, source.directionId, group)) {
          return rejected({ code: 'INCOMPATIBLE_CONTAINER', containerId: target.id });
        }
        const { grossWeightGrams, fits } = projectContainerGross(target, weight);
        if (!fits) {
          return rejected({
            code: 'CAPACITY_EXCEEDED', containerId: target.id,
            projectedGrossWeightGrams: grossWeightGrams, maxGrossWeightGrams: target.maxGrossWeightGrams,
          });
        }
        changed.push({ ...target, grossWeightGrams, revision: target.revision + 1 });
        placements = [...placements, { ...placement, containerId: target.id }];
      }

      return saved({ ...state, placements }, changed);
    });
  }

  return {
    openContainer(command) {
      return update(command.batchId, (state) => {
        if (!directions.has(command.directionId)) {
          return rejected({ code: 'INVALID_DIRECTION', directionId: command.directionId });
        }
        const model = containerModels.find(({ id }) => id === command.modelId);
        if (!model || !modelAllowsGroups(model, [command.group])) {
          return rejected({ code: 'INVALID_MODEL', modelId: command.modelId });
        }
        const number = allocateContainerNumber(state, now());
        if (!number) return rejected({ code: 'CONTAINER_NUMBER_EXHAUSTED' });

        const container: ContainerSummary = {
          id: number.id,
          batchId: command.batchId,
          directionId: command.directionId,
          revision: 1,
          status: 'open',
          allowedGroups: [command.group],
          modelId: model.id,
          tareWeightGrams: model.tareWeightGrams,
          grossWeightGrams: model.tareWeightGrams,
          maxGrossWeightGrams: model.maxGrossWeightGrams,
        };
        return {
          result: { ok: true, value: { containers: [container] } },
          nextState: { ...state, containerSequences: number.sequences, containers: [...state.containers, container] },
        };
      });
    },
    movePlacement: (command) => changePlacement(command, command.target),
    removePlacement: (command) => changePlacement(command),
    changeContainerModel(command) {
      return update(command.batchId, (state) => {
        const container = openedContainer(state, command.batchId, command);
        if ('code' in container) return rejected(container);
        const model = containerModels.find(({ id }) => id === command.modelId);
        if (!model || !modelAllowsGroups(model, container.allowedGroups)) return rejected({ code: 'INVALID_MODEL', modelId: command.modelId });
        if (container.modelId === model.id) return { result: { ok: true, value: { containers: [container] } } };
        const payload = netWeight(state, contentsOf(state, container));
        if (typeof payload !== 'number') return rejected(payload);
        const { grossWeightGrams, fits } = projectModelGross(model, payload);
        if (!fits) return rejected({ code: 'CAPACITY_EXCEEDED', containerId: container.id,
          projectedGrossWeightGrams: grossWeightGrams, maxGrossWeightGrams: model.maxGrossWeightGrams });
        return saved(state, [{ ...container, revision: container.revision + 1, modelId: model.id,
          grossWeightGrams, tareWeightGrams: model.tareWeightGrams, maxGrossWeightGrams: model.maxGrossWeightGrams,
          tareNumber: undefined, sealNumber: undefined }]);
      });
    },
    deleteEmptyContainer(command) {
      return update(command.batchId, (state) => {
        const container = openedContainer(state, command.batchId, command);
        if ('code' in container) return rejected(container);
        if (contentsOf(state, container).length) return rejected({ code: 'CONTAINER_NOT_EMPTY', containerId: container.id });
        return { result: { ok: true, value: { containers: [] } }, nextState: { ...state,
          containerSequences: rememberContainerNumber(state.containerSequences, container.id),
          containers: state.containers.filter(({ id }) => id !== container.id),
        } };
      });
    },
    closeContainer(command) {
      return update(command.batchId, (state) => {
        const container = openedContainer(state, command.batchId, command);
        if ('code' in container) return rejected(container);
        const contents = contentsOf(state, container);
        if (!contents.length) {
          return rejected({ code: 'EMPTY_CONTAINER', containerId: container.id });
        }
        // Existing version-1 demo snapshots may predate the explicit model id.
        const model = containerModels.find(({ id, tareWeightGrams, maxGrossWeightGrams }) => container.modelId
          ? id === container.modelId
          : tareWeightGrams === container.tareWeightGrams && maxGrossWeightGrams === container.maxGrossWeightGrams);
        if (!model) return rejected({ code: 'INVALID_MODEL', modelId: container.modelId ?? '' });
        const tareNumber = (command.tareNumber ?? container.tareNumber)?.trim() || undefined;
        if (model.requiresTareNumber && !tareNumber) return rejected({ code: 'TARE_NUMBER_REQUIRED', containerId: container.id });
        const payload = netWeight(state, contents);
        if (typeof payload !== 'number') return rejected(payload);
        const projection = projectModelGross(model, payload);
        if (container.grossWeightGrams !== projection.grossWeightGrams || !projection.fits) {
          return rejected({ code: 'INVALID_CONTAINER_WEIGHT', containerId: container.id });
        }

        return saved(state, [{
          ...container, modelId: model.id, status: 'closed', closedAt: new Date(now()).toISOString(), revision: container.revision + 1,
          tareNumber, sealNumber: command.sealNumber?.trim() || undefined,
        }]);
      });
    },
  };
}
