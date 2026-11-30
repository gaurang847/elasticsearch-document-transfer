const { test, describe, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { readFile, rm } = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { pipeline } = require('node:stream/promises');

const { transfer } = require('../lib/transfer');

const { ElasticsearchSourceStream } = require('../lib/streams/ElasticsearchSourceStream');
const { DocumentTransformStream } = require('../lib/streams/DocumentTransformStream');
const { ElasticsearchTargetStream } = require('../lib/streams/ElasticsearchTargetStream');
const { FileTargetStream } = require('../lib/streams/FileTargetStream');
const { CsvTargetStream } = require('../lib/streams/CsvTargetStream');
const { MultiWritableStream } = require('../lib/streams/MultiWritableStream');
const { createPipeline } = require('../lib/pipeline/pipelineFactory');

const TMP_DIR = path.join(__dirname, 'tmp_pipeline');

describe('Full Pipeline Integration', () => {
  afterEach(async () => {
    try {
      await rm(TMP_DIR, { recursive: true, force: true });
    } catch {}
  });

  test('streams from source through transform to multiple targets with backpressure', async () => {
    // 1. Mock Source with 10 documents in 2 batches
    let page = 0;
    const mockSourceClient = {
      async search() {
        return {
          _scroll_id: 'token-abc',
          hits: {
            total: { value: 10 },
            hits: Array.from({ length: 5 }, (_, i) => ({
              _id: `doc-${i + 1}`,
              _index: 'src_idx',
              _type: '_doc',
              _source: { value: i + 1 },
            })),
          },
        };
      },
      async scroll() {
        page++;
        if (page === 1) {
          return {
            _scroll_id: 'token-abc',
            hits: {
              total: { value: 10 },
              hits: Array.from({ length: 5 }, (_, i) => ({
                _id: `doc-${i + 6}`,
                _index: 'src_idx',
                _type: '_doc',
                _source: { value: i + 6 },
              })),
            },
          };
        }
        return { _scroll_id: 'token-abc', hits: { total: { value: 10 }, hits: [] } };
      },
      async clearScroll() {
        return { acknowledged: true };
      },
    };

    // 2. Mock Target ES Client
    const targetIndexed = [];
    const mockTargetClient = {
      async bulk(params) {
        const ops = params.operations;
        for (let i = 0; i < ops.length; i += 2) {
          targetIndexed.push({
            header: ops[i],
            body: ops[i + 1],
          });
        }
        return { errors: false, items: [] };
      },
    };

    const sourceStream = new ElasticsearchSourceStream({
      client: mockSourceClient,
      index: 'src_idx',
      batchSize: 5,
    });

    const transformStream = new DocumentTransformStream({
      targetIndex: 'tgt_idx',
      transform: doc => {
        doc._source.doubled = doc._source.value * 2;
        return doc;
      },
    });

    const elasticTarget = new ElasticsearchTargetStream({
      client: mockTargetClient,
      batchSize: 4,
    });

    const filePath = path.join(TMP_DIR, 'pipeline_output.ndjson');
    const fileTarget = new FileTargetStream({
      filePath,
      format: 'bulk',
    });

    const multiTarget = new MultiWritableStream([elasticTarget, fileTarget]);

    // Run pipeline
    await pipeline(sourceStream, transformStream, multiTarget);

    // Verify Elasticsearch target received all 10 documents
    assert.equal(targetIndexed.length, 10);
    assert.equal(targetIndexed[0].header.index._index, 'tgt_idx');
    assert.equal(targetIndexed[0].header.index._id, 'doc-1');
    assert.equal(targetIndexed[0].body.doubled, 2);
    assert.equal(targetIndexed[9].body.doubled, 20);

    // Verify File target received all 10 documents
    const content = await readFile(filePath, 'utf-8');
    const lines = content.trim().split('\n');
    assert.equal(lines.length, 20); // 10 action lines + 10 source lines
  });

  test('createPipeline instantiates CsvTargetStream and streams CSV output', async () => {
    const csvPath = path.join(TMP_DIR, 'pipeline_output.csv');
    const mockSourceClient = {
      async search() {
        return {
          _scroll_id: 'scroll-token',
          hits: {
            total: { value: 2 },
            hits: [
              { _id: '1', _index: 'src', _source: { name: 'Alpha', tags: ['a', 'b'] } },
              { _id: '2', _index: 'src', _source: { name: 'Beta', tags: ['c', 'd'] } },
            ],
          },
        };
      },
      async scroll() {
        return { _scroll_id: 'scroll-token', hits: { total: { value: 2 }, hits: [] } };
      },
      async clearScroll() {
        return { acknowledged: true };
      },
    };

    const config = {
      source: {
        node: 'http://localhost:9200',
        index: 'src',
        query: { match_all: {} },
        batchSize: 500,
        cursorMode: 'scroll',
        scrollTime: '2m',
      },
      target: {
        elasticsearch: { enabled: false },
        file: {
          enabled: true,
          filePath: csvPath,
          format: 'csv',
          fields: ['_id', 'name', 'tags'],
          arraySeparator: ' | ',
        },
      },
      transform: {},
    };

    const components = createPipeline({ config, sourceClient: mockSourceClient });
    assert.ok(components.fileTargetStream instanceof CsvTargetStream);

    await pipeline(components.sourceStream, components.transformStream, components.compositeTarget);

    const content = await readFile(csvPath, 'utf-8');
    const lines = content.trim().split('\n');
    assert.equal(lines[0], '_id,name,tags');
    assert.equal(lines[1], '1,Alpha,"a | b"');
    assert.equal(lines[2], '2,Beta,"c | d"');
  });

  test('transfer() falls back to document discovery when mapping properties are empty and reports accurate transferred count', async () => {
    const docs = Array.from({ length: 6 }, (_, i) => ({
      _id: `doc-${i + 1}`,
      _index: 'unmapped_src',
      _source: {
        name: `User ${i + 1}`,
        nested: { a: i + 10 },
        arr: ['x', 'y'],
      },
    }));

    const server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('x-elastic-product', 'Elasticsearch');

        if (req.method === 'GET' && url.pathname === '/') {
          res.writeHead(200);
          res.end(JSON.stringify({
            name: 'mock-node',
            cluster_name: 'mock-cluster',
            version: { number: '8.13.4', distribution: 'elasticsearch' },
          }));
          return;
        }
        if (req.method === 'HEAD' && url.pathname === '/') {
          res.writeHead(200);
          res.end();
          return;
        }
        if (req.method === 'GET' && url.pathname === '/unmapped_src/_mapping') {
          res.writeHead(200);
          res.end(JSON.stringify({
            unmapped_src: { mappings: { dynamic: false, properties: {} } },
          }));
          return;
        }
        if (url.pathname === '/unmapped_src/_search') {
          res.writeHead(200);
          res.end(JSON.stringify({
            _scroll_id: 'tok-1',
            hits: { total: { value: docs.length }, hits: docs },
          }));
          return;
        }
        if (url.pathname.includes('/_search/scroll') && req.method !== 'DELETE') {
          res.writeHead(200);
          res.end(JSON.stringify({
            _scroll_id: 'tok-1',
            hits: { total: { value: docs.length }, hits: [] },
          }));
          return;
        }
        if (url.pathname.includes('/_search/scroll') && req.method === 'DELETE') {
          res.writeHead(200);
          res.end(JSON.stringify({ succeeded: true }));
          return;
        }
        res.writeHead(404);
        res.end(JSON.stringify({ error: 'Not found' }));
      });
    });

    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;

    try {
      const csvPath = path.join(TMP_DIR, 'unmapped_transfer.csv');
      const summary = await transfer({
        silent: true,
        source: { node: `http://127.0.0.1:${port}`, index: 'unmapped_src', batchSize: 10 },
        target: {
          elasticsearch: { enabled: false },
          file: { enabled: true, filePath: csvPath, format: 'csv' },
        },
      });

      assert.equal(summary.transferred, 6);

      const content = await readFile(csvPath, 'utf-8');
      const lines = content.trim().split('\n');
      assert.equal(lines.length, 7);
      assert.equal(lines[0], '_id,name,nested.a,arr');
      assert.equal(lines[1], 'doc-1,User 1,10,"x,y"');
      assert.equal(lines[6], 'doc-6,User 6,15,"x,y"');
    } finally {
      await new Promise(resolve => server.close(resolve));
    }
  });

  test('transfer() writes empty CSV file for 0-doc unmapped index and returns transferred: 0', async () => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      req.on('data', () => {});
      req.on('end', () => {
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('x-elastic-product', 'Elasticsearch');

        if (req.method === 'GET' && url.pathname === '/') {
          res.writeHead(200);
          res.end(JSON.stringify({
            name: 'mock-node',
            cluster_name: 'mock-cluster',
            version: { number: '8.13.4', distribution: 'elasticsearch' },
          }));
          return;
        }
        if (req.method === 'HEAD' && url.pathname === '/') {
          res.writeHead(200);
          res.end();
          return;
        }
        if (req.method === 'GET' && url.pathname === '/empty_idx/_mapping') {
          res.writeHead(200);
          res.end(JSON.stringify({ empty_idx: { mappings: { properties: {} } } }));
          return;
        }
        if (url.pathname === '/empty_idx/_search') {
          res.writeHead(200);
          res.end(JSON.stringify({
            _scroll_id: 'tok-empty',
            hits: { total: { value: 0 }, hits: [] },
          }));
          return;
        }
        if (url.pathname.includes('/_search/scroll') && req.method === 'DELETE') {
          res.writeHead(200);
          res.end(JSON.stringify({ succeeded: true }));
          return;
        }
        res.writeHead(404);
        res.end(JSON.stringify({ error: 'Not found' }));
      });
    });

    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;

    try {
      const csvPath = path.join(TMP_DIR, 'empty_unmapped.csv');
      const summary = await transfer({
        silent: true,
        source: { node: `http://127.0.0.1:${port}`, index: 'empty_idx' },
        target: {
          elasticsearch: { enabled: false },
          file: { enabled: true, filePath: csvPath, format: 'csv' },
        },
      });

      assert.equal(summary.transferred, 0);
      const content = await readFile(csvPath, 'utf-8');
      assert.equal(content, '');
    } finally {
      await new Promise(resolve => server.close(resolve));
    }
  });
});
