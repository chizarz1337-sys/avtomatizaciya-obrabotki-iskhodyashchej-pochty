import type { AssemblyState } from './assembly-store.ts';

const officeDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit' });

export function rememberContainerNumber(sequences: AssemblyState['containerSequences'], id: string) {
  if (!/^\d{16}$/.test(id)) return sequences;
  const prefix = id.slice(0, 12);
  return { ...sequences, [prefix]: Math.max(sequences?.[prefix] ?? 0, Number(id.slice(12))) };
}

export function allocateContainerNumber(state: AssemblyState, now: number) {
  const prefix = officeDate.format(now).slice(2).replaceAll('-', '') + '000001';
  let lastIssued = state.containerSequences?.[prefix] ?? 0;
  for (const { id } of state.containers) {
    if (id.startsWith(prefix) && /^\d{16}$/.test(id)) lastIssued = Math.max(lastIssued, Number(id.slice(12)));
  }
  if (lastIssued >= 9999) return undefined;
  const id = prefix + String(lastIssued + 1).padStart(4, '0');
  return { id, sequences: rememberContainerNumber(state.containerSequences, id) };
}
