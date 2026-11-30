#!/usr/bin/env node

const { Command } = require('commander');
const { cliOptions } = require('./cliOptions');
const { transfer } = require('../lib/transfer');
const { loadConfigFile } = require('../lib/config');
const pkg = require('../package.json');

/**
 * Infers target type (`csv`, `json`, or `ndjson`) from a file path and optional format flag.
 * @param {string} filePath
 * @param {string} [format]
 * @returns {'csv'|'json'|'ndjson'}
 */
function inferFileTargetType(filePath, format) {
  if (format === 'csv') return 'csv';
  if (format === 'json') return 'json';
  const lower = String(filePath || '').toLowerCase();
  if (lower.endsWith('.csv') || lower.endsWith('.csv.gz')) return 'csv';
  if (lower.endsWith('.json') || lower.endsWith('.json.gz')) return 'json';
  return 'ndjson';
}

/**
 * Builds a file target configuration object from CLI flags for a single output path.
 * @param {string} filePath
 * @param {import('./cliOptions').ParsedCliFlags} cliFlags
 * @returns {Object}
 */
function buildFileTargetFromCli(filePath, cliFlags) {
  const type = inferFileTargetType(filePath, cliFlags.format);
  const target = { type, filePath };

  if (type === 'ndjson' && cliFlags.format && ['bulk', 'source', 'document'].includes(cliFlags.format)) {
    target.format = cliFlags.format;
  } else if (type === 'json' && cliFlags.format && ['source', 'document'].includes(cliFlags.format)) {
    target.format = cliFlags.format;
  } else if (type === 'csv') {
    if (cliFlags.csvFields) {
      target.fields = cliFlags.csvFields.split(',').map(s => s.trim());
    }
    if (cliFlags.csvArraySeparator !== undefined) {
      target.arraySeparator = cliFlags.csvArraySeparator;
    }
    if (cliFlags.csvDelimiter !== undefined) {
      target.delimiter = cliFlags.csvDelimiter;
    }
  }

  return target;
}

/**
 * Merges CLI flags over file-based configuration.
 * @param {import('../lib/types').TransferConfig} baseConfig - Loaded configuration object
 * @param {import('./cliOptions').ParsedCliFlags} cliFlags - Parsed CLI options from Commander
 * @returns {import('../lib/types').TransferConfig} Combined configuration
 */
function mergeCliOverrides(baseConfig = {}, cliFlags = {}) {
  const merged = { ...baseConfig };

  if (cliFlags.sourceNode || cliFlags.sourceIndex || cliFlags.cursorMode || cliFlags.batchSize) {
    merged.source = { ...(merged.source || {}) };
    if (cliFlags.sourceNode) merged.source.node = cliFlags.sourceNode;
    if (cliFlags.sourceIndex) merged.source.index = cliFlags.sourceIndex;
    if (cliFlags.cursorMode) merged.source.cursorMode = cliFlags.cursorMode;
    if (cliFlags.batchSize) merged.source.batchSize = cliFlags.batchSize;
  }

  const targets = Array.isArray(merged.targets) ? merged.targets.map(t => ({ ...t })) : [];

  // 1. Cluster target overrides (--target-node / --target-index / --target-type)
  if (cliFlags.targetNode || cliFlags.targetIndex || cliFlags.targetType) {
    const existingCluster = targets.find(t => t.type === 'elasticsearch' || t.type === 'opensearch');
    if (existingCluster) {
      if (cliFlags.targetType) existingCluster.type = cliFlags.targetType;
      if (cliFlags.targetNode) existingCluster.node = cliFlags.targetNode;
      if (cliFlags.targetIndex) existingCluster.index = cliFlags.targetIndex;
      existingCluster.enabled = true;
    } else {
      targets.push({
        type: cliFlags.targetType || 'elasticsearch',
        node: cliFlags.targetNode,
        index: cliFlags.targetIndex,
      });
    }
  }

  // 2. File target flags (--target-file repeatable)
  const targetFiles = cliFlags.targetFile
    ? (Array.isArray(cliFlags.targetFile) ? cliFlags.targetFile : [cliFlags.targetFile])
    : [];

  for (const filePath of targetFiles) {
    targets.push(buildFileTargetFromCli(filePath, cliFlags));
  }

  // 3. Apply CSV/format overrides onto matching existing file targets when used with --config
  const hasCsvOptionOverride =
    cliFlags.csvFields ||
    cliFlags.csvArraySeparator !== undefined ||
    cliFlags.csvDelimiter !== undefined ||
    cliFlags.format;

  if (targetFiles.length === 0 && hasCsvOptionOverride) {
    for (const target of targets) {
      if (cliFlags.format === 'csv' || (cliFlags.csvFields && (target.type === 'ndjson' || target.type === 'json'))) {
        target.type = 'csv';
      } else if (cliFlags.format === 'json' && target.type === 'ndjson') {
        target.type = 'json';
      } else if (cliFlags.format && (target.type === 'ndjson' || target.type === 'json')) {
        target.format = cliFlags.format;
      }

      if (target.type === 'csv') {
        if (cliFlags.csvFields) {
          target.fields = cliFlags.csvFields.split(',').map(s => s.trim());
        }
        if (cliFlags.csvArraySeparator !== undefined) {
          target.arraySeparator = cliFlags.csvArraySeparator;
        }
        if (cliFlags.csvDelimiter !== undefined) {
          target.delimiter = cliFlags.csvDelimiter;
        }
      }
    }
  }

  if (targets.length > 0) {
    merged.targets = targets;
  }

  if (cliFlags.silent) {
    merged.silent = true;
  }

  return merged;
}

const program = new Command();

program
  .name('elasticsearch-document-transfer')
  .description('Stream documents between Elasticsearch/OpenSearch clusters or export to CSV, NDJSON, JSON, and custom targets')
  .version(pkg.version, '-v, --version', 'Output the current version');

for (const opt of cliOptions) {
  if (opt.coerce) {
    program.option(opt.flags, opt.description, opt.coerce, opt.defaultValue);
  } else {
    program.option(opt.flags, opt.description, opt.defaultValue);
  }
}

program.action(async options => {
  let config = {};

  if (options.config) {
    try {
      config = await loadConfigFile(options.config);
    } catch (err) {
      console.error(`Error: ${err.message}`);
      process.exit(1);
    }
  } else if (!options.sourceIndex) {
    try {
      config = await loadConfigFile();
    } catch (err) {
      console.error(`Error: ${err.message}`);
      process.exit(1);
    }
  }

  const finalConfig = mergeCliOverrides(config, options);

  try {
    await transfer(finalConfig);
    process.exit(0);
  } catch (err) {
    console.error(`\n❌ Transfer failed: ${err.message}`);
    if (process.env.DEBUG) {
      console.error(err.stack);
    }
    process.exit(1);
  }
});

if (require.main === module) {
  program.parse(process.argv);
}

module.exports = {
  mergeCliOverrides,
  inferFileTargetType,
};
