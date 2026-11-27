import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assemblyExamples, demoAssembly } from './assembly.fixtures.ts';

test('начальная масса учитывает тару и все вложения', () => {
  const { containers, placements, shipments } = demoAssembly;
  assert.equal(new Set(placements.map(({ shipmentId }) => shipmentId)).size, placements.length);

  for (const placement of placements) {
    assert.ok(containers.some(({ id }) => id === placement.containerId));
  }

  for (const container of containers) {
    const contents = placements.filter(({ containerId }) => containerId === container.id);
    let grossWeightGrams = container.tareWeightGrams;

    for (const { shipmentId, batchId } of contents) {
      const shipment = shipments.find(({ id }) => id === shipmentId);
      assert.ok(shipment);
      assert.equal(batchId, container.batchId);
      grossWeightGrams += shipment.fields.weightGrams;
    }

    assert.equal(container.grossWeightGrams, grossWeightGrams);
  }
});

test('масса в примерах вложения и переполнения соответствует данным', () => {
  for (const example of assemblyExamples) {
    if (example.stage === 'lookup') continue;

    const shipment = demoAssembly.shipments.find(({ barcode }) => barcode === example.barcode);
    assert.ok(shipment);

    if (example.stage === 'confirm') {
      const container = demoAssembly.containers.find(({ id }) => id === example.expected.containerId);
      assert.ok(container);
      assert.equal(container.grossWeightGrams + shipment.fields.weightGrams, example.expected.grossWeightGrams);
      assert.ok(example.expected.grossWeightGrams <= container.maxGrossWeightGrams);
    } else if (example.expected.code === 'CAPACITY_EXCEEDED') {
      const { containerId, projectedGrossWeightGrams, maxGrossWeightGrams } = example.expected;
      const container = demoAssembly.containers.find(({ id }) => id === containerId);
      assert.ok(container);
      assert.equal(projectedGrossWeightGrams, container.grossWeightGrams + shipment.fields.weightGrams);
      assert.equal(maxGrossWeightGrams, container.maxGrossWeightGrams);
      assert.ok(projectedGrossWeightGrams > maxGrossWeightGrams);
    }
  }
});

test('неизвестный ШИ отсутствует в справочных данных', () => {
  const barcodes = new Set<string>(demoAssembly.shipments.map(({ barcode }) => barcode));
  assert.equal(barcodes.size, demoAssembly.shipments.length);
  assert.ok(!barcodes.has('I000000000099'));
});
