import type { DispatchDocument } from '../../common/documents.ts';
import { ContainerLabel } from './container-label.tsx';
import { RelatedManifestPreview } from './related-manifest-preview.tsx';
import { formatOfficeTime } from './office-time.ts';
import { formatManifestWeight } from '../../backend/manifest-weights.ts';
import { numberWords } from './number-words.ts';
import { Barcode } from './code128-view.tsx';
const kilograms = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 });

const categoryColumns: readonly { column: number; title: string }[] = [
  { column: 9, title: 'С отпр. 1-го кл' },
  { column: 10, title: 'EMS' },
  { column: 11, title: 'Правительственные' },
  { column: 12, title: 'Международные' },
  { column: 13, title: 'Страховые' },
  { column: 14, title: 'С заказной корр.' },
  { column: 15, title: 'С простой корр.' },
  { column: 16, title: 'С печатью' },
  { column: 17, title: 'Порожняя тара' },
  { column: 18, title: 'Группа РПО' },
];

function departureWords(value: string): string {
  const parts = new Intl.DateTimeFormat('ru-RU', {
    hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Europe/Moscow',
  }).formatToParts(new Date(value));
  const hour = parts.find((part) => part.type === 'hour')?.value ?? '__';
  const minute = parts.find((part) => part.type === 'minute')?.value ?? '__';
  return `${hour} час. ${minute} мин.`;
}

export function DocumentPreview({ document }: { document: DispatchDocument }) {
  if (document.kind === 'label') return <ContainerLabel document={document} />;
  const route = document.route;
  const columns = new Map(route?.assignments.map(({ containerId, column }) => [containerId, column]));
  const destinations = [...new Set(document.places.map(({ directionName }) => directionName))].join(', ');

  const groupCounts = new Map<string, number>();
  const columnTotals = new Map<number, { count: number; grams: number }>();
  for (const { groups, containerId, grossWeightGrams } of document.places) {
    const groupLabel = groups.join(', ');
    groupCounts.set(groupLabel, (groupCounts.get(groupLabel) ?? 0) + 1);
    const column = columns.get(containerId);
    if (column !== undefined) {
      const total = columnTotals.get(column) ?? { count: 0, grams: 0 };
      columnTotals.set(column, { count: total.count + 1, grams: total.grams + grossWeightGrams });
    }
  }
  const openTotal = columnTotals.get(20);
  const details = route?.details;

  return (<>
    <article className="print-document manifest-23a" aria-label="Печатная форма накладной ф. 23-а">
      <header className="manifest-head">
        <p className="manifest-form-code">ф. 23-а</p>
        <h3>НАКЛАДНАЯ ф. 23-а</h3>
        <p>№ <span className="barcode">{document.id}</span></p>
        <div className="manifest-code"><Barcode value={document.id} caption="Номер накладной" /></div>
        <p>{formatOfficeTime(document.createdAt)}</p>
      </header>
      {details && <p>К обмену: коробок — {details.exchangeBoxes}, мешков — {details.exchangeBags}</p>}
      {details && <p>
        Почта отправлена в {details.departedAt ? departureWords(details.departedAt) : '____ час. ____ мин.'}
        {' В сопровождении: '}{details.escort || '____________________'}
        {' № удостоверения: '}{details.credential || '________'}
        {' № пломбы: '}{details.dispatchSeal || '________'}
      </p>}
      <p>Из: {document.origin}</p>
      <p>В адрес: {destinations}</p>
      <div className="table-scroll">
        <table className="manifest-matrix" aria-label="Количество ёмкостей и вес по категориям">
          <thead>
            <tr>
              <th scope="col">Категория</th>
              {categoryColumns.map(({ column, title }) => <th scope="col" key={column}>{title}</th>)}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Количество емкостей</th>
              {categoryColumns.map(({ column }) => <td key={column}>{columnTotals.get(column)?.count || ''}</td>)}
            </tr>
            <tr>
              <th scope="row">Вес (кг)</th>
              {categoryColumns.map(({ column }) => <td key={column}>
                {columnTotals.get(column) ? formatManifestWeight(columnTotals.get(column)!.grams) : ''}
              </td>)}
            </tr>
          </tbody>
        </table>
      </div>
      {openTotal && <p>Всего РПО, пересылаемых открыто: {openTotal.count}</p>}
      <p><strong>Итого емкостей {document.places.length} ({numberWords(document.places.length)}),
        {' '}{document.shipmentCount} ({numberWords(document.shipmentCount)}) отправлений</strong></p>
      <p className="manifest-signs">____________________ Бригадир ____________
        &emsp; Принял ____________________ Место КПШ ____________</p>
      {route?.relatedForms && <div className="manifest-related-refs">
        {route.relatedForms.f23ByExchangePoint.map(({ exchangePointId }) => (
          <p key={exchangePointId}>НАКЛАДНАЯ ф. 23 на ОПС № <span className="barcode">{`F23:${document.batchId}:${exchangePointId}`}</span></p>
        ))}
        {route.relatedForms.f16ByGroup.map(({ exchangePointId, groupId }) => (
          <p key={`${exchangePointId}:${groupId}`}>НАКЛАДНАЯ ф. 16 гр. РПО № <span className="barcode">{`F16:${document.batchId}:${exchangePointId}:${groupId}`}</span></p>
        ))}
      </div>}
      <footer className="manifest-footer">Учебная форма · версия {document.version}</footer>
    </article>
    <section className="screen-only details" aria-label="Состав по ёмкостям">
      <h3>Состав по ёмкостям</h3>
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
      <p>Всего мест: {document.places.length} · Вложений: {document.shipmentCount}
        {' · Брутто: '}{route ? formatManifestWeight(document.grossWeightGrams) : kilograms.format(document.grossWeightGrams / 1000)} кг</p>
      <p>Места по группам: {[...groupCounts].map(([group, count]) => `${group} — ${count}`).join('; ')}</p>
    </section>
    {route?.relatedForms && <RelatedManifestPreview key={`${document.id}:${document.version}`}
      forms={route.relatedForms} places={document.places} />}
  </>);
}