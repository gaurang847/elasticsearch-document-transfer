const { FileTargetStream } = require('./FileTargetStream');
const { extractFieldPathsFromMapping } = require('../mapping/mappingManager');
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
   * Normalizes a `csv` target configuration entry.
   * @param {Object} raw
   * @returns {Object}
   */
  static normalize(raw) {
    const filePath = raw.filePath || 'output/data.csv';
    return {
      type: 'csv',
      name: raw.name || `csv:${filePath}`,
      filePath,
      dirPath: raw.dirPath,
      gzip: raw.gzip,
      fields: raw.fields || raw.columns || raw.fieldMapping,
      arraySeparator: raw.arraySeparator !== undefined ? raw.arraySeparator : ',',
      delimiter: raw.delimiter || ',',
      includeHeaders: raw.includeHeaders !== undefined ? Boolean(raw.includeHeaders) : true,
      quoteArrays: raw.quoteArrays !== undefined ? Boolean(raw.quoteArrays) : true,
      headerDiscoveryLimit: raw.headerDiscoveryLimit || 100,
    };
  }

  /**
   * Deduces CSV columns from source Elasticsearch mapping if not explicitly configured.
   * @param {{ targetConfig: Object, sourceConfig: Object, getSourceMapping: () => Promise<Object>, silent: boolean }} params
   */
  static async prepare({ targetConfig, sourceConfig, getSourceMapping, silent }) {
    if (targetConfig.fields) {
      return {};
    }

    try {
      const rawMapping = await getSourceMapping();
      const discoveredFields = extractFieldPathsFromMapping(rawMapping, sourceConfig.index);
      if (discoveredFields && discoveredFields.length > 0) {
        targetConfig.fields = discoveredFields;
        if (!silent) {
          console.log(
            `✓ Deduced ${discoveredFields.length} CSV columns for [${targetConfig.name}] from source index mapping`
          );
        }
      } else {
        console.warn(
          `⚠ Warning: No properties found in source index mapping for [${sourceConfig.index}]. Falling back to document-based column discovery.`
        );
      }
    } catch (err) {
      const isNotFound =
        err.statusCode === 404 ||
        err.meta?.statusCode === 404 ||
        (err.name === 'ResponseError' && err.message?.includes('index_not_found'));

      if (isNotFound) {
        throw new Error(`Source index "${sourceConfig.index}" not found on source cluster`);
      }

      console.error(`❌ Error fetching source index mapping: ${err.message}`);
      if (process.env.DEBUG) {
        console.error(err.stack || err);
      }
      console.warn(`⚠ Falling back to dynamic document inspection for CSV columns.`);
    }

    return {};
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

      await this._writeChunk(headerLine, false);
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

    await this._writeChunk(`${rowStr}\n`, true);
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
