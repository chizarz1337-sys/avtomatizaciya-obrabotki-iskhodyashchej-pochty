import { demoAssembly } from '../common/assembly.fixtures.ts';
import type { DispatchPlanRead } from './dispatch-remainder.ts';

const plan: DispatchPlanRead = {
  status: 'ready',
  revision: 1,
  checkedAt: demoAssembly.now,
  positions: [
    { id: 'north-return', shipmentId: 'demo-north-preloaded', barcode: 'I000000000006', routeId: 'north-route',
      routeName: 'Север', basis: 'Возврат', shelf: 'С-01' },
    { id: 'south-return', shipmentId: 'demo-duplicate', barcode: 'I000000000002', routeId: 'south-route',
      routeName: 'Юг', basis: 'Возврат', shelf: 'Ю-01' },
    { id: 'south-forward', shipmentId: 'demo-forwarded', barcode: 'I000000000004', routeId: 'south-route',
      routeName: 'Юг', basis: 'Досыл', shelf: 'Ю-03' },
  ],
};

export function readDemoDispatchPlan(batchId: string) {
  return batchId === demoAssembly.batchId ? plan : undefined;
}
