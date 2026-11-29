import type { ColumnPosition, ManifestCategory, ManifestSpecialMark } from './manifest-columns.ts';

interface DemoClassification {
  ems?: boolean;
  category?: ManifestCategory;
  marks?: readonly ManifestSpecialMark[];
}

// Учебные модели тары несут демо-атрибуты содержимого, как D-09.5 зафиксировал «коробка → сборная».
// Порядок категорий EMS → Страховая → Заказная → Сборная из «Дополнительных справочников» будет
// применяться к атрибутам содержимого, когда они появятся в снимке места (вопрос D-19, спека
// CONTAINER-CATEGORIES.md). Мешок остаётся без категории до ответа D-09.6.
const demoModelClassifications: Record<string, DemoClassification> = {
  'demo-box': { category: 'collective' },
  'demo-ems-box': { ems: true },
  'demo-firstclass-box': { category: 'collective', marks: ['first-class'] },
  'demo-registered-box': { category: 'registered' },
  'demo-canvas-bag': {},
};

export function classifyDemoContainer(place: { modelId?: string; groups: readonly string[] }): ColumnPosition {
  if (place.groups.includes('EMS')) return { kind: 'container', ems: true, marks: [] };
  const byModel = place.modelId === undefined ? undefined : demoModelClassifications[place.modelId];
  return { kind: 'container', ems: false, category: byModel?.category, marks: byModel?.marks ?? [] };
}