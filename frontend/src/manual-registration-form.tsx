import { useState } from 'react';
import type { FormEvent } from 'react';
import type { EditableShipmentFields } from '../../common/assembly.ts';
import { demoAssembly } from '../../common/assembly.fixtures.ts';
import { editableFieldErrors } from './assembly-display.ts';

interface ManualRegistrationFormProps {
  busy: boolean;
  onSave(fields: EditableShipmentFields, confirmed: boolean): void;
  onCancel(): void;
}

export function ManualRegistrationForm({ busy, onSave, onCancel }: ManualRegistrationFormProps) {
  const [kind, setKind] = useState('');
  const [index, setIndex] = useState('');
  const [weight, setWeight] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<keyof EditableShipmentFields, string>>>({});
  const [confirmedError, setConfirmedError] = useState<string>();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = editableFieldErrors({ kind, destinationPostalCode: index, weightGrams: weight });
    setErrors(next);
    setConfirmedError(confirmed ? undefined : 'Отметьте подтверждение данных.');
    if (Object.keys(next).length || !confirmed) return;
    onSave({ kind, destinationPostalCode: index, weightGrams: Number(weight) }, confirmed);
  }

  return (
    <form className="details manual-registration" onSubmit={submit} noValidate>
      <h3>Ручная регистрация</h3>
      <fieldset disabled={busy}>
        <div className="fields">
          <label>Вид отправления
            <select name="manualKind" value={kind} aria-invalid={errors.kind ? true : undefined}
              onChange={(event) => { setKind(event.target.value); setErrors((current) => ({ ...current, kind: undefined })); }} required>
              <option value="">Выберите вид</option>
              {Object.keys(demoAssembly.groupsByKind).map((name) => <option key={name}>{name}</option>)}
            </select>
            {errors.kind && <span className="field-error">{errors.kind}</span>}
          </label>
          <label>Индекс назначения
            <input name="manualIndex" inputMode="numeric" pattern="[0-9]{6}" value={index}
              aria-invalid={errors.destinationPostalCode ? true : undefined}
              onChange={(event) => { setIndex(event.target.value); setErrors((current) => ({ ...current, destinationPostalCode: undefined })); }} required />
            {errors.destinationPostalCode && <span className="field-error">{errors.destinationPostalCode}</span>}
          </label>
          <label>Масса, г
            <input name="manualWeight" type="number" inputMode="numeric" min="1" step="1" value={weight}
              aria-invalid={errors.weightGrams ? true : undefined}
              onChange={(event) => { setWeight(event.target.value); setErrors((current) => ({ ...current, weightGrams: undefined })); }} required />
            {errors.weightGrams && <span className="field-error">{errors.weightGrams}</span>}
          </label>
        </div>
        <label className="registration-confirmation"><input name="manualConfirmed" type="checkbox" checked={confirmed}
          onChange={(event) => { setConfirmed(event.target.checked); setConfirmedError(undefined); }} required /> Подтверждаю введённые данные
          {confirmedError && <span className="field-error">{confirmedError}</span>}</label>
        <div className="registration-actions">
          <button type="submit">{busy ? 'Сохраняем…' : 'Зарегистрировать'}</button>
          <button type="button" onClick={onCancel}>Отмена</button>
        </div>
      </fieldset>
    </form>
  );
}
