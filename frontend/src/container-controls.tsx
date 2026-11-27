import { useState } from 'react';
import type {
  AssemblyService, BatchContainer, BatchPlacement, ContainerOperationError, ContainerOperationResult,
  EditableShipmentFields, OpenContainerCommand, ShipmentGroup,
} from '../../common/assembly.ts';
import { demoAssembly, demoContainerModels } from '../../common/assembly.fixtures.ts';
import { directionName, formatMass } from './assembly-display.ts';

type Opening = Omit<OpenContainerCommand, 'batchId'>;
type ContainerService = Pick<AssemblyService, 'closeContainer' | 'movePlacement' | 'removePlacement'>;
export type RunContainerAction = (action: () => Promise<ContainerOperationResult>, success: string) => void;

function shipmentGroup(kind: string): ShipmentGroup | undefined {
  const groups: Partial<Record<string, ShipmentGroup>> = demoAssembly.groupsByKind;
  return Object.hasOwn(groups, kind) ? groups[kind] : undefined;
}

export function openingForShipment(fields: EditableShipmentFields): Opening | undefined {
  const direction = demoAssembly.directions.find(({ postalCode }) => postalCode === fields.destinationPostalCode.trim());
  const group = shipmentGroup(fields.kind.trim());
  if (!direction || !group) return;
  const model = demoContainerModels.find((item) => item.allowedGroups.includes(group)
    && item.tareWeightGrams + fields.weightGrams <= item.maxGrossWeightGrams);
  if (model) return { directionId: direction.id, group, modelId: model.id };
}

export function containerError(error: ContainerOperationError): string {
  switch (error.code) {
    case 'BATCH_NOT_OPEN': return 'Партия закрыта или отсутствует.';
    case 'INVALID_DIRECTION': return 'Направление недоступно. Проверьте выбранное направление.';
    case 'INVALID_MODEL': return 'Модель тары недоступна для этой операции.';
    case 'CONTAINER_NUMBER_EXHAUSTED': return 'Не удалось выдать новый номер ёмкости.';
    case 'STATE_CHANGED': return 'Ёмкость изменилась. Список обновлён. Проверьте данные перед повтором.';
    case 'CONTAINER_NOT_OPEN': return 'Ёмкость уже закрыта.';
    case 'EMPTY_CONTAINER': return 'Добавьте вложение перед закрытием ёмкости.';
    case 'INVALID_CONTAINER_WEIGHT': return 'Масса ёмкости не соответствует составу или лимиту.';
    case 'PLACEMENT_NOT_FOUND': return 'Вложения больше нет в этой ёмкости.';
    case 'PLACEMENT_WEIGHT_UNKNOWN': return 'Масса вложения неизвестна. Состав не изменён.';
    case 'INCOMPATIBLE_CONTAINER': return 'Ёмкость не подходит по направлению или группе.';
    case 'CAPACITY_EXCEEDED': return `Переполнение: ${formatMass(error.projectedGrossWeightGrams)} при лимите ${formatMass(error.maxGrossWeightGrams)}.`;
  }
}

export function OpenContainerForm({ disabled, onOpen }: { disabled: boolean; onOpen: (opening: Opening) => void }) {
  const [directionId, setDirection] = useState<string>(demoAssembly.directions[0].id);
  const [group, setGroup] = useState<ShipmentGroup>('ПО');
  const models = demoContainerModels.filter((model) => model.allowedGroups.includes(group));
  const [selectedModel, setModel] = useState('');
  const model = models.find(({ id }) => id === selectedModel) ?? models[0];

  return (
    <details className="container-controls">
      <summary>Открыть ёмкость</summary>
      <form onSubmit={(event) => {
        event.preventDefault();
        if (model) onOpen({ directionId, group, modelId: model.id });
      }}>
        <fieldset disabled={disabled}>
          <label>Направление
            <select value={directionId} onChange={(event) => setDirection(event.target.value)}>
              {demoAssembly.directions.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <label>Группа отправлений
            <select value={group} onChange={(event) => setGroup(event.target.value === 'ПК' ? 'ПК' : 'ПО')}>
              <option value="ПО">ПО</option>
              <option value="ПК">ПК</option>
            </select>
          </label>
          <label>Модель тары
            <select value={model?.id ?? ''} onChange={(event) => setModel(event.target.value)}>
              {models.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <button disabled={!model}>Открыть</button>
        </fieldset>
      </form>
    </details>
  );
}

const reference = ({ id, revision }: BatchContainer) => ({ containerId: id, containerRevision: revision });

export function PlacementControls({ container, containers, placement, service, run, disabled }: {
  container: BatchContainer;
  containers: readonly BatchContainer[];
  placement: BatchPlacement;
  service: ContainerService;
  run: RunContainerAction;
  disabled: boolean;
}) {
  const [targetId, setTarget] = useState('');
  const { shipment, shipmentId } = placement;
  const weight = shipment?.fields.weightGrams;
  const group = shipmentGroup(shipment?.fields.kind ?? '');
  const targets = containers.filter((item) => item.id !== container.id && item.status === 'open'
    && item.directionId === container.directionId && group && item.allowedGroups.includes(group));
  const target = targets.find(({ id }) => id === targetId);
  const projected = target && weight != null ? target.grossWeightGrams + weight : undefined;
  const fits = target && projected !== undefined && projected <= target.maxGrossWeightGrams;
  const command = { batchId: container.batchId, source: reference(container), shipmentId };

  return (
    <details className="container-controls">
      <summary>Действия с вложением</summary>
      <form onSubmit={(event) => {
        event.preventDefault();
        if (target && fits) run(() => service.movePlacement({ ...command, target: reference(target) }),
          `Отправление перенесено в ёмкость ${target.id}.`);
      }}>
        <fieldset disabled={disabled}>
          {targets.length > 0 ? (
            <label>Целевая ёмкость
              <select value={target ? targetId : ''} onChange={(event) => setTarget(event.target.value)}>
                <option value="">Выберите ёмкость</option>
                {targets.map(({ id, directionId }) => <option key={id} value={id}>{directionName(directionId)} · {id}</option>)}
              </select>
            </label>
          ) : <p className="muted">Нет другой открытой ёмкости для этого направления и группы.</p>}
          {target && (
            <p>Из {container.id} в {target.id}.
              {projected === undefined ? ' Масса вложения неизвестна.' :
                ` Масса цели после переноса: ${formatMass(projected)} / ${formatMass(target.maxGrossWeightGrams)}.`}
            </p>
          )}
          <div className="container-actions">
            <button className="secondary" disabled={!fits}>Подтвердить перенос</button>
            <button className="secondary" type="button" onClick={() => run(() => service.removePlacement(command),
              'Отправление извлечено. Его можно отсканировать снова.')}>Извлечь</button>
          </div>
        </fieldset>
      </form>
    </details>
  );
}

export function CloseContainerForm({ container, service, run, disabled }: {
  container: BatchContainer;
  service: ContainerService;
  run: RunContainerAction;
  disabled: boolean;
}) {
  if (!container.placements.length) return <p className="muted">Добавьте вложение перед закрытием.</p>;

  return (
    <details className="container-controls">
      <summary>Закрыть ёмкость</summary>
      <form onSubmit={(event) => {
        event.preventDefault();
        const sealNumber = String(new FormData(event.currentTarget).get('seal') ?? '').trim();
        run(() => service.closeContainer({ batchId: container.batchId, ...reference(container), sealNumber }),
          `Ёмкость ${container.id} закрыта.`);
      }}>
        <fieldset disabled={disabled}>
          <p>Вложений: {container.placements.length} · {formatMass(container.grossWeightGrams)}</p>
          <label>Номер пломбы, если есть <input name="seal" /></label>
          <button>Подтвердить закрытие</button>
        </fieldset>
      </form>
    </details>
  );
}
