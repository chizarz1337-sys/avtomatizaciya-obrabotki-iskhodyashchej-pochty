import type { DispatchDocument } from '../../common/documents.ts';
import { formatOfficeTime } from './dispatch-display.tsx';

export function ContainerLabel({ document }: { document: Extract<DispatchDocument, { kind: 'label' }> }) {
  const { place } = document;
  const kilograms = Math.floor(place.grossWeightGrams / 1000);
  const grams = String(place.grossWeightGrams % 1000).padStart(3, '0');

  return <article className="print-document container-label" aria-label="Печатная форма ярлыка">
    <header>
      <p>Учебный образец · версия {document.version}</p>
      <h3>Ярлык ёмкости</h3>
    </header>
    <dl className="label-fields">
      <dt>Куда</dt><dd><strong>{place.directionName}</strong></dd>
      <dt>Тара</dt><dd>{place.modelName}</dd>
      {place.tareNumber && <><dt>Номер тары</dt><dd>{place.tareNumber}</dd></>}
      <dt>Состав</dt><dd>{place.groups.join(', ')} · {place.shipmentCount} влож.</dd>
      {place.sealNumber && <><dt>Пломба №</dt><dd>{place.sealNumber}</dd></>}
      <dt>Масса брутто</dt><dd><strong>{kilograms} кг {grams} г</strong></dd>
    </dl>
    <p>ШИ ёмкости <strong className="barcode">{place.containerId}</strong></p>
    <footer>{document.origin}<br />{formatOfficeTime(document.createdAt)}</footer>
  </article>;
}
