import type { AssemblyService, BatchSnapshot, OpenContainerCommand } from '../../common/assembly.ts';
import { demoContainerModels } from '../../common/assembly.fixtures.ts';
import { directionName, formatMass, formatPercent } from './assembly-display.ts';
import { deriveBatchFlow } from './shipment-status.ts';
import { ConfirmedForwardingIndex } from './shipment-card-details.tsx';
import { CloseContainerForm, EditContainerForm, OpenContainerForm, PlacementControls } from './container-controls.tsx';
import type { RunContainerAction } from './container-controls.tsx';

export type BatchView = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; batch: BatchSnapshot };

export function BatchPanel({ view, refresh, refreshing, disabled, notice, service, run, onOpen }: {
  view: BatchView;
  refresh: () => void;
  refreshing?: boolean;
  disabled: boolean;
  notice?: { tone: 'error' | 'success' | 'info'; text: string };
  service: AssemblyService;
  run: RunContainerAction;
  onOpen: (opening: Omit<OpenContainerCommand, 'batchId'>) => void;
}) {
  return (
    <section className="panel batch-panel" aria-labelledby="batch-title">
      <div className="section-heading">
        <h2 id="batch-title">Рабочая партия</h2>
        <button className="secondary" type="button" onClick={refresh} title="Обновить состав партии"
          disabled={disabled || view.kind === 'loading' || refreshing}>{refreshing ? 'Обновляем…' : 'Обновить'}</button>
      </div>
      {notice && <p className={`notice ${notice.tone}`} role={notice.tone === 'error' ? 'alert' : 'status'}>{notice.text}</p>}
      {view.kind === 'loading' && <p role="status">Загружаем партию…</p>}
      {view.kind === 'error' && <p className="notice error" role="alert">{view.message}</p>}
      {view.kind === 'ready' && (
        <>
          {(() => {
            const flow = deriveBatchFlow(view.batch);
            return <>
              <p className="muted">{view.batch.id} · {view.batch.status === 'open' ? 'Открыта' : 'Закрыта'} · {flow.summary}</p>
              <p className="status-flow" role="status"><span className="status-hint">{flow.hint}</span></p>
            </>;
          })()}
          {view.batch.status === 'open' && <OpenContainerForm disabled={disabled} onOpen={onOpen} />}
          {!view.batch.containers.length && <p>В партии пока нет ёмкостей.</p>}
          <div className="containers">
            {view.batch.containers.map((container) => (
              <article className="container-card" id={`container-${container.id}`} key={container.id} tabIndex={-1}>
                <div className="section-heading">
                  <h3>{directionName(container.directionId)}</h3>
                  <span className="status">{container.status === 'open' ? 'Открыта' : 'Закрыта'}</span>
                </div>
                <p className="barcode muted">{container.id}</p>
                <p className="chip-row">
                  <span className="chip">
                    {demoContainerModels.find(({ id }) => id === container.modelId)?.name ?? container.modelId ?? 'Модель не указана'}
                  </span>
                  <span className="chip">{container.allowedGroups.join(', ')}</span>
                  {container.sealNumber && <span className="chip">пломба {container.sealNumber}</span>}
                  {container.tareNumber && <span className="chip">тара {container.tareNumber}</span>}
                </p>
                <div className="mass-row">
                  <span>{formatMass(container.grossWeightGrams)} / {formatMass(container.maxGrossWeightGrams)}</span>
                  <strong>{formatPercent(container.fillPercent)}</strong>
                </div>
                <progress aria-label={`Заполнение ёмкости ${container.id}`}
                  value={container.grossWeightGrams} max={container.maxGrossWeightGrams} />
                <details>
                  <summary>Вложения: {container.placements.length}</summary>
                  <ul className="placements">
                    {container.placements.map((placement) => (
                      <li key={placement.shipmentId}>
                        <div className="placement-row">
                          <span className="barcode">{placement.shipment?.barcode ?? placement.shipmentId}</span>
                          <span>{placement.shipment?.fields.weightGrams == null
                            ? '—' : formatMass(placement.shipment.fields.weightGrams)}</span>
                        </div>
                        {placement.shipment && <ConfirmedForwardingIndex shipment={placement.shipment} />}
                        {view.batch.status === 'open' && container.status === 'open' &&
                          <PlacementControls container={container} containers={view.batch.containers} placement={placement}
                            service={service} run={run} disabled={disabled} />}
                      </li>
                    ))}
                  </ul>
                  {!container.placements.length && <p className="muted">Ёмкость пуста.</p>}
                </details>
                {view.batch.status === 'open' && container.status === 'open' &&
                  <>
                    <EditContainerForm container={container} service={service} run={run} disabled={disabled} />
                    <CloseContainerForm container={container} service={service} run={run} disabled={disabled} />
                  </>}
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
