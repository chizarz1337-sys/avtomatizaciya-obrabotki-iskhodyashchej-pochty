import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { createBrowserDemoAssemblyService } from '../../backend/demo-assembly.ts';
import type { ConfirmPlacementCommand, ContainerSummary, EditableShipmentFields, LookupShipmentResult } from '../../common/assembly.ts';
import { demoAssembly } from '../../common/assembly.fixtures.ts';
import { directionName, fieldLabels, formatMass, shipmentError, sourceLabels, storageError, typeLabels } from './assembly-display.ts';
import type { ShipmentDraft } from './assembly-display.ts';
import { BatchPanel } from './batch-panel.tsx';
import type { BatchView } from './batch-panel.tsx';

type Card = Extract<LookupShipmentResult, { ok: true }>['value'];
type Offer = { command: ConfirmPlacementCommand; container: ContainerSummary; projectedGrossWeightGrams: number };
type Notice = { tone: 'error' | 'success' | 'info'; text: string };
const service = createBrowserDemoAssemblyService();
const batchQuery = { batchId: demoAssembly.batchId };
const editableFields: ReadonlyArray<keyof EditableShipmentFields> = ['kind', 'destinationPostalCode', 'weightGrams'];

function draftFromCard(card: Card): ShipmentDraft {
  const { kind, destinationPostalCode, weightGrams } = card.shipment.fields;
  return { kind: kind ?? '', destinationPostalCode: destinationPostalCode ?? '', weightGrams: String(weightGrams ?? '') };
}

export function AssemblyWorkspace() {
  const [barcode, setBarcode] = useState('');
  const [card, setCard] = useState<Card>();
  const [draft, setDraft] = useState<ShipmentDraft>({ kind: '', destinationPostalCode: '', weightGrams: '' });
  const [offer, setOffer] = useState<Offer>();
  const [busy, setBusy] = useState<'lookup' | 'prepare' | 'confirm'>();
  const [notice, setNotice] = useState<Notice>();
  const [batch, setBatch] = useState<BatchView>({ kind: 'loading' });
  const scanInput = useRef<HTMLInputElement>(null);
  const firstField = useRef<HTMLInputElement>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const requestId = useRef(0);
  const batchRequestId = useRef(0);
  const confirming = useRef(false);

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
  useEffect(() => { if (card) firstField.current?.focus(); }, [card]);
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
    }
    return fresh.value;
  }

  async function findShipment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (confirming.current) return;
    const id = ++requestId.current;
    setBusy('lookup');
    setCard(undefined);
    setOffer(undefined);
    setNotice(undefined);
    try {
      const result = await service.lookupShipment({ barcode });
      if (id !== requestId.current) return;
      if (!result.ok) {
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

  async function propose(command: Omit<ConfirmPlacementCommand, 'containerId' | 'containerRevision'>, id: number) {
    const result = await service.preparePlacement(command);
    if (id !== requestId.current) return false;
    if (!result.ok) {
      fail(shipmentError(result.error));
      if (result.error.code === 'STATE_CHANGED' && card) await reloadCard(card, id);
      return false;
    }
    const { container, projectedGrossWeightGrams } = result.value;
    setOffer({ container, projectedGrossWeightGrams,
      command: { ...command, containerId: container.id, containerRevision: container.revision } });
    return true;
  }

  async function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!card || busy || confirming.current) return;
    const id = ++requestId.current;
    setOffer(undefined);
    setNotice(undefined);
    setBusy('prepare');
    try {
      await propose({ ...batchQuery, shipmentId: card.shipment.id, shipmentRevision: card.shipment.revision,
        verified: { ...draft, weightGrams: Number(draft.weightGrams) } }, id);
    } catch {
      if (id === requestId.current) fail(storageError);
    } finally {
      if (id === requestId.current) setBusy(undefined);
    }
  }

  async function confirm() {
    if (!offer || !card || confirming.current) return;
    confirming.current = true;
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
        void refreshBatch();
      } else {
        setOffer(undefined);
        fail(shipmentError(result.error));
        if (result.error.code === 'STATE_CHANGED') {
          const fresh = await reloadCard(card, id);
          void refreshBatch();
          if (fresh?.shipment.revision === card.shipment.revision && await propose(offer.command, id)) {
            setNotice({ tone: 'info', text: 'Предложение обновлено. Проверьте ёмкость перед подтверждением.' });
          }
        }
        if (result.error.code === 'ALREADY_PLACED') void refreshBatch();
      }
    } catch {
      fail(storageError);
    } finally {
      confirming.current = false;
      setBusy(undefined);
      if (placed) scanInput.current?.focus();
    }
  }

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
                  autoComplete="off" spellCheck={false} readOnly={busy === 'confirm'}
                  onChange={(event) => {
                    requestId.current++;
                    setBarcode(event.target.value);
                    setBusy(undefined);
                    setCard(undefined);
                    setOffer(undefined);
                    setNotice(undefined);
                  }} />
                <button disabled={busy === 'confirm'}>Найти</button>
              </div>
            </form>
            {busy === 'lookup' && <p role="status">Ищем отправление…</p>}
            {notice && <p className={`notice ${notice.tone}`} role={notice.tone === 'error' ? 'alert' : 'status'}>{notice.text}</p>}
            {card && (
              <div className="details">
                <h3>{typeLabels[card.shipment.type]} отправление</h3>
                <p className="muted">{card.shipment.sources.map((source) => sourceLabels[source]).join(' · ')}</p>
                {card.conflicts.length > 0 && (
                  <div className="notice conflict">
                    <strong>Расхождения в данных</strong>
                    <ul>{card.conflicts.map(({ field, values }) => (
                      <li key={field}>{fieldLabels[field]}: {values.map(({ source, value }) =>
                        `${sourceLabels[source]} — ${value ?? 'нет данных'}`).join('; ')}</li>
                    ))}</ul>
                  </div>
                )}
                <form onSubmit={prepare}>
                  <fieldset disabled={busy !== undefined}>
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
          <BatchPanel view={batch} refresh={() => void refreshBatch()} />
        </div>
      </main>
    </>
  );
}
