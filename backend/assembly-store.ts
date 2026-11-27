import type { ContainerSummary, Placement, ShipmentCard } from '../common/assembly.ts';

export interface AssemblyState {
  batches: readonly { id: string; status: 'open' | 'closed' }[];
  containers: readonly ContainerSummary[];
  placements: readonly Placement[];
  confirmedShipments: readonly ShipmentCard[];
}

interface AssemblyUpdate<T> {
  result: T;
  nextState?: AssemblyState;
}

export interface AssemblyStore {
  read(): Promise<AssemblyState>;
  update<T>(change: (state: AssemblyState) => AssemblyUpdate<T>): Promise<T>;
}

export function createMemoryAssemblyStore(initial: AssemblyState): AssemblyStore {
  let state = structuredClone(initial);

  return {
    async read() {
      return structuredClone(state);
    },
    async update<T>(change: (state: AssemblyState) => AssemblyUpdate<T>) {
      // The callback is synchronous so no other update can interleave with it.
      const { result, nextState } = change(structuredClone(state));
      if (nextState) state = structuredClone(nextState);
      return result;
    },
  };
}
