import type { DispatchDocument } from '../../common/documents.ts';
import { manifestMatrixTotals } from '../../backend/manifest-matrix.ts';
import { relatedF16Number, relatedF23Number } from '../../backend/manifest-related-candidates.ts';
import { ContainerLabel } from './container-label.tsx';
import { RelatedManifestPreview } from './related-manifest-preview.tsx';
import { PostLogo } from './post-logo.tsx';
import { formatOfficeStamp } from './office-time.ts';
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

// ДШК по РТМ организаторами не предоставлены и не обязательны для прототипа (ответ 30.11):
// на макете стоит явная заглушка, чтобы форма повторяла образец без выдуманного кода.
function DshkPlaceholder({ label, small }: { label: string; small?: boolean }) {
  return <span className={small ? 'dshk-placeholder small' : 'dshk-placeholder'} role="img" aria-label={label}>
    ДШК<br />макет
  </span>;
}

export function DocumentPreview({ document }: { document: DispatchDocument }) {
  if (document.kind === 'label') return <ContainerLabel document={document} />;
  const route = document.route;
  const columns = new Map(route?.assignments.map(({ containerId, column }) => [containerId, column]));
  const totals = manifestMatrixTotals(document.places, columns, route?.openGroups);
  const destinations = [...new Map(document.places.map((place) => [place.directionId,
    `${place.destinationPostalCode ? `${place.destinationPostalCode} ` : ''}${place.directionName}`])).values()].join(', ');

  const groupCounts = new Map<string, number>();
  for (const { groups } of document.places) {
    const groupLabel = groups.join(', ');
    groupCounts.set(groupLabel, (groupCounts.get(groupLabel) ?? 0) + 1);
  }
  const details = route?.details;
  const origin = document.origin.replace(/^(.+) (\d{6})$/, '$2 $1');
  const containedWeightGrams = document.places.reduce((sum, place) => sum + place.grossWeightGrams, 0);

  return (<>
    <article className="print-document manifest-23a" aria-label="Печатная форма накладной ф. 23-а">
      <p className="manifest-form-code">ф. 23-а</p>
      <table className="manifest-head-table">
        <tbody>
          <tr>
            <td className="manifest-head-id">
              <div className="manifest-code"><Barcode value={document.id} caption="Номер накладной" /></div>
              <p className="barcode">{document.id}</p>
              <PostLogo />
              <h3>НАКЛАДНАЯ ф. 23-а</h3>
              <p>№ <span className="barcode">{document.id}</span></p>
            </td>
            <td>
              <p>К обмену: коробок — {details ? details.exchangeBoxes : '____'}, мешков — {details ? details.exchangeBags : '____'}</p>
              <p>Почта отправлена в {details?.departedAt ? departureWords(details.departedAt) : '____ час. ____ мин.'}
                {' В сопровождении: '}{details?.escort || '____________________'}</p>
              <p>№ удостоверения ф. 81: {details?.credential || '________'}</p>
              <p>№ пломбы: {details?.dispatchSeal || '________'}</p>
            </td>
            <td className="manifest-head-kpsh">
              <p>{formatOfficeStamp(document.createdAt)}</p>
              <p>{origin}</p>
            </td>
          </tr>
        </tbody>
      </table>
      <p className="manifest-route-line"><strong>Из {origin}</strong></p>
      <p className="manifest-route-line"><strong>В адрес {destinations}</strong></p>
      <div className="table-scroll">
        <table className="manifest-matrix" aria-label="Количество ёмкостей и вес по категориям">
          <colgroup>{categoryColumns.map(({ column }) => <col key={column} />)}</colgroup>
          <colgroup><col /><col /></colgroup>
          <thead>
            <tr>
              <th colSpan={categoryColumns.length} scope="colgroup">Количество емкостей. Вес (кг)</th>
              <th rowSpan={2} scope="col">Всего емкостей</th>
              <th rowSpan={2} scope="col">Всего РПО, пересылаемых открыто</th>
            </tr>
            <tr>
              {categoryColumns.map(({ column, title }) => <th scope="col" key={column}>{title}</th>)}
            </tr>
          </thead>
          <tbody>
            <tr aria-label="Количество емкостей">
              {categoryColumns.map(({ column }) => <td key={column}>{totals.byColumn.get(column)?.count || ''}</td>)}
              <td>{totals.all.count || ''}</td>
              <td>{totals.open?.count || ''}</td>
            </tr>
            <tr aria-label="Вес, кг">
              {categoryColumns.map(({ column }) => <td key={column}>
                {formatManifestWeight(totals.byColumn.get(column)?.grams ?? 0)}
              </td>)}
              <td>{formatManifestWeight(totals.all.grams)}</td>
              <td>{totals.open ? formatManifestWeight(totals.open.grams) : ''}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p><strong>Итого емкостей {totals.all.count} ({numberWords(totals.all.count)}),
        {' '}{document.shipmentCount} ({numberWords(document.shipmentCount)}) отправлений</strong></p>
      <table className="manifest-signs-table">
        <tbody>
          <tr>
            <td className="manifest-dshk"><DshkPlaceholder label="ДШК накладной ф. 23-а (макет)" /></td>
            <td>
              <p className="manifest-sender"><span>Отправил · Бригадир</span> <strong>Смирнов А.А.</strong></p>
              <p>Подпись ____________</p>
              <p>Принял ____________</p>
            </td>
            <td className="manifest-kpsh-place">Место КПШ</td>
          </tr>
        </tbody>
      </table>
      {route?.relatedForms && <div className="manifest-related-refs">
        {route.relatedForms.f23ByExchangePoint.map(({ exchangePointId }) => {
          const id = relatedF23Number(document.batchId, exchangePointId);
          return <div className="related-form" key={exchangePointId}>
            <p><strong>НАКЛАДНАЯ ф. 23 на ОПС № <span className="barcode">{id}</span></strong></p>
            <div className="related-codes">
              <Barcode value={id} caption="Номер связанной ф. 23" />
              <DshkPlaceholder small label="ДШК ф. 23 (макет)" />
            </div>
            <p className="barcode">{id}</p>
          </div>;
        })}
        {route.relatedForms.f16ByGroup.map(({ exchangePointId, groupId }) => {
          const id = relatedF16Number(document.batchId, exchangePointId, groupId);
          return <div className="related-form" key={`${exchangePointId}:${groupId}`}>
            <p><strong>НАКЛАДНАЯ ф. 16 гр. РПО № <span className="barcode">{id}</span></strong></p>
            <div className="related-codes">
              <Barcode value={id} caption="Номер связанной ф. 16" />
              <DshkPlaceholder small label="ДШК ф. 16 (макет)" />
            </div>
            <p className="barcode">{id}</p>
          </div>;
        })}
      </div>}
      <footer className="manifest-footer">
        <span>СИП v. 0.1.0 · учебная форма · версия документа {document.version}</span>
        <span>1/1</span>
      </footer>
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
            <td>{place.shipmentBarcodes?.length ? <details>
              <summary>{place.shipmentCount}</summary>
              <ul className="manifest-shipment-list">
                {place.shipmentBarcodes.map((barcode) => <li className="barcode" key={barcode}>{barcode}</li>)}
              </ul>
            </details> : place.shipmentCount}</td>
            <td>{route ? formatManifestWeight(place.grossWeightGrams) : kilograms.format(place.grossWeightGrams / 1000)}</td>
            {route && <td>{columns.get(place.containerId)}</td>}
          </tr>
        ))}</tbody>
      </table>
      <p>Всего физических ёмкостей: {document.places.length}
        {' · Вложений: '}{document.places.reduce((sum, place) => sum + place.shipmentCount, 0)}
        {' · Брутто: '}{route ? formatManifestWeight(containedWeightGrams) : kilograms.format(containedWeightGrams / 1000)} кг</p>
      <p>Места по группам: {[...groupCounts].map(([group, count]) => `${group} — ${count}`).join('; ')}</p>
    </section>
    {route?.relatedForms && <RelatedManifestPreview key={`${document.id}:${document.version}`}
      forms={route.relatedForms} places={document.places} />}
  </>);
}
