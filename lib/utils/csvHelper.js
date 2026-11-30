/**
 * CSV serialization and document flattening utilities.
 */

/**
 * Recursively flattens a nested object into dot-notation key-value pairs.
 * Arrays, Dates, RegExps, and Buffers are preserved as leaf values.
 *
 * @param {Object} obj - The object to flatten
 * @param {string} [prefix=''] - Current key prefix for recursion
 * @param {Record<string, any>} [result={}] - Accumulator object
 * @returns {Record<string, any>} Flattened key-value map
 */
function flattenObject(obj, prefix = '', result = {}) {
  if (obj === null || obj === undefined) {
    return result;
  }

  for (const [key, value] of Object.entries(obj)) {
    const fullPath = prefix ? `${prefix}.${key}` : key;

    if (
      value !== null &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      !(value instanceof Date) &&
      !(value instanceof RegExp) &&
      !(value instanceof Buffer) &&
      Object.keys(value).length > 0
    ) {
      flattenObject(value, fullPath, result);
    } else {
      result[fullPath] = value;
    }
  }

  return result;
}

/**
 * Retrieves a value from a document given a dot-notation path.
 * Supports:
 * - Special root metadata: `_id`, `id`, `_index`, `index`, `_type`, `type`
 * - Nested source fields: `user.address.city`
 * - Explicit source prefix: `_source.user.address.city`
 * - Literal key containing dots
 *
 * @param {Object} doc - Document object ({ id, index, source, ... })
 * @param {string} pathStr - Dot-notation field path
 * @returns {any} Value at path, or undefined if not found
 */
function getByPath(doc, pathStr) {
  if (!doc || !pathStr) {
    return undefined;
  }

  // 1. Direct metadata lookup
  if (pathStr === '_id' || pathStr === 'id') {
    return doc.id !== undefined ? doc.id : (doc.source && doc.source._id);
  }
  if (pathStr === '_index' || pathStr === 'index') {
    return doc.index !== undefined ? doc.index : (doc.source && doc.source._index);
  }
  if (pathStr === '_type' || pathStr === 'type') {
    return doc.type !== undefined ? doc.type : (doc.source && doc.source._type);
  }

  // 2. Strip leading '_source.' if explicitly passed
  let cleanPath = pathStr;
  if (cleanPath.startsWith('_source.')) {
    cleanPath = cleanPath.slice(8);
  }

  // 3. Resolve from source or doc root
  const source = doc.source !== undefined ? doc.source : doc;
  if (source === null || source === undefined) {
    return undefined;
  }

  // Fast path for exact literal match (e.g. key has dot in name)
  if (Object.prototype.hasOwnProperty.call(source, cleanPath)) {
    return source[cleanPath];
  }

  // Dot-notation traversal
  const segments = cleanPath.split('.');
  let current = source;
  for (const seg of segments) {
    if (current === null || current === undefined || typeof current !== 'object') {
      return undefined;
    }
    current = current[seg];
  }

  return current;
}

/**
 * Escapes a cell according to RFC 4180 CSV specifications.
 * Encloses the cell in double quotes if it contains delimiters, quotes, newlines,
 * or if forceQuote is true. Inner quotes are escaped as `""`.
 *
 * @param {any} value - Cell value to escape
 * @param {boolean} [forceQuote=false] - Always enclose value in quotes
 * @param {string} [delimiter=','] - Column delimiter
 * @returns {string} Escaped CSV cell string
 */
function escapeCsvCell(value, forceQuote = false, delimiter = ',') {
  if (value === null || value === undefined) {
    return forceQuote ? '""' : '';
  }

  const str = String(value);
  const needsQuotes =
    forceQuote ||
    str.includes(delimiter) ||
    str.includes('"') ||
    str.includes('\n') ||
    str.includes('\r');

  if (needsQuotes) {
    return `"${str.replace(/"/g, '""')}"`;
  }

  return str;
}

/**
 * Formats an arbitrary field value for CSV output.
 * Handles arrays by joining items with arraySeparator and forcing double quotes.
 *
 * @param {any} value - Raw field value
 * @param {Object} [options]
 * @param {string} [options.arraySeparator=','] - Separator for array elements
 * @param {string} [options.delimiter=','] - CSV column delimiter
 * @param {boolean} [options.quoteArrays=true] - Whether array fields should always be enclosed in quotes
 * @returns {string} Formatted and escaped CSV cell
 */
function formatCellValue(value, {
  arraySeparator = ',',
  delimiter = ',',
  quoteArrays = true,
} = {}) {
  if (value === null || value === undefined) {
    return '';
  }

  if (Array.isArray(value)) {
    const formattedItems = value.map(item => {
      if (item === null || item === undefined) return '';
      if (typeof item === 'object') return JSON.stringify(item);
      return String(item);
    });
    const joined = formattedItems.join(arraySeparator);
    return escapeCsvCell(joined, quoteArrays, delimiter);
  }

  if (value instanceof Date) {
    return escapeCsvCell(value.toISOString(), false, delimiter);
  }

  if (typeof value === 'object') {
    return escapeCsvCell(JSON.stringify(value), false, delimiter);
  }

  return escapeCsvCell(value, false, delimiter);
}

/**
 * Normalizes user-specified columns/fields into a standardized array of column definitions.
 *
 * Supported inputs:
 * - Array of strings: `['id', 'title', 'user.name']`
 * - Object mapping: `{ 'User ID': '_id', 'Customer Name': 'user.name' }`
 * - Array of objects: `[{ header: 'ID', path: '_id' }]`
 *
 * @param {Array<string>|Record<string, string>|Array<{ header: string, path: string }>} input
 * @returns {Array<{ header: string, path: string }>}
 */
function normalizeColumns(input) {
  if (!input) {
    return [];
  }

  if (Array.isArray(input)) {
    return input.map(item => {
      if (typeof item === 'string') {
        return { header: item, path: item };
      }
      if (item && typeof item === 'object') {
        const header = item.header || item.title || item.name || item.path;
        const path = item.path || item.field || item.header;
        return { header: String(header), path: String(path) };
      }
      return { header: String(item), path: String(item) };
    });
  }

  if (typeof input === 'object') {
    return Object.entries(input).map(([header, path]) => ({
      header: String(header),
      path: String(path),
    }));
  }

  return [];
}

/**
 * Discovers and builds a list of column definitions from an array of sample documents.
 * Flattens each document's source and aggregates unique property paths.
 * Prepends `_id` if present in any document.
 *
 * @param {Array<Object>} docs - Array of document objects
 * @returns {Array<{ header: string, path: string }>}
 */
function discoverColumnsFromDocs(docs = []) {
  const discoveredPaths = new Set();
  let hasId = false;

  for (const doc of docs) {
    if (doc.id !== undefined || (doc.source && doc.source._id !== undefined)) {
      hasId = true;
    }

    const source = doc.source || doc;
    if (source && typeof source === 'object') {
      const flattened = flattenObject(source);
      for (const key of Object.keys(flattened)) {
        if (key !== '_id') {
          discoveredPaths.add(key);
        }
      }
    }
  }

  const columns = [];
  if (hasId) {
    columns.push({ header: '_id', path: '_id' });
  }

  for (const path of discoveredPaths) {
    columns.push({ header: path, path });
  }

  return columns;
}

/**
 * Builds a single CSV row string from a document and column definitions.
 *
 * @param {Object} doc - Document object
 * @param {Array<{ header: string, path: string }>} columns - Column definitions
 * @param {Object} [options]
 * @param {string} [options.delimiter=','] - CSV column delimiter
 * @param {string} [options.arraySeparator=','] - Separator for array elements
 * @param {boolean} [options.quoteArrays=true] - Always quote array cells
 * @returns {string} Formatted CSV row (without trailing newline)
 */
function buildCsvRow(doc, columns, options = {}) {
  const cells = columns.map(col => {
    const rawVal = getByPath(doc, col.path);
    return formatCellValue(rawVal, options);
  });

  const delimiter = options.delimiter || ',';
  return cells.join(delimiter);
}

module.exports = {
  flattenObject,
  getByPath,
  escapeCsvCell,
  formatCellValue,
  normalizeColumns,
  discoverColumnsFromDocs,
  buildCsvRow,
};
