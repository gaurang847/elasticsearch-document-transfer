# Configuration Reference & Guide

This document provides a complete guide for all configuration options supported by `elasticsearch-document-transfer` in `config.json`, `config.js`, or the programmatic `transfer()` API.

---

## Table of Contents
* [Source Options (`source`)](#source-options)
* [Targets Array (`targets`)](#targets-array)
  * [1. Cluster Targets (`elasticsearch` / `opensearch`)](#1-cluster-targets-elasticsearch--opensearch)
  * [2. CSV Target (`csv`)](#2-csv-target-csv)
  * [3. NDJSON Target (`ndjson`)](#3-ndjson-target-ndjson)
  * [4. JSON Array Target (`json`)](#4-json-array-target-json)
  * [5. Custom Targets (`custom`)](#5-custom-targets-custom)
* [Transform Hooks (`transform`)](#transform-hooks)
* [Rules of Thumb: Performance Tuning](#rules-of-thumb-performance-tuning)

---

## Source Options

Configures the source Elasticsearch or OpenSearch cluster from which documents are fetched.

```json
{
  "source": {
    "node": "http://localhost:9200",
    "type": "elasticsearch",
    "index": "my_source_index",
    "query": { "match_all": {} },
    "batchSize": 500,
    "cursorMode": "scroll",
    "scrollTime": "2m"
  }
}
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `node` | `string \| string[]` | **(required)** | URL or array of URLs of the source cluster (e.g. `http://localhost:9200` or `https://es.example.com:9200`). |
| `type` | `'elasticsearch' \| 'opensearch'` | `'elasticsearch'` | Client engine. Set to `'opensearch'` when connecting to OpenSearch clusters. |
| `index` | `string` | **(required)** | Source index name to read from. |
| `query` | `object` | `{ match_all: {} }` | Elasticsearch Query DSL filter. |
| `batchSize` | `number` | `500` | Number of documents returned per scroll/search request. |
| `cursorMode` | `'scroll' \| 'search_after'` | `'scroll'` | Cursor pagination strategy. |
| `scrollTime` | `string` | `'2m'` | Keep-alive timeout for the scroll context on the cluster (`clearScroll` runs automatically). |
| `sort` | `array` | `['_doc']` | Custom sort order for document extraction. |
| `sourceFields` | `string[]` | `undefined` | Specific fields to include from `_source`. Omit to extract all fields. |
| `auth` | `object` | `undefined` | Authentication object: `{ apiKey: '...' }`, `{ username: '...', password: '...' }`, or `{ bearer: '...' }`. |
| `tls` | `object` | `undefined` | TLS/SSL options: `{ rejectUnauthorized: false, ca: '/path/to/ca.crt', cert: '...', key: '...' }`. |

---

## Targets Array

`targets` is a non-empty array of destinations. Every target receives documents concurrently from the stream pipeline with synchronized backpressure, and is tracked individually in live progress and the returned `summary.targets` array.

Every target entry supports:
* `type` *(required)*: `'elasticsearch'`, `'opensearch'`, `'csv'`, `'ndjson'`, `'json'`, or `'custom'`.
* `name` *(optional)*: Custom label shown in progress logs and `summary.targets`.
* `enabled` *(optional, default `true`)*: Set to `false` to temporarily skip an entry.

---

### 1. Cluster Targets (`elasticsearch` / `opensearch`)

```json
{
  "type": "elasticsearch",
  "name": "prod-replica",
  "node": "https://target-cluster.internal:9200",
  "index": "my_target_index",
  "batchSize": 500,
  "importMapping": true,
  "action": "index"
}
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `type` | `'elasticsearch' \| 'opensearch'` | **(required)** | Target cluster client engine. |
| `node` | `string \| string[]` | `source.node` | Target cluster URL(s). |
| `index` | `string` | `source.index` | Target index name. Each cluster target can point to its own index. |
| `batchSize` | `number` | `500` | Number of documents per `_bulk` API request. |
| `importMapping` | `boolean` | `false` | Fetches source index mappings and custom analyzers, unwraps legacy types, and creates/updates the target index. |
| `action` | `'index' \| 'create' \| 'update'` | `'index'` | Bulk action type. |
| `maxRetries` | `number` | `3` | Retry attempts on transient bulk network errors. |
| `retryDelayMs` | `number` | `1000` | Base delay for exponential backoff between retries. |
| `onDocumentError` | `function` | `undefined` | Callback `(actionResult, doc) => void` for per-document bulk errors. |
| `auth` / `tls` | `object` | `undefined` | Same authentication & TLS formats as `source`. |

---

### 2. CSV Target (`csv`)

Outputs RFC 4180 tabular CSV format with automatic or explicit header discovery, dot-notation nested object flattening, and array formatting.

```json
{
  "type": "csv",
  "filePath": "output/orders.csv.gz",
  "fields": {
    "Order ID": "_id",
    "Customer Name": "customer.name",
    "Tags": "tags"
  },
  "arraySeparator": " | ",
  "delimiter": ","
}
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `filePath` | `string` | `'output/data.csv'` | Output CSV path. Ending with `.gz` enables gzip compression. |
| `dirPath` | `string` | `undefined` | Optional directory prefix (created recursively if needed). |
| `gzip` | `boolean` | auto | Force gzip compression on/off (defaults to `true` when ending in `.gz`). |
| `fields` | `string[] \| Record<string, string>` | auto-deduced | Field paths (`['_id', 'title', 'user.name']`) or header rename map (`{ 'ID': '_id' }`). If omitted, deduced from the source index mapping or streamed documents. |
| `arraySeparator` | `string` | `','` | Separator used to join array elements inside a quoted CSV cell. |
| `delimiter` | `string` | `','` | CSV column delimiter. |
| `includeHeaders` | `boolean` | `true` | Write column header row at line 1. |
| `quoteArrays` | `boolean` | `true` | Enclose array fields in double quotes. |
| `headerDiscoveryLimit` | `number` | `100` | Max documents buffered for dynamic column discovery when mapping properties are unavailable. |

---

### 3. NDJSON Target (`ndjson`)

Streams newline-delimited JSON lines to disk with constant memory.

```json
{
  "type": "ndjson",
  "filePath": "output/backup.ndjson.gz",
  "format": "bulk"
}
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `filePath` | `string` | `'output/data.ndjson'` | Output file path. Ending with `.gz` enables gzip compression. |
| `dirPath` | `string` | `undefined` | Optional directory prefix. |
| `format` | `'bulk' \| 'source' \| 'document'` | `'bulk'` | `'bulk'` (alternating `_bulk` action + source lines), `'source'` (clean JSONL), or `'document'` (`{_index, _id, _source}`). |
| `gzip` | `boolean` | auto | Explicitly toggle gzip compression. |

---

### 4. JSON Array Target (`json`)

Streams a single valid JSON array (`[\n ... \n]`) in $O(1)$ memory (`[]` when 0 documents arrive).

```json
{
  "type": "json",
  "filePath": "output/data.json",
  "format": "source",
  "pretty": true
}
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `filePath` | `string` | `'output/data.json'` | Output JSON file path (supports `.json.gz` gzip compression). |
| `dirPath` | `string` | `undefined` | Optional directory prefix. |
| `format` | `'source' \| 'document'` | `'source'` | `'source'` emits raw `_source` payloads; `'document'` wraps `{ _index, _id, _source }`. |
| `pretty` | `boolean \| number` | `false` | `true` (2 spaces) or indent space count for formatted output. |
| `gzip` | `boolean` | auto | Explicitly toggle gzip compression. |

---

### 5. Custom Targets (`custom`)

For Postgres, S3, Kafka, webhooks, or custom sinks:

* **Async Lifecycle Hooks (no stream boilerplate):**
  * `init(context)`: Called before streaming begins.
  * `write(doc, context)` *or* `writeBatch(docs, context)` (with optional `batchSize`, default `500` for batches). Returning `{ transferred, failed }` from `writeBatch` reports partial batch failures accurately in `summary.targets`.
  * `close(context)`: Always invoked once on finish or error cleanup.
* **Delegated Writable Stream:**
  * Pass `{ type: 'custom', stream: myWritableStream }` or `createStream(context)`, or pass a `Writable` stream instance directly inside `targets: [myWritableStream]`.

---

## Transform Hooks

Available in `config.js` or via the programmatic API:

```javascript
module.exports = {
  source: { /* ... */ },
  targets: [ /* ... */ ],
  transform: {
    fn: (doc, count) => {
      if (doc._source.isDeleted) return null;
      doc._source.transferredAt = new Date().toISOString();
      return doc;
    },
    customId: (hit, count) => `custom-prefix-${hit._id}`
  }
};
```

---

## Rules of Thumb: Performance Tuning

### Setting `batchSize`
* **Default (500):** Suitable for standard JSON documents (1KB to 10KB in size).
* **Decrease to 100–250:** If your documents have very large text fields, embedded base64 data, or large arrays (>50KB per doc). Keeps HTTP request bodies under the recommended 10MB limit.
* **Increase to 1,000–2,000:** If documents are tiny (<1KB each) and your target cluster has high ingestion capacity.

### Choosing `cursorMode`
* **`scroll` (Recommended Default):** Works uniformly across ES 6.x–9.x and OpenSearch 1.x–2.x, sorts by `_doc`, and auto-cleans via `clearScroll`.
* **`search_after`:** Uses stateless pagination sorted by `_doc` by default (custom `sort` supported). Best used when cluster admins restrict long-running scroll contexts.
