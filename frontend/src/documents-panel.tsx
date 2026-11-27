import { useEffect, useRef, useState } from 'react';
import type { DispatchBlocker, DispatchError, DispatchService, DispatchView, DocumentReference, PrintOutcome } from '../../common/documents.ts';
import { storageError } from './assembly-display.ts';
import { DocumentPreview } from './document-preview.tsx';

const outcomeLabels = {
  printed: 'Напечатано',
  cancelled: 'Отмена',
  failed: 'Ошибка печати',
} satisfies Record<PrintOutcome, string>;

function errorMessage(error: DispatchError) {
  switch (error.code) {
    case 'BATCH_NOT_FOUND': return 'Партия не найдена.';
    case 'TRANSFERRED': return 'Партия передана. Документы доступны для просмотра.';
    case 'DOCUMENT_STALE': return 'Версия устарела. Сформируйте актуальные документы.';
    case 'ATTEMPT_NOT_FOUND': return 'Попытка печати не найдена.';
    case 'ATTEMPT_FINISHED': return 'Результат попытки уже зарегистрирован.';
    case 'STATE_CHANGED': return 'Данные изменились. Обновите партию и проверьте состав.';
    case 'INVALID_FILTER': return 'Неверные параметры поиска.';
    case 'NOT_READY': return 'Партия пока не готова к передаче.';
  }
}

function blockerMessage(blocker: DispatchBlocker) {
  switch (blocker.code) {
    case 'EMPTY_BATCH': return 'В партии пока нет вложений.';
    case 'CONTAINER_OPEN': return `Закройте ёмкость ${blocker.containerId}.`;
    case 'DOCUMENT_MISSING': return `Сформируйте документ ${blocker.documentId}.`;
    case 'PRINT_REQUIRED': return `Подтвердите печать ${blocker.documentId}.`;
  }
}

export function DocumentsPanel({ batchId, service, disabled, onCorrected }: {
  batchId: string;
  service: DispatchService;
  disabled: boolean;
  onCorrected: () => void;
}) {
  const [view, setView] = useState<DispatchView>();
  const [selected, select] = useState<DocumentReference>();
  const [status, setStatus] = useState<{ message: string; error?: boolean }>();
  const [busy, setBusy] = useState(false);
  const activeAction = useRef(false);
  const report = (message: string, error = false) => setStatus({ message, error });

  useEffect(() => {
    let mounted = true;
    service.getDispatch(batchId).then((result) => {
      if (!mounted) return;
      if (result.ok) setView(result.value);
      else report(errorMessage(result.error), true);
    }).catch(() => { if (mounted) report(storageError, true); });
    return () => { mounted = false; };
  }, [service, batchId]);

  async function refresh() {
    const result = await service.getDispatch(batchId);
    if (result.ok) setView(result.value);
    else report(errorMessage(result.error), true);
  }

  async function run(action: () => Promise<void>) {
    if (disabled || activeAction.current) return;
    activeAction.current = true;
    setBusy(true);
    setStatus(undefined);
    try { await action(); } catch { report(storageError, true); }
    finally {
      activeAction.current = false;
      setBusy(false);
    }
  }

  const record = view?.records.find(({ snapshot }) => selected?.documentId === snapshot.id && selected.version === snapshot.version);
  const pending = record?.attempts.find(({ status }) => status === 'pending');
  const correctablePlace = record?.current && record.snapshot.kind === 'label' ? record.snapshot.place : undefined;
  const transferred = Boolean(view?.transfer);
  const locked = busy || disabled;

  async function print() {
    if (!selected || !record?.current) return;
    await run(async () => {
      const result = await service.startPrint(selected);
      await refresh();
      if (!result.ok) {
        report(errorMessage(result.error), true);
        return;
      }
      try {
        window.print();
        report('Укажите результат после выхода из диалога печати.');
      } catch {
        await service.finishPrint(result.value.id, 'failed');
        await refresh();
        report('Не удалось открыть диалог печати. Повторите попытку.', true);
      }
    });
  }

  return (
    <section className="panel documents-panel" aria-labelledby="documents-title">
      <div className="section-heading">
        <h2 id="documents-title">Документы партии</h2>
        <button type="button" className="secondary" disabled={locked || transferred || !view} onClick={() => void run(async () => {
          const result = await service.generateDocuments(batchId);
          if (result.ok) setView(result.value);
          else {
            report(errorMessage(result.error), true);
            await refresh();
          }
        })}>Сформировать документы</button>
      </div>
      {status && <p role={status.error ? 'alert' : 'status'} className={`notice ${status.error ? 'error' : 'info'}`}>{status.message}</p>}
      {!view && <button type="button" disabled={locked} onClick={() => void run(refresh)}>Обновить документы</button>}
      {view && !view.records.length && <p>Сформируйте ярлыки после закрытия ёмкостей.</p>}
      {view?.blockers.length ? (
        <details className="container-controls">
          <summary>До готовности к вывозу: {view.blockers.length}</summary>
          <ul>{view.blockers.map((blocker) => <li key={`${blocker.code}:${blocker.containerId ?? blocker.documentId ?? ''}`}>
            {blockerMessage(blocker)}
          </li>)}</ul>
        </details>
      ) : view && <p role="status">{transferred ? 'Партия передана.' : 'Документы готовы к вывозу.'}</p>}
      <ul className="document-list">
        {view?.records.map(({ snapshot, current, printed, attempts }) => (
          <li key={`${snapshot.id}:${snapshot.version}`}>
            <button type="button" className="secondary" disabled={locked}
              aria-pressed={record?.snapshot === snapshot}
              onClick={() => select({ documentId: snapshot.id, version: snapshot.version })}>
              {snapshot.kind === 'label' ? 'Ярлык' : 'Накладная ф. 23-а'} · {snapshot.id} · версия {snapshot.version}
            </button>
            <span>{!current ? 'Устарел' : printed ? 'Напечатан' : attempts.at(-1)?.status === 'failed'
              ? 'Ошибка печати' : 'Ожидает печати'}</span>
          </li>
        ))}
      </ul>
      {record && (
        <>
          <DocumentPreview document={record.snapshot} />
          <div className="container-actions print-actions">
            {record.current && !transferred && (
              <button type="button" disabled={locked} onClick={() => void print()}>
                {pending ? 'Открыть диалог снова' : record.attempts.length ? 'Повторить печать' : 'Печать'}
              </button>
            )}
            {correctablePlace && !transferred && (
              <button type="button" className="secondary" disabled={locked} onClick={() => {
                if (!window.confirm('Открыть ёмкость для исправления? Ярлык и накладную потребуется сформировать заново.')) return;
                void run(async () => {
                  const result = await service.reopenForCorrection(batchId, {
                    containerId: correctablePlace.containerId, containerRevision: correctablePlace.revision,
                  });
                  if (!result.ok) {
                    report(errorMessage(result.error), true);
                    await refresh();
                    return;
                  }
                  setView(result.value);
                  onCorrected();
                });
              }}>Вернуть ёмкость на исправление</button>
            )}
          </div>
          {!record.current && <p role="status">Эта версия хранится в истории. Сформируйте актуальные документы после закрытия ёмкостей.</p>}
          {pending && (
            <fieldset className="print-actions" disabled={locked}>
              <legend>Результат попытки печати</legend>
              <div className="container-actions">
                {(Object.keys(outcomeLabels) as PrintOutcome[]).map((outcome) => (
                  <button type="button" className="secondary" key={outcome} onClick={() => void run(async () => {
                    const result = await service.finishPrint(pending.id, outcome);
                    await refresh();
                    report(result.ok ? outcomeLabels[outcome] : errorMessage(result.error), !result.ok || outcome === 'failed');
                  })}>{outcomeLabels[outcome]}</button>
                ))}
              </div>
            </fieldset>
          )}
          {record.attempts.length > 0 && (
            <details className="container-controls">
              <summary>История попыток: {record.attempts.length}</summary>
              <ol>{record.attempts.map(({ id, status }) => <li key={id}>
                {status === 'pending' ? 'Результат не указан' : outcomeLabels[status]}
              </li>)}</ol>
            </details>
          )}
        </>
      )}
    </section>
  );
}
