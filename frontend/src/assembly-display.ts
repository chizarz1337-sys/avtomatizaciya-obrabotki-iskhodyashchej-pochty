import type { EditableShipmentFields, LookupError, PlacementError, RegisterShipmentError } from '../../common/assembly.ts';
import { demoAssembly } from '../../common/assembly.fixtures.ts';

export const sourceLabels = { registration: 'Регистрация', incoming: 'Входящая почта', manual: 'Ручной ввод' };
export const typeLabels = { accepted: 'Принятое', forwarded: 'Досылаемое', returned: 'Возвращаемое', unverified: 'Неподтверждённое' };
export const fieldLabels = {
  reason: 'основание изменения срока',
  kind: 'Вид отправления', destinationPostalCode: 'Индекс назначения', weightGrams: 'Масса, г',
  type: 'Тип отправления', storageEndsAt: 'Срок хранения', readiness: 'Готовность к отправке',
};

export function formatReadiness(value: string | number | null) {
  if (value === 'ready') return 'готово';
  if (value === 'not-ready') return 'не готово';
  return value ?? 'нет данных';
}

const number = new Intl.NumberFormat('ru-RU');
export const formatMass = (grams: number) => `${number.format(grams)} г`;
export const formatPercent = (percent: number) => `${number.format(percent)}%`;
export const directionName = (id: string) => demoAssembly.directions.find((item) => item.id === id)?.name ?? id;
export const storageError = 'Не удалось обратиться к хранилищу. Повторите действие.';

export function shipmentError(error: LookupError | PlacementError | RegisterShipmentError): string {
  switch (error.code) {
    case 'INVALID_BARCODE': return 'Неверный формат ШИ. Проверьте номер и повторите ввод.';
    case 'SHIPMENT_NOT_FOUND': return 'Отправление не найдено. Проверьте ШИ и повторите поиск.';
    case 'SOURCE_UNAVAILABLE': return 'Источник данных недоступен. Повторите поиск.';
    case 'CONFIRMATION_REQUIRED': return 'Подтвердите введённые данные.';
    case 'INVALID_FIELDS': return 'Проверьте поля: ' + error.fields.map((field) => fieldLabels[field]).join(', ') + '.';
    case 'SOURCE_CONFLICT': return 'В источниках расходятся данные о готовности. Уточните их перед вложением.';
    case 'NOT_READY':
      switch (error.reason) {
        case 'STORAGE_ACTIVE': return 'Срок хранения ещё не истёк.';
        case 'STORAGE_END_UNKNOWN': return 'Срок хранения неизвестен. Уточните данные.';
        case 'SOURCE_NOT_READY': return 'Источник сообщает, что отправление не готово.';
        case 'OPERATION_CANCELLED': return 'Операция отменена. Подтверждённого основания для отправки нет.';
        case 'INCOMING_OPERATION_REQUIRED': return 'Во входящей почте нет действующей операции для этого отправления.';
        case 'MANUAL_REGISTRATION_UNVERIFIED': return 'Для вложения нужно подтверждение готовности от источника. Повторите поиск, когда данные обновятся.';
      }
    case 'BATCH_NOT_OPEN': return 'Партия закрыта или отсутствует.';
    case 'ROUTE_NOT_FOUND': return `Для индекса ${error.destinationPostalCode} нет направления.`;
    case 'ALREADY_PLACED': return `Отправление уже вложено в ёмкость ${error.placement.containerId}.`;
    case 'NO_COMPATIBLE_CONTAINER': return `Нет открытой совместимой ёмкости: ${directionName(error.directionId)}.`;
    case 'CAPACITY_EXCEEDED': return `Переполнение ёмкости ${error.containerId}: ${formatMass(error.projectedGrossWeightGrams)} при лимите ${formatMass(error.maxGrossWeightGrams)}.`;
    case 'STATE_CHANGED': return 'Карточка или ёмкость изменились. Проверьте данные и повторите подбор.';
  }
}

export type ShipmentDraft = Record<keyof EditableShipmentFields, string>;

// Подсказки формата прямо под полями вместо системных «пузырей» браузера.
export function editableFieldErrors(draft: ShipmentDraft): Partial<Record<keyof EditableShipmentFields, string>> {
  const errors: Partial<Record<keyof EditableShipmentFields, string>> = {};
  if (!draft.kind.trim()) errors.kind = 'Укажите вид отправления.';
  if (!/^\d{6}$/.test(draft.destinationPostalCode.trim())) errors.destinationPostalCode = 'Индекс — шесть цифр, например 101000.';
  const weight = Number(draft.weightGrams);
  if (!draft.weightGrams.trim() || !Number.isSafeInteger(weight) || weight <= 0) {
    errors.weightGrams = 'Масса — целое число граммов больше нуля.';
  }
  return errors;
}
