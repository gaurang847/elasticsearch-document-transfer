const { Writable } = require('stream');
const { createClient, pingClient } = require('../client/clientFactory');
const { transferMapping } = require('../mapping/mappingManager');

/**
 * Writable stream that batches incoming documents and indexes them
 * into Elasticsearch or OpenSearch via the Bulk API with backpressure and error inspection.
 */
class ElasticsearchTargetStream extends Writable {
  /**
   * @param {Object} options
   * @param {Object} options.client - Target Elasticsearch or OpenSearch client
   * @param {number} [options.batchSize=500] - Bulk batch size
   * @param {string} [options.action='index'] - Bulk action: 'index', 'create', 'update'
   * @param {number} [options.maxRetries=3] - Number of retries for network/transient failures
   * @param {number} [options.retryDelayMs=1000] - Base delay for exponential backoff
   * @param {Function} [options.onDocumentError] - Callback for document-level bulk indexing errors
   */
  constructor(options = {}) {
    super({ objectMode: true, highWaterMark: options.highWaterMark || 1000 });

    if (!options.client) {
      throw new Error('ElasticsearchTargetStream requires a client instance');
    }

    this.client = options.client;
    this.targetIndex = options.index || options.targetIndex;
    this.batchSize = options.batchSize || 500;
    this.action = options.action || 'index';
    this.maxRetries = options.maxRetries || 3;
    this.retryDelayMs = options.retryDelayMs || 1000;
    this.onDocumentError = options.onDocumentError;

    this._batch = [];
    this._transferredCount = 0;
    this._failedCount = 0;
  }

  /**
   * Creates a cluster target adapter for `'elasticsearch'` or `'opensearch'`.
   * @param {'elasticsearch'|'opensearch'} engineType
   * @returns {import('../types').TargetAdapter}
   */
  static forEngine(engineType) {
    return {
      normalize(raw, sourceConfig) {
        const targetIndex = raw.index || sourceConfig.index;
        return {
          type: engineType,
          name: raw.name || `${engineType}:${targetIndex}`,
          node: raw.node || sourceConfig.node,
          index: raw.index,
          resolvedIndex: targetIndex,
          batchSize: raw.batchSize || 500,
          importMapping: Boolean(raw.importMapping),
          action: raw.action || 'index',
          maxRetries: raw.maxRetries ?? 3,
          retryDelayMs: raw.retryDelayMs ?? 1000,
          auth: raw.auth,
          username: raw.username,
          password: raw.password,
          apiKey: raw.apiKey,
          tls: raw.tls,
          headers: raw.headers,
          requestTimeout: raw.requestTimeout,
          onDocumentError: raw.onDocumentError,
        };
      },

      async prepare({ targetConfig, sourceClient, sourceConfig, silent }) {
        const client = await createClient(targetConfig);
        const ping = await pingClient(client, targetConfig.name);

        if (!silent) {
          console.log(
            `✓ Connected to Target [${targetConfig.name}]: ${ping.distribution} v${ping.version} (${ping.clusterName})`
          );
        }

        if (targetConfig.importMapping) {
          const destIndex = targetConfig.resolvedIndex || sourceConfig.index;
          if (!silent) {
            console.log(`Syncing index mapping from [${sourceConfig.index}] to [${destIndex}]...`);
          }
          await transferMapping({
            sourceClient,
            targetClient: client,
            sourceIndex: sourceConfig.index,
            targetIndex: destIndex,
          });
          if (!silent) {
            console.log(`✓ Mapping synced for [${destIndex}].`);
          }
        }

        return { client };
      },

      createStream({ targetConfig, context }) {
        return new ElasticsearchTargetStream({
          ...targetConfig,
          client: context.client,
        });
      },
    };
  }

  getStats() {
    return {
      transferred: this._transferredCount,
      failed: this._failedCount,
    };
  }

  get transferredCount() {
    return this._transferredCount;
  }

  get failedCount() {
    return this._failedCount;
  }

  async _write(doc, encoding, callback) {
    this._batch.push(doc);

    if (this._batch.length >= this.batchSize) {
      try {
        await this._flushBatch();
        callback();
      } catch (err) {
        callback(err);
      }
    } else {
      callback();
    }
  }

  async _final(callback) {
    try {
      if (this._batch.length > 0) {
        await this._flushBatch();
      }
      callback();
    } catch (err) {
      callback(err);
    }
  }

  /**
   * Flushes current batch to Elasticsearch/OpenSearch.
   */
  async _flushBatch() {
    if (this._batch.length === 0) return;

    const currentBatch = this._batch;
    this._batch = [];

    const operations = [];
    for (const doc of currentBatch) {
      const actionHeader = {
        _index: this.targetIndex || doc.index,
      };

      if (doc.id !== undefined && doc.id !== null) {
        actionHeader._id = doc.id;
      }
      if (doc.type) {
        actionHeader._type = doc.type;
      }

      operations.push({ [this.action]: actionHeader });
      operations.push(doc.source || {});
    }

    let attempt = 0;
    let response;

    while (attempt <= this.maxRetries) {
      try {
        // Pass both operations and body to support both @elastic/elasticsearch and @opensearch-project/opensearch
        response = await this.client.bulk({
          operations,
          body: operations,
        });
        break;
      } catch (err) {
        attempt++;
        if (attempt > this.maxRetries) {
          throw new Error(`Bulk indexing failed after ${this.maxRetries} retries: ${err.message}`);
        }
        const delay = this.retryDelayMs * Math.pow(2, attempt - 1);
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }

    const body = response.body || response;
    let batchFailed = 0;
    let batchSuccess = 0;

    if (body.errors && Array.isArray(body.items)) {
      for (let i = 0; i < body.items.length; i++) {
        const item = body.items[i];
        const actionResult = item[this.action] || item.index || item.create || item.update;

        if (actionResult && actionResult.error) {
          batchFailed++;
          this._failedCount++;
          if (typeof this.onDocumentError === 'function') {
            this.onDocumentError(actionResult, currentBatch[i]);
          }
        } else {
          batchSuccess++;
          this._transferredCount++;
        }
      }
    } else {
      batchSuccess = currentBatch.length;
      this._transferredCount += batchSuccess;
    }

    this.emit('batch', {
      batchCount: currentBatch.length,
      successCount: batchSuccess,
      failedCount: batchFailed,
      totalTransferred: this._transferredCount,
      totalFailed: this._failedCount,
    });
    this.emit('progress', {
      transferred: this._transferredCount,
      failed: this._failedCount,
    });
  }
}

module.exports = { ElasticsearchTargetStream };
