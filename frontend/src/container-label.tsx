import type { DispatchDocument } from '../../common/documents.ts';
import { formatOfficeTime } from './office-time.ts';
import { encodeCode128B } from '../../backend/code128.ts';

const categoryLabels: Record<string, string> = {
  collective: 'Сборная', insured: 'Страховая', registered: 'Заказная', simple: 'Простая',
  'inventory-goods': 'С ТМЦ', 'bills-or-direct-mail': 'Со счетами и ДМ',
  'printed-matter': 'С печатью', 'empty-packaging': 'Порожняя тара',
};
const markLabels: Record<string, string> = {
  'first-class': 'Первого класса', government: 'Правительственная', international: 'Международная',
};

function LabelBarcode({ value }: { value: string }) {
  const code = encodeCode128B(value);
  if (!code.ok) return <p className="notice error" role="alert">Линейный код не сформирован: {
    code.code === 'EMPTY_VALUE' ? 'пустой номер' : `символ «${code.character}» вне Code128`}</p>;
  let x = 0;
  const bars = code.widths.map((width, index) => {
    const bar = index % 2 === 0 ? { x, width } : null;
    x += width;
    return bar;
  }).filter((bar): bar is { x: number; width: number } => bar !== null);
  return <svg className="label-code" viewBox={`0 0 ${x} 30`} preserveAspectRatio="none"
    role="img" aria-label={`Штриховой код ШИ ${value}`}>
    {bars.map((bar, index) => <rect key={index} x={bar.x} width={bar.width} height="30" fill="currentColor" />)}
  </svg>;
}

export function ContainerLabel({ document }: { document: Extract<DispatchDocument, { kind: 'label' }> }) {
  const { place } = document;
  const kilograms = Math.floor(place.grossWeightGrams / 1000);
  const grams = String(place.grossWeightGrams % 1000).padStart(3, '0');
  const marks = (place.marks ?? []).map((mark) => markLabels[mark] ?? mark);

  return <article className="print-document container-label" aria-label="Печатная форма ярлыка">
    <div className="label-head">
      <span>{place.category ? categoryLabels[place.category] ?? place.category : ''}</span>
      <span>{marks.join(' · ')}</span>
    </div>
    <dl className="label-fields">
      <dt>Куда</dt><dd><strong>{place.directionName}</strong></dd>
      <dt>Пломба №</dt><dd>{place.sealNumber ?? ''}</dd>
      <dt>Тара №</dt><dd>{place.modelName}{place.tareNumber ? ` · ${place.tareNumber}` : ''}</dd>
      <dt>Состав</dt><dd>{place.groups.join(', ')} · {place.shipmentCount} влож.</dd>
      <dt>Масса брутто</dt><dd><strong>{kilograms} кг {grams} г</strong></dd>
    </dl>
    <p className="label-code-block">
      ёмкость № (ШИ ёмкости) <strong className="barcode">{place.containerId}</strong>
      <LabelBarcode value={place.containerId} />
    </p>
    <footer>{document.origin} · {formatOfficeTime(document.createdAt)}<br />
      Учебный образец · версия {document.version}</footer>
  </article>;
}