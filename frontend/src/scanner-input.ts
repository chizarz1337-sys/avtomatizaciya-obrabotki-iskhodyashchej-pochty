const maxGapMs = 100;
const maxLength = 32;
const minLength = 8;

type ScanKey = { key: string; time: number; modified: boolean };

// A keyboard-wedge scanner has no device identity in browser key events. A fast
// sequence ending with Enter is only a heuristic, not proof of a physical scan.
export function createScannerInput() {
  let value = '';
  let lastTime = 0;
  return {
    reset() { value = ''; lastTime = 0; },
    feed({ key, time, modified }: ScanKey): { started?: boolean; scan?: string } {
      if (modified || !Number.isFinite(time)) { this.reset(); return {}; }
      // Keyboard scanners may press Shift around each uppercase letter.
      if (key === 'Shift' || key === 'CapsLock') return {};
      if (value && (time < lastTime || time - lastTime > maxGapMs)) this.reset();
      if (key === 'Enter') {
        const scan = value.length >= minLength && value.length <= maxLength ? value : undefined;
        this.reset();
        return { scan };
      }
      if (!/^[0-9A-Za-zА-Яа-я]$/.test(key)) { this.reset(); return {}; }
      const started = !value;
      value += key;
      lastTime = time;
      if (value.length > maxLength) { this.reset(); return {}; }
      return { started };
    },
  };
}
