import type { ShipmentCard, ShipmentReadinessStatus, ShipmentSource, ShipmentType, SourceConflict } from '../common/assembly.ts';

export type SourceShipment = Omit<ShipmentCard, 'sources' | 'type' | 'manualRegistration'> & {
  source: Exclude<ShipmentSource, 'manual'>;
  type: ShipmentType;
  readiness?: ShipmentReadinessStatus;
};

export interface ShipmentProvider {
  findByBarcode(barcode: string): Promise<SourceShipment | null>;
  findById(id: string): Promise<SourceShipment | null>;
}

export function normalizeBarcode(input: string): string | null {
  const barcode = input.trim().toUpperCase();
  const domestic = /^(?:IN|I|N)[0-9]{12}$/;
  const international = /^[A-Z]{2}[0-9]{9}[0-9X][A-Z]{2}$/;
  const ems = /^Е[A-Z][0-9]{9}[0-9Х][A-Z]{2}$/;
  return domestic.test(barcode) || international.test(barcode) || ems.test(barcode)
    ? barcode
    : null;
}

export function createMockShipmentProvider(records: readonly SourceShipment[]): ShipmentProvider {
  const byBarcode = new Map(records.map((record) => [record.barcode, record]));
  const byId = new Map(records.map((record) => [record.id, record]));

  return {
    async findByBarcode(barcode) {
      return byBarcode.get(barcode) ?? null;
    },
    async findById(id) {
      return byId.get(id) ?? null;
    },
  };
}

export async function resolveShipment(
  providers: readonly ShipmentProvider[],
  find: (provider: ShipmentProvider) => Promise<SourceShipment | null>,
) {
  const reads = await Promise.allSettled(providers.map(async (provider) => find(provider)));
  const incomplete = reads.some(({ status }) => status === 'rejected');
  const records = reads.flatMap((read) => read.status === 'fulfilled' && read.value ? [read.value] : []);
  const first = records[0];
  if (!first) {
    if (incomplete) throw new Error('Shipment source unavailable');
    return null;
  }

  const conflicts: SourceConflict[] = [];

  function resolveField<T extends string | number>(
    field: SourceConflict['field'],
    read: (record: SourceShipment) => T | null,
    sourceRecords: readonly SourceShipment[],
  ): T | null {
    const values = sourceRecords.map((record) => ({ source: record.source, value: read(record) }));
    const populated = new Set(values.map(({ value }) => value).filter((value) => value !== null));

    if (populated.size > 1) {
      conflicts.push({ field, values });
      return null;
    }

    return populated.values().next().value ?? null;
  }

  // An operation withdrawn by its source can no longer establish an expiry or a readiness conflict.
  const activeRecords = records.filter(({ readiness }) => readiness !== 'cancelled');
  const cardRecords = activeRecords.length ? activeRecords : records;
  const readiness = resolveField('readiness', (record) => record.readiness ?? null, activeRecords);
  const incoming = records.find((record) => record.source === 'incoming' && record.incomingOperation !== undefined);
  const incomingOperation = incoming?.readiness === 'cancelled' ? null : incoming?.incomingOperation;
  const shipment: ShipmentCard = {
    id: first.id,
    barcode: first.barcode,
    revision: Math.max(...records.map(({ revision }) => revision)),
    // A required field stays displayable while its conflict blocks placement.
    type: resolveField('type', (record) => record.type, cardRecords) ?? cardRecords[0].type,
    sources: [...new Set(records.map(({ source }) => source))],
    ...(records.every(({ dataset }) => dataset === 'synthetic-import') ? { dataset: 'synthetic-import' as const } : {}),
    ...(incomingOperation !== undefined ? { incomingOperation } : {}),
    fields: {
      kind: resolveField('kind', (record) => record.fields.kind, cardRecords),
      destinationPostalCode: incomingOperation?.type === 'forwarded' ? incomingOperation.destinationPostalCode
        : resolveField('destinationPostalCode', (record) => record.fields.destinationPostalCode, cardRecords),
      weightGrams: resolveField('weightGrams', (record) => record.fields.weightGrams, cardRecords),
    },
    storageEndsAt: resolveField('storageEndsAt', (record) => record.storageEndsAt, activeRecords),
  };

  return { shipment, conflicts, readiness, hasCancellation: activeRecords.length < records.length, incomplete };
}
