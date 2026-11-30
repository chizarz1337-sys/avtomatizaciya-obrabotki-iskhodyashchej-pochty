import { encodeCode128B } from '../../backend/code128.ts';

export function Barcode({ value, caption }: { value: string; caption: string }) {
  const code = encodeCode128B(value);
  if (!code.ok) return <p className="notice error" role="alert">Линейный код не сформирован: {
    code.code === 'EMPTY_VALUE' ? 'пустой номер' : `символ «${code.character}» вне Code128`}</p>;
  let x = 0;
  const bars = code.widths.map((width, index) => {
    const bar = index % 2 === 0 ? { x, width } : null;
    x += width;
    return bar;
  }).filter((bar): bar is { x: number; width: number } => bar !== null);
  // Свободные поля по 10 модулей с обеих сторон входят в геометрию печати.
  return <svg className="code-svg" viewBox={`-10 0 ${x + 20} 30`} preserveAspectRatio="none"
    role="img" aria-label={`${caption}: ${value}`}>
    {bars.map((bar, index) => <rect key={index} x={bar.x} width={bar.width} height="30" fill="currentColor" />)}
  </svg>;
}
