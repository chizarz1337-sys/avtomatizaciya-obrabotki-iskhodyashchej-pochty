import type { SourceShipment } from '../shipment-sources.ts';

// Handwritten rows for the public demo. None are derived from the supplied workbook.
export const syntheticImportShipments = [
  {
    id: 'import-demo-expired', barcode: 'N900000000001', revision: 1, source: 'registration', type: 'accepted',
    fields: { kind: 'Посылка', weightGrams: 180, destinationPostalCode: '000201' },
    storageEndsAt: '2026-11-26T12:00:00+03:00',
  },
  {
    id: 'import-demo-storage-unknown', barcode: 'N900000000002', revision: 1, source: 'registration', type: 'accepted',
    fields: { kind: 'Посылка', weightGrams: 150, destinationPostalCode: '000201' },
    storageEndsAt: null,
  },
  {
    id: 'import-demo-returns', barcode: 'N900000000003', revision: 1, source: 'registration', type: 'returned',
    fields: { kind: 'Посылка', weightGrams: 390, destinationPostalCode: '000201' },
    storageEndsAt: null,
  },
  {
    id: 'import-demo-returns', barcode: 'N900000000003', revision: 1, source: 'incoming', type: 'returned',
    fields: { kind: 'Посылка', weightGrams: 410, destinationPostalCode: '000201' },
    storageEndsAt: null,
    incomingOperation: { id: 'demo-return', revision: 1, type: 'returned', occurredAt: '2026-11-27T09:00:00+03:00' },
  },
  {
    id: 'import-demo-forward', barcode: 'N900000000004', revision: 1, source: 'incoming', type: 'forwarded',
    fields: { kind: 'Посылка', weightGrams: 240, destinationPostalCode: '000101' },
    storageEndsAt: null,
    incomingOperation: {
      id: 'demo-forward', revision: 2, type: 'forwarded', occurredAt: '2026-11-27T10:00:00+03:00',
      destinationPostalCode: '000201',
    },
  },
  {
    id: 'import-demo-no-route', barcode: 'N900000000005', revision: 1, source: 'incoming', type: 'forwarded',
    fields: { kind: 'Посылка', weightGrams: 240, destinationPostalCode: '000999' },
    storageEndsAt: null,
  },
  {
    id: 'import-demo-in-prefix', barcode: 'IN900000000006', revision: 1, source: 'incoming', type: 'forwarded',
    fields: { kind: 'Посылка', weightGrams: 250, destinationPostalCode: '000201' },
    storageEndsAt: null,
  },
  {
    id: 'demo-forward-no-operation', barcode: 'N900000000007', revision: 1, source: 'incoming', type: 'forwarded',
    fields: { kind: 'Посылка', weightGrams: 240, destinationPostalCode: '000201' },
    storageEndsAt: null,
    incomingOperation: null,
  },
] satisfies readonly SourceShipment[];
