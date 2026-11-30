import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type {
  EditableShipmentFields, OperatorConfirmation, ShipmentCard, ShipmentReadinessStatus, ShipmentType, SourceConflict,
} from '../../common/assembly.ts';
import { editableFieldErrors, fieldLabels, formatReadiness, sourceLabels, typeLabels } from './assembly-display.ts';

export function ShipmentDataDialog({ card, conflicts, busy, onSave, onCancel }: {
  card: ShipmentCard;
  conflicts: readonly SourceConflict[];
  busy: boolean;
  onSave: (verified: EditableShipmentFields, confirmation: Omit<OperatorConfirmation, 'confirmedAt'> | null) => void;
  onCancel: () => void;
}) {
  const [kind, setKind] = useState(card.fields.kind ?? '');
  const [postalCode, setPostalCode] = useState(card.fields.destinationPostalCode ?? '');
  const [weight, setWeight] = useState(String(card.fields.weightGrams ?? ''));
  const hasStorageDeadline = card.type === 'accepted' && Boolean(card.storageEndsAt || card.operatorConfirmation?.storageEndsAt);
  const [readiness, setReadiness] = useState<'' | ShipmentReadinessStatus>(
    hasStorageDeadline && card.operatorConfirmation?.readiness === 'ready' ? '' : card.operatorConfirmation?.readiness ?? '',
  );
  const [reason, setReason] = useState(card.operatorConfirmation?.reason ?? '');
  const [type, setType] = useState<'' | ShipmentType>(card.operatorConfirmation?.type ?? '');
  const [storage, setStorage] = useState(card.operatorConfirmation?.storageEndsAt ?? '');
  const [errors, setErrors] = useState<Partial<Record<keyof EditableShipmentFields, string>>>({});
  const [storageHint, setStorageHint] = useState<string>();
  const firstInput = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLElement>(null);
  useEffect(() => { firstInput.current?.focus(); }, []);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCancel();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = dialog.current?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href]',
      );
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
    // Диалог живёт один цикл открытия, обработчик замыкает текущий onCancel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = editableFieldErrors({ kind, destinationPostalCode: postalCode, weightGrams: weight });
    const storageProblem = storage.trim() && !Number.isFinite(Date.parse(storage.trim()))
      ? 'Срок — дата в формате ISO, например 2026-11-28T18:00:00+03:00.' : undefined;
    setErrors(next);
    setStorageHint(storageProblem);
    if (Object.keys(next).length || storageProblem) return;
    const confirmation: Omit<OperatorConfirmation, 'confirmedAt'> = {};
    if (readiness) confirmation.readiness = readiness;
    if (readiness === 'ready' || storage.trim()) {
      if (!reason.trim()) return;
      confirmation.reason = reason.trim();
    }
    if (type) confirmation.type = type;
    if (storage.trim()) confirmation.storageEndsAt = storage.trim();
    onSave(
      { kind, destinationPostalCode: postalCode, weightGrams: Number(weight) },
      Object.keys(confirmation).length ? confirmation : null,
    );
  }

  return (
    <div className="modal-backdrop">
      <section ref={dialog} role="dialog" aria-modal="true" aria-labelledby="shipment-data-title" className="modal">
        <header className="modal-head">
          <div>
            <h2 id="shipment-data-title">Данные отправления</h2>
            <p className="barcode muted">{card.barcode}</p>
          </div>
          <button type="button" className="icon-button" aria-label="Закрыть" title="Закрыть" onClick={onCancel}>
            <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"
              strokeWidth="1.8" strokeLinecap="round">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </header>
        <div className="modal-body">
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
                  ? `срок: ${card.operatorConfirmation.previousStorageEndsAt ?? 'неизвестен'} → ${card.operatorConfirmation.storageEndsAt ?? 'нет'} · ` : ''}
                {card.operatorConfirmation.reason && `${card.operatorConfirmation.reason} · `}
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
          <form id="shipment-data-form" onSubmit={submit} noValidate>
            <fieldset disabled={busy}>
              <div className="fields">
                <label>Вид отправления
                  <input ref={firstInput} value={kind} aria-invalid={errors.kind ? true : undefined}
                    onChange={(event) => { setKind(event.target.value); setErrors((current) => ({ ...current, kind: undefined })); }} required />
                  {errors.kind && <span className="field-error">{errors.kind}</span>}
                </label>
                <label>Индекс назначения
                  <input value={postalCode} inputMode="numeric" aria-invalid={errors.destinationPostalCode ? true : undefined}
                    onChange={(event) => { setPostalCode(event.target.value); setErrors((current) => ({ ...current, destinationPostalCode: undefined })); }} required />
                  {errors.destinationPostalCode && <span className="field-error">{errors.destinationPostalCode}</span>}
                </label>
                <label>Масса, г
                  <input type="number" min={1} value={weight} aria-invalid={errors.weightGrams ? true : undefined}
                    onChange={(event) => { setWeight(event.target.value); setErrors((current) => ({ ...current, weightGrams: undefined })); }} required />
                  {errors.weightGrams && <span className="field-error">{errors.weightGrams}</span>}
                </label>
                <label>Готовность к отправке
                  <select value={readiness} onChange={(event) => setReadiness(event.target.value as '' | ShipmentReadinessStatus)}>
                    <option value="">как в источниках</option>
                    {!hasStorageDeadline && <option value="ready">подтверждаю: готово</option>}
                    <option value="not-ready">подтверждаю: не готово</option>
                    <option value="cancelled">подтверждаю: отменено</option>
                  </select>
                </label>
                {(readiness === 'ready' || storage.trim()) && <label>Основание подтверждения
                  <input value={reason} onChange={(event) => setReason(event.target.value)} required />
                </label>}
                <label>Тип отправления
                  <select value={type} onChange={(event) => setType(event.target.value as '' | ShipmentType)}>
                    <option value="">как в источниках</option>
                    <option value="accepted">принятое</option>
                    <option value="forwarded">досылаемое</option>
                    <option value="returned">возвращаемое</option>
                  </select>
                </label>
                <label>Уточнить срок хранения (ISO, пусто — как в источниках)
                  <input value={storage} placeholder="2026-11-28T18:00:00+03:00"
                    aria-invalid={storageHint ? true : undefined}
                    onChange={(event) => { setStorage(event.target.value); setStorageHint(undefined); }} />
                  {storageHint && <span className="field-error">{storageHint}</span>}
                </label>
                {hasStorageDeadline && <p className="muted">Действующий срок блокирует вложение. При возврате или досыле проверьте операцию входящей почты.</p>}
              </div>
            </fieldset>
          </form>
        </div>
        <footer className="modal-actions">
          <button type="button" className="secondary" disabled={busy} onClick={onCancel}>Отмена</button>
          <button type="submit" form="shipment-data-form" disabled={busy || (readiness === 'ready' || Boolean(storage.trim())) && !reason.trim()}>
            {busy ? 'Сохраняем…' : 'Сохранить изменения'}
          </button>
        </footer>
      </section>
    </div>
  );
}
