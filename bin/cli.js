#!/usr/bin/env node

const { Command } = require('commander');
const { cliOptions } = require('./cliOptions');
const { transfer } = require('../lib/transfer');
const { loadConfigFile } = require('../lib/config');
const pkg = require('../package.json');

/**
 * Merges CLI flags over file-based configuration.
 * @param {import('../lib/types').TransferConfig} baseConfig - Loaded configuration object
 * @param {import('./cliOptions').ParsedCliFlags} cliFlags - Parsed CLI options from Commander
 * @returns {import('../lib/types').TransferConfig} Combined configuration
 */
function mergeCliOverrides(baseConfig, cliFlags) {
  const merged = { ...baseConfig };

  if (cliFlags.sourceNode || cliFlags.sourceIndex || cliFlags.cursorMode || cliFlags.batchSize) {
    merged.source = merged.source || {};
    if (cliFlags.sourceNode) merged.source.node = cliFlags.sourceNode;
    if (cliFlags.sourceIndex) merged.source.index = cliFlags.sourceIndex;
    if (cliFlags.cursorMode) merged.source.cursorMode = cliFlags.cursorMode;
    if (cliFlags.batchSize) merged.source.batchSize = cliFlags.batchSize;
  }

  if (cliFlags.targetNode || cliFlags.targetIndex) {
    merged.target = merged.target || {};
    merged.target.elasticsearch = merged.target.elasticsearch || {};
    merged.target.elasticsearch.enabled = true;
    if (cliFlags.targetNode) merged.target.elasticsearch.node = cliFlags.targetNode;
    if (cliFlags.targetIndex) merged.target.elasticsearch.index = cliFlags.targetIndex;
  }

  const hasFileOverride =
    cliFlags.targetFile ||
    cliFlags.format ||
    cliFlags.csvFields ||
    cliFlags.csvArraySeparator !== undefined ||
    cliFlags.csvDelimiter !== undefined;

  if (hasFileOverride) {
    merged.target = { ...(merged.target || {}) };
    merged.target.file = { ...(merged.target.csv || {}), ...(merged.target.file || {}) };
    delete merged.target.csv;
    if (merged.target.file.enabled === undefined || cliFlags.targetFile || cliFlags.format || cliFlags.csvFields) {
      merged.target.file.enabled = true;
    }
    if (cliFlags.targetFile) {
      merged.target.file.filePath = cliFlags.targetFile;
      if (!cliFlags.format && (cliFlags.targetFile.endsWith('.csv') || cliFlags.targetFile.endsWith('.csv.gz'))) {
        merged.target.file.format = 'csv';
      }
    }
    if (cliFlags.format) {
      merged.target.file.format = cliFlags.format;
    } else if (cliFlags.csvFields) {
      merged.target.file.format = 'csv';
    }
    if (cliFlags.csvFields) {
      merged.target.file.fields = cliFlags.csvFields.split(',').map(s => s.trim());
    }
    if (cliFlags.csvArraySeparator !== undefined) {
      merged.target.file.arraySeparator = cliFlags.csvArraySeparator;
    }
    if (cliFlags.csvDelimiter !== undefined) {
      merged.target.file.delimiter = cliFlags.csvDelimiter;
    }
  }

  // If running via CLI flags with a target file and no target node, ensure elasticsearch target is not enabled
  if (cliFlags.targetFile && !cliFlags.targetNode && !cliFlags.targetIndex && !cliFlags.config) {
    if (merged.target && merged.target.elasticsearch) {
      merged.target.elasticsearch.enabled = false;
    }
  }

  if (cliFlags.silent) {
    merged.silent = true;
  }

  return merged;
}

const program = new Command();

program
  .name('elasticsearch-document-transfer')
  .description('Stream documents between Elasticsearch/OpenSearch clusters or export to NDJSON / CSV files')
  .version(pkg.version, '-v, --version', 'Output the current version');

// Register modular options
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
    // If no --config and no CLI flags provided, look for default config.json or config.js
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
};
