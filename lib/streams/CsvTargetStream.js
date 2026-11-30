const { once } = require('node:events');
const { FileTargetStream } = require('./FileTargetStream');
const {
  escapeCsvCell,
  normalizeColumns,
  discoverColumnsFromDocs,
  buildCsvRow,
} = require('../utils/csvHelper');

/**
 * Writable stream that formats incoming Elasticsearch documents into RFC 4180 CSV rows
 * with automatic or explicit field mapping, dot-notation flattening, array formatting,
 * and stream backpressure with optional gzip compression.
 */
class CsvTargetStream extends FileTargetStream {
  /**
   * @param {import('../types').CsvTargetStreamOptions} [options]
   */
  constructor(options = {}) {
    super({
      filePath: options.filePath,
      dirPath: options.dirPath,
      gzip: options.gzip,
      highWaterMark: options.highWaterMark,
      format: 'csv',
    });

    this.delimiter = options.delimiter || ',';
    this.arraySeparator = options.arraySeparator !== undefined ? options.arraySeparator : ',';
    this.includeHeaders = options.includeHeaders !== false;
    this.quoteArrays = options.quoteArrays !== false;
    this.headerDiscoveryLimit = options.headerDiscoveryLimit || 100;

    const rawColumns = options.columns || options.fields || options.fieldMapping;
    this.normalizedColumns = rawColumns ? normalizeColumns(rawColumns) : null;

    this._headersWritten = false;
    this._buffer = [];
  }

  /**
   * Returns current column definitions.
   * @returns {Array<{ header: string, path: string }>|null}
   */
  get columns() {
    return this.normalizedColumns;
  }

  /**
   * Explicitly sets or overrides column definitions before or during streaming.
   * @param {Array<string>|Record<string, string>|Array<{ header: string, path: string }>} cols
   */
  setColumns(cols) {
    this.normalizedColumns = normalizeColumns(cols);
  }

  /**
   * Writes the CSV header row to the sink if headers are enabled and columns are defined.
   */
  async _writeHeader() {
    if (this._headersWritten) {
      return;
    }
    this._headersWritten = true;

    if (this.includeHeaders && this.normalizedColumns && this.normalizedColumns.length > 0) {
      const headerLine =
        this.normalizedColumns
          .map(col => escapeCsvCell(col.header, false, this.delimiter))
          .join(this.delimiter) + '\n';

      this._bytesWritten += Buffer.byteLength(headerLine);
      const canContinue = this._sink.write(headerLine, 'utf8');
      if (!canContinue) {
        await once(this._sink, 'drain');
      }
    }
  }

  /**
   * Writes a single document as a CSV row to the sink with backpressure.
   * @param {Object} doc - Document object
   */
  async _writeDocRow(doc) {
    const rowStr = buildCsvRow(doc, this.normalizedColumns || [], {
      delimiter: this.delimiter,
      arraySeparator: this.arraySeparator,
      quoteArrays: this.quoteArrays,
    });

    const chunk = `${rowStr}\n`;
    this._writtenCount++;
    this._bytesWritten += Buffer.byteLength(chunk);

    const canContinue = this._sink.write(chunk, 'utf8');
    if (!canContinue) {
      await once(this._sink, 'drain');
    }
    this.emit('doc', { writtenCount: this._writtenCount, bytesWritten: this._bytesWritten });
  }

  /**
   * Processes an incoming document. If column schema is unknown, buffers up to
   * headerDiscoveryLimit to deduce columns before writing headers and flushed rows.
   *
   * @param {Object} doc - Document object
   * @param {BufferEncoding} encoding - Stream encoding
   * @param {Function} callback - Stream callback
   */
  async _write(doc, encoding, callback) {
    try {
      if (this.normalizedColumns) {
        if (!this._headersWritten) {
          await this._writeHeader();
        }
        await this._writeDocRow(doc);
      } else {
        this._buffer.push(doc);

        if (this._buffer.length >= this.headerDiscoveryLimit) {
          this.normalizedColumns = discoverColumnsFromDocs(this._buffer);
          await this._writeHeader();
          for (const bufferedDoc of this._buffer) {
            await this._writeDocRow(bufferedDoc);
          }
          this._buffer = [];
        }
      }

      callback();
    } catch (err) {
      callback(err);
    }
  }

  /**
   * Flushes any remaining buffered documents, writes headers if not yet written,
   * and finalizes underlying file/gzip streams.
   *
   * @param {Function} callback - Stream callback
   */
  async _final(callback) {
    try {
      if (!this._headersWritten) {
        if (!this.normalizedColumns && this._buffer.length > 0) {
          this.normalizedColumns = discoverColumnsFromDocs(this._buffer);
        }
        await this._writeHeader();

        for (const bufferedDoc of this._buffer) {
          await this._writeDocRow(bufferedDoc);
        }
        this._buffer = [];
      }

      super._final(callback);
    } catch (err) {
      callback(err);
    }
  }
}

module.exports = { CsvTargetStream };
