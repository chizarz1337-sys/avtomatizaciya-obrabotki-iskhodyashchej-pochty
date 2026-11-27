import type { BatchSnapshot } from '../../common/assembly.ts';
import { directionName, formatMass, formatPercent } from './assembly-display.ts';

export type BatchView = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; batch: BatchSnapshot };

export function BatchPanel({ view, refresh }: { view: BatchView; refresh: () => void }) {
  return (
    <section className="panel batch-panel" aria-labelledby="batch-title">
      <div className="section-heading">
        <h2 id="batch-title">Рабочая партия</h2>
        <button className="secondary" type="button" onClick={refresh} disabled={view.kind === 'loading'}>Обновить</button>
      </div>
      {view.kind === 'loading' && <p role="status">Загружаем партию…</p>}
      {view.kind === 'error' && <p className="notice error" role="alert">{view.message}</p>}
      {view.kind === 'ready' && (
        <>
          <p className="muted">{view.batch.id} · {view.batch.status === 'open' ? 'Открыта' : 'Закрыта'}</p>
          {!view.batch.containers.length && <p>В партии пока нет ёмкостей.</p>}
          <div className="containers">
            {view.batch.containers.map((container) => (
              <article className="container-card" key={container.id}>
                <div className="section-heading">
                  <h3>{directionName(container.directionId)}</h3>
                  <span className="status">{container.status === 'open' ? 'Открыта' : 'Закрыта'}</span>
                </div>
                <p className="barcode muted">{container.id}</p>
                <div className="mass-row">
                  <span>{formatMass(container.grossWeightGrams)} / {formatMass(container.maxGrossWeightGrams)}</span>
                  <strong>{formatPercent(container.fillPercent)}</strong>
                </div>
                <progress aria-label={`Заполнение ёмкости ${container.id}`}
                  value={container.grossWeightGrams} max={container.maxGrossWeightGrams} />
                <details>
                  <summary>Вложения: {container.placements.length}</summary>
                  <ul className="placements">
                    {container.placements.map(({ shipmentId, shipment }) => (
                      <li key={shipmentId}>
                        <span className="barcode">{shipment?.barcode ?? shipmentId}</span>
                        <span>{shipment?.fields.weightGrams == null ? '—' : formatMass(shipment.fields.weightGrams)}</span>
                      </li>
                    ))}
                  </ul>
                  {!container.placements.length && <p className="muted">Ёмкость пуста.</p>}
                </details>
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
