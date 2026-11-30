const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { normalizeConfig, loadConfigFile } = require('../lib/config');
const { mergeCliOverrides } = require('../bin/cli');

describe('Config Normalizer', () => {
  test('normalizes modern config correctly', () => {
    const raw = {
      source: {
        node: 'http://localhost:9200',
        index: 'source_idx',
        batchSize: 250,
      },
      target: {
        elasticsearch: {
          enabled: true,
          node: 'http://localhost:9201',
          index: 'target_idx',
        },
      },
    };

    const cfg = normalizeConfig(raw);
    assert.equal(cfg.source.node, 'http://localhost:9200');
    assert.equal(cfg.source.index, 'source_idx');
    assert.equal(cfg.source.batchSize, 250);
    assert.equal(cfg.target.elasticsearch.enabled, true);
    assert.equal(cfg.target.elasticsearch.node, 'http://localhost:9201');
    assert.equal(cfg.target.file.enabled, false);
  });

  test('throws error if source.node is missing', () => {
    assert.throws(
      () => normalizeConfig({ source: { index: 'my_idx' }, target: { file: { filePath: 'out.ndjson' } } }),
      /source\.node.*required/
    );
  });

  test('throws error if source.index is missing', () => {
    assert.throws(
      () => normalizeConfig({ source: { node: 'http://localhost:9200' }, target: { file: { filePath: 'out.ndjson' } } }),
      /source\.index.*required/
    );
  });

  test('throws error if neither elasticsearch nor file target is enabled', () => {
    assert.throws(
      () => normalizeConfig({
        source: { node: 'http://localhost:9200', index: 'my_idx' },
        target: { elasticsearch: { enabled: false }, file: { enabled: false } },
      }),
      /Both targets are disabled/
    );
  });

  test('throws error if both targets are explicitly disabled even with node/filePath provided', () => {
    assert.throws(
      () => normalizeConfig({
        source: { node: 'http://localhost:9200', index: 'my_idx' },
        target: {
          elasticsearch: { enabled: false, node: 'http://localhost:9200' },
          file: { enabled: false, filePath: 'out.ndjson' },
        },
      }),
      /Both targets are disabled/
    );
  });

  test('loadConfigFile loads sample config asynchronously using promises', async () => {
    const samplePath = path.resolve(__dirname, '../config-sample.json');
    const loaded = await loadConfigFile(samplePath);
    assert.ok(loaded);
    assert.equal(loaded.source.index, 'my_source_index');
  });

  test('loadConfigFile rejects if custom path does not exist', async () => {
    await assert.rejects(
      () => loadConfigFile('/non/existent/path/config.json'),
      /Configuration file not found/
    );
  });

  test('normalizes CSV target configuration when format or .csv extension is specified', () => {
    const raw = {
      source: { node: 'http://localhost:9200', index: 'idx' },
      target: {
        file: {
          filePath: 'out/data.csv',
          fields: ['_id', 'title', 'user.name'],
          arraySeparator: ' | ',
        },
      },
    };

    const cfg = normalizeConfig(raw);
    assert.equal(cfg.target.file.enabled, true);
    assert.equal(cfg.target.file.format, 'csv');
    assert.deepEqual(cfg.target.file.fields, ['_id', 'title', 'user.name']);
    assert.equal(cfg.target.file.arraySeparator, ' | ');
  });

  test('normalizes target.csv alias', () => {
    const raw = {
      source: { node: 'http://localhost:9200', index: 'idx' },
      target: {
        csv: {
          filePath: 'export.csv',
          fields: { ID: '_id', Title: 'title' },
        },
      },
    };

    const cfg = normalizeConfig(raw);
    assert.equal(cfg.target.file.enabled, true);
    assert.equal(cfg.target.file.format, 'csv');
    assert.deepEqual(cfg.target.file.fields, { ID: '_id', Title: 'title' });
  });

  test('mergeCliOverrides automatically sets format to csv when targetFile ends in .csv or csvFields is passed', () => {
    const base = {
      target: {
        file: { enabled: true, filePath: 'backup.ndjson', format: 'bulk' },
        elasticsearch: { enabled: true, index: 'my_idx' },
      },
    };

    const flags = {
      sourceNode: 'http://localhost:9200',
      sourceIndex: 'source_idx',
      targetFile: 'output/data.csv',
      csvFields: '_id,title,author.name',
      csvArraySeparator: ' | ',
    };

    const merged = mergeCliOverrides(base, flags);
    assert.equal(merged.target.file.format, 'csv');
    assert.deepEqual(merged.target.file.fields, ['_id', 'title', 'author.name']);
    assert.equal(merged.target.file.arraySeparator, ' | ');
    // When CLI specifies targetFile without targetNode or config, elasticsearch target is disabled
    assert.equal(merged.target.elasticsearch.enabled, false);

    const normalized = normalizeConfig(merged);
    assert.equal(normalized.target.file.format, 'csv');
  });

  test('mergeCliOverrides applies --csv-delimiter and --csv-array-separator when used with --config alone', () => {
    const base = {
      source: { node: 'http://localhost:9200', index: 'idx' },
      target: {
        file: { enabled: true, filePath: 'out.csv', format: 'csv' },
      },
    };

    const flags = {
      config: 'csv-config.json',
      csvDelimiter: ';',
      csvArraySeparator: ' | ',
    };

    const merged = mergeCliOverrides(base, flags);
    assert.equal(merged.target.file.delimiter, ';');
    assert.equal(merged.target.file.arraySeparator, ' | ');
    assert.equal(merged.target.file.filePath, 'out.csv');
    assert.equal(merged.target.file.enabled, true);

    const normalized = normalizeConfig(merged);
    assert.equal(normalized.target.file.delimiter, ';');
    assert.equal(normalized.target.file.arraySeparator, ' | ');
  });

  test('mergeCliOverrides preserves target.csv alias when overriding delimiter', () => {
    const base = {
      source: { node: 'http://localhost:9200', index: 'idx' },
      target: {
        csv: { filePath: 'alias.csv' },
      },
    };

    const merged = mergeCliOverrides(base, { config: 'csv.json', csvDelimiter: ';' });
    const normalized = normalizeConfig(merged);
    assert.equal(normalized.target.file.filePath, 'alias.csv');
    assert.equal(normalized.target.file.format, 'csv');
    assert.equal(normalized.target.file.delimiter, ';');
  });
});
