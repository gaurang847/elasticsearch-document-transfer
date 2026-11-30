/**
 * Centralized Type Definitions for elasticsearch-document-transfer
 */

/**
 * @typedef {Object} ClientAuthConfig
 * @property {string} [username] - Basic auth username
 * @property {string} [password] - Basic auth password
 * @property {string} [apiKey] - API key string or encoded token
 * @property {string} [bearer] - Bearer token
 */

/**
 * @typedef {Object} ClientTlsConfig
 * @property {boolean} [rejectUnauthorized] - Whether to reject unauthorized SSL/TLS certificates
 * @property {string|Buffer} [ca] - Certificate Authority path or certificate content
 * @property {string|Buffer} [cert] - Client certificate path or content
 * @property {string|Buffer} [key] - Client private key path or content
 */

/**
 * @typedef {Object} EndpointConfig
 * @property {string|string[]} node - Elasticsearch or OpenSearch cluster URL(s)
 * @property {'elasticsearch'|'opensearch'} [type='elasticsearch'] - Target client engine
 * @property {ClientAuthConfig} [auth] - Authentication options
 * @property {string} [username] - Direct basic auth username
 * @property {string} [password] - Direct basic auth password
 * @property {string} [apiKey] - Direct API key
 * @property {ClientTlsConfig} [tls] - TLS/SSL options
 * @property {Record<string, string>} [headers] - Custom HTTP request headers
 * @property {number} [requestTimeout=60000] - Request timeout in milliseconds
 * @property {number} [maxRetries=3] - Maximum retry attempts
 */

/**
 * @typedef {Object} ClusterPingResult
 * @property {boolean} connected - Connection status
 * @property {string} label - Human-readable label (e.g. 'Source')
 * @property {string} version - Cluster version number (e.g. '8.13.4')
 * @property {string} clusterName - Name of the cluster
 * @property {string} distribution - Engine distribution ('elasticsearch' or 'opensearch')
 * @property {Object} raw - Raw info object returned from server
 */

/**
 * @typedef {Object} SourceConfig
 * @property {string|string[]} node - Elasticsearch or OpenSearch cluster URL(s)
 * @property {'elasticsearch'|'opensearch'} [type='elasticsearch'] - Engine type
 * @property {string} index - Source index name
 * @property {Object} [query={ match_all: {} }] - Elasticsearch Query DSL
 * @property {number} [batchSize=500] - Hits per page
 * @property {'scroll'|'search_after'} [cursorMode='scroll'] - Traversal cursor mode
 * @property {string} [scrollTime='2m'] - Scroll context timeout
 * @property {Array} [sort] - Custom sort criteria
 * @property {Array<string>} [sourceFields] - Specific fields to include from source
 * @property {ClientAuthConfig} [auth] - Authentication options
 * @property {string} [username] - Direct basic auth username
 * @property {string} [password] - Direct basic auth password
 * @property {string} [apiKey] - Direct API key
 * @property {ClientTlsConfig} [tls] - TLS/SSL options
 * @property {Record<string, string>} [headers] - Custom HTTP headers
 */

/**
 * @typedef {Object} ClusterTargetConfig
 * @property {'elasticsearch'|'opensearch'} type - Target cluster engine
 * @property {string} [name] - Display label for progress/summary reporting
 * @property {boolean} [enabled=true] - Whether target is active
 * @property {string|string[]} [node] - Target cluster URL(s) (defaults to source.node)
 * @property {string} [index] - Target index name (defaults to source.index)
 * @property {number} [batchSize=500] - Bulk batch size
 * @property {boolean} [importMapping=false] - Whether to replicate index mappings
 * @property {'index'|'create'|'update'} [action='index'] - Bulk action
 * @property {number} [maxRetries=3] - Maximum retry attempts
 * @property {number} [retryDelayMs=1000] - Base delay between retries
 * @property {Function} [onDocumentError] - Callback for document-level bulk errors
 * @property {ClientAuthConfig} [auth] - Authentication options
 * @property {string} [username] - Direct basic auth username
 * @property {string} [password] - Direct basic auth password
 * @property {string} [apiKey] - Direct API key
 * @property {ClientTlsConfig} [tls] - TLS/SSL options
 * @property {Record<string, string>} [headers] - Custom HTTP headers
 * @property {number} [requestTimeout] - Request timeout in milliseconds
 */

/**
 * @typedef {Object} CsvTargetConfig
 * @property {'csv'} type
 * @property {string} [name] - Display label
 * @property {boolean} [enabled=true]
 * @property {string} [filePath='output/data.csv'] - Output CSV path (.gz enables gzip)
 * @property {string} [dirPath] - Optional directory prefix
 * @property {boolean} [gzip] - Force gzip compression
 * @property {Array<string>|Record<string, string>|Array<{ header: string, path: string }>} [fields] - Field paths or header mapping
 * @property {string} [arraySeparator=','] - Separator for array elements
 * @property {string} [delimiter=','] - Column delimiter
 * @property {boolean} [includeHeaders=true] - Write CSV header row
 * @property {boolean} [quoteArrays=true] - Enclose array cells in quotes
 * @property {number} [headerDiscoveryLimit=100] - Max docs buffered during dynamic column discovery
 */

/**
 * @typedef {Object} NdjsonTargetConfig
 * @property {'ndjson'} type
 * @property {string} [name] - Display label
 * @property {boolean} [enabled=true]
 * @property {string} [filePath='output/data.ndjson'] - Output NDJSON path (.gz enables gzip)
 * @property {string} [dirPath] - Optional directory prefix
 * @property {'bulk'|'source'|'document'} [format='bulk'] - NDJSON line format
 * @property {boolean} [gzip] - Force gzip compression
 */

/**
 * @typedef {Object} JsonTargetConfig
 * @property {'json'} type
 * @property {string} [name] - Display label
 * @property {boolean} [enabled=true]
 * @property {string} [filePath='output/data.json'] - Output JSON array path (.gz enables gzip)
 * @property {string} [dirPath] - Optional directory prefix
 * @property {'source'|'document'} [format='source'] - Document payload shape
 * @property {boolean|number} [pretty=false] - Pretty-print JSON elements
 * @property {boolean} [gzip] - Force gzip compression
 */

/**
 * @typedef {Object} CustomTargetConfig
 * @property {'custom'|string} type
 * @property {string} [name] - Display label
 * @property {boolean} [enabled=true]
 * @property {import('node:stream').Writable} [stream] - Custom Writable stream instance
 * @property {(context: Object) => import('node:stream').Writable|Promise<import('node:stream').Writable>} [createStream] - Factory returning a Writable stream
 * @property {(context: Object) => void|Promise<void>} [init] - Optional async setup hook
 * @property {(doc: Object, context: Object) => any|Promise<any>} [write] - Per-document write hook
 * @property {(docs: Array<Object>, context: Object) => ({ transferred?: number, failed?: number }|void)|Promise<any>} [writeBatch] - Batched write hook
 * @property {(context: Object) => void|Promise<void>} [close] - Optional async teardown hook
 * @property {number} [batchSize] - Batch size for writeBatch
 */

/**
 * @typedef {ClusterTargetConfig|CsvTargetConfig|NdjsonTargetConfig|JsonTargetConfig|CustomTargetConfig|import('node:stream').Writable} TargetEntryConfig
 */

/**
 * @typedef {Object} NormalizedTargetConfig
 * @property {string} type - Registered target type
 * @property {string} name - Display name
 * @property {boolean} enabled - Whether target is enabled
 */

/**
 * @typedef {Object} TargetAdapter
 * @property {(raw: Object, sourceConfig: SourceConfig) => Object} [normalize] - Normalizes raw target config
 * @property {(params: { targetConfig: Object, sourceClient: any, sourceConfig: SourceConfig, getSourceMapping: () => Promise<Object>, silent: boolean }) => Promise<Object>} [prepare] - Async pre-pipeline setup
 * @property {(params: { targetConfig: Object, context: Object }) => import('node:stream').Writable} createStream - Creates writable target stream
 * @property {(stream: import('node:stream').Writable) => { transferred: number, failed: number }} [getStats] - Reads final target statistics
 */

/**
 * @typedef {'bulk'|'source'|'document'|'csv'} FileOutputFormat
 */

/**
 * @typedef {Object} FileTargetStreamOptions
 * @property {string} filePath - Path to destination file
 * @property {string} [dirPath] - Optional directory prefix
 * @property {'bulk'|'source'|'document'|'csv'} [format='bulk'] - Output format
 * @property {boolean} [gzip] - Force gzip compression
 * @property {number} [highWaterMark=1000] - Stream high water mark
 */

/**
 * @typedef {Object} CsvTargetStreamOptions
 * @property {string} filePath - Path to destination CSV file
 * @property {string} [dirPath] - Optional directory path
 * @property {boolean} [gzip] - Enable gzip compression
 * @property {number} [highWaterMark=1000] - Stream high water mark
 * @property {Array<string>|Record<string, string>|Array<{ header: string, path: string }>} [columns] - Explicit column definitions
 * @property {Array<string>|Record<string, string>|Array<{ header: string, path: string }>} [fields] - Alias for columns
 * @property {Array<string>|Record<string, string>|Array<{ header: string, path: string }>} [fieldMapping] - Alias for columns
 * @property {string} [delimiter=','] - CSV column delimiter
 * @property {string} [arraySeparator=','] - Separator for array values
 * @property {boolean} [includeHeaders=true] - Write header row
 * @property {boolean} [quoteArrays=true] - Always enclose array fields in quotes
 * @property {number} [headerDiscoveryLimit=100] - Max docs to buffer when deducing columns dynamically
 */

/**
 * @typedef {Object} JsonTargetStreamOptions
 * @property {string} filePath - Path to destination JSON file
 * @property {string} [dirPath] - Optional directory path
 * @property {'source'|'document'} [format='source'] - Document payload shape
 * @property {boolean|number} [pretty=false] - Pretty-print indentation
 * @property {boolean} [gzip] - Enable gzip compression
 * @property {number} [highWaterMark=1000] - Stream high water mark
 */

/**
 * @typedef {Object} CustomTargetStreamOptions
 * @property {import('node:stream').Writable} [stream] - Delegated Writable stream
 * @property {(context: Object) => import('node:stream').Writable|Promise<import('node:stream').Writable>} [createStream] - Stream factory
 * @property {(context: Object) => void|Promise<void>} [init] - Init hook
 * @property {(doc: Object, context: Object) => any|Promise<any>} [write] - Single-doc write hook
 * @property {(docs: Array<Object>, context: Object) => any|Promise<any>} [writeBatch] - Batch write hook
 * @property {(context: Object) => void|Promise<void>} [close] - Cleanup hook
 * @property {number} [batchSize] - Batch size for writeBatch
 * @property {Object} [context] - Context object passed into hooks
 * @property {number} [highWaterMark=1000] - Stream high water mark
 */

/**
 * @typedef {Object} TransformedDocument
 * @property {string} [_id] - Document ID
 * @property {string} [_index] - Index name
 * @property {Object} _source - Document data
 * @property {Object} [_original] - Original hit object
 */

/**
 * @typedef {Object} TransformConfig
 * @property {(doc: TransformedDocument, count: number) => TransformedDocument|null|Promise<TransformedDocument|null>} [fn] - Custom transformer/filter
 * @property {(hit: Object, count: number) => string} [customId] - Custom ID generator
 */

/**
 * @typedef {Object} TransferConfig
 * @property {SourceConfig} source - Source configuration
 * @property {Array<TargetEntryConfig>} targets - Array of target destinations
 * @property {TransformConfig} [transform] - Optional document transformation
 * @property {boolean} [silent=false] - Suppress console output
 */

/**
 * @typedef {Object} TargetSummary
 * @property {number|string} index - Position in targets list
 * @property {string} name - Target display name
 * @property {string} type - Target type
 * @property {number} transferred - Documents written to this target
 * @property {number} failed - Documents failed for this target
 */

/**
 * @typedef {Object} TransferSummary
 * @property {boolean} success - Whether all targets completed with zero document failures
 * @property {number} transferred - Documents transferred across targets
 * @property {number} failed - Total failed documents across targets
 * @property {number} durationMs - Elapsed execution time in milliseconds
 * @property {Array<TargetSummary>} targets - Individual per-target transfer summaries
 */

/**
 * @typedef {Object} PipelineTargetEntry
 * @property {number} index - Target index
 * @property {string} name - Target display name
 * @property {string} type - Target type
 * @property {Object} config - Normalized target config
 * @property {import('node:stream').Writable} stream - Writable stream instance
 * @property {() => { transferred: number, failed: number }} getStats - Stats accessor
 */

/**
 * @typedef {Object} PipelineComponents
 * @property {import('./streams/ElasticsearchSourceStream').ElasticsearchSourceStream} sourceStream - Readable source stream
 * @property {import('./streams/DocumentTransformStream').DocumentTransformStream} transformStream - Transform stream
 * @property {import('node:stream').Writable} compositeTarget - Writable target or composite multi-writable
 * @property {Array<PipelineTargetEntry>} targets - Individual target stream entries
 */

module.exports = {};
