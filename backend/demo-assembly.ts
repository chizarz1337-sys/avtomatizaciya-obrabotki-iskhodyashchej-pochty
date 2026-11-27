import { demoAssembly, demoContainerModels } from '../common/assembly.fixtures.ts';
import type { ShipmentSource } from '../common/assembly.ts';
import type { SourceShipment } from './shipment-sources.ts';
import { createAssemblyService } from './assembly-service.ts';
import { createMemoryAssemblyStore } from './assembly-store.ts';
import type { AssemblyState, AssemblyStore } from './assembly-store.ts';
import { createIndexedDbAssemblyStore } from './indexeddb-assembly-store.ts';
import type { IndexedDbAssemblyOptions } from './indexeddb-assembly-store.ts';
import { createMockShipmentProvider } from './shipment-sources.ts';
import { syntheticImportShipments } from './import/shipment-import.fixtures.ts';

export function createDemoAssemblyState(): AssemblyState {
  return structuredClone({
    batches: [{ id: demoAssembly.batchId, status: 'open' }],
    containers: demoAssembly.containers,
    placements: demoAssembly.placements,
    confirmedShipments: [],
  });
}

export function createDemoAssemblyService(store: AssemblyStore = createMemoryAssemblyStore(createDemoAssemblyState())) {
  const sources: readonly ShipmentSource[] = ['registration', 'incoming'];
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
    return createMockShipmentProvider(records);
  });

  return createAssemblyService({
    store,
    providers,
    directionsByPostalCode: new Map(demoAssembly.directions.map(({ postalCode, id }) => [postalCode, id])),
    groupsByKind: new Map(Object.entries(demoAssembly.groupsByKind)),
    now: () => Date.parse(demoAssembly.now),
    containerModels: demoContainerModels,
    dispatchSettings: {
      models: demoContainerModels,
      directionName: (id) => demoAssembly.directions.find((direction) => direction.id === id)?.name ?? id,
      origin: 'Учебное ОПС 000001',
    },
    initialPlacements: new Map(demoAssembly.shipments
      .filter(({ id }) => demoAssembly.placements.some(({ shipmentId }) => shipmentId === id))
      .map((shipment) => [shipment.id, shipment])),
  });
}

export function createBrowserDemoAssemblyService(options?: IndexedDbAssemblyOptions) {
  return createDemoAssemblyService(createIndexedDbAssemblyStore(createDemoAssemblyState(), options));
}
