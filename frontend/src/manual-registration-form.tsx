import { useState } from 'react';
import type { FormEvent } from 'react';
import type { EditableShipmentFields } from '../../common/assembly.ts';
import { demoAssembly } from '../../common/assembly.fixtures.ts';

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

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSave({ kind, destinationPostalCode: index, weightGrams: Number(weight) }, confirmed);
  }

  return (
    <form className="details manual-registration" onSubmit={submit}>
      <h3>Ручная регистрация</h3>
      <fieldset disabled={busy}>
        <div className="fields">
          <label>Вид отправления
            <select name="manualKind" value={kind} onChange={(event) => setKind(event.target.value)} required>
              <option value="">Выберите вид</option>
              {Object.keys(demoAssembly.groupsByKind).map((name) => <option key={name}>{name}</option>)}
            </select>
          </label>
          <label>Индекс назначения
            <input name="manualIndex" inputMode="numeric" pattern="[0-9]{6}" value={index}
              onChange={(event) => setIndex(event.target.value)} required />
          </label>
          <label>Масса, г
            <input name="manualWeight" type="number" inputMode="numeric" min="1" step="1" value={weight}
              onChange={(event) => setWeight(event.target.value)} required />
          </label>
        </div>
        <label className="registration-confirmation"><input name="manualConfirmed" type="checkbox" checked={confirmed}
          onChange={(event) => setConfirmed(event.target.checked)} required /> Подтверждаю введённые данные</label>
        <div className="registration-actions">
          <button type="submit">{busy ? 'Сохраняем…' : 'Зарегистрировать'}</button>
          <button type="button" onClick={onCancel}>Отмена</button>
        </div>
      </fieldset>
    </form>
  );
}
