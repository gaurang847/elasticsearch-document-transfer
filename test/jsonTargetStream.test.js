const { test, describe, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { readFile, rm } = require('node:fs/promises');
const path = require('node:path');
const zlib = require('node:zlib');
const { promisify } = require('node:util');
const { pipeline } = require('node:stream/promises');
const { Readable } = require('node:stream');

const { JsonTargetStream } = require('../lib/streams/JsonTargetStream');

const gunzipAsync = promisify(zlib.gunzip);
const TMP_DIR = path.join(__dirname, 'tmp_jsonstream');

describe('JsonTargetStream', () => {
  afterEach(async () => {
    try {
      await rm(TMP_DIR, { recursive: true, force: true });
    } catch {}
  });

  test('writes valid JSON array in source format', async () => {
    const filePath = path.join(TMP_DIR, 'out.json');
    const stream = new JsonTargetStream({ filePath });

    const docs = [
      { index: 'idx', id: '1', source: { title: 'First', tags: ['a', 'b'] } },
      { index: 'idx', id: '2', source: { title: 'Second', count: 42 } },
    ];

    await pipeline(Readable.from(docs), stream);

    assert.equal(stream.writtenCount, 2);
    const parsed = JSON.parse(await readFile(filePath, 'utf-8'));
    assert.deepEqual(parsed, [
      { title: 'First', tags: ['a', 'b'] },
      { title: 'Second', count: 42 },
    ]);
  });

  test('supports document envelope format and pretty-printing', async () => {
    const filePath = path.join(TMP_DIR, 'pretty.json');
    const stream = new JsonTargetStream({ filePath, format: 'document', pretty: true });

    const docs = [{ index: 'my_idx', id: 'abc', source: { active: true } }];
    await pipeline(Readable.from(docs), stream);

    const raw = await readFile(filePath, 'utf-8');
    assert.ok(raw.includes('\n  "_index": "my_idx"'));
    const parsed = JSON.parse(raw);
    assert.deepEqual(parsed, [
      { _index: 'my_idx', _id: 'abc', _source: { active: true } },
    ]);
  });

  test('writes empty JSON array [] when zero documents arrive', async () => {
    const filePath = path.join(TMP_DIR, 'empty.json');
    const stream = new JsonTargetStream({ filePath });

    await pipeline(Readable.from([]), stream);

    assert.equal(stream.writtenCount, 0);
    const parsed = JSON.parse(await readFile(filePath, 'utf-8'));
    assert.deepEqual(parsed, []);
  });

  test('supports gzip compression for .json.gz files', async () => {
    const filePath = path.join(TMP_DIR, 'out.json.gz');
    const stream = new JsonTargetStream({ filePath });

    await pipeline(Readable.from([{ index: 'idx', id: '1', source: { ok: true } }]), stream);

    const gz = await readFile(filePath);
    const json = (await gunzipAsync(gz)).toString('utf-8');
    assert.deepEqual(JSON.parse(json), [{ ok: true }]);
  });
});
