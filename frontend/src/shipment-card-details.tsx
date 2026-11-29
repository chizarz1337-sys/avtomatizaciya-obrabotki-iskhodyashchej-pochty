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
    <div className="shipment-meta">
      <p className="muted">Источники: {shipment.sources.map((source) => sourceLabels[source]).join(' · ')}</p>
      {shipment.dataset === 'synthetic-import' && (
        <p className="muted">Источник данных: синтетический набор для демо.</p>
      )}
      {storageEndsAt && shipment.type === 'accepted' && (
        <p className="muted">Окончание хранения по данным источника: {sourceTime(storageEndsAt)}</p>
      )}
      {incomingOperation && <p className="muted">
        Входящая почта: {incomingOperation.type === 'forwarded'
          ? `досыл на индекс ${incomingOperation.destinationPostalCode}` : 'возврат'}
        {' · '}{sourceTime(incomingOperation.occurredAt)}
      </p>}
      {manualRegistration && <p className="muted">
        Ручная регистрация подтверждена {sourceTime(manualRegistration.confirmedAt)}
      </p>}
    </div>
    {showIssue && <p className="notice info" role="status">{shipmentError(preparationIssue)}</p>}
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
