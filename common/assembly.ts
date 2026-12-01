import type { DispatchService } from './documents.ts';

export type ShipmentSource = 'registration' | 'incoming' | 'manual';
export type ShipmentType = 'accepted' | 'forwarded' | 'returned';
export type ShipmentReadinessStatus = 'ready' | 'not-ready' | 'cancelled';
export type ShipmentGroup = 'ПК' | 'ПО' | 'EMS';

export interface IncomingOperationReference {
  id: string;
  revision: number;
  destinationPostalCode?: string;
}

export type IncomingOperation = IncomingOperationReference & { occurredAt: string } & (
  | { type: 'returned' }
  | { type: 'forwarded'; destinationPostalCode: string }
);

export interface EditableShipmentFields {
  kind: string;
  destinationPostalCode: string;
  weightGrams: number;
}

export interface OperatorConfirmation {
  readiness?: ShipmentReadinessStatus;
  reason?: string;
  type?: ShipmentType;
  storageEndsAt?: string | null;
  previousStorageEndsAt?: string | null;
  confirmedAt: string;
}

export interface ShipmentCard {
  id: string;
  barcode: string;
  revision: number;
  type: ShipmentType | 'unverified';
  sources: readonly ShipmentSource[];
  dataset?: 'synthetic-import';
  fields: { [Field in keyof EditableShipmentFields]: EditableShipmentFields[Field] | null };
  storageEndsAt: string | null;
  incomingOperation?: IncomingOperation | null;
  manualRegistration?: { originalBarcode: string; confirmedAt: string };
  operatorConfirmation?: OperatorConfirmation;
}

export interface SourceConflict {
  field: keyof EditableShipmentFields | 'type' | 'storageEndsAt' | 'readiness';
  values: readonly { source: ShipmentSource; value: string | number | null }[];
}

export interface ContainerSummary {
  id: string;
  batchId: string;
  directionId: string;
  revision: number;
  status: 'open' | 'closed';
  closedAt?: string;
  allowedGroups: readonly ShipmentGroup[];
  grossWeightGrams: number;
  maxGrossWeightGrams: number;
  tareWeightGrams?: number;
  modelId?: string;
  tareNumber?: string;
  sealNumber?: string;
}

export interface Placement {
  shipmentId: string;
  containerId: string;
  batchId: string;
  // Вид вложения для классификации ёмкости по содержимому. В старых записях может отсутствовать.
  kind?: string;
}

export interface BatchSummary {
  id: string;
  status: 'open' | 'closed';
}

export interface BatchPlacement extends Placement {
  shipment: ShipmentCard | null;
}

export interface BatchContainer extends ContainerSummary {
  fillPercent: number;
  placements: readonly BatchPlacement[];
}

export interface BatchSnapshot extends BatchSummary {
  containers: readonly BatchContainer[];
}

export interface GetBatchCommand {
  batchId: string;
}

export interface LookupShipmentCommand {
  barcode: string;
}

export interface RegisterShipmentCommand extends LookupShipmentCommand {
  fields: EditableShipmentFields;
  confirmed: boolean;
}

export interface SaveShipmentDataCommand {
  shipmentId: string;
  shipmentRevision: number;
  verified: EditableShipmentFields;
  confirmation?: Omit<OperatorConfirmation, 'confirmedAt'> | null;
}

export type SaveShipmentDataError =
  | { code: 'ALREADY_PLACED'; placement: Placement }
  | { code: 'SHIPMENT_NOT_FOUND'; shipmentId: string }
  | { code: 'SOURCE_UNAVAILABLE' }
  | { code: 'STATE_CHANGED'; entity: 'shipment' }
  | { code: 'INVALID_FIELDS'; fields: readonly (keyof EditableShipmentFields | 'storageEndsAt' | 'reason')[] };

export type SaveShipmentDataResult = Result<{ shipment: ShipmentCard }, SaveShipmentDataError>;

export interface PreparePlacementCommand {
  batchId: string;
  shipmentId: string;
  shipmentRevision: number;
  incomingOperation?: IncomingOperationReference;
  verified: EditableShipmentFields;
  preferredContainerId?: string;
}

export interface PlacementPreassignment {
  barcode: string;
  containerId?: string;
}

export interface ConfirmPlacementCommand extends PreparePlacementCommand {
  containerId: string;
  containerRevision: number;
}

type Result<Value, Error> = { ok: true; value: Value } | { ok: false; error: Error };

export interface ContainerModel {
  id: string;
  name: string;
  allowedGroups: readonly ShipmentGroup[];
  tareWeightGrams: number;
  maxGrossWeightGrams: number;
  requiresTareNumber?: boolean;
}

export interface OpenContainerCommand {
  batchId: string;
  directionId: string;
  group: ShipmentGroup;
  modelId: string;
}

export interface ContainerReference {
  containerId: string;
  containerRevision: number;
}

export interface RemovePlacementCommand {
  batchId: string;
  source: ContainerReference;
  shipmentId: string;
}

export interface MovePlacementCommand extends RemovePlacementCommand {
  target: ContainerReference;
}

export interface CloseContainerCommand extends ContainerReference {
  batchId: string;
  sealNumber?: string;
  tareNumber?: string;
}

export interface EditContainerCommand extends ContainerReference {
  batchId: string;
}

export interface ChangeContainerModelCommand extends EditContainerCommand {
  modelId: string;
}

export type ContainerOperationError =
  | { code: 'BATCH_NOT_OPEN'; batchId: string }
  | { code: 'INVALID_DIRECTION'; directionId: string }
  | { code: 'INVALID_MODEL'; modelId: string }
  | { code: 'CONTAINER_NUMBER_EXHAUSTED' }
  | { code: 'STATE_CHANGED'; containerId: string }
  | { code: 'CONTAINER_NOT_OPEN'; containerId: string }
  | { code: 'EMPTY_CONTAINER'; containerId: string }
  | { code: 'CONTAINER_NOT_EMPTY' | 'TARE_NUMBER_REQUIRED'; containerId: string }
  | { code: 'INVALID_CONTAINER_WEIGHT'; containerId: string }
  | { code: 'PLACEMENT_NOT_FOUND'; shipmentId: string }
  | { code: 'PLACEMENT_WEIGHT_UNKNOWN'; shipmentId: string }
  | { code: 'INCOMPATIBLE_CONTAINER'; containerId: string }
  | { code: 'CAPACITY_EXCEEDED'; containerId: string; projectedGrossWeightGrams: number; maxGrossWeightGrams: number };

export type ContainerOperationResult = Result<{ containers: readonly ContainerSummary[] }, ContainerOperationError>;

export type GetBatchResult = Result<BatchSnapshot, { code: 'BATCH_NOT_FOUND'; batchId: string }>;

export type LookupError =
  | { code: 'INVALID_BARCODE' }
  | { code: 'SOURCE_UNAVAILABLE' }
  | { code: 'SHIPMENT_NOT_FOUND'; barcode: string };

export type RegisterShipmentError = Exclude<LookupError, { code: 'SHIPMENT_NOT_FOUND' }>
  | { code: 'CONFIRMATION_REQUIRED' }
  | { code: 'INVALID_FIELDS'; fields: readonly (keyof EditableShipmentFields)[] };

export type RegisterShipmentResult = Result<{ shipment: ShipmentCard; created: boolean }, RegisterShipmentError>;

export type PlacementError =
  | { code: 'SOURCE_UNAVAILABLE' }
  | { code: 'SHIPMENT_NOT_FOUND'; shipmentId: string }
  | { code: 'INVALID_FIELDS'; fields: readonly (keyof EditableShipmentFields)[] }
  | { code: 'SOURCE_CONFLICT'; conflicts: readonly SourceConflict[] }
  | { code: 'NOT_READY'; reason: 'STORAGE_ACTIVE' | 'STORAGE_END_UNKNOWN' | 'SOURCE_NOT_READY' | 'OPERATION_CANCELLED' | 'INCOMING_OPERATION_REQUIRED' | 'MANUAL_REGISTRATION_UNVERIFIED' }
  | { code: 'BATCH_NOT_OPEN'; batchId: string }
  | { code: 'ROUTE_NOT_FOUND'; destinationPostalCode: string }
  | { code: 'ALREADY_PLACED'; placement: Placement }
  | { code: 'NO_COMPATIBLE_CONTAINER'; directionId: string }
  | {
      code: 'CAPACITY_EXCEEDED';
      containerId: string;
      projectedGrossWeightGrams: number;
      maxGrossWeightGrams: number;
    }
  | { code: 'STATE_CHANGED'; entity: 'shipment' | 'container' };

export type LookupShipmentResult = Result<
  { shipment: ShipmentCard; conflicts: readonly SourceConflict[];
    preparationIssue?: Extract<PlacementError, { code: 'NOT_READY' | 'ROUTE_NOT_FOUND' | 'SOURCE_CONFLICT' | 'SOURCE_UNAVAILABLE' }> },
  LookupError
>;

export type PreparePlacementResult = Result<
  { container: ContainerSummary; projectedGrossWeightGrams: number },
  PlacementError
>;

export type ConfirmPlacementResult = Result<
  { placement: Placement; container: ContainerSummary },
  PlacementError
>;

export interface AssemblyService extends DispatchService {
  getPreassignments(command: GetBatchCommand): Promise<readonly PlacementPreassignment[]>;
  openContainer(command: OpenContainerCommand): Promise<ContainerOperationResult>;
  movePlacement(command: MovePlacementCommand): Promise<ContainerOperationResult>;
  removePlacement(command: RemovePlacementCommand): Promise<ContainerOperationResult>;
  closeContainer(command: CloseContainerCommand): Promise<ContainerOperationResult>;
  changeContainerModel(command: ChangeContainerModelCommand): Promise<ContainerOperationResult>;
  deleteEmptyContainer(command: EditContainerCommand): Promise<ContainerOperationResult>;
  getBatch(command: GetBatchCommand): Promise<GetBatchResult>;
  lookupShipment(command: LookupShipmentCommand): Promise<LookupShipmentResult>;
  registerShipment(command: RegisterShipmentCommand): Promise<RegisterShipmentResult>;
  saveShipmentData(command: SaveShipmentDataCommand): Promise<SaveShipmentDataResult>;
  preparePlacement(command: PreparePlacementCommand): Promise<PreparePlacementResult>;
  confirmPlacement(command: ConfirmPlacementCommand): Promise<ConfirmPlacementResult>;
}
