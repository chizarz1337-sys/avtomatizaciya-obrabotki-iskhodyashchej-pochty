import type { ContainerReference } from './assembly.ts';

export interface DocumentPlace {
  containerId: string;
  revision: number;
  directionId: string;
  directionName: string;
  // Индекс направления для печати «В адрес» по образцу; старые снимки могут не содержать поле.
  destinationPostalCode?: string;
  modelId?: string;
  modelName: string;
  groups: readonly string[];
  contentGroups?: readonly string[];
  grossWeightGrams: number;
  shipmentCount: number;
  shipmentBarcodes?: readonly string[];
  tareNumber?: string;
  sealNumber?: string;
  // Печатаемые реквизиты ярлыка по образцу: категория ёмкости и отметки из классификации.
  // Старые снимки могут не содержать эти поля.
  category?: string;
  marks?: readonly string[];
  // Ненулевые канонические виды вложений — вход классификации по содержимому (D-22).
  kinds?: readonly string[];
}

interface DocumentHeader {
  id: string;
  batchId: string;
  version: number;
  createdAt: string;
  origin: string;
}

export interface RouteManifestDetails {
  exchangeBoxes: number;
  exchangeBags: number;
  departedAt: string;
  escort: string;
  credential: string;
  dispatchSeal: string;
}

export interface RouteManifestDraft {
  id: string;
  routeId: string;
  name: string;
  latestVersion: number;
  places: readonly { containerId: string; revision: number; applicableColumns: readonly number[] }[];
}

export interface SaveRouteManifestCommand {
  batchId: string;
  routeId: string;
  expectedVersion: number;
  places: readonly { containerId: string; revision: number; column?: number }[];
  details: RouteManifestDetails;
}

export interface RelatedManifestForms {
  f23ByExchangePoint: readonly { exchangePointId: string; placeIds: readonly string[] }[];
  f16ByGroup: readonly { exchangePointId: string; groupId: string; shipmentIds: readonly string[] }[];
}

export interface ManifestOpenGroup {
  exchangePointId: string;
  groupId: string;
  shipments: readonly { id: string; weightGrams: number }[];
}

export type DispatchDocument = DocumentHeader & (
  | { kind: 'label'; place: DocumentPlace }
  | { kind: 'manifest'; places: readonly DocumentPlace[]; grossWeightGrams: number; shipmentCount: number;
      route?: { id: string; details: RouteManifestDetails; relatedForms?: RelatedManifestForms;
        openGroups?: readonly ManifestOpenGroup[];
        assignments: readonly { containerId: string; exchangePointId: string; column: number }[] } }
);

export interface DocumentReference {
  documentId: string;
  version: number;
}

export type PrintOutcome = 'printed' | 'cancelled' | 'failed';

export interface PrintAttempt extends DocumentReference {
  id: string;
  startedAt: string;
  status: 'pending' | PrintOutcome;
  finishedAt?: string;
}

export interface DocumentRecord {
  snapshot: DispatchDocument;
  current: boolean;
  printed: boolean;
  attempts: readonly PrintAttempt[];
}

export interface DispatchBlocker {
  code: 'EMPTY_BATCH' | 'CONTAINER_OPEN' | 'DOCUMENT_MISSING' | 'PRINT_REQUIRED' | 'MANIFEST_DATA' | 'MANIFEST_CATEGORY';
  containerId?: string;
  documentId?: string;
}

export interface DispatchRemainderItem {
  id: string;
  barcode: string;
  routeId: string;
  routeName: string;
  basis: string;
  shelf?: string;
  status: 'missing' | 'route_mismatch';
}

export type DispatchRemainder =
  | { status: 'unavailable' | 'stale' | 'partial'; checkedAt?: string }
  | { status: 'ready'; revision: number; checkedAt: string; snapshotKey: string;
      items: readonly DispatchRemainderItem[] };

export interface RemainderConfirmation {
  snapshotKey: string;
  reason?: string;
}

export interface TransferReceipt {
  id: string;
  batchId: string;
  transferredAt: string;
  documents: readonly DocumentReference[];
  remainderOverride?: { reason: string; revision: number; checkedAt: string;
    items: readonly DispatchRemainderItem[] };
}

export interface DispatchView {
  records: readonly DocumentRecord[];
  blockers: readonly DispatchBlocker[];
  routeDrafts?: readonly RouteManifestDraft[];
  transfer?: TransferReceipt;
  remainder?: DispatchRemainder;
}

export type DispatchError =
  | { code: 'BATCH_NOT_FOUND' | 'TRANSFERRED' | 'DOCUMENT_STALE' | 'ATTEMPT_NOT_FOUND'
    | 'ATTEMPT_FINISHED' | 'STATE_CHANGED' | 'INVALID_FILTER' | 'MANIFEST_FIELDS_INVALID' | 'MANIFEST_COLUMN_INVALID'
    | 'PLAN_UNAVAILABLE' | 'REMAINDER_UNRESOLVED' | 'REMAINDER_CHANGED' }
  | { code: 'NOT_READY'; blockers: readonly DispatchBlocker[] };

export type DispatchResult<T> = { ok: true; value: T } | { ok: false; error: DispatchError };

export interface ArchiveQuery {
  containerId?: string;
  manifestNumber?: string;
  directionId?: string;
  routeId?: string;
  kind?: DispatchDocument['kind'];
  from?: string;
  to?: string;
  offset?: number;
  limit?: number;
}

export interface DispatchService {
  getDispatch(batchId: string): Promise<DispatchResult<DispatchView>>;
  generateDocuments(batchId: string): Promise<DispatchResult<DispatchView>>;
  saveRouteManifest(command: SaveRouteManifestCommand): Promise<DispatchResult<DispatchView>>;
  reopenForCorrection(batchId: string, container: ContainerReference): Promise<DispatchResult<DispatchView>>;
  startPrint(reference: DocumentReference): Promise<DispatchResult<PrintAttempt>>;
  finishPrint(attemptId: string, outcome: PrintOutcome): Promise<DispatchResult<PrintAttempt>>;
  searchArchive(query: ArchiveQuery): Promise<DispatchResult<{ records: readonly (DocumentRecord & {
    transfer?: TransferReceipt;
    includedInTransfer: boolean;
  })[]; total: number }>>;
  transferBatch(batchId: string, expectedDocuments?: readonly DocumentReference[],
    remainderConfirmation?: RemainderConfirmation): Promise<DispatchResult<TransferReceipt>>;
}
