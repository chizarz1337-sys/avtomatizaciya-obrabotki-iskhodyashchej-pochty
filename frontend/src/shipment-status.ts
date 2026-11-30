import type { BatchSnapshot, LookupShipmentResult } from '../../common/assembly.ts';
import type { DispatchView } from '../../common/documents.ts';

export type Card = Extract<LookupShipmentResult, { ok: true }>['value'];

export const shipmentSteps = ['Найдено', 'Проверено', 'Вложено', 'Ёмкость закрыта'] as const;

export interface FlowState { step: number; hint: string }

function notReadyHint(reason: string): string {
  switch (reason) {
    case 'STORAGE_ACTIVE': return 'На хранении: срок ещё не истёк. Дождитесь окончания или уточните срок в «Открыть данные».';
    case 'STORAGE_END_UNKNOWN': return 'Срок хранения неизвестен. Уточните его в «Открыть данные».';
    case 'SOURCE_NOT_READY': return 'Источник сообщает «не готово». Подтвердите готовность в «Открыть данные» или дождитесь сигнала.';
    case 'OPERATION_CANCELLED': return 'Операция отменена: подтверждённого основания нет. Подтвердите готовность в «Открыть данные».';
    case 'INCOMING_OPERATION_REQUIRED': return 'Нет действующей операции входящей почты. Проверьте основание в «Открыть данные».';
    default: return 'Отправление не готово к вложению.';
  }
}

export function deriveShipmentStatus({ card, batch, offerOpen }: {
  card: Card;
  batch?: BatchSnapshot;
  offerOpen: boolean;
}): FlowState {
  const host = batch?.containers.find(({ placements }) => placements.some(({ shipmentId }) => shipmentId === card.shipment.id));
  if (host) {
    return host.status === 'open'
      ? { step: 2, hint: `Проверьте состав ёмкости ${host.id} и закройте её.` }
      : { step: 3, hint: 'Ёмкость закрыта: сформируйте ярлык и накладные в «Документах партии».' };
  }
  if (offerOpen) return { step: 1, hint: 'Подтвердите вложение в предложенную ёмкость.' };
  if (card.preparationIssue?.code === 'SOURCE_UNAVAILABLE') {
    return { step: 0, hint: 'Часть источников недоступна. Повторите поиск перед вложением.' };
  }
  if (card.shipment.type === 'unverified') {
    return { step: 0, hint: 'Ручная регистрация: подтвердите готовность в «Открыть данные».' };
  }
  if (card.preparationIssue?.code === 'SOURCE_CONFLICT') {
    return { step: 0, hint: 'Источники спорят: разрешите расхождение в «Открыть данные».' };
  }
  if (card.preparationIssue?.code === 'NOT_READY') {
    return { step: 0, hint: notReadyHint(card.preparationIssue.reason) };
  }
  if (card.preparationIssue?.code === 'ROUTE_NOT_FOUND') {
    return { step: 0, hint: `Для этого вида и индекса ${card.preparationIssue.destinationPostalCode} нет маршрута. Проверьте данные.` };
  }
  if (card.conflicts.length) return { step: 0, hint: 'Проверьте спорные поля в форме подбора или «Открыть данные».' };
  return { step: 1, hint: 'Подберите ёмкость и подтвердите вложение.' };
}

export function deriveBatchFlow(batch: BatchSnapshot): FlowState & { summary: string } {
  const open = batch.containers.filter(({ status }) => status === 'open');
  const closed = batch.containers.filter(({ status }) => status === 'closed');
  const placements = closed.reduce((sum, { placements: items }) => sum + items.length, 0);
  const summary = `Ёмкости: открыто ${open.length} · закрыто ${closed.length} · вложений в закрытых ${placements}`;
  if (batch.status !== 'open') return { step: 1, summary, hint: 'Партия закрыта.' };
  if (open.some(({ placements: items }) => items.length)) {
    return { step: 1, summary, hint: 'Закройте непустые ёмкости — затем появятся документы.' };
  }
  if (closed.length) return { step: 1, summary, hint: 'Сформируйте ярлыки и накладные в «Документах партии».' };
  return { step: 0, summary, hint: 'Вложите отправления в ёмкости.' };
}

export function deriveDocumentsAction(view: DispatchView): string {
  if (view.transfer) return 'Партия передана на вывоз.';
  const first = (code: string) => view.blockers.find((blocker) => blocker.code === code);
  const open = first('CONTAINER_OPEN');
  if (open) return `Закройте ёмкость ${open.containerId ?? ''}.`;
  const category = first('MANIFEST_CATEGORY');
  if (category) return `Укажите графу накладной для ёмкости ${category.containerId ?? ''}.`;
  const manifestData = first('MANIFEST_DATA');
  if (manifestData) return `Заполните реквизиты накладной${manifestData.containerId ? ` (ёмкость ${manifestData.containerId})` : ''}.`;
  if (first('EMPTY_BATCH')) return 'Вложите отправления — документов пока нет.';
  if (first('DOCUMENT_MISSING')) return 'Сформируйте ярлыки и маршрутные накладные.';
  const prints = view.blockers.filter((blocker) => blocker.code === 'PRINT_REQUIRED').length;
  if (prints) return `Напечатайте документы и подтвердите результат: осталось ${prints}.`;
  const remainder = view.remainder;
  if (remainder && remainder.status !== 'ready') return 'Обновите сверку остатка перед вывозом.';
  if (remainder?.status === 'ready' && remainder.items.length) return 'Сверьте остаток и укажите причину вывоза.';
  return 'Комплект готов: передайте партию на вывоз.';
}
