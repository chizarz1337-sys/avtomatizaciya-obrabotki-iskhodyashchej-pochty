import type { DispatchDocument } from '../../common/documents.ts';
import { formatMass } from './assembly-display.ts';

import { formatOfficeTime } from './dispatch-display.tsx';
import { formatManifestWeight } from '../../backend/manifest-weights.ts';
const kilograms = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 });

export function DocumentPreview({ document }: { document: DispatchDocument }) {
  const isLabel = document.kind === 'label';
  const route = document.kind === 'manifest' ? document.route : undefined;
  const columns = new Map(route?.assignments.map(({ containerId, column }) => [containerId, column]));
  const destinations = isLabel ? document.place.directionName
    : [...new Set(document.places.map(({ directionName }) => directionName))].join(', ');

  const groupCounts = new Map<string, number>();
  const columnTotals = new Map<number, { count: number; grams: number }>();
  if (document.kind === 'manifest') {
    for (const { groups, containerId, grossWeightGrams } of document.places) {
      const groupLabel = groups.join(', ');
      groupCounts.set(groupLabel, (groupCounts.get(groupLabel) ?? 0) + 1);
      const column = columns.get(containerId);
      if (column !== undefined) {
        const total = columnTotals.get(column) ?? { count: 0, grams: 0 };
        columnTotals.set(column, { count: total.count + 1, grams: total.grams + grossWeightGrams });
      }
    }
  }

  return (
    <article className="print-document" aria-label="Печатная форма">
      <header>
        <p>Учебный образец</p>
        <h3>{isLabel ? 'Ярлык ёмкости' : 'НАКЛАДНАЯ ф. 23-а'}</h3>
        <p>№ <span className="barcode">{document.id}</span> · версия {document.version}</p>
        <p>{formatOfficeTime(document.createdAt)}</p>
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
          {route && <dl className="label-fields">
            <dt>Обменная тара</dt><dd>Коробок: {route.details.exchangeBoxes}, мешков: {route.details.exchangeBags}</dd>
            <dt>Отправление</dt><dd>{route.details.departedAt ? formatOfficeTime(route.details.departedAt) : '—'}</dd>
            <dt>Сопровождение</dt><dd>{route.details.escort || '—'}</dd>
            <dt>Удостоверение</dt><dd>{route.details.credential || '—'}</dd>
            <dt>Пломба вывоза</dt><dd>{route.details.dispatchSeal || '—'}</dd>
          </dl>}
          <table>
            <thead><tr><th>ШИ ёмкости</th><th>Направление</th><th>Тара / группы</th><th>Вложений</th><th>Брутто, кг</th>
              {route && <th>Графа</th>}</tr></thead>
            <tbody>{document.places.map((place) => (
              <tr key={place.containerId}>
                <td className="barcode">{place.containerId}</td><td>{place.directionName}</td>
                <td>{place.modelName} / {place.groups.join(', ')}</td>
                <td>{place.shipmentCount}</td><td>{route ? formatManifestWeight(place.grossWeightGrams) : kilograms.format(place.grossWeightGrams / 1000)}</td>
                {route && <td>{columns.get(place.containerId)}</td>}
              </tr>
            ))}</tbody>
          </table>
          {columnTotals.size > 0 && <table aria-label="Итоги по графам">
            <thead><tr><th>Графа</th><th>Количество мест</th><th>Брутто по графе, кг</th></tr></thead>
            <tbody>{[...columnTotals].sort(([a], [b]) => a - b).map(([column, total]) => <tr key={column}>
              <td>{column}</td><td>{total.count}</td><td>{formatManifestWeight(total.grams)}</td>
            </tr>)}</tbody>
          </table>}
          <p>Всего мест: {document.places.length} · Вложений: {document.shipmentCount}
            {' · Брутто: '}{route ? formatManifestWeight(document.grossWeightGrams) : kilograms.format(document.grossWeightGrams / 1000)} кг</p>
          <p>Места по группам: {[...groupCounts].map(([group, count]) => `${group} — ${count}`).join('; ')}</p>
          <p>Сдал ____________________ &emsp; Принял ____________________</p>
        </>
      )}
    </article>
  );
}
