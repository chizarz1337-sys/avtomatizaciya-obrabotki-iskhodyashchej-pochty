import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type {
  EditableShipmentFields, OperatorConfirmation, ShipmentCard, ShipmentReadinessStatus, ShipmentType, SourceConflict,
} from '../../common/assembly.ts';
import { fieldLabels, formatReadiness, sourceLabels, typeLabels } from './assembly-display.ts';

export function ShipmentDataDialog({ card, conflicts, busy, onSave, onCancel }: {
  card: ShipmentCard;
  conflicts: readonly SourceConflict[];
  busy: boolean;
  onSave: (verified: EditableShipmentFields, confirmation?: Omit<OperatorConfirmation, 'confirmedAt'>) => void;
  onCancel: () => void;
}) {
  const [kind, setKind] = useState(card.fields.kind ?? '');
  const [postalCode, setPostalCode] = useState(card.fields.destinationPostalCode ?? '');
  const [weight, setWeight] = useState(String(card.fields.weightGrams ?? ''));
  const [readiness, setReadiness] = useState<'' | ShipmentReadinessStatus>(card.operatorConfirmation?.readiness ?? '');
  const [type, setType] = useState<'' | ShipmentType>(card.operatorConfirmation?.type ?? '');
  const [storage, setStorage] = useState(card.operatorConfirmation?.storageEndsAt ?? '');
  const firstInput = useRef<HTMLInputElement>(null);
  useEffect(() => { firstInput.current?.focus(); }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const confirmation: Omit<OperatorConfirmation, 'confirmedAt'> = {};
    if (readiness) confirmation.readiness = readiness;
    if (type) confirmation.type = type;
    if (storage.trim()) confirmation.storageEndsAt = storage.trim();
    onSave(
      { kind, destinationPostalCode: postalCode, weightGrams: Number(weight) },
      Object.keys(confirmation).length ? confirmation : undefined,
    );
  }

  return (
    <div className="modal-backdrop" onKeyDown={(event) => { if (event.key === 'Escape') onCancel(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="shipment-data-title" className="modal">
        <h3 id="shipment-data-title">Данные отправления <span className="barcode">{card.barcode}</span></h3>
        <dl className="label-fields shipment-data">
          <dt>Тип</dt><dd>{typeLabels[card.type]}</dd>
          <dt>Источники</dt><dd>{card.sources.map((source) => sourceLabels[source]).join(' · ')}</dd>
          <dt>Срок хранения</dt><dd>{card.storageEndsAt ?? 'нет данных'}</dd>
          <dt>Операция входящей почты</dt>
          <dd>{card.incomingOperation
            ? `${card.incomingOperation.type === 'forwarded'
              ? `досыл на индекс ${card.incomingOperation.destinationPostalCode}` : 'возврат'} · ${card.incomingOperation.occurredAt}`
            : 'нет'}</dd>
          {card.manualRegistration && <>
            <dt>Ручная регистрация</dt>
            <dd>{card.manualRegistration.originalBarcode} · {card.manualRegistration.confirmedAt}</dd>
          </>}
          {card.operatorConfirmation && <>
            <dt>Подтверждено оператором</dt>
            <dd>
              {card.operatorConfirmation.readiness ? `готовность: ${formatReadiness(card.operatorConfirmation.readiness)}; ` : ''}
              {card.operatorConfirmation.type ? `тип: ${typeLabels[card.operatorConfirmation.type]}; ` : ''}
              {card.operatorConfirmation.storageEndsAt !== undefined
                ? `срок: ${card.operatorConfirmation.storageEndsAt ?? 'нет'}; ` : ''}
              {card.operatorConfirmation.confirmedAt}
            </dd>
          </>}
        </dl>
        {conflicts.length > 0 && (
          <div className="notice conflict">
            <strong>Значения источников</strong>
            <ul>{conflicts.map(({ field, values }) => (
              <li key={field}>{fieldLabels[field]}: {values.map(({ source, value }) =>
                `${sourceLabels[source]} — ${field === 'readiness' ? formatReadiness(value) : value ?? 'нет данных'}`).join('; ')}</li>
            ))}</ul>
          </div>
        )}
        <form onSubmit={submit}>
          <fieldset disabled={busy}>
            <div className="fields">
              <label>Вид отправления
                <input ref={firstInput} value={kind} onChange={(event) => setKind(event.target.value)} required />
              </label>
              <label>Индекс назначения
                <input value={postalCode} inputMode="numeric" onChange={(event) => setPostalCode(event.target.value)} required />
              </label>
              <label>Масса, г
                <input type="number" min={1} value={weight} onChange={(event) => setWeight(event.target.value)} required />
              </label>
              <label>Готовность к отправке
                <select value={readiness} onChange={(event) => setReadiness(event.target.value as '' | ShipmentReadinessStatus)}>
                  <option value="">как в источниках</option>
                  <option value="ready">подтверждаю: готово</option>
                  <option value="not-ready">подтверждаю: не готово</option>
                  <option value="cancelled">подтверждаю: отменено</option>
                </select>
              </label>
              <label>Тип отправления
                <select value={type} onChange={(event) => setType(event.target.value as '' | ShipmentType)}>
                  <option value="">как в источниках</option>
                  <option value="accepted">принятое</option>
                  <option value="forwarded">досылаемое</option>
                  <option value="returned">возвращаемое</option>
                </select>
              </label>
              <label>Срок хранения (ISO, пусто — как в источниках)
                <input value={storage} placeholder="2026-11-28T18:00:00+03:00"
                  onChange={(event) => setStorage(event.target.value)} />
              </label>
            </div>
            <div className="container-actions">
              <button type="submit">{busy ? 'Сохраняем…' : 'Сохранить изменения'}</button>
              <button type="button" className="secondary" onClick={onCancel}>Отмена</button>
            </div>
          </fieldset>
        </form>
      </section>
    </div>
  );
}