import type { AssemblyState } from './assembly-store.ts';
import { collectPlaces } from './dispatch-snapshot.ts';
import type { DispatchSettings } from './dispatch-snapshot.ts';
import { selectManifestRoutes } from './manifest-route-selection.ts';
import type { ManifestRouteDestination } from './manifest-route-selection.ts';
import { calculateManifestWeights } from './manifest-weights.ts';

export function prepareManifestRouteDrafts(
  state: AssemblyState,
  batchId: string,
  settings: DispatchSettings,
  destinations: ReadonlyMap<string, ManifestRouteDestination>,
) {
  if (!state.batches.some(({ id }) => id === batchId)) return { ok: false as const, code: 'BATCH_NOT_FOUND' as const };
  const places = collectPlaces(state, batchId, settings);
  if (places.open.length) return { ok: false as const, code: 'CONTAINERS_OPEN' as const, containerIds: places.open };
  if (!places.closed.length) return { ok: false as const, code: 'EMPTY_BATCH' as const };

  // The current assembly snapshot stores physical containers with direct placements only.
  const selected = selectManifestRoutes(batchId, places.closed.map((place) => ({
    id: place.containerId, kind: 'container' as const, revision: place.revision, directionId: place.directionId, place,
  })), destinations);
  if (!selected.ok) return { ok: false as const, code: 'ROUTE_SELECTION_FAILED' as const, issues: selected.issues };

  const drafts = [];
  const weightIssues = [];
  for (const { routeId, documentId, positions } of selected.routes) {
    const totals = calculateManifestWeights(positions.map(({ position }) => ({
      id: position.id, section: 'gross', actualGrossGrams: position.place.grossWeightGrams,
    })));
    if (!totals.ok) {
      weightIssues.push({ routeId, issues: totals.issues });
      continue;
    }
    drafts.push({
      routeId, documentId, totals: totals.totals,
      places: positions.map(({ position, exchangePointId }) => ({ place: position.place, exchangePointId })),
    });
  }
  if (weightIssues.length) return { ok: false as const, code: 'WEIGHTS_INVALID' as const, weightIssues };
  return { ok: true as const, drafts };
}
