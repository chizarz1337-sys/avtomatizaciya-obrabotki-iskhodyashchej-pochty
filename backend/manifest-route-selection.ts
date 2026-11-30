export interface ManifestRoutePosition {
  id: string;
  kind: 'container' | 'rpo-group' | 'open-rpo';
  revision: number;
  directionId: string;
}

export interface ManifestRouteDestination {
  routeId: string;
  exchangePointId: string;
}

type RouteSelectionIssue = {
  code: 'ROUTE_MISSING' | 'DUPLICATE_POSITION';
  position: ManifestRoutePosition;
};

export function routeManifestId(batchId: string, routeId: string) {
  return `F23A:route:${encodeURIComponent(batchId)}:${encodeURIComponent(routeId)}`;
}

export function selectManifestRoutes<T extends ManifestRoutePosition>(
  batchId: string,
  positions: readonly T[],
  destinations: ReadonlyMap<string, ManifestRouteDestination>,
) {
  type Route = { routeId: string; documentId: string; positions: { position: T; exchangePointId: string }[] };
  const routes = new Map<string, Route>();
  const seen = new Set<string>();
  const issues: RouteSelectionIssue[] = [];

  for (const position of positions) {
    const key = `${position.kind}:${position.id}`;
    if (seen.has(key)) {
      issues.push({ code: 'DUPLICATE_POSITION', position });
      continue;
    }
    seen.add(key);

    const destination = destinations.get(position.directionId);
    if (!destination) {
      issues.push({ code: 'ROUTE_MISSING', position });
      continue;
    }

    const { routeId, exchangePointId } = destination;
    let route = routes.get(routeId);
    if (!route) {
      route = { routeId, documentId: routeManifestId(batchId, routeId), positions: [] };
      routes.set(routeId, route);
    }
    route.positions.push({ position, exchangePointId });
  }

  return issues.length ? { ok: false as const, issues } : { ok: true as const, routes: [...routes.values()] };
}
