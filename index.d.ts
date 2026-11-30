import { Readable, Writable, Transform } from 'node:stream';
import type { Client as ElasticsearchClient } from '@elastic/elasticsearch';
import type { Client as OpenSearchClient } from '@opensearch-project/opensearch';

export interface ClientAuthConfig {
  username?: string;
  password?: string;
  apiKey?: string;
  bearer?: string;
}

export interface ClientTlsConfig {
  rejectUnauthorized?: boolean;
  ca?: string | Buffer;
  cert?: string | Buffer;
  key?: string | Buffer;
}

export interface EndpointConfig {
  node: string | string[];
  type?: 'elasticsearch' | 'opensearch';
  auth?: ClientAuthConfig;
  username?: string;
  password?: string;
  apiKey?: string;
  tls?: ClientTlsConfig;
  headers?: Record<string, string>;
  requestTimeout?: number;
  maxRetries?: number;
}

export interface ClusterPingResult {
  connected: boolean;
  label: string;
  version: string;
  clusterName: string;
  distribution: string;
  raw: any;
}

export interface SourceConfig {
  node: string | string[];
  type?: 'elasticsearch' | 'opensearch';
  index: string;
  query?: Record<string, any>;
  batchSize?: number;
  cursorMode?: 'scroll' | 'search_after';
  scrollTime?: string;
  sort?: any[];
  sourceFields?: string[];
  auth?: ClientAuthConfig;
  username?: string;
  password?: string;
  apiKey?: string;
  tls?: ClientTlsConfig;
  headers?: Record<string, string>;
}

export interface ClusterTargetConfig {
  type: 'elasticsearch' | 'opensearch';
  name?: string;
  enabled?: boolean;
  node?: string | string[];
  index?: string;
  batchSize?: number;
  importMapping?: boolean;
  action?: 'index' | 'create' | 'update';
  maxRetries?: number;
  retryDelayMs?: number;
  onDocumentError?: (actionResult: any, doc: any) => void;
  auth?: ClientAuthConfig;
  username?: string;
  password?: string;
  apiKey?: string;
  tls?: ClientTlsConfig;
  headers?: Record<string, string>;
  requestTimeout?: number;
}

export interface CsvTargetConfig {
  type: 'csv';
  name?: string;
  enabled?: boolean;
  filePath?: string;
  dirPath?: string;
  gzip?: boolean;
  fields?: string[] | Record<string, string> | Array<{ header: string; path: string }>;
  columns?: string[] | Record<string, string> | Array<{ header: string; path: string }>;
  fieldMapping?: string[] | Record<string, string> | Array<{ header: string; path: string }>;
  arraySeparator?: string;
  delimiter?: string;
  includeHeaders?: boolean;
  quoteArrays?: boolean;
  headerDiscoveryLimit?: number;
}

export interface NdjsonTargetConfig {
  type: 'ndjson';
  name?: string;
  enabled?: boolean;
  filePath?: string;
  dirPath?: string;
  format?: 'bulk' | 'source' | 'document';
  gzip?: boolean;
}

export interface JsonTargetConfig {
  type: 'json';
  name?: string;
  enabled?: boolean;
  filePath?: string;
  dirPath?: string;
  format?: 'source' | 'document';
  pretty?: boolean | number;
  gzip?: boolean;
}

export interface CustomTargetConfig {
  type: 'custom' | (string & {});
  name?: string;
  enabled?: boolean;
  stream?: Writable;
  createStream?: (context: any) => Writable | Promise<Writable>;
  init?: (context: any) => void | Promise<void>;
  write?: (doc: any, context: any) => any | Promise<any>;
  writeBatch?: (docs: any[], context: any) => { transferred?: number; failed?: number } | void | Promise<any>;
  close?: (context: any) => void | Promise<void>;
  batchSize?: number;
  [key: string]: any;
}

export type TargetEntryConfig =
  | ClusterTargetConfig
  | CsvTargetConfig
  | NdjsonTargetConfig
  | JsonTargetConfig
  | CustomTargetConfig
  | Writable;

export interface TargetAdapter<T = any> {
  normalize?: (raw: T, sourceConfig: SourceConfig) => T;
  prepare?: (params: {
    targetConfig: T;
    sourceClient: any;
    sourceConfig: SourceConfig;
    getSourceMapping: () => Promise<any>;
    silent: boolean;
  }) => Promise<Record<string, any>>;
  createStream: (params: { targetConfig: T; context: any }) => Writable;
  getStats?: (stream: Writable) => { transferred: number; failed: number };
}

export interface TransformedDocument {
  _id?: string;
  _index?: string;
  _source: Record<string, any>;
  _original?: any;
}

export interface TransformConfig {
  fn?: (doc: TransformedDocument, count: number) => TransformedDocument | null | Promise<TransformedDocument | null>;
  customId?: (hit: any, count: number) => string;
}

export interface TransferConfig {
  source: SourceConfig;
  targets: TargetEntryConfig[];
  transform?: TransformConfig;
  silent?: boolean;
}

export interface TargetSummary {
  index: number | string;
  name: string;
  type: string;
  transferred: number;
  failed: number;
}

export interface TransferSummary {
  success: boolean;
  transferred: number;
  failed: number;
  durationMs: number;
  targets: TargetSummary[];
}

export interface PipelineTargetEntry {
  index: number;
  name: string;
  type: string;
  config: any;
  stream: Writable;
  getStats: () => { transferred: number; failed: number };
}

export interface PipelineComponents {
  sourceStream: Readable;
  transformStream: Transform;
  compositeTarget: Writable;
  targets: PipelineTargetEntry[];
}

export function transfer(configOrPath?: TransferConfig | string): Promise<TransferSummary>;
export function resolveConfig(configOrPath?: TransferConfig | string): Promise<TransferConfig>;
export function loadConfigFile(customPath?: string): Promise<TransferConfig>;
export function normalizeConfig(rawConfig: any): TransferConfig;
export function createClient(config: EndpointConfig): Promise<ElasticsearchClient | OpenSearchClient>;
export function pingClient(client: any, label?: string): Promise<ClusterPingResult>;
export function createPipeline(options: {
  config: TransferConfig;
  sourceClient: any;
  targetContexts?: Array<Record<string, any>>;
}): PipelineComponents;
