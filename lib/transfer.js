const { pipeline } = require('node:stream/promises');

const { createClient, pingClient } = require('./client/clientFactory');
const { createPipeline } = require('./pipeline/pipelineFactory');
const { getTargetAdapter } = require('./targets/targetRegistry');
const { ProgressTracker } = require('./progress/progressTracker');
const { resolveConfig } = require('./config');

/**
 * Coordinates and executes the document transfer pipeline from source cluster
 * to one or more configured targets (Elasticsearch, OpenSearch, CSV, NDJSON, JSON, or custom).
 *
 * @param {import('./types').TransferConfig|string} [configOrPath] - Configuration object or file path
 * @returns {Promise<import('./types').TransferSummary>} Transfer execution summary
 */
async function transfer(configOrPath = {}) {
  const config = await resolveConfig(configOrPath);
  const startTime = Date.now();

  const tracker = new ProgressTracker({
    label: `Transferring [${config.source.index}]`,
    silent: config.silent,
  });

  if (!config.silent) {
    console.log(`\n🚀 Starting Elasticsearch Document Transfer`);
    console.log(`Source Index: ${config.source.index}`);
    for (const targetCfg of config.targets) {
      console.log(`Target [${targetCfg.type}]: ${targetCfg.name}`);
    }
    console.log('');
  }

  // 1. Initialize and verify source client
  const sourceClient = await createClient(config.source);
  const sourcePing = await pingClient(sourceClient, 'Source');

  if (!config.silent) {
    console.log(`✓ Connected to Source: ${sourcePing.distribution} v${sourcePing.version} (${sourcePing.clusterName})`);
  }

  // Lazy-cached source mapping fetch shared across all target adapters that request it
  let cachedMappingPromise = null;
  const getSourceMapping = () => {
    if (!cachedMappingPromise) {
      cachedMappingPromise = sourceClient.indices
        .getMapping({ index: config.source.index })
        .then(res => res.body || res);
    }
    return cachedMappingPromise;
  };

  // 2. Prepare each target adapter (connect clients, sync mappings, deduce CSV schemas, etc.)
  const targetContexts = [];
  for (const targetConfig of config.targets) {
    const adapter = getTargetAdapter(targetConfig.type);
    const context = adapter.prepare
      ? await adapter.prepare({
          targetConfig,
          sourceClient,
          sourceConfig: config.source,
          getSourceMapping,
          silent: config.silent,
        })
      : {};
    targetContexts.push(context || {});
  }

  // 3. Construct stream pipeline components
  const {
    sourceStream,
    transformStream,
    compositeTarget,
    targets,
  } = createPipeline({
    config,
    sourceClient,
    targetContexts,
  });

  // 4. Register each target on progress tracker and wire live events uniformly
  sourceStream.on('totalHits', total => {
    tracker.setTotal(total);
  });

  for (const targetEntry of targets) {
    tracker.registerTarget(targetEntry.index, {
      name: targetEntry.name,
      type: targetEntry.type,
    });

    targetEntry.stream.on('progress', stats => {
      tracker.updateTarget(targetEntry.index, {
        transferred: stats.transferred,
        failed: stats.failed,
      });
    });
  }

  tracker.start();

  // 5. Execute pipeline with native stream backpressure
  try {
    await pipeline(sourceStream, transformStream, compositeTarget);
  } finally {
    // Sync final per-target counters (covers buffered streams such as CSV header discovery or batching)
    for (const targetEntry of targets) {
      tracker.updateTarget(targetEntry.index, targetEntry.getStats());
    }
    tracker.finish();
  }

  return {
    success: tracker.failedCount === 0,
    transferred: tracker.transferredCount,
    failed: tracker.failedCount,
    durationMs: Date.now() - startTime,
    targets: tracker.getTargetSummaries(),
  };
}

module.exports = {
  transfer,
};
