import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { createBrowserDemoAssemblyService } from '../../backend/demo-assembly.ts';
import type {
  ConfirmPlacementCommand, ContainerOperationResult, ContainerSummary, EditableShipmentFields,
  LookupShipmentResult, OpenContainerCommand, OperatorConfirmation, PlacementError, PlacementPreassignment, PreparePlacementCommand,
} from '../../common/assembly.ts';
import { fitsDirectionAndGroup, projectContainerGross } from '../../backend/container-placement-rules.ts';
import { demoAssembly } from '../../common/assembly.fixtures.ts';
import { directionName, editableFieldErrors, fieldLabels, formatMass, shipmentError, storageError } from './assembly-display.ts';
import type { ShipmentDraft } from './assembly-display.ts';
import { BatchPanel } from './batch-panel.tsx';
import { DocumentsPanel } from './documents-panel.tsx';
import type { RouteFormDraft } from './route-manifest-form.tsx';
import { ArchivePanel } from './archive-panel.tsx';
import { ManualRegistrationForm } from './manual-registration-form.tsx';
import { ShipmentCardDetails } from './shipment-card-details.tsx';
import { ShipmentDataDialog } from './shipment-data-dialog.tsx';
import { deriveShipmentStatus, shipmentSteps } from './shipment-status.ts';
import { ThemeSelector } from './theme-selector.tsx';
import { createScannerInput } from './scanner-input.ts';
import { PostLogo } from './post-logo.tsx';
import type { BatchView } from './batch-panel.tsx';
import { containerError, modelOptionLabel, openingsForShipment, shipmentGroup } from './container-controls.tsx';

type Card = Extract<LookupShipmentResult, { ok: true }>['value'];
type PlacementChoice = { container: ContainerSummary; projectedGrossWeightGrams: number };
type Offer = {
  command: ConfirmPlacementCommand;
  choices: readonly PlacementChoice[];
  recommendedId: string;
  choicesUnavailable: boolean;
  focusResult: boolean;
};
type Notice = { tone: 'error' | 'success' | 'info'; text: string };
const service = createBrowserDemoAssemblyService(undefined, true, true);
const batchQuery = { batchId: demoAssembly.batchId };
const editableFields: ReadonlyArray<keyof EditableShipmentFields> = ['kind', 'destinationPostalCode', 'weightGrams'];

function draftFromCard(card: Card): ShipmentDraft {
  const { kind, destinationPostalCode, weightGrams } = card.shipment.fields;
  return { kind: kind ?? '', destinationPostalCode: destinationPostalCode ?? '', weightGrams: String(weightGrams ?? '') };
}

function placementCommand(card: Card, verified: EditableShipmentFields): PreparePlacementCommand {
  const { id, revision, incomingOperation } = card.shipment;
  return { ...batchQuery, shipmentId: id, shipmentRevision: revision,
    incomingOperation: incomingOperation ?? undefined, verified };
}

function needsOpenContainer(error: PlacementError) {
  return error.code === 'NO_COMPATIBLE_CONTAINER' || error.code === 'CAPACITY_EXCEEDED';
}

function verifiedFromLookup(card: Card): EditableShipmentFields | undefined {
  const { type, fields } = card.shipment;
  const { kind, destinationPostalCode, weightGrams } = fields;
  if (type === 'unverified' || card.preparationIssue || card.conflicts.length) return;
  if (!kind?.trim() || !destinationPostalCode || !/^\d{6}$/.test(destinationPostalCode)
    || weightGrams === null || !Number.isSafeInteger(weightGrams) || weightGrams <= 0) return;
  return { kind, destinationPostalCode, weightGrams };
}

const screenTitles = {
  assembly: 'Сборка партии',
  batch: 'Рабочая партия',
  documents: 'Документы партии',
  archive: 'Архив документов',
} as const;

export function AssemblyWorkspace() {
  const [activeScreen, setActiveScreen] = useState<'assembly' | 'batch' | 'documents' | 'archive'>('assembly');
  const [barcode, setBarcode] = useState('');
  const [scannerEnabled, setScannerEnabled] = useState(true);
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
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<keyof EditableShipmentFields, string>>>({});
  const [batchRefreshing, setBatchRefreshing] = useState(false);
  const [batchNotice, setBatchNotice] = useState<Notice>();
  const [routeEdits, setRouteEdits] = useState<Partial<Record<string, RouteFormDraft>>>({});
  const [archiveRevision, setArchiveRevision] = useState(0);
  const [archivePrintRevision, setArchivePrintRevision] = useState(0);
  const [batch, setBatch] = useState<BatchView>({ kind: 'loading' });
  const [preassignments, setPreassignments] = useState<readonly PlacementPreassignment[]>([]);
  const scanInput = useRef<HTMLInputElement>(null);
  const globalScanner = useRef(createScannerInput());
  const scanOrigin = useRef<{ target: EventTarget | null; value?: string; start?: number | null; end?: number | null } | undefined>(undefined);
  const fields = useRef<Partial<Record<keyof EditableShipmentFields, HTMLInputElement>>>({});
  const dataButton = useRef<HTMLButtonElement>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const requestId = useRef(0);
  const batchRequestId = useRef(0);
  const writing = useRef(false);

  const refreshBatch = useCallback(async () => {
    const id = ++batchRequestId.current;
    // Прежний состав остаётся на экране, пока идёт обновление: список не схлопывается.
    setBatch((current) => (current.kind === 'ready' ? current : { kind: 'loading' }));
    setBatchRefreshing(true);
    try {
      const [result, planned] = await Promise.all([
        service.getBatch(batchQuery),
        service.getPreassignments(batchQuery).catch(() => []),
      ]);
      if (id !== batchRequestId.current) return;
      setPreassignments(result.ok ? planned : []);
      setBatch(result.ok
        ? { kind: 'ready', batch: result.value }
        : { kind: 'error', message: 'Рабочая партия не найдена. Обновите список.' });
    } catch {
      if (id === batchRequestId.current) {
        setBatch({ kind: 'error', message: storageError });
        setPreassignments([]);
      }
    } finally {
      if (id === batchRequestId.current) setBatchRefreshing(false);
    }
  }, []);

  useEffect(() => { void refreshBatch(); }, [refreshBatch]);
  useEffect(() => {
    if (activeScreen === 'assembly') scanInput.current?.focus({ preventScroll: true });
  }, [activeScreen]);
  useEffect(() => {
    if (!card) return;
    if (card.shipment.type === 'unverified') {
      scanInput.current?.focus();
    } else if (!verifiedFromLookup(card)) {
      const target = editableFields.find((field) => card.conflicts.some((conflict) => conflict.field === field))
        ?? editableFields.find((field) => card.shipment.fields[field] == null)
        ?? 'kind';
      fields.current[target]?.focus();
    }
  }, [card]);
  useEffect(() => { if (offer?.focusResult && !busy) resultHeading.current?.focus(); }, [offer, busy]);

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

  async function findShipment(input: string) {
    if (writing.current) return;
    const id = ++requestId.current;
    setBusy('lookup');
    setBarcode(input);
    setCard(undefined);
    setUnknownBarcode(undefined);
    setRegistrationOpen(false);
    setDataOpen(false);
    setOffer(undefined);
    setOverflow(undefined);
    setNotice(undefined);
    try {
      const result = await service.lookupShipment({ barcode: input });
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
      setFieldErrors({});
      const verified = verifiedFromLookup(result.value);
      if (verified) {
        // Keep the scanner input active. A second Enter may be part of the scan.
        scanInput.current?.focus();
        setBusy('prepare');
        await propose(placementCommand(result.value, verified), id, result.value, false);
      }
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

  function openContainerCard(containerId: string) {
    setDataOpen(false);
    setActiveScreen('batch');
    requestAnimationFrame(() => document.getElementById(`container-${containerId}`)?.focus());
  }

  async function saveShipmentData(verified: EditableShipmentFields, confirmation: Omit<OperatorConfirmation, 'confirmedAt'> | null) {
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
        if (error.code === 'ALREADY_PLACED') {
          setDataOpen(false);
          setBatchNotice({ tone: 'error', text: 'Извлеките отправление из ёмкости перед изменением массы, вида или индекса.' });
          openContainerCard(error.placement.containerId);
          return;
        }
        fail(error.code === 'INVALID_FIELDS'
          ? `Проверьте поля: ${error.fields.map((field) => fieldLabels[field]).join(', ')}.`
          : error.code === 'STATE_CHANGED'
            ? 'Карточка изменилась другим действием. Данные перечитаны, повторите сохранение.'
            : error.code === 'SOURCE_UNAVAILABLE' ? shipmentError(error) : 'Отправление не найдено. Повторите поиск.');
        if (error.code === 'STATE_CHANGED') await reloadCard(card, id);
        return;
      }
      setDataOpen(false);
      dataButton.current?.focus();
      setOffer(undefined);
      setOverflow(undefined);
      setNotice({ tone: 'success', text: 'Данные отправления сохранены.' });
      const fresh = await reloadCard(card, id);
      const cleaned = fresh && verifiedFromLookup(fresh);
      if (fresh && cleaned) await propose(placementCommand(fresh, cleaned), id, fresh, false);
    } catch {
      if (id === requestId.current) fail(storageError);
    } finally {
      writing.current = false;
      setBusy(undefined);
    }
  }

  async function propose(command: PreparePlacementCommand, id: number, currentCard: Card | undefined, focusResult = true) {
    const preferredContainerId = currentCard && preassignments.find(
      (item) => item.barcode === currentCard.shipment.barcode,
    )?.containerId;
    const result = await service.preparePlacement({ ...command, preferredContainerId });
    if (id !== requestId.current) return false;
    setOverflow(undefined);
    if (!result.ok) {
      if (needsOpenContainer(result.error)) {
        const models = openingsForShipment(command.verified);
        setOverflowModel('');
        setOverflow(command);
        fail(shipmentError(result.error) + (models.length
          ? ' Откройте подходящую ёмкость для этого отправления.'
          : ' Ни одна учебная модель не подходит для этой группы и массы. Проверьте данные отправления.'));
      } else {
        fail(shipmentError(result.error));
      }
      if (currentCard && (result.error.code === 'STATE_CHANGED' || result.error.code === 'SOURCE_CONFLICT'
        || result.error.code === 'NOT_READY')) await reloadCard(currentCard, id);
      return false;
    }
    const recommended = result.value;
    const { container } = recommended;
    const current = await service.getBatch({ batchId: command.batchId }).catch(() => undefined);
    if (id !== requestId.current) return false;

    const group = shipmentGroup(command.verified.kind.trim());
    const choices: PlacementChoice[] = [recommended];
    if (current?.ok && group) {
      for (const candidate of current.value.containers) {
        if (candidate.id === container.id || candidate.status !== 'open'
          || !fitsDirectionAndGroup(candidate, container.directionId, group)) continue;
        const { grossWeightGrams, fits } = projectContainerGross(candidate, command.verified.weightGrams);
        if (fits) choices.push({ container: candidate, projectedGrossWeightGrams: grossWeightGrams });
      }
    }
    setOffer({ choices, recommendedId: container.id, choicesUnavailable: !current?.ok, focusResult,
      command: { ...command, containerId: container.id, containerRevision: container.revision } });
    return true;
  }

  async function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!card || card.shipment.type === 'unverified' || busy || writing.current) return;
    const errors = editableFieldErrors(draft);
    setFieldErrors(errors);
    const firstInvalid = editableFields.find((field) => errors[field]);
    if (firstInvalid) {
      fields.current[firstInvalid]?.focus();
      return;
    }
    const id = ++requestId.current;
    setOffer(undefined);
    setOverflow(undefined);
    setNotice(undefined);
    setBusy('prepare');
    try {
      await propose(placementCommand(card, { ...draft, weightGrams: Number(draft.weightGrams) }), id, card);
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
        const containerChanged = result.error.code === 'STATE_CHANGED' && result.error.entity === 'container';
        if (containerChanged || needsOpenContainer(result.error)) {
          void refreshBatch();
          if (await propose(offer.command, id, card)) {
            setNotice({ tone: 'info', text: 'Предложение обновлено. Проверьте ёмкость и подтвердите вложение.' });
          }
        } else if (result.error.code === 'STATE_CHANGED') {
          await reloadCard(card, id);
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
        await propose(retryPlacement, ++requestId.current, card);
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

  const selectedChoice = offer?.choices.find(({ container }) => container.id === offer.command.containerId);
  const openings = overflow ? openingsForShipment(overflow.verified) : [];
  const opening = openings.find(({ modelId }) => modelId === overflowModel) ?? openings[0];
  const scanLocked = busy === 'confirm' || busy === 'container' || busy === 'registration';
  const openContainer = (input: Omit<OpenContainerCommand, 'batchId'>) =>
    void runContainerAction(() => service.openContainer({ ...batchQuery, ...input }), 'Новая ёмкость открыта.');
  const shipmentStatus = card && deriveShipmentStatus({
    card, batch: batch.kind === 'ready' ? batch.batch : undefined, offerOpen: Boolean(offer),
  });

  const findShipmentRef = useRef(findShipment);
  findShipmentRef.current = findShipment;
  useEffect(() => {
    globalScanner.current.reset();
    scanOrigin.current = undefined;
    if (!scannerEnabled || activeScreen === 'assembly' || busy !== undefined || dataOpen || registrationOpen) return;

    function onKeyDown(event: KeyboardEvent) {
      const target = event.target;
      const input = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement ? target : undefined;
      // Avoid changing controls that cannot safely restore their previous value.
      if (event.isComposing || (target instanceof HTMLElement && target.isContentEditable)
        || (input instanceof HTMLInputElement && ['password', 'file', 'hidden'].includes(input.type))) {
        globalScanner.current.reset();
        scanOrigin.current = undefined;
        return;
      }
      if (scanOrigin.current && scanOrigin.current.target !== target) {
        globalScanner.current.reset();
        scanOrigin.current = undefined;
      }
      const result = globalScanner.current.feed({
        key: event.key, time: event.timeStamp,
        modified: event.ctrlKey || event.altKey || event.metaKey,
      });
      if (result.started) scanOrigin.current = {
        target, value: input?.value,
        start: input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement ? input.selectionStart : null,
        end: input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement ? input.selectionEnd : null,
      };
      if (!result.scan) return;
      event.preventDefault();
      event.stopPropagation();
      const previous = scanOrigin.current;
      scanOrigin.current = undefined;
      if (input && previous?.target === input && previous.value !== undefined) {
        const prototype = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
          : input instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(input, previous.value);
        input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
        if (!(input instanceof HTMLSelectElement) && previous.start != null && previous.end != null) input.setSelectionRange(previous.start, previous.end);
      }
      setActiveScreen('assembly');
      void findShipmentRef.current(result.scan);
    }
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [activeScreen, scannerEnabled, busy, dataOpen, registrationOpen]);

  return (
    <>
      <a className="skip-link" href="#main-content">Перейти к содержимому</a>
      <header className="topbar"><div className="topbar-inner">
        <a className="brand" href="#main-content" aria-label="Исходящая почта — к содержимому">
          <PostLogo />
          <span className="brand-name">Исходящая почта</span>
        </a>
        <nav className="main-nav" aria-label="Разделы рабочего места">
          {([
            ['assembly', 'Сборка'], ['batch', 'Партия'],
            ['documents', 'Документы'], ['archive', 'Архив'],
          ] as const).map(([screen, label]) => (
            <button key={screen} type="button" aria-controls={`screen-${screen}`}
              aria-current={activeScreen === screen ? 'page' : undefined}
              onClick={() => setActiveScreen(screen)}>{label}</button>
          ))}
        </nav>
        <div className="topbar-tools">
          <span className="demo-label" title="Демо работает на синтетических данных; реальные файлы не публикуются">
            <span className="demo-dot" aria-hidden="true" />Демо · синтетические данные</span>
          <button type="button" className="scanner-toggle" aria-label="Режим сканера"
            aria-pressed={scannerEnabled} title={scannerEnabled ? 'Сканер включён' : 'Сканер выключен'}
            onClick={() => {
              setScannerEnabled((enabled) => !enabled);
              if (activeScreen === 'assembly') scanInput.current?.focus({ preventScroll: true });
            }}>
            <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" />
              <path d="M7 9v6M10 9v6M13 9v6M16 9v6M18 9v6" />
              {!scannerEnabled && <path d="M4 20 20 4" />}
            </svg>
          </button>
          <ThemeSelector />
        </div>
      </div></header>
      <main id="main-content">
        <div className="page-head"><h1>{screenTitles[activeScreen]}</h1></div>
        <div id="screen-assembly" className="workspace" hidden={activeScreen !== 'assembly'}>
          <section className="panel intake" aria-labelledby="intake-title">
            <h2 id="intake-title">Отправление</h2>
            <form className="scan-form" noValidate onSubmit={(event) => { event.preventDefault(); void findShipment(barcode); }}>
              <label htmlFor="barcode">Штриховой идентификатор (ШИ)</label>
              <div className="scan-row">
                <input id="barcode" ref={scanInput} className="barcode" value={barcode} required
                  placeholder="I000000000001" title={scannerEnabled
                    ? 'Отсканируйте ШИ или введите номер и нажмите Enter'
                    : 'Введите ШИ и нажмите «Найти»'}
                  autoComplete="off" spellCheck={false} readOnly={scanLocked}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !scannerEnabled) event.preventDefault();
                  }}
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
            {preassignments.length > 0 && (
              <details className="container-controls" open>
                <summary>Предварительное назначение ({preassignments.length})</summary>
                <ul>
                  {preassignments.map(({ barcode: plannedBarcode, containerId }) => (
                    <li key={plannedBarcode}>
                      <span className="barcode">{plannedBarcode}</span>
                      {' → '}{containerId ? <span className="barcode">{containerId}</span> : 'нет подходящей открытой ёмкости'}
                    </li>
                  ))}
                </ul>
                <p className="muted">Ёмкость проверяется после поиска по ШИ.</p>
              </details>
            )}
            {busy === 'lookup' && <p role="status">Ищем отправление…</p>}
            {busy === 'prepare' && <p role="status">Подбираем ёмкость…</p>}
            {notice && <p className={`notice ${notice.tone}`} role={notice.tone === 'error' ? 'alert' : 'status'}>{notice.text}</p>}
            {opening && overflow && (
              <div className="offer">
                <h3>Открытие ёмкости для отправления</h3>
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
            {offer && selectedChoice && (
              <div className="offer notice info">
                <h3 ref={resultHeading} tabIndex={-1}>Ёмкость для вложения</h3>
                <p>ШИ отправления <span className="barcode">{barcode}</span></p>
                <p role="status">{directionName(selectedChoice.container.directionId)}
                  {' · '}<span className="barcode">{selectedChoice.container.id}</span>
                  {' · Брутто после вложения: '}<strong>{formatMass(selectedChoice.projectedGrossWeightGrams)}</strong>
                </p>
                {offer.choices.length > 1 && <div>
                  <label htmlFor="placement-container">Выбрать ёмкость</label>
                  <select id="placement-container" value={selectedChoice.container.id} disabled={busy !== undefined} onChange={(event) => {
                    const choice = offer.choices.find(({ container }) => container.id === event.target.value);
                    if (!choice) return;
                    setOffer({ ...offer, focusResult: false, command: { ...offer.command,
                      containerId: choice.container.id, containerRevision: choice.container.revision } });
                  }}>
                    {offer.choices.map(({ container, projectedGrossWeightGrams }) => (
                      <option key={container.id} value={container.id}>
                        {container.id} · {formatMass(projectedGrossWeightGrams)}
                        {container.id === offer.recommendedId ? ' · рекомендована' : ''}
                      </option>
                    ))}
                  </select>
                </div>}
                {!offer.choicesUnavailable && offer.choices.length === 1 && (
                  <p>Доступна одна ёмкость. Другую можно открыть в рабочей партии.</p>
                )}
                {offer.choicesUnavailable && <p>Список других ёмкостей недоступен. Можно повторить подбор.</p>}
                <button type="button" disabled={busy !== undefined} onClick={() => void confirm()}>
                  {busy === 'confirm' ? 'Сохраняем…' : 'Подтвердить вложение'}
                </button>
              </div>
            )}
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
                {shipmentStatus && <p className="status-flow" role="status">
                  {shipmentSteps.map((label, index) => <span key={label}
                    className={index < shipmentStatus.step ? 'done' : index === shipmentStatus.step ? 'active' : undefined}>
                    {label}
                  </span>)}
                  <span className="status-hint">{shipmentStatus.hint}</span>
                </p>}
                <ShipmentCardDetails card={card} draftPostalCode={draft.destinationPostalCode} />
                <div className="container-actions">
                  <button ref={dataButton} type="button" className="secondary" disabled={busy !== undefined}
                    title="Все данные отправления и значения источников"
                    aria-haspopup="dialog" aria-expanded={dataOpen}
                    onClick={() => setDataOpen(true)}>Открыть данные</button>
                </div>
                {dataOpen && <ShipmentDataDialog card={card.shipment} conflicts={card.conflicts} busy={busy === 'save'}
                  onSave={(verified, confirmation) => void saveShipmentData(verified, confirmation)}
                  onCancel={() => { setDataOpen(false); dataButton.current?.focus(); }} />}
                <form className="placement-form" onSubmit={prepare} noValidate>
                  <fieldset disabled={busy !== undefined || card.shipment.type === 'unverified'}>
                    <div className="fields">
                      {editableFields.map((field) => (
                        <label key={field}>{fieldLabels[field]}
                          <input ref={(input) => { if (input) fields.current[field] = input; else delete fields.current[field]; }} name={field}
                            type={field === 'weightGrams' ? 'number' : 'text'}
                            inputMode={field === 'kind' ? 'text' : 'numeric'}
                            min={field === 'weightGrams' ? 1 : undefined} required
                            aria-invalid={fieldErrors[field] ? true : undefined}
                            value={draft[field]} onChange={(event) => {
                              setDraft({ ...draft, [field]: event.target.value });
                              setFieldErrors((current) => ({ ...current, [field]: undefined }));
                              setOffer(undefined);
                              setOverflow(undefined);
                              setNotice(undefined);
                            }} />
                          {fieldErrors[field] && <span className="field-error">{fieldErrors[field]}</span>}
                        </label>
                      ))}
                    </div>
                    <button title="Проверить данные и предложить ёмкость по плану маршрутов">
                      {busy === 'prepare' ? 'Подбираем…' : 'Подобрать ёмкость'}</button>
                  </fieldset>
                </form>
              </div>
            )}
          </section>
        </div>
        <div id="screen-batch" className="screen-batch" hidden={activeScreen !== 'batch'}>
          <BatchPanel view={batch} refresh={() => void refreshBatch()} refreshing={batchRefreshing} disabled={busy !== undefined}
            notice={batchNotice} service={service} run={(action, success) => void runContainerAction(action, success)}
            onOpen={openContainer} />
        </div>
        <div id="screen-documents" className="screen-documents" hidden={activeScreen !== 'documents'}>
        {batch.kind === 'ready' && <DocumentsPanel batch={batch.batch} active={activeScreen === 'documents'} service={service}
          archivePrintRevision={archivePrintRevision}
          routeEdits={routeEdits} onRouteEdit={(routeId, edited) => {
            setRouteEdits((current) => {
              const next = { ...current };
              if (edited) next[routeId] = edited;
              else delete next[routeId];
              return next;
            });
          }}
          disabled={busy !== undefined} onLookup={(input) => { setActiveScreen('assembly'); void findShipment(input); }} onCorrected={() => void refreshBatch()}
          onOpenContainer={openContainerCard}
          onDocumentsChanged={() => setArchiveRevision((revision) => revision + 1)} onTransferred={() => {
            setRouteEdits({});
            setArchiveRevision((revision) => revision + 1);
            setOffer(undefined);
            setOverflow(undefined);
            void refreshBatch();
          }} />}
        {batch.kind !== 'ready' && <p role="status">Загрузите рабочую партию, чтобы открыть документы.</p>}
        </div>
        <div id="screen-archive" className="screen-archive" hidden={activeScreen !== 'archive'}>
          <ArchivePanel service={service} revision={archiveRevision}
            onOpenContainer={openContainerCard} containers={batch.kind === 'ready' ? batch.batch.containers : []}
            onChanged={() => setArchivePrintRevision((revision) => revision + 1)} />
        </div>
      </main>
    </>
  );
}
