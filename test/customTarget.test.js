const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { Writable, Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const { CustomTargetStream } = require('../lib/streams/CustomTargetStream');
const { normalizeConfig } = require('../lib/config');
const { createPipeline } = require('../lib/pipeline/pipelineFactory');

describe('Custom Target Extensibility', () => {
  test('CustomTargetStream runs init, writeBatch, and close lifecycle hooks', async () => {
    const events = [];
    const batches = [];

    const stream = new CustomTargetStream({
      batchSize: 2,
      context: { table: 'orders' },
      init: async ctx => {
        events.push(`init:${ctx.table}`);
      },
      writeBatch: async (docs, ctx) => {
        batches.push({ count: docs.length, table: ctx.table });
        if (docs.some(d => d.id === '3')) {
          return { transferred: docs.length - 1, failed: 1 };
        }
      },
      close: async ctx => {
        events.push(`close:${ctx.table}`);
      },
    });

    const docs = [
      { id: '1', source: { a: 1 } },
      { id: '2', source: { a: 2 } },
      { id: '3', source: { a: 3 } },
    ];

    await pipeline(Readable.from(docs), stream);

    assert.deepEqual(events, ['init:orders', 'close:orders']);
    assert.equal(batches.length, 2);
    assert.equal(batches[0].count, 2);
    assert.equal(batches[1].count, 1);
    assert.equal(stream.transferredCount, 2);
    assert.equal(stream.failedCount, 1);
  });

  test('CustomTargetStream runs per-document write hook and cleans up once on error', async () => {
    let closeCalls = 0;
    const written = [];

    const stream = new CustomTargetStream({
      write: async doc => {
        if (doc.id === 'bad') {
          throw new Error('Simulated DB error');
        }
        written.push(doc.id);
      },
      close: async () => {
        closeCalls++;
      },
    });

    await assert.rejects(
      () => pipeline(Readable.from([{ id: '1' }, { id: 'bad' }, { id: '2' }]), stream),
      /Simulated DB error/
    );

    assert.deepEqual(written, ['1']);
    assert.equal(closeCalls, 1);
  });

  test('CustomTargetStream wraps a raw Writable stream with backpressure and count tracking', async () => {
    const collected = [];
    const rawWritable = new Writable({
      objectMode: true,
      write(chunk, _enc, cb) {
        collected.push(chunk.id);
        cb();
      },
    });

    const custom = new CustomTargetStream({ stream: rawWritable });
    await pipeline(Readable.from([{ id: 'x' }, { id: 'y' }]), custom);

    assert.deepEqual(collected, ['x', 'y']);
    assert.equal(custom.writtenCount, 2);
  });

  test('normalizeConfig and createPipeline accept inline hooks and raw Writable streams cleanly', async () => {
    const rawCollected = [];
    const rawWritable = new Writable({
      objectMode: true,
      write(doc, _enc, cb) {
        rawCollected.push(doc.id);
        cb();
      },
    });
    rawWritable.name = 's3-sink';

    const hookRows = [];
    const cfg = normalizeConfig({
      source: { node: 'http://localhost:9200', index: 'idx' },
      targets: [
        rawWritable,
        {
          type: 'custom',
          name: 'pg-sink',
          batchSize: 2,
          writeBatch: async docs => {
            hookRows.push(...docs.map(d => d.id));
          },
        },
      ],
    });

    assert.equal(cfg.targets[0].name, 's3-sink');
    assert.equal(cfg.targets[1].name, 'pg-sink');

    const mockSourceClient = {
      async search() {
        return {
          _scroll_id: 'tok',
          hits: {
            total: { value: 2 },
            hits: [
              { _id: 'u1', _index: 'idx', _source: { a: 1 } },
              { _id: 'u2', _index: 'idx', _source: { a: 2 } },
            ],
          },
        };
      },
      async scroll() {
        return { _scroll_id: 'tok', hits: { total: { value: 2 }, hits: [] } };
      },
      async clearScroll() {
        return { acknowledged: true };
      },
    };

    const components = createPipeline({ config: cfg, sourceClient: mockSourceClient });
    await pipeline(components.sourceStream, components.transformStream, components.compositeTarget);

    assert.deepEqual(rawCollected, ['u1', 'u2']);
    assert.deepEqual(hookRows, ['u1', 'u2']);
    assert.deepEqual(components.targets[0].getStats(), { transferred: 2, failed: 0 });
    assert.deepEqual(components.targets[1].getStats(), { transferred: 2, failed: 0 });
  });
});
