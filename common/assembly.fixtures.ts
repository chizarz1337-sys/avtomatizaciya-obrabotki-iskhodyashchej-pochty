import type {
  ContainerSummary,
  ContainerModel,
  LookupError,
  Placement,
  PlacementError,
  ShipmentCard,
  ShipmentGroup,
  ShipmentSource,
} from './assembly.ts';

const batchId = 'demo-batch';
const northContainerId = '2611270000010001';
const southContainerId = '2611270000010002';

export const demoContainerModels: readonly ContainerModel[] = [{
  id: 'demo-box',
  name: 'Учебная коробка',
  allowedGroups: ['ПК', 'ПО'],
  tareWeightGrams: 50,
  maxGrossWeightGrams: 10000,
}, {
  id: 'demo-canvas-bag',
  name: 'Учебный брезентовый мешок',
  allowedGroups: ['ПК', 'ПО'],
  tareWeightGrams: 500,
  maxGrossWeightGrams: 10000,
  requiresTareNumber: true,
}, {
  id: 'demo-ems-box',
  name: 'Учебная коробка EMS',
  allowedGroups: ['EMS'],
  tareWeightGrams: 50,
  maxGrossWeightGrams: 10000,
}, {
  id: 'demo-firstclass-box',
  name: 'Учебная коробка писем 1-го класса',
  allowedGroups: ['ПК'],
  tareWeightGrams: 50,
  maxGrossWeightGrams: 10000,
}, {
  id: 'demo-registered-box',
  name: 'Учебная коробка заказных отправлений',
  allowedGroups: ['ПК', 'ПО'],
  tareWeightGrams: 50,
  maxGrossWeightGrams: 10000,
}];

export const demoAssembly = {
  now: '2026-11-27T12:00:00+03:00',
  batchId,
  directions: [
    { id: 'demo-north', name: 'Учебное направление Север', postalCode: '000101', routeId: 'north-route', exchangePointId: 'north-ops' },
    { id: 'demo-south', name: 'Учебное направление Юг', postalCode: '000201', routeId: 'south-route', exchangePointId: 'south-ops' },
    // Индексы — середина реальных широких интервалов плана telegram 494269 (301000 ∈ 214000..416550,
    // 190150 ∈ 187000..200996). Сам план остаётся локальным по D-02; здесь только синтетические значения.
    { id: 'demo-east', name: 'Учебное направление Восток', postalCode: '301000', routeId: 'east-route', exchangePointId: 'east-ops' },
    { id: 'demo-west', name: 'Учебное направление Запад', postalCode: '190150', routeId: 'west-route', exchangePointId: 'west-ops' },
  ],
  groupsByKind: {
    Письмо: 'ПК', Посылка: 'ПО',
    'Письмо 1-го класса': 'ПК', 'Бандероль 1-го класса': 'ПК', 'Бланк уведомления 1-го класса': 'ПК',
    'Посылка 1-го класса': 'ПО', 'ВГПО 1-го класса': 'ПО', 'Бандероль': 'ПК', 'Почтовая карточка': 'ПК',
    'Секограмма': 'ПК', 'Мелкий пакет': 'ПО', 'Бандероль-комплект': 'ПК',
    'Посылка онлайн': 'ПО', 'Посылка стандарт': 'ПО', 'Курьер онлайн': 'ПО', 'ЕКОМ Маркетплейс': 'ПО',
    'Отправление EMS': 'EMS', 'Посылка курьер EMS': 'EMS', 'EMS оптимальное': 'EMS',
    'Бизнес курьер': 'EMS', 'Бизнес курьер экспресс': 'EMS', 'EMS РТ': 'EMS', 'EMS Тендер': 'EMS',
  } satisfies Record<string, ShipmentGroup>,
  shipments: [
    {
      id: 'demo-letter',
      barcode: 'I000000000001',
      revision: 1,
      type: 'accepted',
      sources: ['registration'],
      fields: { kind: 'Письмо', destinationPostalCode: '000101', weightGrams: 300 },
      storageEndsAt: '2026-11-26T18:00:00+03:00',
    },
    {
      id: 'demo-duplicate',
      barcode: 'I000000000002',
      revision: 1,
      type: 'returned',
      sources: ['incoming'],
      fields: { kind: 'Посылка', destinationPostalCode: '000201', weightGrams: 1200 },
      storageEndsAt: null,
    },
    {
      id: 'demo-overflow',
      barcode: 'I000000000003',
      revision: 1,
      type: 'returned',
      sources: ['incoming'],
      fields: { kind: 'Посылка', destinationPostalCode: '000101', weightGrams: 650 },
      storageEndsAt: null,
    },
    {
      id: 'demo-forwarded',
      barcode: 'I000000000004',
      revision: 1,
      type: 'forwarded',
      sources: ['incoming'],
      fields: { kind: 'Посылка', destinationPostalCode: '000201', weightGrams: 700 },
      storageEndsAt: null,
    },
    {
      id: 'demo-stored',
      barcode: 'I000000000005',
      revision: 1,
      type: 'accepted',
      sources: ['registration'],
      fields: { kind: 'Письмо', destinationPostalCode: '000101', weightGrams: 130 },
      storageEndsAt: '2026-11-28T18:00:00+03:00',
    },
    {
      id: 'demo-north-preloaded',
      barcode: 'I000000000006',
      revision: 1,
      type: 'returned',
      sources: ['incoming'],
      fields: { kind: 'Посылка', destinationPostalCode: '000101', weightGrams: 9550 },
      storageEndsAt: null,
    },
    {
      id: 'demo-source-conflict',
      barcode: 'I000000000007',
      revision: 1,
      type: 'returned',
      sources: ['registration', 'incoming'],
      fields: { kind: 'Посылка', destinationPostalCode: '000201', weightGrams: 500 },
      storageEndsAt: null,
    },
    {
      id: 'demo-ems',
      barcode: 'ЕA0123456789RU',
      revision: 1,
      type: 'accepted',
      sources: ['registration'],
      fields: { kind: 'Отправление EMS', destinationPostalCode: '000201', weightGrams: 500 },
      storageEndsAt: '2026-11-26T18:00:00+03:00',
    },
    {
      id: 'demo-firstclass',
      barcode: 'I000000000012',
      revision: 1,
      type: 'accepted',
      sources: ['registration'],
      fields: { kind: 'Письмо 1-го класса', destinationPostalCode: '000101', weightGrams: 80 },
      storageEndsAt: '2026-11-26T18:00:00+03:00',
    },
    {
      id: 'demo-registered',
      barcode: 'I000000000013',
      revision: 1,
      type: 'accepted',
      sources: ['registration'],
      fields: { kind: 'Бандероль', destinationPostalCode: '000101', weightGrams: 120 },
      storageEndsAt: '2026-11-26T18:00:00+03:00',
    },
    {
      id: 'demo-east-parcel',
      barcode: 'I000000000014',
      revision: 1,
      type: 'accepted',
      sources: ['registration'],
      fields: { kind: 'Посылка', destinationPostalCode: '301000', weightGrams: 640 },
      storageEndsAt: '2026-11-26T18:00:00+03:00',
    },
    {
      id: 'demo-west-letter',
      barcode: 'I000000000015',
      revision: 1,
      type: 'accepted',
      sources: ['registration'],
      fields: { kind: 'Письмо 1-го класса', destinationPostalCode: '190150', weightGrams: 90 },
      storageEndsAt: '2026-11-26T18:00:00+03:00',
    },
    {
      id: 'demo-small-packet',
      barcode: 'I000000000016',
      revision: 1,
      type: 'accepted',
      sources: ['registration'],
      fields: { kind: 'Мелкий пакет', destinationPostalCode: '000201', weightGrams: 240 },
      storageEndsAt: '2026-11-26T18:00:00+03:00',
    },
  ] satisfies readonly ShipmentCard[],
  sourceOverrides: [
    { shipmentId: 'demo-source-conflict', source: 'incoming', fields: { weightGrams: 600 } },
  ] satisfies readonly {
    shipmentId: string;
    source: ShipmentSource;
    fields: Partial<ShipmentCard['fields']>;
  }[],
  containers: [
    {
      id: northContainerId,
      batchId,
      directionId: 'demo-north',
      revision: 1,
      status: 'open',
      allowedGroups: ['ПК', 'ПО'],
      tareWeightGrams: 50,
      modelId: 'demo-box',
      grossWeightGrams: 9600,
      maxGrossWeightGrams: 10000,
    },
    {
      id: southContainerId,
      batchId,
      directionId: 'demo-south',
      revision: 1,
      status: 'open',
      allowedGroups: ['ПО'],
      tareWeightGrams: 50,
      modelId: 'demo-box',
      grossWeightGrams: 1250,
      maxGrossWeightGrams: 10000,
    },
  ] satisfies readonly (ContainerSummary & { tareWeightGrams: number })[],
  placements: [
    { shipmentId: 'demo-duplicate', containerId: southContainerId, batchId, kind: 'Посылка' },
    { shipmentId: 'demo-north-preloaded', containerId: northContainerId, batchId, kind: 'Посылка' },
  ] satisfies readonly Placement[],
};

type AssemblyExample =
  | { barcode: string; stage: 'lookup'; expected: LookupError }
  | { barcode: string; stage: 'prepare'; expected: PlacementError }
  | {
      barcode: string;
      stage: 'confirm';
      expected: { containerId: string; grossWeightGrams: number };
    };

export const assemblyExamples = [
  {
    barcode: 'I000000000001',
    stage: 'confirm',
    expected: { containerId: northContainerId, grossWeightGrams: 9900 },
  },
  {
    barcode: 'I000000000002',
    stage: 'prepare',
    expected: { code: 'ALREADY_PLACED', placement: demoAssembly.placements[0] },
  },
  {
    barcode: 'I000000000003',
    stage: 'prepare',
    expected: {
      code: 'CAPACITY_EXCEEDED',
      containerId: northContainerId,
      projectedGrossWeightGrams: 10250,
      maxGrossWeightGrams: 10000,
    },
  },
  {
    barcode: 'I000000000004',
    stage: 'confirm',
    expected: { containerId: southContainerId, grossWeightGrams: 1950 },
  },
  {
    barcode: 'I000000000005',
    stage: 'prepare',
    expected: { code: 'NOT_READY', reason: 'STORAGE_ACTIVE' },
  },
  {
    barcode: 'I000000000099',
    stage: 'lookup',
    expected: { code: 'SHIPMENT_NOT_FOUND', barcode: 'I000000000099' },
  },
  { barcode: '123', stage: 'lookup', expected: { code: 'INVALID_BARCODE' } },
] satisfies readonly AssemblyExample[];
