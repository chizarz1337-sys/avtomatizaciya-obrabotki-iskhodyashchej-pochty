import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { createBrowserDemoAssemblyService } from '../../backend/demo-assembly.ts';
import type {
  ConfirmPlacementCommand, ContainerOperationResult, ContainerSummary, EditableShipmentFields,
  LookupShipmentResult, OpenContainerCommand, OperatorConfirmation, PreparePlacementCommand,
} from '../../common/assembly.ts';
import { demoAssembly } from '../../common/assembly.fixtures.ts';
import { directionName, fieldLabels, formatMass, formatReadiness, shipmentError, sourceLabels, storageError, typeLabels } from './assembly-display.ts';
import type { ShipmentDraft } from './assembly-display.ts';
import { BatchPanel } from './batch-panel.tsx';
import { DocumentsPanel } from './documents-panel.tsx';
import { ArchivePanel } from './archive-panel.tsx';
import { ManualRegistrationForm } from './manual-registration-form.tsx';
import { ShipmentDataDialog } from './shipment-data-dialog.tsx';
import type { BatchView } from './batch-panel.tsx';
import { containerError, modelOptionLabel, openingsForShipment } from './container-controls.tsx';

type Card = Extract<LookupShipmentResult, { ok: true }>['value'];
type Offer = { command: ConfirmPlacementCommand; container: ContainerSummary; projectedGrossWeightGrams: number };
type Notice = { tone: 'error' | 'success' | 'info'; text: string };
const service = createBrowserDemoAssemblyService(undefined, true);
const batchQuery = { batchId: demoAssembly.batchId };
const editableFields: ReadonlyArray<keyof EditableShipmentFields> = ['kind', 'destinationPostalCode', 'weightGrams'];

function draftFromCard(card: Card): ShipmentDraft {
  const { kind, destinationPostalCode, weightGrams } = card.shipment.fields;
  return { kind: kind ?? '', destinationPostalCode: destinationPostalCode ?? '', weightGrams: String(weightGrams ?? '') };
}

export function AssemblyWorkspace() {
  const [barcode, setBarcode] = useState('');
  const [card, setCard] = useState<Card>();
  const [unknownBarcode, setUnknownBarcode] = useState<string>();
  const [registrationOpen, setRegistrationOpen] = useState(false);
  const [dataOpen, setDataOpen] = useState(false);
  const [draft, setDraft] = useState<ShipmentDraft>({ kind: '', destinationPostalCode: '', weightGrams: '' });
  const [offer, setOffer] = useState<Offer>();
  const [overflow, setOverflow] = useState<PreparePlacementCommand>();
  const [overflowModel, setOverflowModel] = useState('');
  const [busy, setBusy] = useState<'lookup' | 'registration' | 'prepare' | 'confirm' | 'container' | 'save'>();
  const [notice, setNotice] = useState<Notice>();
  const [batchNotice, setBatchNotice] = useState<Notice>();
  const [archiveRevision, setArchiveRevision] = useState(0);
  const [batch, setBatch] = useState<BatchView>({ kind: 'loading' });
  const scanInput = useRef<HTMLInputElement>(null);
  const firstField = useRef<HTMLInputElement>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const requestId = useRef(0);
  const batchRequestId = useRef(0);
  const writing = useRef(false);

  const refreshBatch = useCallback(async () => {
    const id = ++batchRequestId.current;
    setBatch({ kind: 'loading' });
    try {
      const result = await service.getBatch(batchQuery);
      if (id !== batchRequestId.current) return;
      setBatch(result.ok
        ? { kind: 'ready', batch: result.value }
        : { kind: 'error', message: 'Рабочая партия не найдена. Обновите список.' });
    } catch {
      if (id === batchRequestId.current) setBatch({ kind: 'error', message: storageError });
    }
  }, []);

  useEffect(() => { void refreshBatch(); }, [refreshBatch]);
  useEffect(() => {
    if (card?.shipment.type === 'unverified') scanInput.current?.focus();
    else if (card) firstField.current?.focus();
  }, [card]);
  useEffect(() => { if (offer && !busy) confirmButton.current?.focus(); }, [offer, busy]);

  const fail = (text: string) => setNotice({ tone: 'error', text });

  async function reloadCard(previous: Card, id: number) {
    const fresh = await service.lookupShipment({ barcode: previous.shipment.barcode });
    if (id !== requestId.current) return;
    if (!fresh.ok) {
      setCard(undefined);
      fail(shipmentError(fresh.error));
      return;
    }
    setCard(fresh.value);
    if (fresh.value.shipment.revision !== previous.shipment.revision) {
      setDraft(draftFromCard(fresh.value));
    } else {
      const before = previous.shipment.incomingOperation;
      const after = fresh.value.shipment.incomingOperation;
      if (before?.id !== after?.id || before?.revision !== after?.revision
        || before?.destinationPostalCode !== after?.destinationPostalCode) {
        setDraft((current) => ({ ...current, destinationPostalCode: fresh.value.shipment.fields.destinationPostalCode ?? '' }));
      }
    }
    return fresh.value;
  }

  async function findShipment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (writing.current) return;
    const id = ++requestId.current;
    setBusy('lookup');
    setCard(undefined);
    setUnknownBarcode(undefined);
    setRegistrationOpen(false);
    setDataOpen(false);
    setOffer(undefined);
    setOverflow(undefined);
    setNotice(undefined);
    try {
      const result = await service.lookupShipment({ barcode });
      if (id !== requestId.current) return;
      if (!result.ok) {
        if (result.error.code === 'SHIPMENT_NOT_FOUND') {
          setUnknownBarcode(result.error.barcode);
          setRegistrationOpen(true);
        }
        fail(shipmentError(result.error));
        return;
      }
      setBarcode(result.value.shipment.barcode);
      setCard(result.value);
      setDraft(draftFromCard(result.value));
    } catch {
      if (id === requestId.current) fail(storageError);
    } finally {
      if (id === requestId.current) setBusy(undefined);
    }
  }

  async function registerShipment(fields: EditableShipmentFields, confirmed: boolean) {
    if (!unknownBarcode || busy || writing.current) return;
    writing.current = true;
    setBusy('registration');
    setNotice(undefined);
    try {
      const registration = await service.registerShipment({ barcode, fields, confirmed });
      if (!registration.ok) {
        fail(shipmentError(registration.error));
        return;
      }
      const { shipment, created } = registration.value;
      setBarcode(shipment.barcode);
      setUnknownBarcode(undefined);
      setNotice({ tone: 'success', text: created ? 'Карточка зарегистрирована.' : 'Карточка уже существует.' });
      const found = await service.lookupShipment({ barcode: shipment.barcode });
      if (!found.ok) {
        fail(`Карточка уже сохранена. ${shipmentError(found.error)}`);
        return;
      }
      setCard(found.value);
      setDraft(draftFromCard(found.value));
    } catch {
      fail(storageError);
    } finally {
      writing.current = false;
      setBusy(undefined);
    }
  }

  async function saveShipmentData(verified: EditableShipmentFields, confirmation?: Omit<OperatorConfirmation, 'confirmedAt'>) {
    if (!card || busy || writing.current) return;
    writing.current = true;
    setBusy('save');
    setNotice(undefined);
    const id = requestId.current;
    try {
      const result = await service.saveShipmentData({
        shipmentId: card.shipment.id, shipmentRevision: card.shipment.revision, verified, confirmation,
      });
      if (id !== requestId.current) return;
      if (!result.ok) {
        const error = result.error;
        fail(error.code === 'INVALID_FIELDS'
          ? `Проверьте поля: ${error.fields.map((field) => fieldLabels[field]).join(', ')}.`
          : error.code === 'STATE_CHANGED'
            ? 'Карточка изменилась другим действием. Данные перечитаны, повторите сохранение.'
            : error.code === 'SOURCE_UNAVAILABLE' ? storageError : 'Отправление не найдено. Повторите поиск.');
        if (error.code === 'STATE_CHANGED') await reloadCard(card, id);
        return;
      }
      setDataOpen(false);
      setOffer(undefined);
      setOverflow(undefined);
      setNotice({ tone: 'success', text: 'Данные отправления сохранены.' });
      await reloadCard(card, id);
    } catch {
      if (id === requestId.current) fail(storageError);
    } finally {
      writing.current = false;
      setBusy(undefined);
    }
  }

  async function propose(command: PreparePlacementCommand, id: number) {
    const result = await service.preparePlacement(command);
    if (id !== requestId.current) return false;
    setOverflow(undefined);
    if (!result.ok) {
      const needsContainer = result.error.code === 'CAPACITY_EXCEEDED' || result.error.code === 'NO_COMPATIBLE_CONTAINER';
      if (needsContainer) setOverflow(command);
      fail(shipmentError(result.error) + (needsContainer && !openingsForShipment(command.verified).length
        ? ' Ни одна учебная модель не вмещает отправление. Проверьте массу.' : ''));
      if (card && (result.error.code === 'STATE_CHANGED' || result.error.code === 'SOURCE_CONFLICT'
        || result.error.code === 'NOT_READY')) await reloadCard(card, id);
      return false;
    }
    const { container, projectedGrossWeightGrams } = result.value;
    setOffer({ container, projectedGrossWeightGrams,
      command: { ...command, containerId: container.id, containerRevision: container.revision } });
    return true;
  }

  async function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!card || card.shipment.type === 'unverified' || busy || writing.current) return;
    const id = ++requestId.current;
    setOffer(undefined);
    setOverflow(undefined);
    setNotice(undefined);
    setBusy('prepare');
    try {
      await propose({ ...batchQuery, shipmentId: card.shipment.id, shipmentRevision: card.shipment.revision,
        incomingOperation: card.shipment.incomingOperation ?? undefined,
        verified: { ...draft, weightGrams: Number(draft.weightGrams) } }, id);
    } catch {
      if (id === requestId.current) fail(storageError);
    } finally {
      if (id === requestId.current) setBusy(undefined);
    }
  }

  async function confirm() {
    if (!offer || !card || busy || writing.current) return;
    writing.current = true;
    const id = ++requestId.current;
    setBusy('confirm');
    setNotice(undefined);
    let placed = false;
    try {
      const result = await service.confirmPlacement(offer.command);
      if (result.ok) {
        placed = true;
        setBarcode('');
        setCard(undefined);
        setOffer(undefined);
        setNotice({ tone: 'success', text: `Отправление вложено в ёмкость ${result.value.container.id}.` });
        await refreshBatch();
      } else {
        setOffer(undefined);
        fail(shipmentError(result.error));
        if (result.error.code === 'STATE_CHANGED') {
          const fresh = await reloadCard(card, id);
          void refreshBatch();
          if (result.error.entity === 'container' && fresh?.shipment.revision === card.shipment.revision && await propose(offer.command, id)) {
            setNotice({ tone: 'info', text: 'Предложение обновлено. Проверьте ёмкость перед подтверждением.' });
          }
        }
        if (result.error.code === 'SOURCE_CONFLICT' || result.error.code === 'NOT_READY') await reloadCard(card, id);
        if (result.error.code === 'ALREADY_PLACED') void refreshBatch();
      }
    } catch {
      fail(storageError);
    } finally {
      writing.current = false;
      setBusy(undefined);
      if (placed) scanInput.current?.focus();
    }
  }

  async function runContainerAction(
    action: () => Promise<ContainerOperationResult>,
    success: string,
    retryPlacement?: PreparePlacementCommand,
  ) {
    if (busy || writing.current) return;
    writing.current = true;
    setBusy('container');
    setBatchNotice(undefined);
    if (retryPlacement) setNotice(undefined);
    try {
      const result = await action();
      if (!result.ok) {
        if (result.error.code === 'STATE_CHANGED') await refreshBatch();
        const notice = { tone: 'error' as const, text: containerError(result.error) };
        if (retryPlacement) setNotice(notice);
        else setBatchNotice(notice);
        return;
      }
      setBatchNotice({ tone: 'success', text: success });
      setOffer(undefined);
      await refreshBatch();
      if (retryPlacement) {
        setOverflow(undefined);
        await propose(retryPlacement, ++requestId.current);
      } else {
        setOverflow(undefined);
        setNotice(undefined);
        scanInput.current?.focus();
      }
    } catch {
      if (retryPlacement) fail(storageError);
      else setBatchNotice({ tone: 'error', text: storageError });
    } finally {
      writing.current = false;
      setBusy(undefined);
    }
  }

  const openings = overflow ? openingsForShipment(overflow.verified) : [];
  const opening = openings.find(({ modelId }) => modelId === overflowModel) ?? openings[0];
  const scanLocked = busy === 'confirm' || busy === 'container' || busy === 'registration';
  const openContainer = (input: Omit<OpenContainerCommand, 'batchId'>) =>
    void runContainerAction(() => service.openContainer({ ...batchQuery, ...input }), 'Новая ёмкость открыта.');

  return (
    <>
      <header className="topbar"><div className="topbar-inner">
        <span className="brand">Исходящая почта</span><span className="demo-label">Демо · вымышленные данные</span>
      </div></header>
      <main>
        <h1>Сборка партии</h1>
        <div className="workspace">
          <section className="panel intake" aria-labelledby="intake-title">
            <h2 id="intake-title">Отправление</h2>
            <form className="scan-form" onSubmit={findShipment}>
              <label htmlFor="barcode">Штриховой идентификатор (ШИ)</label>
              <div className="scan-row">
                <input id="barcode" ref={scanInput} className="barcode" value={barcode} autoFocus required
                  autoComplete="off" spellCheck={false} readOnly={scanLocked}
                  onChange={(event) => {
                    if (writing.current) return;
                    requestId.current++;
                    setBarcode(event.target.value);
                    setBusy(undefined);
                    setCard(undefined);
                    setUnknownBarcode(undefined);
                    setOffer(undefined);
                    setOverflow(undefined);
                    setNotice(undefined);
                  }} />
                <button disabled={scanLocked}>Найти</button>
              </div>
            </form>
            {busy === 'lookup' && <p role="status">Ищем отправление…</p>}
            {notice && <p className={`notice ${notice.tone}`} role={notice.tone === 'error' ? 'alert' : 'status'}>{notice.text}</p>}
            {unknownBarcode && <>
              <div hidden={!registrationOpen}>
                <ManualRegistrationForm key={unknownBarcode} busy={busy === 'registration'}
                  onSave={(fields, confirmed) => void registerShipment(fields, confirmed)}
                  onCancel={() => { setRegistrationOpen(false); setNotice(undefined); scanInput.current?.focus(); }} />
              </div>
              {!registrationOpen && <button type="button" onClick={() => setRegistrationOpen(true)}>Ручная регистрация</button>}
            </>}
            {card && (
              <div className="details">
                <h3>{typeLabels[card.shipment.type]} отправление</h3>
                <p className="muted">{card.shipment.sources.map((source) => sourceLabels[source]).join(' · ')}</p>
                {card.shipment.dataset === 'synthetic-import' &&
                  <p className="muted">Источник данных: синтетический набор для демо.</p>}
                {card.shipment.incomingOperation && <p className="muted">
                  Входящая почта: {card.shipment.incomingOperation.type === 'forwarded'
                    ? `досыл на индекс ${card.shipment.incomingOperation.destinationPostalCode}` : 'возврат'}
                </p>}
                {card.preparationIssue && (card.preparationIssue.code !== 'ROUTE_NOT_FOUND'
                  || draft.destinationPostalCode.trim() === card.preparationIssue.destinationPostalCode) && (
                  <p className="notice info" role="status">{shipmentError(card.preparationIssue)}</p>
                )}
                {card.conflicts.length > 0 && (
                  <div className="notice conflict">
                    <strong>Расхождения в данных</strong>
                    <ul>{card.conflicts.map(({ field, values }) => (
                      <li key={field}>{fieldLabels[field]}: {values.map(({ source, value }) =>
                        `${sourceLabels[source]} — ${field === 'readiness' ? formatReadiness(value) : value ?? 'нет данных'}`).join('; ')}</li>
                    ))}</ul>
                  </div>
                )}
                <div className="container-actions">
                  <button type="button" className="secondary" disabled={busy !== undefined}
                    onClick={() => setDataOpen(true)}>Открыть данные</button>
                </div>
                {dataOpen && <ShipmentDataDialog card={card.shipment} conflicts={card.conflicts} busy={busy === 'save'}
                  onSave={(verified, confirmation) => void saveShipmentData(verified, confirmation)}
                  onCancel={() => { setDataOpen(false); firstField.current?.focus(); }} />}
                <form onSubmit={prepare}>
                  <fieldset disabled={busy !== undefined || card.shipment.type === 'unverified'}>
                    <div className="fields">
                      {editableFields.map((field) => (
                        <label key={field}>{fieldLabels[field]}
                          <input ref={field === 'kind' ? firstField : undefined} name={field}
                            type={field === 'weightGrams' ? 'number' : 'text'}
                            inputMode={field === 'kind' ? 'text' : 'numeric'}
                            min={field === 'weightGrams' ? 1 : undefined} required
                            value={draft[field]} onChange={(event) => {
                              setDraft({ ...draft, [field]: event.target.value });
                              setOffer(undefined);
                              setOverflow(undefined);
                              setNotice(undefined);
                            }} />
                        </label>
                      ))}
                    </div>
                    <button>{busy === 'prepare' ? 'Подбираем…' : 'Подобрать ёмкость'}</button>
                  </fieldset>
                </form>
              </div>
            )}
            {opening && overflow && (
              <div className="offer">
                <p>{directionName(opening.directionId)} · {opening.group}</p>
                <label>Подходящая модель тары
                  <select value={opening.modelId} disabled={busy !== undefined} onChange={(event) => setOverflowModel(event.target.value)}>
                    {openings.map(({ modelId }) => <option key={modelId} value={modelId}>{modelOptionLabel(modelId)}</option>)}
                  </select>
                </label>
                <button type="button" disabled={busy !== undefined} onClick={() => void runContainerAction(
                  () => service.openContainer({ ...batchQuery, ...opening }), 'Новая ёмкость открыта.', overflow,
                )}>Открыть подходящую ёмкость</button>
              </div>
            )}
            {offer && (
              <div className="offer">
                <h3>Ёмкость для вложения</h3>
                <p>{directionName(offer.container.directionId)} · <span className="barcode">{offer.container.id}</span></p>
                <p>Масса после вложения: <strong>{formatMass(offer.projectedGrossWeightGrams)}</strong></p>
                <button ref={confirmButton} type="button" disabled={busy !== undefined} onClick={() => void confirm()}>
                  {busy === 'confirm' ? 'Сохраняем…' : 'Подтвердить вложение'}
                </button>
              </div>
            )}
          </section>
          <BatchPanel view={batch} refresh={() => void refreshBatch()} disabled={busy !== undefined}
            notice={batchNotice} service={service} run={(action, success) => void runContainerAction(action, success)}
            onOpen={openContainer} />
        </div>
        {batch.kind === 'ready' && <DocumentsPanel batchId={batch.batch.id} service={service}
          disabled={busy !== undefined} onCorrected={() => void refreshBatch()}
          onDocumentsChanged={() => setArchiveRevision((revision) => revision + 1)} onTransferred={() => {
            setArchiveRevision((revision) => revision + 1);
            setOffer(undefined);
            setOverflow(undefined);
            void refreshBatch();
          }} />}
        <ArchivePanel service={service} revision={archiveRevision} />
      </main>
    </>
  );
}
