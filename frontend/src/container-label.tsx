import type { DispatchDocument } from '../../common/documents.ts';
import { formatOfficeStamp } from './office-time.ts';
import { Barcode } from './code128-view.tsx';

const categoryLabels: Record<string, string> = {
  collective: 'Сборная', insured: 'Страховая', registered: 'Заказная', simple: 'Простая',
  'inventory-goods': 'С ТМЦ', 'bills-or-direct-mail': 'Со счетами и ДМ',
  'printed-matter': 'С печатью', 'empty-packaging': 'Порожняя тара',
};
const markLabels: Record<string, string> = {
  'first-class': 'Первого класса', government: 'Правительственная', international: 'Международная',
};

export function ContainerLabel({ document }: { document: Extract<DispatchDocument, { kind: 'label' }> }) {
  const { place } = document;
  const kilograms = Math.floor(place.grossWeightGrams / 1000);
  const grams = String(place.grossWeightGrams % 1000).padStart(3, '0');
  const marks = (place.marks ?? []).map((mark) => markLabels[mark] ?? mark);

  return <article className="print-document container-label" aria-label="Печатная форма ярлыка">
    <table className="label-table" aria-label="Реквизиты ёмкости">
      <colgroup><col /><col /><col /><col /></colgroup>
      <tbody>
        <tr className="label-head">
          <td colSpan={2}>{place.category ? categoryLabels[place.category] ?? place.category : ''}</td>
          <td colSpan={2}>{marks.join(' · ')}</td>
        </tr>
        <tr><td colSpan={4}>Куда <strong>{place.destinationPostalCode} {place.directionName}</strong></td></tr>
        <tr>
          <td colSpan={2}>Пломба № {place.sealNumber}</td>
          <td colSpan={2}>Тара № {place.tareNumber}<br />{place.modelName}</td>
        </tr>
        <tr>
          <td colSpan={2}>Масса брутто<br /><strong>{kilograms} кг {grams} г</strong></td>
          <td colSpan={2}>Состав<br />{(place.contentGroups ?? place.groups).join(', ')} · {place.shipmentCount} влож.</td>
        </tr>
        <tr>
          <td colSpan={3} className="label-code-block">
            <Barcode value={place.containerId} caption="ШИ ёмкости" />
            <p className="barcode">{place.containerId}</p>
          </td>
          <td className="label-origin">{formatOfficeStamp(document.createdAt)}<br />{document.origin}</td>
        </tr>
      </tbody>
    </table>
    <footer>Учебный образец · версия {document.version}</footer>
  </article>;
}
