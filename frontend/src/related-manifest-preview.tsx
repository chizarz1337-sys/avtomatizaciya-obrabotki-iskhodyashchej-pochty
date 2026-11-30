import type { DocumentPlace, RelatedManifestForms } from '../../common/documents.ts';
import { formatManifestWeight } from '../../backend/manifest-weights.ts';

export function RelatedManifestPreview({ forms, places }: { forms: RelatedManifestForms; places: readonly DocumentPlace[] }) {
  if (!forms.f23ByExchangePoint.length && !forms.f16ByGroup.length) return null;
  const byId = new Map(places.map((place) => [place.containerId, place]));
  return <section className="related-manifests details" aria-label="Связанные формы">
    <h3>Связанные формы</h3>
    {forms.f23ByExchangePoint.map(({ exchangePointId, placeIds }) => <details key={exchangePointId}>
      <summary>Ф. 23 · {exchangePointId}</summary>
      <p><strong>Не для печати</strong></p>
      <ul>{placeIds.map((id) => {
        const place = byId.get(id);
        return <li key={id}>{id}{place && ` · ${place.modelName} · ${formatManifestWeight(place.grossWeightGrams)} кг`}</li>;
      })}</ul>
    </details>)}
    {forms.f16ByGroup.map(({ exchangePointId, groupId, shipmentIds }) => <details key={`${exchangePointId}:${groupId}`}>
      <summary>Ф. 16 · {exchangePointId} · {groupId}</summary>
      <p><strong>Не для печати</strong></p>
      <ul>{shipmentIds.map((id) => <li key={id}>{id}</li>)}</ul>
    </details>)}
  </section>;
}
