const { ElasticsearchTargetStream } = require('../streams/ElasticsearchTargetStream');
const { FileTargetStream } = require('../streams/FileTargetStream');
const { CsvTargetStream } = require('../streams/CsvTargetStream');
const { JsonTargetStream } = require('../streams/JsonTargetStream');
const { CustomTargetStream } = require('../streams/CustomTargetStream');

/**
 * Checks whether an object looks like a Node.js Writable stream.
 * @param {any} value
 * @returns {boolean}
 */
function isWritableStream(value) {
  return Boolean(value && typeof value.write === 'function' && typeof value.end === 'function');
}

/**
 * Built-in target implementations mapped by target `type`.
 * Each entry exposes `normalize()`, optional `prepare()`, and `createStream()`.
 *
 * @type {Record<string, import('../types').TargetAdapter>}
 */
const TARGET_TYPES = {
  elasticsearch: ElasticsearchTargetStream.forEngine('elasticsearch'),
  opensearch: ElasticsearchTargetStream.forEngine('opensearch'),
  csv: CsvTargetStream,
  ndjson: FileTargetStream,
  json: JsonTargetStream,
  custom: CustomTargetStream,
};

/**
 * Lists all supported built-in target type identifiers.
 * @returns {string[]}
 */
function listTargetTypes() {
  return Object.keys(TARGET_TYPES);
}

/**
 * Retrieves a target handler by type name.
 * @param {string} type
 * @returns {import('../types').TargetAdapter}
 */
function getTargetAdapter(type) {
  const key = String(type || '').toLowerCase();
  const adapter = Object.prototype.hasOwnProperty.call(TARGET_TYPES, key)
    ? TARGET_TYPES[key]
    : null;
  if (!adapter) {
    throw new Error(
      `Unsupported target type: "${type}". Supported types: ${listTargetTypes().join(', ')}`
    );
  }
  return adapter;
}

/**
 * Normalizes a raw target entry (or raw Writable stream) using its target handler.
 * @param {Object} rawTarget - User-supplied target entry
 * @param {import('../types').SourceConfig} sourceConfig - Normalized source configuration
 * @returns {import('../types').NormalizedTargetConfig}
 */
function normalizeTarget(rawTarget, sourceConfig) {
  if (!rawTarget || typeof rawTarget !== 'object') {
    throw new Error('Config validation error: Each item in "targets" must be an object or Writable stream');
  }

  const coercedRaw = isWritableStream(rawTarget)
    ? { type: 'custom', name: rawTarget.name || 'custom', stream: rawTarget }
    : rawTarget;

  if (!coercedRaw.type) {
    throw new Error('Config validation error: Each target in "targets" must specify a "type"');
  }

  const type = String(coercedRaw.type).toLowerCase();
  const adapter = getTargetAdapter(type);
  const normalized = adapter.normalize ? adapter.normalize(coercedRaw, sourceConfig) : { ...coercedRaw, type };

  return {
    ...normalized,
    type,
    enabled: coercedRaw.enabled !== false,
    name: normalized.name || type,
  };
}

module.exports = {
  getTargetAdapter,
  listTargetTypes,
  normalizeTarget,
  isWritableStream,
};
