import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BatchSnapshot } from '../../common/assembly.ts';
import type { DispatchView } from '../../common/documents.ts';
import { deriveBatchFlow, deriveDocumentsAction, deriveShipmentStatus } from './shipment-status.ts';
import type { Card } from './shipment-status.ts';

const card: Card = {
  shipment: { id: 'demo-x', barcode: 'I000000000020', revision: 1, type: 'accepted',
    sources: ['registration'], fields: { kind: 'Посылка', destinationPostalCode: '000101', weightGrams: 100 },
    storageEndsAt: null },
  conflicts: [],
  preparationIssue: undefined,
};

const batch = (overrides: Partial<BatchSnapshot> = {}): BatchSnapshot => ({
  id: 'demo-batch', status: 'open',
  containers: [{ id: 'c-1', revision: 2, directionId: 'demo-north', batchId: 'demo-batch', modelId: 'demo-box',
    allowedGroups: ['ПО'], status: 'open', grossWeightGrams: 150, maxGrossWeightGrams: 10000, fillPercent: 1.5,
    placements: [{ shipmentId: 'demo-x', containerId: 'c-1', batchId: 'demo-batch', shipment: null }],
    shipmentCount: 1 } as unknown as BatchSnapshot['containers'][number]],
  ...overrides,
});

test('чистая карточка без вложения подсказывает подбор ёмкости', () => {
  assert.deepEqual(deriveShipmentStatus({ card, offerOpen: false }), { step: 1, hint: 'Подберите ёмкость и подтвердите вложение.' });
  assert.equal(deriveShipmentStatus({ card, offerOpen: true }).hint, 'Подтвердите вложение в предложенную ёмкость.');
});

test('вложение в открытую и закрытую ёмкость даёт разные шаги', () => {
  const openHost = deriveShipmentStatus({ card, batch: batch(), offerOpen: false });
  assert.equal(openHost.step, 2);
  assert.match(openHost.hint, /закройте её/i);
  const closedBatch = batch();
  closedBatch.containers[0].status = 'closed';
  const closedHost = deriveShipmentStatus({ card, batch: closedBatch, offerOpen: false });
  assert.equal(closedHost.step, 3);
});

test('блокирующие причины получают отдельную подсказку', () => {
  const conflict: Card = { ...card, preparationIssue: { code: 'SOURCE_CONFLICT', conflicts: [] } };
  assert.match(deriveShipmentStatus({ card: conflict, offerOpen: false }).hint, /Открыть данные/);
  const storage: Card = { ...card, preparationIssue: { code: 'NOT_READY', reason: 'STORAGE_ACTIVE' } };
  assert.match(deriveShipmentStatus({ card: storage, offerOpen: false }).hint, /хранении/i);
});

test('поток партии описывает следующий шаг по составу', () => {
  const openNonEmpty = deriveBatchFlow(batch());
  assert.match(openNonEmpty.hint, /Закройте непустые/);
  const readyDocs = batch();
  readyDocs.containers[0].status = 'closed';
  assert.match(deriveBatchFlow(readyDocs).hint, /Сформируйте ярлыки/);
  assert.match(deriveBatchFlow(batch({ containers: [] })).hint, /Вложите отправления/);
});

const dispatch = (overrides: Partial<DispatchView>): DispatchView =>
  ({ records: [], blockers: [], transfer: undefined, ...overrides }) as DispatchView;

test('панель документов называет одно ближайшее действие', () => {
  assert.equal(deriveDocumentsAction(dispatch({
    blockers: [{ code: 'CONTAINER_OPEN', containerId: 'c-1' }],
  })), 'Закройте ёмкость c-1.');
  assert.equal(deriveDocumentsAction(dispatch({
    blockers: [{ code: 'DOCUMENT_MISSING', documentId: 'd-1' }],
  })), 'Сформируйте ярлыки и маршрутные накладные.');
  assert.equal(deriveDocumentsAction(dispatch({
    blockers: [{ code: 'PRINT_REQUIRED', documentId: 'a' }, { code: 'PRINT_REQUIRED', documentId: 'b' }],
  })), 'Напечатайте документы и подтвердите результат: осталось 2.');
  assert.equal(deriveDocumentsAction(dispatch({})), 'Комплект готов: передайте партию на вывоз.');
  assert.equal(deriveDocumentsAction(dispatch({
    transfer: { id: 't', batchId: 'demo-batch', transferredAt: '', documents: [] },
  })), 'Партия передана на вывоз.');
});