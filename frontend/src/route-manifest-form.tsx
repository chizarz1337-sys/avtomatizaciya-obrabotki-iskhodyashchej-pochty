import type { RouteManifestDraft, SaveRouteManifestCommand, RouteManifestDetails } from '../../common/documents.ts';

const emptyDetails: RouteManifestDetails = {
  exchangeBoxes: 0, exchangeBags: 0, departedAt: '', escort: '', credential: '', dispatchSeal: '',
};

export function RouteManifestForm({ batchId, draft, details = emptyDetails, columns, disabled, onSave }: {
  batchId: string;
  draft: RouteManifestDraft;
  details?: RouteManifestDetails;
  columns?: ReadonlyMap<string, number>;
  disabled: boolean;
  onSave: (command: SaveRouteManifestCommand) => void;
}) {
  return <form id={`route-manifest-${draft.id}`} className="details" onSubmit={(event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const value = (name: string) => String(data.get(name) ?? '');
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
        <label>Коробок к обмену<input name="boxes" type="number" min="0" step="1" defaultValue={details.exchangeBoxes} required /></label>
        <label>Мешков к обмену<input name="bags" type="number" min="0" step="1" defaultValue={details.exchangeBags} required /></label>
        <label>Отправление по Москве<input name="departedAt" type="datetime-local" defaultValue={details.departedAt.slice(0, 16)} /></label>
        <label>Сопровождение<input name="escort" defaultValue={details.escort} /></label>
        <label>Номер удостоверения<input name="credential" defaultValue={details.credential} /></label>
        <label>Пломба вывоза<input name="seal" defaultValue={details.dispatchSeal} /></label>
      </div>
      {draft.places.filter(({ applicableColumns }) => applicableColumns.length > 1).map(({ containerId, applicableColumns }) => (
        <label key={containerId}>Графа для ёмкости {containerId}
          <select name={`column:${containerId}`} required defaultValue={columns?.get(containerId) ?? ''}>
            <option value="">Выберите графу</option>
            {applicableColumns.map((column) => <option key={column} value={column}>Графа {column}</option>)}
          </select>
        </label>
      ))}
      <button type="submit" disabled={draft.places.some(({ applicableColumns }) => !applicableColumns.length)}>Сохранить накладную</button>
      {draft.places.some(({ applicableColumns }) => !applicableColumns.length) && <p>Уточните категорию тары перед сохранением.</p>}
    </fieldset>
  </form>;
}
