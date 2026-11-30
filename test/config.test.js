const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { Writable } = require('node:stream');
const { normalizeConfig, loadConfigFile } = require('../lib/config');
const { mergeCliOverrides } = require('../bin/cli');

describe('Config Normalizer & CLI Overrides', () => {
  test('normalizes targets array across multiple target types', () => {
    const rawWritable = new Writable({
      objectMode: true,
      write(_c, _e, cb) { cb(); },
    });

    const raw = {
      source: {
        node: 'http://localhost:9200',
        index: 'source_idx',
        batchSize: 250,
      },
      targets: [
        { type: 'elasticsearch', node: 'http://localhost:9201', index: 'target_idx' },
        { type: 'opensearch', node: 'http://localhost:9202' },
        { type: 'csv', filePath: 'out/data.csv', fields: ['_id', 'title'], arraySeparator: ' | ' },
        { type: 'ndjson', filePath: 'out/data.ndjson.gz', format: 'bulk' },
        { type: 'json', filePath: 'out/data.json', pretty: true },
        rawWritable,
      ],
    };

    const cfg = normalizeConfig(raw);
    assert.equal(cfg.source.node, 'http://localhost:9200');
    assert.equal(cfg.source.index, 'source_idx');
    assert.equal(cfg.source.batchSize, 250);
    assert.equal(cfg.targets.length, 6);

    assert.equal(cfg.targets[0].type, 'elasticsearch');
    assert.equal(cfg.targets[0].name, 'elasticsearch:target_idx');
    assert.equal(cfg.targets[1].type, 'opensearch');
    assert.equal(cfg.targets[1].resolvedIndex, 'source_idx');
    assert.equal(cfg.targets[2].type, 'csv');
    assert.deepEqual(cfg.targets[2].fields, ['_id', 'title']);
    assert.equal(cfg.targets[2].arraySeparator, ' | ');
    assert.equal(cfg.targets[3].type, 'ndjson');
    assert.equal(cfg.targets[3].format, 'bulk');
    assert.equal(cfg.targets[4].type, 'json');
    assert.equal(cfg.targets[4].pretty, true);
    assert.equal(cfg.targets[5].type, 'custom');
    assert.equal(cfg.targets[5].stream, rawWritable);
  });

  test('filters out targets with enabled: false and rejects when none remain', () => {
    const cfg = normalizeConfig({
      source: { node: 'http://localhost:9200', index: 'idx' },
      targets: [
        { type: 'elasticsearch', enabled: false },
        { type: 'csv', filePath: 'out.csv' },
      ],
    });
    assert.equal(cfg.targets.length, 1);
    assert.equal(cfg.targets[0].type, 'csv');

    assert.throws(
      () => normalizeConfig({
        source: { node: 'http://localhost:9200', index: 'idx' },
        targets: [
          { type: 'elasticsearch', enabled: false },
          { type: 'ndjson', enabled: false },
        ],
      }),
      /All targets are disabled/
    );
  });

  test('throws validation errors for missing source or targets array', () => {
    assert.throws(
      () => normalizeConfig({ source: { index: 'my_idx' }, targets: [{ type: 'ndjson' }] }),
      /source\.node.*required/
    );
    assert.throws(
      () => normalizeConfig({ source: { node: 'http://localhost:9200' }, targets: [{ type: 'ndjson' }] }),
      /source\.index.*required/
    );
    assert.throws(
      () => normalizeConfig({ source: { node: 'http://localhost:9200', index: 'my_idx' }, targets: [] }),
      /"targets" array.*required/
    );
    assert.throws(
      () => normalizeConfig({
        source: { node: 'http://localhost:9200', index: 'my_idx' },
        targets: [{ type: 'unknown-engine' }],
      }),
      /Unsupported target type/
    );
  });

  test('loadConfigFile loads sample config asynchronously and rejects missing custom path', async () => {
    const samplePath = path.resolve(__dirname, '../config-sample.json');
    const loaded = await loadConfigFile(samplePath);
    assert.ok(loaded);
    assert.equal(loaded.source.index, 'my_source_index');
    assert.ok(Array.isArray(loaded.targets));

    await assert.rejects(
      () => loadConfigFile('/non/existent/path/config.json'),
      /Configuration file not found/
    );
  });

  test('mergeCliOverrides builds multiple file targets from repeatable --target-file flags', () => {
    const flags = {
      sourceNode: 'http://localhost:9200',
      sourceIndex: 'source_idx',
      targetFile: ['output/data.csv', 'output/backup.ndjson.gz', 'output/data.json'],
      csvFields: '_id,title,author.name',
      csvArraySeparator: ' | ',
      csvDelimiter: ';',
    };

    const merged = mergeCliOverrides({}, flags);
    const normalized = normalizeConfig(merged);

    assert.equal(normalized.targets.length, 3);
    assert.equal(normalized.targets[0].type, 'csv');
    assert.deepEqual(normalized.targets[0].fields, ['_id', 'title', 'author.name']);
    assert.equal(normalized.targets[0].arraySeparator, ' | ');
    assert.equal(normalized.targets[0].delimiter, ';');

    assert.equal(normalized.targets[1].type, 'ndjson');
    assert.equal(normalized.targets[1].filePath, 'output/backup.ndjson.gz');

    assert.equal(normalized.targets[2].type, 'json');
    assert.equal(normalized.targets[2].filePath, 'output/data.json');
  });

  test('mergeCliOverrides applies --csv-delimiter and --csv-array-separator with --config alone', () => {
    const base = {
      source: { node: 'http://localhost:9200', index: 'idx' },
      targets: [
        { type: 'csv', filePath: 'out.csv' },
        { type: 'ndjson', filePath: 'out.ndjson' },
      ],
    };

    const merged = mergeCliOverrides(base, {
      config: 'csv-config.json',
      csvDelimiter: ';',
      csvArraySeparator: ' | ',
    });

    const normalized = normalizeConfig(merged);
    assert.equal(normalized.targets[0].type, 'csv');
    assert.equal(normalized.targets[0].delimiter, ';');
    assert.equal(normalized.targets[0].arraySeparator, ' | ');
    assert.equal(normalized.targets[1].type, 'ndjson');
  });

  test('mergeCliOverrides supports --target-type opensearch with --target-node and --target-index', () => {
    const merged = mergeCliOverrides({}, {
      sourceNode: 'http://localhost:9200',
      sourceIndex: 'src',
      targetType: 'opensearch',
      targetNode: 'http://localhost:9202',
      targetIndex: 'dst_os',
    });

    const normalized = normalizeConfig(merged);
    assert.equal(normalized.targets.length, 1);
    assert.equal(normalized.targets[0].type, 'opensearch');
    assert.equal(normalized.targets[0].node, 'http://localhost:9202');
    assert.equal(normalized.targets[0].index, 'dst_os');
  });
});
