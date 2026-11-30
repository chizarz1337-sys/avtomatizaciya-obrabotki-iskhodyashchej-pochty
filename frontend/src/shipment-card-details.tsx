import type { LookupShipmentResult, ShipmentCard } from '../../common/assembly.ts';
import { fieldLabels, formatReadiness, shipmentError, sourceLabels, typeLabels } from './assembly-display.ts';
import { formatOfficeTime } from './office-time.ts';

type Card = Extract<LookupShipmentResult, { ok: true }>['value'];

function sourceTime(value: string) {
  // A date without an offset cannot be interpreted as an exact time at the office.
  return /T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value))
    ? formatOfficeTime(value)
    : value;
}

export function ShipmentCardDetails({ card, draftPostalCode }: { card: Card; draftPostalCode: string }) {
  const { shipment, conflicts, preparationIssue } = card;
  const { incomingOperation, manualRegistration, storageEndsAt } = shipment;
  const showIssue = preparationIssue && (preparationIssue.code !== 'ROUTE_NOT_FOUND'
    || draftPostalCode.trim() === preparationIssue.destinationPostalCode);

  return <section className="shipment-summary" aria-label="Карточка отправления">
    <div className="shipment-summary-head">
      <h3>{typeLabels[shipment.type]} отправление</h3>
    </div>
    <div className="chip-row">
      <span className="chip">{shipment.sources.map((source) => sourceLabels[source]).join(' · ')}</span>
      {shipment.dataset === 'synthetic-import' && <span className="chip">демо-данные</span>}
      {storageEndsAt && shipment.type === 'accepted' && (
        <span className="chip">хранение до {sourceTime(storageEndsAt)}</span>
      )}
      {incomingOperation && <span className="chip">
        {incomingOperation.type === 'forwarded'
          ? `досыл → ${incomingOperation.destinationPostalCode}` : 'возврат'}
      </span>}
      {manualRegistration && <span className="chip">ручная регистрация</span>}
    </div>
    {showIssue && <p className="notice info" role="status">{shipmentError(preparationIssue)}</p>}
    {!preparationIssue && shipment.operatorConfirmation?.readiness === 'ready' && <p className="notice info">
      Готовность подтверждена оператором{shipment.operatorConfirmation.reason && ` · ${shipment.operatorConfirmation.reason}`}
    </p>}
    {shipment.operatorConfirmation?.storageEndsAt && <p className="muted">
      Срок уточнён до {sourceTime(shipment.operatorConfirmation.storageEndsAt)}
      {' · '}{shipment.operatorConfirmation.reason}
    </p>}
    {conflicts.length > 0 && (
      <div className="notice conflict">
        <strong>Расхождения в данных</strong>
        <ul>{conflicts.map(({ field, values }) => (
          <li key={field}>{fieldLabels[field]}: {values.map(({ source, value }) =>
            `${sourceLabels[source]} — ${field === 'readiness' ? formatReadiness(value) : value ?? 'нет данных'}`).join('; ')}</li>
        ))}</ul>
      </div>
    )}
  </section>;
}

export function ConfirmedForwardingIndex({ shipment }: { shipment: ShipmentCard }) {
  const operation = shipment.incomingOperation;
  const confirmedIndex = shipment.fields.destinationPostalCode;
  if (operation?.type !== 'forwarded' || confirmedIndex == null || confirmedIndex === operation.destinationPostalCode) {
    return null;
  }
  return <p className="muted">
    Индекс операции: {operation.destinationPostalCode} · Индекс вложения: {confirmedIndex}
  </p>;
}
