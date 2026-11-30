/**
 * Sample configuration for elasticsearch-document-transfer
 */
module.exports = {
  // Source configuration
  source: {
    // Cluster URL or array of URLs
    node: 'http://localhost:9200',

    // Client type: 'elasticsearch' (default) or 'opensearch'
    type: 'elasticsearch',

    // Source index name (required)
    index: 'my_source_index',

    // Query DSL to filter documents (default: match_all)
    query: {
      match_all: {},
    },

    // Batch size per scroll/search request
    batchSize: 500,

    // Cursor pagination mode: 'scroll' (default) or 'search_after'
    cursorMode: 'scroll',
    scrollTime: '2m',

    // Optional authentication:
    // auth: { apiKey: '...' }
    // auth: { username: 'elastic', password: 'changeme' }

    // Optional TLS options (e.g. self-signed certificates):
    // tls: { rejectUnauthorized: false }
  },

  // Array of target destinations: every entry listed is enabled by default (add `enabled: false` to skip one).
  // You can combine Elasticsearch, OpenSearch, CSV, NDJSON, JSON, and custom targets simultaneously!
  targets: [
    // 1. Elasticsearch Target
    {
      type: 'elasticsearch',
      node: 'http://localhost:9200',
      index: 'my_target_index',
      batchSize: 500,
      importMapping: true,
      // Optional authentication:
      // auth: { apiKey: '...' }
      // auth: { username: 'elastic', password: 'changeme' }
    },

    // 2. Compressed Bulk NDJSON Backup
    {
      type: 'ndjson',
      filePath: 'output/backup.ndjson.gz',
      // Format: 'bulk' (Elasticsearch _bulk), 'source' (raw JSONL), or 'document' (with _id/_index)
      format: 'bulk',
    },

    // --- Additional Optional Target Examples (uncomment any to include) ---

    // 3. OpenSearch Target
    // {
    //   type: 'opensearch',
    //   node: 'https://opensearch.example.com:9200',
    //   index: 'my_opensearch_index',
    //   importMapping: true,
    // },

    // 4. CSV Export
    // {
    //   type: 'csv',
    //   filePath: 'output/backup.csv.gz',
    //   // Optional explicit field paths or header mapping (if omitted, auto-deduced from index mapping / docs):
    //   // fields: ['_id', 'title', 'user.name', 'tags'],
    //   // fields: { 'ID': '_id', 'Title': 'title', 'Author': 'user.name' },
    //   arraySeparator: ',',
    //   delimiter: ',',
    // },

    // 5. Standard JSON Array Export
    // {
    //   type: 'json',
    //   filePath: 'output/backup.json',
    //   pretty: true,
    // },

    // 6. Custom Target (e.g. Postgres, S3, Kafka, Webhook)
    // {
    //   type: 'custom',
    //   name: 'postgres-orders',
    //   batchSize: 500,
    //   init: async () => { /* connect db */ },
    //   writeBatch: async (docs) => { /* insert rows */ },
    //   close: async () => { /* close db */ },
    // },
  ],

  // Optional document transform / filter hook
  transform: {
    // Custom transform function: return modified doc, or null to filter out
    // fn: (doc, count) => {
    //   if (doc._source.isDeleted) return null; // skip deleted docs
    //   doc._source.migratedAt = new Date().toISOString();
    //   return doc;
    // }
  },
};
