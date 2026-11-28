import type { DispatchBlocker, DispatchError, DispatchDocument, PrintAttempt, PrintOutcome, TransferReceipt } from '../../common/documents.ts';

const officeTime = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Moscow',
});
export const formatOfficeTime = (value: string) => officeTime.format(new Date(value)) + ' (МСК)';
export const documentTitle = (document: DispatchDocument) =>
  document.kind === 'label' ? 'Ярлык' : 'Накладная ф. 23-а';

export const outcomeLabels = {
  printed: 'Напечатано',
  cancelled: 'Отмена',
  failed: 'Ошибка печати',
} satisfies Record<PrintOutcome, string>;

export function errorMessage(error: DispatchError) {
  switch (error.code) {
    case 'BATCH_NOT_FOUND': return 'Партия не найдена.';
    case 'TRANSFERRED': return 'Партия передана. Документы доступны для просмотра.';
    case 'DOCUMENT_STALE': return 'Версия устарела. Сформируйте актуальные документы.';
    case 'ATTEMPT_NOT_FOUND': return 'Попытка печати не найдена.';
    case 'ATTEMPT_FINISHED': return 'Результат попытки уже зарегистрирован.';
    case 'STATE_CHANGED': return 'Данные изменились. Проверьте актуальный состав и подтвердите действие заново.';
    case 'INVALID_FILTER': return 'Проверьте даты и параметры поиска.';
    case 'MANIFEST_FIELDS_INVALID': return 'Проверьте количества обменной тары и время отправления.';
    case 'MANIFEST_COLUMN_INVALID': return 'Подтвердите одну из допустимых граф для каждой ёмкости.';
    case 'NOT_READY': return 'Партия пока не готова к передаче.';
  }
}

export function blockerMessage(blocker: DispatchBlocker) {
  switch (blocker.code) {
    case 'EMPTY_BATCH': return 'В партии пока нет вложений.';
    case 'CONTAINER_OPEN': return `Закройте ёмкость ${blocker.containerId}.`;
    case 'DOCUMENT_MISSING': return `Сформируйте документ ${blocker.documentId}.`;
    case 'PRINT_REQUIRED': return `Подтвердите печать ${blocker.documentId}.`;
    case 'MANIFEST_DATA': return `Уточните маршрут и массу ёмкости ${blocker.containerId}.`;
    case 'MANIFEST_CATEGORY': return `Уточните категорию ёмкости ${blocker.containerId} для ф. 23-а.`;
  }
}

export function PrintHistory({ attempts }: { attempts: readonly PrintAttempt[] }) {
  if (!attempts.length) return <p className="muted">Попыток печати ещё нет.</p>;
  return (
    <details className="container-controls">
      <summary>История попыток: {attempts.length}</summary>
      <ol>{attempts.map(({ id, status, startedAt, finishedAt }) => <li key={id}>
        {status === 'pending' ? 'Результат не указан' : outcomeLabels[status]}
        {' · '}{formatOfficeTime(finishedAt ?? startedAt)}
      </li>)}</ol>
    </details>
  );
}

export function TransferDetails({ receipt }: { receipt: TransferReceipt }) {
  return <p role="status" className="notice success">
    Партия передана · <strong>{receipt.id}</strong> · {formatOfficeTime(receipt.transferredAt)}
  </p>;
}
