import { useState } from 'react';
import type { DispatchRemainder } from '../../common/documents.ts';
import { formatOfficeTime } from './office-time.ts';

const planMessages = {
  unavailable: 'План вывоза недоступен.',
  stale: 'План вывоза устарел.',
  partial: 'План вывоза получен не полностью.',
};

export function DispatchRemainderPanel({ remainder, disabled, onRefresh, onLookup }: {
  remainder: DispatchRemainder;
  disabled: boolean;
  onRefresh: () => void;
  onLookup: (barcode: string) => void;
}) {
  const [route, setRoute] = useState('');
  const items = remainder.status === 'ready' ? remainder.items : [];
  const routes = [...new Map(items.map((item) => [item.routeId, item.routeName]))];
  const selectedRoute = routes.some(([id]) => id === route) ? route : '';
  const visible = items.filter((item) => !selectedRoute || item.routeId === selectedRoute);

  return <section id="dispatch-remainder" className="details dispatch-remainder" aria-labelledby="dispatch-remainder-title">
    <div className="section-heading">
      <h3 id="dispatch-remainder-title">Ожидаются к вывозу</h3>
      <button className="secondary" type="button" disabled={disabled} onClick={onRefresh}>Обновить план</button>
    </div>
    {remainder.checkedAt && <p className="muted">Срез плана: {formatOfficeTime(remainder.checkedAt)}
      {remainder.status === 'ready' && ` · Ревизия ${remainder.revision}`}
    </p>}
    {remainder.status !== 'ready' ? (
      <p className="notice error" role="status">{planMessages[remainder.status]} Повторите проверку перед вывозом.</p>
    ) : items.length === 0 ? (
      <p className="notice success" role="status">Все ожидаемые отправления вложены.</p>
    ) : <>
      <p className="notice conflict" role="status">Требуют проверки: {items.length}.</p>
      {routes.length > 1 && <label>Маршрут
        <select value={selectedRoute} onChange={(event) => setRoute(event.target.value)}>
          <option value="">Все маршруты</option>
          {routes.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>}
      <ul className="document-list">
        {visible.map((item) => (
          <li key={item.id}>
            <span className="barcode">{item.barcode}</span>
            <span>{item.routeName} · {item.basis} · Место: {item.shelf || 'не указано'}</span>
            <span>{item.status === 'route_mismatch' ? 'Вложено на другой маршрут' : 'Не вложено'}</span>
            <button type="button" className="secondary" disabled={disabled} onClick={() => onLookup(item.barcode)}>
              Открыть карточку
            </button>
          </li>
        ))}
      </ul>
    </>}
  </section>;
}
