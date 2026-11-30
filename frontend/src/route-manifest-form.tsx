import { useState } from 'react';
import type { RouteManifestDraft, SaveRouteManifestCommand, RouteManifestDetails } from '../../common/documents.ts';

const emptyDetails: RouteManifestDetails = {
  exchangeBoxes: 0, exchangeBags: 0, departedAt: '', escort: '', credential: '', dispatchSeal: '',
};

export interface RouteFormDraft {
  basis: string;
  fields: Partial<Record<string, string>>;
}

function readFields(form: HTMLFormElement): RouteFormDraft['fields'] {
  return Object.fromEntries(Array.from(new FormData(form), ([name, value]) => [name, String(value)]));
}

export function RouteManifestForm({ batchId, draft, details = emptyDetails, columns, disabled, edited, basis, onEdit, onSave }: {
  batchId: string;
  draft: RouteManifestDraft;
  details?: RouteManifestDetails;
  columns?: ReadonlyMap<string, number>;
  disabled: boolean;
  edited?: RouteFormDraft;
  basis: string;
  onEdit: (edited: RouteFormDraft) => void;
  onSave: (command: SaveRouteManifestCommand) => void;
}) {
  const needsReview = Boolean(edited && edited.basis !== basis);
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});

  return <form id={`route-manifest-${draft.id}`} className="details route-form" noValidate onChange={(event) => {
    setErrors({});
    onEdit({ basis: edited?.basis ?? basis, fields: readFields(event.currentTarget) });
  }} onSubmit={(event) => {
    event.preventDefault();
    if (disabled || needsReview) return;
    const fields = readFields(event.currentTarget);
    const value = (name: string) => fields[name] ?? '';
    const next: Partial<Record<string, string>> = {};
    const boxes = Number(value('boxes'));
    const bags = Number(value('bags'));
    if (!value('boxes').trim() || !Number.isSafeInteger(boxes) || boxes < 0) next.boxes = 'Целое число от 0.';
    if (!value('bags').trim() || !Number.isSafeInteger(bags) || bags < 0) next.bags = 'Целое число от 0.';
    for (const { containerId, applicableColumns } of draft.places) {
      if (applicableColumns.length > 1 && !value(`column:${containerId}`)) next[`column:${containerId}`] = 'Выберите графу.';
    }
    setErrors(next);
    if (Object.keys(next).length) return;
    const departure = value('departedAt');
    onSave({ batchId, routeId: draft.routeId, expectedVersion: draft.latestVersion,
      places: draft.places.map(({ containerId, revision, applicableColumns }) => ({ containerId, revision,
        column: applicableColumns.length > 1 ? Number(value(`column:${containerId}`)) : undefined,
      })),
      details: { exchangeBoxes: Number(value('boxes')), exchangeBags: Number(value('bags')),
        departedAt: departure ? `${departure}+03:00` : '', escort: value('escort'),
        credential: value('credential'), dispatchSeal: value('seal') },
    });
  }}>
    <fieldset disabled={disabled}>
      <legend>Реквизиты маршрута: {draft.name}</legend>
      <div className="fields">
        <label>Коробок к обмену<input name="boxes" type="number" min="0" step="1" defaultValue={edited?.fields.boxes ?? details.exchangeBoxes}
          aria-invalid={errors.boxes ? true : undefined} required />
          {errors.boxes && <span className="field-error">{errors.boxes}</span>}</label>
        <label>Мешков к обмену<input name="bags" type="number" min="0" step="1" defaultValue={edited?.fields.bags ?? details.exchangeBags}
          aria-invalid={errors.bags ? true : undefined} required />
          {errors.bags && <span className="field-error">{errors.bags}</span>}</label>
        <label>Отправление по Москве<input name="departedAt" type="datetime-local" defaultValue={edited?.fields.departedAt ?? details.departedAt.slice(0, 16)} /></label>
        <label>Сопровождение<input name="escort" defaultValue={edited?.fields.escort ?? details.escort} /></label>
        <label>Номер удостоверения<input name="credential" defaultValue={edited?.fields.credential ?? details.credential} /></label>
        <label>Пломба вывоза<input name="seal" defaultValue={edited?.fields.seal ?? details.dispatchSeal} /></label>
      </div>
      {draft.places.filter(({ applicableColumns }) => applicableColumns.length > 1).map(({ containerId, applicableColumns }) => (
        <label key={containerId}>Графа для ёмкости {containerId}
          <select name={`column:${containerId}`} required defaultValue={needsReview
              ? ''
              : edited?.fields[`column:${containerId}`] ?? columns?.get(containerId) ?? ''}>
            <option value="">Выберите графу</option>
            {applicableColumns.map((column) => <option key={column} value={column}>Графа {column}</option>)}
          </select>
          {errors[`column:${containerId}`] && <span className="field-error">{errors[`column:${containerId}`]}</span>}
        </label>
      ))}
      {needsReview && <div className="notice conflict">
        <p role="status">Состав или версия накладной изменились. Сверьте реквизиты с текущим маршрутом.</p>
        <button type="button" className="secondary" onClick={(event) => {
          const form = event.currentTarget.form;
          if (form) onEdit({ basis, fields: readFields(form) });
        }}>Реквизиты сверены</button>
      </div>}
      <button type="submit" disabled={needsReview || draft.places.some(({ applicableColumns }) => !applicableColumns.length)}>Сохранить накладную</button>
      {draft.places.some(({ applicableColumns }) => !applicableColumns.length) && <p>Уточните категорию тары перед сохранением.</p>}
    </fieldset>
  </form>;
}
