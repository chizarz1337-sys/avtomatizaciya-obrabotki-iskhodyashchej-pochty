import { demoAssembly, demoContainerModels } from '../common/assembly.fixtures.ts';
import type { SourceShipment } from './shipment-sources.ts';
import { createAssemblyService } from './assembly-service.ts';
import { createMemoryAssemblyStore } from './assembly-store.ts';
import type { AssemblyState, AssemblyStore } from './assembly-store.ts';
import { createIndexedDbAssemblyStore } from './indexeddb-assembly-store.ts';
import type { IndexedDbAssemblyOptions } from './indexeddb-assembly-store.ts';
import { createMockShipmentProvider } from './shipment-sources.ts';
import { readDemoDispatchPlan } from './demo-dispatch-plan.ts';
import { classifyDemoContainer } from './container-category.ts';
import { syntheticImportShipments } from './import/shipment-import.fixtures.ts';

const readinessExamples = [
  { suffix: '008', source: 'registration', storageEndsAt: demoAssembly.now },
  { suffix: '009', source: 'registration', readiness: 'ready' },
  { suffix: '010', source: 'registration', readiness: 'ready' },
  { suffix: '010', source: 'incoming', readiness: 'not-ready' },
  { suffix: '011', source: 'registration', readiness: 'cancelled', storageEndsAt: demoAssembly.now },
] satisfies readonly (Pick<SourceShipment, 'source' | 'readiness'> & { suffix: string; storageEndsAt?: string })[];

// Полные границы двух интервалов telegram 494269 и поддерживаемые виды из обоих интервалов.
// Направления остаются учебными. Например, международный «Мелкий пакет» в эту выборку не входит.
const planKinds = new Set(Object.keys(demoAssembly.groupsByKind).filter((kind) => kind !== 'Мелкий пакет'));
const demoRouteRules = [
  { from: '187000', to: '200996', direction: 'demo-west' },
  { from: '214000', to: '416550', direction: 'demo-east' },
];
const demoDirections = new Map(demoAssembly.directions.map(({ postalCode, id }) => [postalCode, id]));

const demoReadinessShipments = readinessExamples.map(({ suffix, source, readiness, storageEndsAt }): SourceShipment => ({
  id: `demo-readiness-${suffix}`,
  barcode: `I000000000${suffix}`,
  revision: 1,
  type: 'accepted',
  source,
  readiness,
  fields: { kind: 'Посылка', destinationPostalCode: '000201', weightGrams: 100 },
  storageEndsAt: storageEndsAt ?? null,
}));

export function createDemoAssemblyState(): AssemblyState {
  return structuredClone({
    batches: [{ id: demoAssembly.batchId, status: 'open' }],
    containers: demoAssembly.containers,
    placements: demoAssembly.placements,
    confirmedShipments: [],
  });
}

export function createDemoAssemblyService(store: AssemblyStore = createMemoryAssemblyStore(createDemoAssemblyState()), routeManifests = false, withDispatchPlan = false) {
  const sources: readonly SourceShipment['source'][] = ['registration', 'incoming'];
  const providers = sources.map((source) => {
    const records: SourceShipment[] = demoAssembly.shipments
      .filter((shipment) => shipment.sources.some((value) => value === source))
      .map(({ sources: _sources, ...shipment }) => {
        const override = demoAssembly.sourceOverrides.find(
          (entry) => entry.shipmentId === shipment.id && entry.source === source,
        );
        return { ...shipment, source, fields: { ...shipment.fields, ...override?.fields } };
      });
    for (const record of syntheticImportShipments) {
      if (record.source === source) records.push({ ...record, dataset: 'synthetic-import' });
    }
    records.push(...demoReadinessShipments.filter((record) => record.source === source));
    return createMockShipmentProvider(records);
  });

  return createAssemblyService({
    store,
    providers,
    directionsByPostalCode: demoDirections,
    resolveDirection: (postalCode, kind) => postalCode === '000101' || postalCode === '000201'
      ? demoDirections.get(postalCode)
      : planKinds.has(kind) ? demoRouteRules.find(({ from, to }) => from <= postalCode && postalCode <= to)?.direction : undefined,
    groupsByKind: new Map(Object.entries(demoAssembly.groupsByKind)),
    now: () => Date.parse(demoAssembly.now),
    containerModels: demoContainerModels,
    dispatchSettings: {
      models: demoContainerModels,
      directionName: (id) => demoAssembly.directions.find((direction) => direction.id === id)?.name ?? id,
      directionPostalCode: (id) => demoAssembly.directions.find((direction) => direction.id === id)?.postalCode,
      initialShipmentBarcode: (id) => demoAssembly.shipments.find((shipment) => shipment.id === id)?.barcode,
      shipmentGroup: (kind) => demoAssembly.groupsByKind[kind as keyof typeof demoAssembly.groupsByKind],
      initialShipmentKind: (id) => demoAssembly.shipments.find((shipment) => shipment.id === id)?.fields.kind ?? undefined,
      origin: 'Учебное ОПС 000001',
      ...(withDispatchPlan ? { dispatchPlan: readDemoDispatchPlan } : {}),
      ...(routeManifests ? { manifest: {
        destinations: new Map(demoAssembly.directions.map(({ id, routeId, exchangePointId }) => [id, { routeId, exchangePointId }])),
        classify: (place: Parameters<typeof classifyDemoContainer>[0]) => classifyDemoContainer(place),
        // Учебный реестр уже подготовленных открытых РПО для демонстрации связанной ф. 16.
        openGroups: (batchId, routeId) => batchId === demoAssembly.batchId && routeId === 'east-route' ? [{
          exchangePointId: 'east-ops',
          groupId: 'demo-open-east',
          shipments: [{ id: 'I000000000901', weightGrams: 140 }, { id: 'I000000000902', weightGrams: 160 }],
        }] : [],
      } } : {}),
    },
    initialPlacements: new Map(demoAssembly.shipments
      .filter(({ id }) => demoAssembly.placements.some(({ shipmentId }) => shipmentId === id))
      .map((shipment) => [shipment.id, shipment])),
  });
}

export function createBrowserDemoAssemblyService(options?: IndexedDbAssemblyOptions, routeManifests = false, withDispatchPlan = false) {
  return createDemoAssemblyService(createIndexedDbAssemblyStore(createDemoAssemblyState(), options), routeManifests, withDispatchPlan);
}
