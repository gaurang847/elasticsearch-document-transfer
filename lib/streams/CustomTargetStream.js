const { Writable } = require('node:stream');

/**
 * Flexible Writable target stream for user-defined integrations (e.g., Postgres, S3, Kafka, webhooks).
 * Supports either simple async lifecycle hooks (`init`, `write`, `writeBatch`, `close`)
 * or wrapping an existing Node.js Writable stream while preserving backpressure and tracking progress.
 */
class CustomTargetStream extends Writable {
  /**
   * @param {import('../types').CustomTargetStreamOptions} [options]
   */
  constructor(options = {}) {
    super({ objectMode: true, highWaterMark: options.highWaterMark || 1000 });

    const hasStream = Boolean(options.stream || typeof options.createStream === 'function');
    const hasHooks = typeof options.write === 'function' || typeof options.writeBatch === 'function';

    if (!hasStream && !hasHooks) {
      throw new Error(
        'CustomTargetStream requires either "stream", "createStream", "write", or "writeBatch"'
      );
    }

    this.initHook = typeof options.init === 'function' ? options.init : null;
    this.writeHook = typeof options.write === 'function' ? options.write : null;
    this.writeBatchHook = typeof options.writeBatch === 'function' ? options.writeBatch : null;
    this.closeHook = typeof options.close === 'function' ? options.close : null;
    this.createStreamHook = typeof options.createStream === 'function' ? options.createStream : null;
    this.innerStream = options.stream || null;
    this.context = options.context || {};

    this.batchSize = options.batchSize || (this.writeBatchHook ? 500 : 1);

    this._batch = [];
    this._transferredCount = 0;
    this._failedCount = 0;
    this._closed = false;
  }

  /**
   * Normalizes and validates a `custom` target configuration entry.
   * @param {Object} raw
   * @returns {Object}
   */
  static normalize(raw) {
    const hasStream = Boolean(raw.stream || typeof raw.createStream === 'function');
    const hasHooks = typeof raw.write === 'function' || typeof raw.writeBatch === 'function';
    if (!hasStream && !hasHooks) {
      throw new Error(
        'Config validation error: Custom target requires "stream", "createStream", "write", or "writeBatch"'
      );
    }
    return {
      ...raw,
      type: 'custom',
      name: raw.name || 'custom',
    };
  }

  /**
   * Instantiates CustomTargetStream with context injected for lifecycle hooks.
   * @param {{ targetConfig: Object, context: Object }} params
   */
  static createStream({ targetConfig, context }) {
    return new CustomTargetStream({
      ...targetConfig,
      context: {
        ...context,
        targetConfig,
      },
    });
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

  get writtenCount() {
    return this._transferredCount;
  }

  get failedCount() {
    return this._failedCount;
  }

  /**
   * Runs user `init` hook and initializes delegated inner stream if configured.
   * @param {Function} callback
   */
  async _construct(callback) {
    try {
      if (this.initHook) {
        await this.initHook(this.context);
      }

      if (!this.innerStream && this.createStreamHook) {
        this.innerStream = await this.createStreamHook(this.context);
      }

      if (this.innerStream) {
        this.innerStream.on('error', err => this.destroy(err));
      }

      callback();
    } catch (err) {
      callback(err);
    }
  }

  /**
   * Invokes `close` hook at most once.
   */
  async _runClose() {
    if (this._closed) return;
    this._closed = true;

    if (this.closeHook) {
      await this.closeHook(this.context);
    }
  }

  /**
   * Flushes accumulated batch through `writeBatch` hook.
   */
  async _flushBatch() {
    if (this._batch.length === 0) return;

    const batch = this._batch;
    this._batch = [];

    const result = await this.writeBatchHook(batch, this.context);
    const batchTransferred =
      result && typeof result.transferred === 'number' ? result.transferred : batch.length;
    const batchFailed =
      result && typeof result.failed === 'number' ? result.failed : 0;

    this._transferredCount += batchTransferred;
    this._failedCount += batchFailed;

    this.emit('progress', {
      transferred: this._transferredCount,
      failed: this._failedCount,
    });
  }

  /**
   * Writes a document to the delegated stream, `write` hook, or `writeBatch` buffer.
   * @param {Object} doc
   * @param {BufferEncoding} encoding
   * @param {Function} callback
   */
  async _write(doc, encoding, callback) {
    try {
      if (this.innerStream) {
        await new Promise((resolve, reject) => {
          this.innerStream.write(doc, encoding, err => (err ? reject(err) : resolve()));
        });
        this._transferredCount++;
        this.emit('progress', {
          transferred: this._transferredCount,
          failed: this._failedCount,
        });
      } else if (this.writeBatchHook) {
        this._batch.push(doc);
        if (this._batch.length >= this.batchSize) {
          await this._flushBatch();
        }
      } else if (this.writeHook) {
        const result = await this.writeHook(doc, this.context);
        if (result === false) {
          this._failedCount++;
        } else {
          this._transferredCount++;
        }
        this.emit('progress', {
          transferred: this._transferredCount,
          failed: this._failedCount,
        });
      }

      callback();
    } catch (err) {
      callback(err);
    }
  }

  /**
   * Flushes any buffered batch, finalizes inner stream, and calls `close` hook.
   * @param {Function} callback
   */
  async _final(callback) {
    try {
      if (this.writeBatchHook && this._batch.length > 0) {
        await this._flushBatch();
      }

      if (this.innerStream) {
        await new Promise((resolve, reject) => {
          const onError = err => reject(err);
          this.innerStream.once('error', onError);
          this.innerStream.end(() => {
            this.innerStream.off('error', onError);
            resolve();
          });
        });
      }

      await this._runClose();
      callback();
    } catch (err) {
      callback(err);
    }
  }

  /**
   * Destroys inner stream and executes cleanup hook on errors/abort.
   * @param {Error|null} err
   * @param {Function} callback
   */
  async _destroy(err, callback) {
    try {
      if (this.innerStream && !this.innerStream.destroyed) {
        this.innerStream.destroy(err || undefined);
      }
      await this._runClose();
      callback(err);
    } catch (closeErr) {
      callback(err || closeErr);
    }
  }
}

module.exports = { CustomTargetStream };
