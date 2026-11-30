const { test, describe, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { readFile, rm } = require('node:fs/promises');
const path = require('node:path');
const zlib = require('node:zlib');
const { promisify } = require('node:util');
const { pipeline } = require('node:stream/promises');
const { Readable } = require('node:stream');

const { CsvTargetStream } = require('../lib/streams/CsvTargetStream');

const gunzipAsync = promisify(zlib.gunzip);
const TEST_DIR = path.resolve(__dirname, 'tmp_csvstream');

describe('CsvTargetStream', () => {
  afterEach(async () => {
    try {
      await rm(TEST_DIR, { recursive: true, force: true });
    } catch {
      // Ignore cleanup error
    }
  });

  test('writes CSV with explicit columns and dot-notation fields', async () => {
    const filePath = path.join(TEST_DIR, 'explicit.csv');
    const targetStream = new CsvTargetStream({
      filePath,
      columns: ['_id', 'title', 'author.name', 'author.city'],
    });

    const docs = [
      {
        id: '1',
        source: {
          title: 'Post One',
          author: { name: 'Alice', city: 'London' },
        },
      },
      {
        id: '2',
        source: {
          title: 'Post Two',
          author: { name: 'Bob', city: 'Paris' },
        },
      },
    ];

    await pipeline(Readable.from(docs), targetStream);

    assert.equal(targetStream.writtenCount, 2);

    const content = await readFile(filePath, 'utf-8');
    const lines = content.trim().split('\n');

    assert.equal(lines[0], '_id,title,author.name,author.city');
    assert.equal(lines[1], '1,Post One,Alice,London');
    assert.equal(lines[2], '2,Post Two,Bob,Paris');
  });

  test('supports column renaming via object field mapping', async () => {
    const filePath = path.join(TEST_DIR, 'renamed.csv');
    const targetStream = new CsvTargetStream({
      filePath,
      columns: {
        'Doc ID': '_id',
        'Book Title': 'title',
        Author: 'author.name',
      },
    });

    const docs = [
      {
        id: '99',
        source: {
          title: 'The Hobbit',
          author: { name: 'Tolkien' },
        },
      },
    ];

    await pipeline(Readable.from(docs), targetStream);

    const content = await readFile(filePath, 'utf-8');
    const lines = content.trim().split('\n');

    assert.equal(lines[0], 'Doc ID,Book Title,Author');
    assert.equal(lines[1], '99,The Hobbit,Tolkien');
  });

  test('auto-deduces columns when no mapping is provided', async () => {
    const filePath = path.join(TEST_DIR, 'deduced.csv');
    const targetStream = new CsvTargetStream({
      filePath,
    });

    const docs = [
      {
        id: '1',
        source: {
          name: 'Item 1',
          specs: { weight: 10 },
        },
      },
      {
        id: '2',
        source: {
          name: 'Item 2',
          price: 50,
          specs: { color: 'red' },
        },
      },
    ];

    await pipeline(Readable.from(docs), targetStream);

    assert.equal(targetStream.writtenCount, 2);

    const content = await readFile(filePath, 'utf-8');
    const lines = content.trim().split('\n');
    const headers = lines[0].split(',');

    assert.equal(headers[0], '_id');
    assert.ok(headers.includes('name'));
    assert.ok(headers.includes('specs.weight'));
    assert.ok(headers.includes('specs.color'));
    assert.ok(headers.includes('price'));
  });

  test('formats array fields wrapped in quotes and uses custom arraySeparator', async () => {
    const filePath = path.join(TEST_DIR, 'arrays.csv');
    const targetStream = new CsvTargetStream({
      filePath,
      columns: ['_id', 'tags', 'categories'],
      arraySeparator: ' | ',
    });

    const docs = [
      {
        id: '1',
        source: {
          tags: ['search', 'database'],
          categories: ['tech', 'oss'],
        },
      },
    ];

    await pipeline(Readable.from(docs), targetStream);

    const content = await readFile(filePath, 'utf-8');
    const lines = content.trim().split('\n');

    assert.equal(lines[0], '_id,tags,categories');
    assert.equal(lines[1], '1,"search | database","tech | oss"');
  });

  test('writes gzip compressed CSV when file ends in .csv.gz', async () => {
    const filePath = path.join(TEST_DIR, 'export.csv.gz');
    const targetStream = new CsvTargetStream({
      filePath,
      columns: ['_id', 'value'],
    });

    const docs = [
      { id: '1', source: { value: 'compressed content' } },
    ];

    await pipeline(Readable.from(docs), targetStream);

    const rawBuffer = await readFile(filePath);
    const decompressed = (await gunzipAsync(rawBuffer)).toString('utf-8');
    const lines = decompressed.trim().split('\n');

    assert.equal(lines[0], '_id,value');
    assert.equal(lines[1], '1,compressed content');
  });

  test('handles empty stream (0 documents) with columns specified', async () => {
    const filePath = path.join(TEST_DIR, 'empty.csv');
    const targetStream = new CsvTargetStream({
      filePath,
      columns: ['_id', 'title'],
    });

    await pipeline(Readable.from([]), targetStream);

    const content = await readFile(filePath, 'utf-8');
    const lines = content.trim().split('\n');
    assert.equal(lines[0], '_id,title');
    assert.equal(lines.length, 1);
  });
});
