import { useEffect, useRef, useState } from 'react';
import type { BatchSnapshot } from '../../common/assembly.ts';
import type { DispatchService, DispatchView, DocumentReference, DocumentRecord, PrintOutcome, RemainderConfirmation, SaveRouteManifestCommand } from '../../common/documents.ts';
import { formatMass, storageError } from './assembly-display.ts';
import { DispatchRemainderPanel } from './dispatch-remainder-panel.tsx';
import { DocumentPreview } from './document-preview.tsx';
import { RouteManifestForm } from './route-manifest-form.tsx';
import { deriveDocumentsAction } from './shipment-status.ts';
import type { RouteFormDraft } from './route-manifest-form.tsx';

import { blockerMessage, documentTitle, errorMessage, outcomeLabels, PrintHistory, TransferDetails } from './dispatch-display.tsx';
import { usePrintFlow } from './print-flow.ts';

export function DocumentsPanel({ batch, active, service, disabled, routeEdits, onRouteEdit, onLookup, onCorrected, onTransferred, onDocumentsChanged, archivePrintRevision, onOpenContainer }: {
  batch: BatchSnapshot;
  active: boolean;
  service: DispatchService;
  disabled: boolean;
  routeEdits: Partial<Record<string, RouteFormDraft>>;
  onRouteEdit: (routeId: string, draft: RouteFormDraft | undefined) => void;
  onLookup: (barcode: string) => void;
  onOpenContainer: (id: string) => void;
  onCorrected: () => void;
  onTransferred: () => void;
  onDocumentsChanged: () => void;
  archivePrintRevision: number;
}) {
  const batchId = batch.id;
  const [view, setView] = useState<DispatchView>();
  const [refreshing, setRefreshing] = useState(false);
  const [selected, select] = useState<DocumentReference>();
  const [status, setStatus] = useState<{ message: string; error?: boolean }>();
  const [confirmation, setConfirmation] = useState<{
    documents: readonly DocumentRecord[];
    remainder?: RemainderConfirmation;
  }>();
  const [override, setOverride] = useState<RemainderConfirmation>();
  const [draftReason, setDraftReason] = useState('');
  const [reopenAsked, setReopenAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  const activeAction = useRef(false);
  const report = (message: string, error = false) => setStatus({ message, error });

  useEffect(() => {
    if (!active) return;
    let mounted = true;
    // The panel stays mounted when hidden, so its previous view can predate changes to the batch.
    setRefreshing(true);
    service.getDispatch(batchId).then((result) => {
      if (!mounted) return;
      if (result.ok) setView(result.value);
      else {
        setView(undefined);
        report(errorMessage(result.error), true);
      }
    }).catch(() => {
      if (!mounted) return;
      setView(undefined);
      report(storageError, true);
    }).finally(() => { if (mounted) setRefreshing(false); });
    return () => { mounted = false; };
  }, [active, service, batch, batchId, archivePrintRevision]);

  async function refresh() {
    const result = await service.getDispatch(batchId);
    if (result.ok) setView(result.value);
    else report(errorMessage(result.error), true);
  }

  async function run(action: () => Promise<void>) {
    if (disabled || refreshing || activeAction.current) return;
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
  useEffect(() => { setReopenAsked(false); }, [record?.snapshot.id, record?.snapshot.version]);
  const pending = record?.attempts.find(({ status }) => status === 'pending');
  const correctablePlace = record?.current && record.snapshot.kind === 'label' ? record.snapshot.place : undefined;
  const transferred = Boolean(view?.transfer);
  const canPrint = Boolean(record?.current && !transferred && !refreshing);
  const manifests = confirmation?.documents.flatMap(({ snapshot }) => snapshot.kind === 'manifest' ? [snapshot] : []) ?? [];
  const flow = usePrintFlow(service, { report, refresh: () => void refresh(), onDocumentsChanged });
  const locked = refreshing || busy || disabled || flow.busy;
  const remainder = view?.remainder;
  const knownRemainder = remainder?.status === 'ready' ? remainder : undefined;
  const overrideAccepted = Boolean(knownRemainder && override?.snapshotKey === knownRemainder.snapshotKey);
  const remainderBlocked = Boolean(remainder && (!knownRemainder || (knownRemainder.items.length && !overrideAccepted)));

  useEffect(() => {
    setOverride(undefined);
    setDraftReason('');
    setConfirmation(undefined);
  }, [remainder?.status, knownRemainder?.snapshotKey]);

  async function transfer() {
    if (!confirmation) return;
    const expected = confirmation.documents.map(({ snapshot }) => ({ documentId: snapshot.id, version: snapshot.version }));
    await run(async () => {
      const result = await service.transferBatch(batchId, expected, confirmation.remainder);
      setConfirmation(undefined);
      if (!result.ok) {
        if (result.error.code === 'PLAN_UNAVAILABLE' || result.error.code === 'REMAINDER_CHANGED') {
          setOverride(undefined);
          setDraftReason('');
        }
        await refresh();
        report(errorMessage(result.error), true);
        return;
      }
      setView((previous) => previous && { ...previous, transfer: result.value });
      onTransferred();
    });
  }

  async function saveRoute(command: SaveRouteManifestCommand) {
    await run(async () => {
      const result = await service.saveRouteManifest(command);
      if (!result.ok) {
        report(errorMessage(result.error), true);
        if (result.error.code === 'STATE_CHANGED') await refresh();
        return;
      }
      setView(result.value);
      const saved = result.value.records.find(({ snapshot, current }) => current && snapshot.kind === 'manifest'
        && snapshot.route?.id === command.routeId);
      if (saved) select({ documentId: saved.snapshot.id, version: saved.snapshot.version });
      onDocumentsChanged();
      onRouteEdit(command.routeId, undefined);
      report('Маршрутная накладная сохранена.');
    });
  }

  return (
    <section className={`panel documents-panel${canPrint ? ' print-ready' : ''}`} aria-labelledby="documents-title">
      <div className="section-heading">
        <h2 id="documents-title">Оформление и вывоз</h2>
        <button id="generate-documents" type="button" className="secondary" disabled={locked || transferred || !view} onClick={() => void run(async () => {
          const result = await service.generateDocuments(batchId);
          if (result.ok) {
            setView(result.value);
            onDocumentsChanged();
          }
          else {
            report(errorMessage(result.error), true);
            await refresh();
          }
        })}>{view?.routeDrafts ? 'Сформировать ярлыки' : 'Сформировать документы'}</button>
      </div>
      {view && !transferred && <p className="status-flow" role="status">
        <span className="status-hint">Следующий шаг: {deriveDocumentsAction(view)}</span>
      </p>}
      {status && <p role={status.error ? 'alert' : 'status'} className={`notice ${status.error ? 'error' : 'info'}`}>{status.message}</p>}
      {refreshing && <p role="status">Обновляем документы…</p>}
      {!view && !refreshing && <button type="button" disabled={locked} onClick={() => void run(refresh)}>Обновить документы</button>}
      {view && !view.records.length && <p>Сформируйте ярлыки после закрытия ёмкостей.</p>}
      {view?.transfer && <TransferDetails receipt={view.transfer} />}
      {!transferred && remainder && (
        <DispatchRemainderPanel remainder={remainder} disabled={locked}
          onRefresh={() => void run(refresh)} onLookup={onLookup} />
      )}
      {!transferred && view?.routeDrafts?.map((draft) => {
        const previous = view.records.find(({ snapshot }) => snapshot.id === draft.id && snapshot.version === draft.latestVersion)?.snapshot;
        const route = previous?.kind === 'manifest' ? previous.route : undefined;
        const basis = JSON.stringify([draft.latestVersion, draft.places]);
        return <RouteManifestForm key={`${draft.id}:${basis}`}
          batchId={batchId} draft={draft} details={route?.details}
          basis={basis} edited={routeEdits[draft.routeId]}
          onEdit={(edited) => onRouteEdit(draft.routeId, edited)}
          columns={route && new Map(route.assignments.map(({ containerId, column }) => [containerId, column]))}
          disabled={locked} onSave={(command) => void saveRoute(command)} />;
      })}
      {view && !view.transfer && (
        <div className="transfer-controls">
          {view.blockers.length > 0 ? (
            <details className="container-controls">
              <summary>До готовности к вывозу: {view.blockers.length}</summary>
              <ul>{view.blockers.map((blocker) => {
                const blockedRecord = view.records.find(({ snapshot, current }) => current && blocker.documentId === snapshot.id);
                return <li key={`${blocker.code}:${blocker.containerId ?? blocker.documentId ?? ''}`}>
                  {blockerMessage(blocker)}{' '}
                  {blocker.containerId && <button type="button" className="secondary"
                    onClick={() => onOpenContainer(blocker.containerId!)}>К ёмкости</button>}
                  {blocker.code === 'DOCUMENT_MISSING' && <a href={view.routeDrafts?.some(({ id }) => id === blocker.documentId)
                    ? `#route-manifest-${blocker.documentId}` : '#generate-documents'}>К формированию</a>}
                  {blocker.code === 'PRINT_REQUIRED' && blockedRecord && (
                    <button className="secondary" type="button" disabled={locked} onClick={() =>
                      select({ documentId: blockedRecord.snapshot.id, version: blockedRecord.snapshot.version })
                    }>К документу</button>
                  )}
                </li>;
              })}</ul>
            </details>
          ) : <p role="status">Документы готовы к вывозу.</p>}
          {remainderBlocked && <p role="status">
            Вывоз заблокирован. <a href="#dispatch-remainder">Проверьте ожидаемые отправления</a>.
          </p>}
          {knownRemainder && knownRemainder.items.length > 0 && (
            overrideAccepted ? <p className="notice info" role="status">
              Остаток подтверждён для этого вывоза. Причина: {override?.reason}
            </p> : <form className="details" onSubmit={(event) => {
              event.preventDefault();
              if (locked || !draftReason.trim()) return;
              setOverride({ snapshotKey: knownRemainder.snapshotKey, reason: draftReason.trim() });
            }}>
              <fieldset disabled={locked}>
                <legend>Снять блокировку для ревизии {knownRemainder.revision}</legend>
                <p>Остаток всех маршрутов: {knownRemainder.items.map(({ barcode }) => barcode).join(', ')}.</p>
                <label>Причина вывоза с остатком
                  <input required value={draftReason} onChange={(event) => setDraftReason(event.target.value)} />
                </label>
                <button disabled={!draftReason.trim()}>Разрешить вывоз с остатком</button>
              </fieldset>
            </form>
          )}
          <button type="button" disabled={locked || Boolean(confirmation) || view.blockers.length > 0 || remainderBlocked} onClick={() =>
            setConfirmation({ documents: view.records.filter(({ current }) => current),
              remainder: knownRemainder && { snapshotKey: knownRemainder.snapshotKey,
                reason: overrideAccepted ? override?.reason : undefined } })
          }>Передать на вывоз</button>
          {confirmation && (
            <section className="notice info" aria-labelledby="transfer-title">
              <h3 id="transfer-title">Подтвердите передачу партии</h3>
              {manifests.length > 0 && <p>Мест: {manifests.reduce((sum, item) =>
                sum + item.places.length + (item.route?.openGroups?.length ?? 0), 0)}
                {' · Отправлений: '}{manifests.reduce((sum, item) => sum + item.shipmentCount, 0)}
                {' · Вес по накладным: '}{formatMass(manifests.reduce((sum, item) => sum + item.grossWeightGrams, 0))}</p>}
              <ul>{confirmation.documents.map(({ snapshot }) => <li key={snapshot.id}>
                {documentTitle(snapshot)} · {snapshot.id} · версия {snapshot.version}
              </li>)}</ul>
              <div className="container-actions">
                <button type="button" disabled={locked} onClick={() => void transfer()}>Подтвердить передачу</button>
                <button type="button" disabled={locked} className="secondary" onClick={() => setConfirmation(undefined)}>
                  Отмена
                </button>
              </div>
            </section>
          )}
        </div>
      )}
      <ul className="document-list">
        {view?.records.map(({ snapshot, current, printed, attempts }) => (
          <li key={`${snapshot.id}:${snapshot.version}`}>
            <button type="button" className="secondary" disabled={locked}
              aria-pressed={record?.snapshot === snapshot}
              onClick={() => select({ documentId: snapshot.id, version: snapshot.version })}>
              {documentTitle(snapshot)} · {snapshot.id} · версия {snapshot.version}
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
            {canPrint && (
              <button type="button" disabled={locked} onClick={() => { if (selected) void flow.print(selected); }}>
                {pending ? 'Открыть диалог снова' : record.attempts.length ? 'Повторить печать' : 'Печать'}
              </button>
            )}
            {correctablePlace && !transferred && (
              <button type="button" className="secondary" disabled={locked || reopenAsked}
                onClick={() => setReopenAsked(true)}>Вернуть ёмкость на исправление</button>
            )}
            {reopenAsked && correctablePlace && (
              <section className="notice info" aria-labelledby="reopen-title">
                <h3 id="reopen-title">Открыть ёмкость для исправления?</h3>
                <p>Ярлык и накладную потребуется сформировать заново.</p>
                <div className="container-actions">
                  <button type="button" disabled={locked} onClick={() => {
                    setReopenAsked(false);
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
                      onDocumentsChanged();
                      onCorrected();
                    });
                  }}>Подтвердить открытие</button>
                  <button type="button" className="secondary" onClick={() => setReopenAsked(false)}>Отмена</button>
                </div>
              </section>
            )}
          </div>
          {!record.current && <p role="status">Эта версия хранится в истории. Сформируйте актуальные документы после закрытия ёмкостей.</p>}
          {pending && !transferred && (
            <fieldset className="print-actions" disabled={locked}>
              <legend>Результат попытки печати</legend>
              <div className="container-actions">
                {(Object.keys(outcomeLabels) as PrintOutcome[]).map((outcome) => (
                  <button type="button" className="secondary" key={outcome}
                    onClick={() => void flow.finish(pending.id, outcome)}>{outcomeLabels[outcome]}</button>
                ))}
              </div>
            </fieldset>
          )}
          <PrintHistory attempts={record.attempts} />
        </>
      )}
    </section>
  );
}
