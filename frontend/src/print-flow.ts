import { useRef, useState } from 'react';
import type { DispatchService, DocumentReference, PrintOutcome } from '../../common/documents.ts';
import { storageError } from './assembly-display.ts';
import { errorMessage, outcomeLabels } from './dispatch-display.tsx';

// Общий поток печати для «Документов» и архива: попытка создаётся сервисом,
// диалог браузера печатает выбранный снимок, результат оператор указывает после выхода.
export function usePrintFlow(service: DispatchService, options: {
  report: (message: string, error?: boolean) => void;
  refresh: () => void;
  onDocumentsChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  const { report, refresh, onDocumentsChanged } = options;

  async function print(reference: DocumentReference) {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    try {
      const result = await service.startPrint(reference);
      if (!result.ok) {
        refresh();
        report(errorMessage(result.error), true);
        return;
      }
      try {
        window.print();
        report('Укажите результат после выхода из диалога печати.');
      } catch {
        await service.finishPrint(result.value.id, 'failed');
        report('Не удалось открыть диалог печати. Повторите попытку.', true);
      }
      refresh();
      onDocumentsChanged();
    } catch {
      report(storageError, true);
    } finally {
      active.current = false;
      setBusy(false);
    }
  }

  async function finish(attemptId: string, outcome: PrintOutcome) {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    try {
      const result = await service.finishPrint(attemptId, outcome);
      refresh();
      if (result.ok) onDocumentsChanged();
      report(result.ok ? outcomeLabels[outcome] : errorMessage(result.error), !result.ok || outcome === 'failed');
    } catch {
      report(storageError, true);
    } finally {
      active.current = false;
      setBusy(false);
    }
  }

  return { busy, print, finish };
}
