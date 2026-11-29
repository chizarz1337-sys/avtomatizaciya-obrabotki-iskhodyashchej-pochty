import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { ArchiveQuery, DispatchService, DocumentRecord, TransferReceipt } from '../../common/documents.ts';
import { demoAssembly } from '../../common/assembly.fixtures.ts';
import { storageError } from './assembly-display.ts';
import { DocumentPreview } from './document-preview.tsx';
import { documentTitle, errorMessage, PrintHistory, TransferDetails } from './dispatch-display.tsx';
import { formatOfficeTime } from './office-time.ts';

const pageSize = 12;
type ArchiveRecord = DocumentRecord & { transfer?: TransferReceipt; includedInTransfer: boolean };
type ArchiveView = { kind: 'loading' } | { kind: 'error'; message: string }
  | { kind: 'ready'; records: readonly ArchiveRecord[]; total: number };

function readFilters(form: HTMLFormElement): ArchiveQuery {
  const data = new FormData(form);
  const field = (name: string) => String(data.get(name) ?? '').trim() || undefined;
  const kind = field('kind');
  return {
    containerId: field('containerId'), manifestNumber: field('manifestNumber'),
    from: field('from'), to: field('to'), directionId: field('directionId'),
    routeId: field('routeId'), kind: kind === 'manifest' || kind === 'label' ? kind : undefined,
  };
}

export function ArchivePanel({ service, revision }: { service: DispatchService; revision: number }) {
  const [query, setQuery] = useState<ArchiveQuery>({});
  const [view, setView] = useState<ArchiveView>({ kind: 'loading' });
  const [selected, select] = useState<ArchiveRecord>();
  const form = useRef<HTMLFormElement>(null);
  const selectedButton = useRef<HTMLButtonElement>(null);
  const offset = query.offset ?? 0;

  useEffect(() => {
    let active = true;
    setView({ kind: 'loading' });
    select(undefined);
    service.searchArchive({ ...query, limit: pageSize }).then((result) => {
      if (!active) return;
      setView(result.ok ? { kind: 'ready', ...result.value } : { kind: 'error', message: errorMessage(result.error) });
    }).catch(() => { if (active) setView({ kind: 'error', message: storageError }); });
    return () => { active = false; };
  }, [service, query, revision]);

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setQuery(readFilters(event.currentTarget));
  }

  function searchRelated(containerId: string) {
    const fields = form.current;
    fields?.reset();
    const input = fields?.elements.namedItem('containerId');
    if (input instanceof HTMLInputElement) {
      input.value = containerId;
      input.focus();
    }
    setQuery({ containerId });
  }

  return (
    <section className="panel archive-panel" aria-labelledby="archive-title">
      <h2 id="archive-title">Архив документов</h2>
      <form ref={form} onSubmit={search}>
        <div className="archive-filters">
          <label>ШИ ёмкости<input name="containerId" className="barcode" inputMode="numeric" /></label>
          <label>Номер накладной<input name="manifestNumber" className="barcode" /></label>
          <label>Дата с<input type="date" name="from" /></label>
          <label>Дата по<input type="date" name="to" /></label>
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
          <button type="button" className="secondary" onClick={() => { form.current?.reset(); setQuery({}); }}>Сбросить фильтры</button>
        </div>
      </form>
      {view.kind === 'loading' && <p role="status">Ищем документы…</p>}
      {view.kind === 'error' && <p role="alert" className="notice error">{view.message}</p>}
      {view.kind === 'ready' && (view.records.length ? (
        <>
          <p role="status">Найдено документов: {view.total}</p>
          <ul className="document-list">
            {view.records.map((record) => (
              <li key={`${record.snapshot.id}:${record.snapshot.version}`}>
                <button type="button" className="secondary" aria-pressed={record === selected}
                  onClick={(event) => { selectedButton.current = event.currentTarget; select(record); }}>
                  {documentTitle(record.snapshot)} · {record.snapshot.id} · версия {record.snapshot.version}
                </button>
                <span>{record.includedInTransfer ? 'Передана' : record.transfer ? 'Версия не вошла в вывоз' : 'В работе'}
                  {' · '}{record.current ? 'Актуальная версия' : 'Устаревшая версия'}</span>
              </li>
            ))}
          </ul>
          {view.total > pageSize && <div className="container-actions">
            <button type="button" className="secondary" disabled={offset === 0}
              onClick={() => setQuery({ ...query, offset: Math.max(0, offset - pageSize) })}>Предыдущая страница</button>
            <button type="button" className="secondary" disabled={offset + pageSize >= view.total}
              onClick={() => setQuery({ ...query, offset: offset + pageSize })}>Следующая страница</button>
          </div>}
        </>
      ) : <p role="status">Документы не найдены.</p>)}
      {selected && (
        <div className="archive-preview">
          <button className="secondary" type="button" onClick={() => { select(undefined); selectedButton.current?.focus(); }}>
            Закрыть предпросмотр
          </button>
          <DocumentPreview document={selected.snapshot} />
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
