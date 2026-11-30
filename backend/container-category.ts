import { normalizeKind } from './shipment-kinds.ts';
import type { ColumnPosition, ManifestCategory, ManifestSpecialMark } from './manifest-columns.ts';

interface DemoClassification {
  ems?: boolean;
  category?: ManifestCategory;
  marks?: readonly ManifestSpecialMark[];
}

// Порядок «Дополнительных справочников» (EMS → Страховая → Заказная → Сборная), применённый к
// каноническим видам содержимого места (D-22). Отметка 1-го класса ведёт в особую графу 9 раньше
// категории; заказная категория отправлений в модели не представлена, поэтому для неё остаётся
// учебный запасной вариант — модель тары (расширение D-09.5). Мешок — обычный вид тары: матрица
// справочника допускает его во всех категориях, без решающих признаков содержимого он сборная (D-23).
const emsKinds = new Set(['Отправление EMS', 'Посылка курьер EMS', 'EMS оптимальное', 'EMS РТ', 'EMS Тендер',
  'Бизнес курьер', 'Бизнес курьер экспресс']);
const insuredKinds = new Set(['Мелкий пакет', 'Курьер онлайн', 'Курьер онлайн плюс', 'Бандероль-комплект',
  'Посылка онлайн', 'Посылка онлайн плюс', 'Посылка стандарт', 'Посылка экспресс', 'ЕКОМ', 'ЕКОМ Маркетплейс']);
const firstClassPattern = /1-го класса|1 класса/;

const demoModelClassifications: Record<string, DemoClassification> = {
  'demo-box': { category: 'collective' },
  'demo-ems-box': { ems: true },
  'demo-firstclass-box': { category: 'collective', marks: ['first-class'] },
  'demo-registered-box': { category: 'registered' },
  'demo-canvas-bag': { category: 'collective' },
};

export function classifyDemoContainer(place: { modelId?: string; groups: readonly string[]; kinds?: readonly string[] }): ColumnPosition {
  const kinds = (place.kinds ?? []).map((kind) => normalizeKind(kind));
  if (place.groups.includes('EMS') || (kinds.length > 0 && kinds.every((kind) => emsKinds.has(kind)))) {
    return { kind: 'container', ems: true, marks: [] };
  }
  if (kinds.length) {
    const marks: ManifestSpecialMark[] = kinds.some((kind) => firstClassPattern.test(kind)) ? ['first-class'] : [];
    if (marks.length) return { kind: 'container', ems: false, category: 'collective', marks };
    if (kinds.some((kind) => insuredKinds.has(kind))) return { kind: 'container', ems: false, category: 'insured', marks: [] };
    // Состав без решающих признаков (обычная почта) не отменяет учебные атрибуты модели: заказная
    // категория отправлений в модели видов не выражена, поэтому решает модель ниже.
  }
  const byModel = place.modelId === undefined ? undefined : demoModelClassifications[place.modelId];
  return { kind: 'container', ems: false, category: byModel?.category, marks: byModel?.marks ?? [] };
}