import type { DispatchDocument } from '../../common/documents.ts';
import { formatMass } from './assembly-display.ts';

const officeTime = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Moscow',
});
const kilograms = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 });

export function DocumentPreview({ document }: { document: DispatchDocument }) {
  const isLabel = document.kind === 'label';
  const destinations = isLabel ? document.place.directionName
    : [...new Set(document.places.map(({ directionName }) => directionName))].join(', ');

  const groupCounts = new Map<string, number>();
  if (document.kind === 'manifest') {
    for (const { groups } of document.places) {
      const groupLabel = groups.join(', ');
      groupCounts.set(groupLabel, (groupCounts.get(groupLabel) ?? 0) + 1);
    }
  }

  return (
    <article className="print-document" aria-label="Печатная форма">
      <header>
        <p>Учебный образец</p>
        <h3>{isLabel ? 'Ярлык ёмкости' : 'НАКЛАДНАЯ ф. 23-а'}</h3>
        <p>№ <span className="barcode">{document.id}</span> · версия {document.version}</p>
        <p>{officeTime.format(new Date(document.createdAt))} (МСК)</p>
        <p>Из: {document.origin}</p>
        <p>В адрес: {destinations}</p>
      </header>
      {document.kind === 'label' ? (
        <dl className="label-fields">
          <dt>ШИ ёмкости</dt><dd className="barcode">{document.place.containerId}</dd>
          <dt>Тара</dt><dd>{document.place.modelName}</dd>
          <dt>Группы</dt><dd>{document.place.groups.join(', ')}</dd>
          <dt>Масса брутто</dt><dd>{formatMass(document.place.grossWeightGrams)}</dd>
          <dt>Вложений</dt><dd>{document.place.shipmentCount}</dd>
          <dt>Пломба</dt><dd>{document.place.sealNumber || '—'}</dd>
        </dl>
      ) : (
        <>
          <table>
            <thead><tr><th>ШИ ёмкости</th><th>Направление</th><th>Тара / группы</th><th>Вложений</th><th>Брутто, кг</th></tr></thead>
            <tbody>{document.places.map((place) => (
              <tr key={place.containerId}>
                <td className="barcode">{place.containerId}</td><td>{place.directionName}</td>
                <td>{place.modelName} / {place.groups.join(', ')}</td>
                <td>{place.shipmentCount}</td><td>{kilograms.format(place.grossWeightGrams / 1000)}</td>
              </tr>
            ))}</tbody>
          </table>
          <p>Всего мест: {document.places.length} · Вложений: {document.shipmentCount}
            {' · Брутто: '}{kilograms.format(document.grossWeightGrams / 1000)} кг</p>
          <p>Места по группам: {[...groupCounts].map(([group, count]) => `${group} — ${count}`).join('; ')}</p>
          <p>Сдал ____________________ &emsp; Принял ____________________</p>
        </>
      )}
    </article>
  );
}
