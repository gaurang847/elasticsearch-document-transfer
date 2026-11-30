const { ElasticsearchSourceStream } = require('../streams/ElasticsearchSourceStream');
const { DocumentTransformStream } = require('../streams/DocumentTransformStream');
const { MultiWritableStream } = require('../streams/MultiWritableStream');
const { getTargetAdapter } = require('../targets/targetRegistry');

/**
 * Creates and connects stream pipeline components according to configuration.
 * @param {Object} options
 * @param {import('../types').TransferConfig} options.config - Normalized transfer configuration
 * @param {import('@elastic/elasticsearch').Client|import('@opensearch-project/opensearch').Client} options.sourceClient - Connected source client
 * @param {Array<Object>} [options.targetContexts] - Prepared target contexts indexed alongside config.targets
 * @returns {import('../types').PipelineComponents}
 */
function createPipeline({ config, sourceClient, targetContexts = [] }) {
  const sourceStream = new ElasticsearchSourceStream({
    client: sourceClient,
    index: config.source.index,
    query: config.source.query,
    batchSize: config.source.batchSize,
    cursorMode: config.source.cursorMode,
    scrollTime: config.source.scrollTime,
    sort: config.source.sort,
    sourceFields: config.source.sourceFields,
  });

  const transformStream = new DocumentTransformStream({
    stripType: true,
    transform: config.transform?.fn,
    customId: config.transform?.customId,
  });

  const targetEntries = [];

  for (let i = 0; i < config.targets.length; i++) {
    const targetConfig = config.targets[i];
    const adapter = getTargetAdapter(targetConfig.type);
    const context = {
      sourceClient,
      sourceConfig: config.source,
      ...(targetContexts[i] || {}),
    };

    const stream = adapter.createStream({ targetConfig, context });
    const getStats = () =>
      typeof stream.getStats === 'function'
        ? stream.getStats()
        : {
            transferred: stream.transferredCount ?? stream.writtenCount ?? 0,
            failed: stream.failedCount ?? 0,
          };

    targetEntries.push({
      index: i,
      name: targetConfig.name || targetConfig.type,
      type: targetConfig.type,
      config: targetConfig,
      stream,
      getStats,
    });
  }

  if (targetEntries.length === 0) {
    throw new Error('Pipeline error: No valid target stream configured');
  }

  const compositeTarget =
    targetEntries.length === 1
      ? targetEntries[0].stream
      : new MultiWritableStream(targetEntries.map(entry => entry.stream));

  return {
    sourceStream,
    transformStream,
    compositeTarget,
    targets: targetEntries,
  };
}

module.exports = {
  createPipeline,
};
