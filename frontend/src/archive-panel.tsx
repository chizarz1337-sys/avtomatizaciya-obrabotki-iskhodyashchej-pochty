import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { BatchContainer } from '../../common/assembly.ts';
import type { ArchiveQuery, DispatchService, DocumentRecord, PrintOutcome, TransferReceipt } from '../../common/documents.ts';
import { demoAssembly } from '../../common/assembly.fixtures.ts';
import { filterArchivedContainers } from '../../backend/dispatch-archive.ts';
import { storageError } from './assembly-display.ts';
import { DocumentPreview } from './document-preview.tsx';
import { documentTitle, errorMessage, outcomeLabels, PrintHistory, TransferDetails } from './dispatch-display.tsx';
import { usePrintFlow } from './print-flow.ts';
import { formatOfficeTime } from './office-time.ts';

const pageSize = 12;
type ArchiveRecord = DocumentRecord & { transfer?: TransferReceipt; includedInTransfer: boolean };
type ArchiveView = { kind: 'loading' } | { kind: 'error'; message: string }
  | { kind: 'ready'; records: readonly ArchiveRecord[]; total: number };
type ArchiveFilters = ArchiveQuery & { closedFrom?: string; closedTo?: string };

function readFilters(form: HTMLFormElement): ArchiveFilters {
  const data = new FormData(form);
  const field = (name: string) => String(data.get(name) ?? '').trim() || undefined;
  const kind = field('kind');
  return {
    containerId: field('containerId'), manifestNumber: field('manifestNumber'),
    from: field('from'), to: field('to'), directionId: field('directionId'),
    closedFrom: field('closedFrom'), closedTo: field('closedTo'),
    routeId: field('routeId'), kind: kind === 'manifest' || kind === 'label' ? kind : undefined,
  };
}

export function ArchivePanel({ service, revision, onChanged, containers, onOpenContainer }: {
  service: DispatchService;
  revision: number;
  onChanged?: () => void;
  containers: readonly BatchContainer[];
  onOpenContainer: (id: string) => void;
}) {
  const [query, setQuery] = useState<ArchiveFilters>({});
  const [refreshRevision, setRefreshRevision] = useState(0);
  const [view, setView] = useState<ArchiveView>({ kind: 'loading' });
  const [selectedRef, select] = useState<{ id: string; version: number }>();
  const [status, setStatus] = useState<{ message: string; error?: boolean }>();
  const form = useRef<HTMLFormElement>(null);
  const selectedButton = useRef<HTMLButtonElement>(null);
  const offset = query.offset ?? 0;
  const flow = usePrintFlow(service, {
    report: (message, error) => setStatus({ message, error }),
    refresh: () => setRefreshRevision((current) => current + 1),
    onDocumentsChanged: () => onChanged?.(),
  });

  useEffect(() => {
    let active = true;
    service.searchArchive({ ...query, limit: pageSize }).then((result) => {
      if (!active) return;
      setView(result.ok ? { kind: 'ready', ...result.value } : { kind: 'error', message: errorMessage(result.error) });
    }).catch(() => { if (active) setView({ kind: 'error', message: storageError }); });
    return () => { active = false; };
  }, [service, query, revision, refreshRevision]);

  const selected = view.kind === 'ready'
    ? view.records.find(({ snapshot }) => snapshot.id === selectedRef?.id && snapshot.version === selectedRef?.version)
    : undefined;
  const pendingAttempt = selected?.attempts.find(({ status: attemptStatus }) => attemptStatus === 'pending');
  const canPrintHere = Boolean(selected?.current && !selected?.transfer);
  const searchContainers = Boolean(query.containerId || query.directionId || query.closedFrom || query.closedTo);
  const foundContainers = searchContainers ? filterArchivedContainers(containers, {
    containerId: query.containerId, directionId: query.directionId, from: query.closedFrom, to: query.closedTo,
  }) : [];

  function applyQuery(filters: ArchiveFilters) {
    select(undefined);
    setStatus(undefined);
    setView({ kind: 'loading' });
    setQuery(filters);
  }

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    applyQuery(readFilters(event.currentTarget));
  }

  function searchRelated(containerId: string) {
    const fields = form.current;
    fields?.reset();
    const input = fields?.elements.namedItem('containerId');
    if (input instanceof HTMLInputElement) {
      input.value = containerId;
      input.focus();
    }
    applyQuery({ containerId });
  }

  return (
    <section className="panel archive-panel" aria-labelledby="archive-title">
      <h2 id="archive-title">Поиск документов</h2>
      <form ref={form} onSubmit={search}>
        <div className="archive-filters">
          <label>ШИ ёмкости<input name="containerId" className="barcode" inputMode="numeric" /></label>
          <label>Номер накладной<input name="manifestNumber" className="barcode" /></label>
          <label>Дата формирования документа с<input type="date" name="from" /></label>
          <label>Дата формирования документа по<input type="date" name="to" /></label>
          <label>Дата закрытия ёмкости с<input type="date" name="closedFrom" /></label>
          <label>Дата закрытия ёмкости по<input type="date" name="closedTo" /></label>
          <label>Направление
            <select name="directionId">
              <option value="">Все направления</option>
              {demoAssembly.directions.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <label>Вид документа
            <select name="kind">
              <option value="">Все документы</option>
              <option value="manifest">Накладная ф. 23-а</option>
              <option value="label">Ярлык</option>
            </select>
          </label>
          <label>Маршрут накладной
            <select name="routeId">
              <option value="">Все маршруты</option>
              {demoAssembly.directions.map(({ routeId, name }) => <option key={routeId} value={routeId}>{name}</option>)}
            </select>
          </label>
        </div>
        <div className="container-actions">
          <button type="submit">Найти в архиве</button>
          <button type="button" className="secondary" onClick={() => {
            form.current?.reset();
            applyQuery({});
          }}>Сбросить фильтры</button>
        </div>
      </form>
      {foundContainers === null && <p role="alert">Проверьте период закрытия ёмкости.</p>}
      {searchContainers && foundContainers?.length === 0 && <p role="status">Ёмкости не найдены.</p>}
      {foundContainers?.map(({ id, status: containerStatus, closedAt }) => (
        <p key={id} className="container-actions">
          <button type="button" className="secondary" onClick={() => onOpenContainer(id)}>Ёмкость {id}</button>
          <span>{containerStatus === 'closed' ? closedAt ? `Закрыта ${formatOfficeTime(closedAt)}` : 'Закрыта, дата неизвестна' : 'Открыта'}</span>
        </p>
      ))}
      {view.kind === 'loading' && <p role="status">Ищем документы…</p>}
      {view.kind === 'error' && <p role="alert" className="notice error">{view.message}</p>}
      {view.kind === 'ready' && (view.records.length ? (
        <>
          <p role="status">Найдено документов: {view.total}</p>
          <ul className="document-list">
            {view.records.map((record) => (
              <li key={`${record.snapshot.id}:${record.snapshot.version}`}>
                <button type="button" className="secondary"
                  aria-pressed={record.snapshot.id === selectedRef?.id && record.snapshot.version === selectedRef?.version}
                  onClick={(event) => {
                    selectedButton.current = event.currentTarget;
                    select({ id: record.snapshot.id, version: record.snapshot.version });
                  }}>
                  {documentTitle(record.snapshot)} · {record.snapshot.id} · версия {record.snapshot.version}
                </button>
                <span>{record.includedInTransfer ? 'Передана' : record.transfer ? 'Версия не вошла в вывоз' : 'В работе'}
                  {' · '}{record.current ? 'Актуальная версия' : 'Устаревшая версия'}</span>
              </li>
            ))}
          </ul>
          {view.total > pageSize && <div className="container-actions">
            <button type="button" className="secondary" disabled={offset === 0}
              onClick={() => applyQuery({ ...query, offset: Math.max(0, offset - pageSize) })}>Предыдущая страница</button>
            <button type="button" className="secondary" disabled={offset + pageSize >= view.total}
              onClick={() => applyQuery({ ...query, offset: offset + pageSize })}>Следующая страница</button>
          </div>}
        </>
      ) : <p role="status">Документы не найдены.</p>)}
      {selected && (
        <div className={`archive-preview${canPrintHere ? ' print-ready' : ''}`}>
          <button className="secondary" type="button" onClick={() => { select(undefined); selectedButton.current?.focus(); }}>
            Закрыть предпросмотр
          </button>
          {status && <p role={status.error ? 'alert' : 'status'} className={`notice ${status.error ? 'error' : 'info'}`}>{status.message}</p>}
          <DocumentPreview document={selected.snapshot} />
          {canPrintHere && (
            <div className="container-actions print-actions">
              <button type="button" disabled={flow.busy}
                onClick={() => void flow.print({ documentId: selected.snapshot.id, version: selected.snapshot.version })}>
                {pendingAttempt ? 'Открыть диалог снова' : selected.attempts.length ? 'Повторить печать' : 'Печать'}
              </button>
            </div>
          )}
          {selected && pendingAttempt && !selected.transfer && (
            <fieldset className="print-actions" disabled={flow.busy}>
              <legend>Результат попытки печати</legend>
              <div className="container-actions">
                {(Object.keys(outcomeLabels) as PrintOutcome[]).map((outcome) => (
                  <button type="button" className="secondary" key={outcome}
                    onClick={() => void flow.finish(pendingAttempt.id, outcome)}>{outcomeLabels[outcome]}</button>
                ))}
              </div>
            </fieldset>
          )}
          <PrintHistory attempts={selected.attempts} />
          {selected.transfer && <TransferDetails receipt={selected.transfer} />}
          {selected.transfer && <p>{selected.includedInTransfer
            ? 'Версия вошла в вывоз. После передачи доступен просмотр.'
            : 'Версия не вошла в вывоз. Она доступна в истории для просмотра.'}</p>}
          <p className="muted">Сформирован {formatOfficeTime(selected.snapshot.createdAt)}</p>
          <div className="container-actions">
            {(selected.snapshot.kind === 'label' ? [selected.snapshot.place] : selected.snapshot.places).map(({ containerId }) => (
              <button className="secondary" key={containerId} type="button" onClick={() => searchRelated(containerId)}>
                Документы ёмкости {containerId}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
