import type { RouteManifestDetails } from '../common/documents.ts';

export function normalizeManifestDetails(input: RouteManifestDetails): RouteManifestDetails | null {
  const { exchangeBoxes, exchangeBags } = input;
  if (![exchangeBoxes, exchangeBags].every((count) => Number.isSafeInteger(count) && count >= 0)) return null;
  const departedAt = input.departedAt.trim();
  if (departedAt && (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/.test(departedAt)
    || !Number.isFinite(Date.parse(departedAt))
    || new Date(departedAt.slice(0, 10)).toISOString().slice(0, 10) !== departedAt.slice(0, 10))) return null;
  return { exchangeBoxes, exchangeBags, departedAt, escort: input.escort.trim(),
    credential: input.credential.trim(), dispatchSeal: input.dispatchSeal.trim() };
}
