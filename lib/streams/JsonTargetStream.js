const { FileTargetStream } = require('./FileTargetStream');

/**
 * Writable stream that streams documents to disk as a single valid JSON array
 * (`[...]`) with constant memory, backpressure, and optional gzip compression.
 */
class JsonTargetStream extends FileTargetStream {
  /**
   * @param {import('../types').JsonTargetStreamOptions} [options]
   */
  constructor(options = {}) {
    super({
      filePath: options.filePath,
      dirPath: options.dirPath,
      gzip: options.gzip,
      highWaterMark: options.highWaterMark,
      format: options.format || 'source',
    });

    this.pretty = options.pretty === true ? 2 : (typeof options.pretty === 'number' ? options.pretty : 0);
    this._firstWritten = false;
  }

  /**
   * Normalizes a `json` target configuration entry.
   * @param {Object} raw
   * @returns {Object}
   */
  static normalize(raw) {
    const filePath = raw.filePath || 'output/data.json';
    return {
      type: 'json',
      name: raw.name || `json:${filePath}`,
      filePath,
      dirPath: raw.dirPath,
      format: raw.format || 'source',
      pretty: raw.pretty || false,
      gzip: raw.gzip,
    };
  }

  /**
   * Serializes a document into JSON string according to format and indentation settings.
   * @param {Object} doc - Document object
   * @returns {string}
   */
  _serializeDoc(doc) {
    const payload =
      this.format === 'document'
        ? { _index: doc.index, _id: doc.id, _source: doc.source || {} }
        : doc.source || {};

    return this.pretty > 0 ? JSON.stringify(payload, null, this.pretty) : JSON.stringify(payload);
  }

  /**
   * Writes document as an element of the JSON array.
   * @param {Object} doc - Document object
   * @param {BufferEncoding} encoding - Stream encoding
   * @param {Function} callback - Stream callback
   */
  async _write(doc, encoding, callback) {
    try {
      const serialized = this._serializeDoc(doc);
      const prefix = this._firstWritten ? ',\n' : '[\n';
      this._firstWritten = true;

      await this._writeChunk(`${prefix}${serialized}`, true);
      callback();
    } catch (err) {
      callback(err);
    }
  }

  /**
   * Writes the closing bracket (or `[]` if zero docs were written) and closes streams.
   * @param {Function} callback - Stream callback
   */
  async _final(callback) {
    try {
      const closing = this._firstWritten ? '\n]\n' : '[]\n';
      await this._writeChunk(closing, false);
      super._final(callback);
    } catch (err) {
      callback(err);
    }
  }
}

module.exports = { JsonTargetStream };
