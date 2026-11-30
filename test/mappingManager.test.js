const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { sanitizeMapping, extractAnalysisSettings, extractFieldPathsFromMapping } = require('../lib/mapping/mappingManager');

describe('MappingManager', () => {
  test('unwraps legacy ES 5/6 typed mapping and strips deprecated fields', () => {
    const rawLegacy = {
      old_index: {
        mappings: {
          my_type: {
            _all: { enabled: false },
            _type: { default: 'my_type' },
            properties: {
              name: { type: 'text' },
              age: { type: 'integer' },
            },
          },
        },
      },
    };

    const sanitized = sanitizeMapping(rawLegacy, 'old_index');
    assert.deepEqual(sanitized, {
      properties: {
        name: { type: 'text' },
        age: { type: 'integer' },
      },
    });
    assert.equal(sanitized._all, undefined);
    assert.equal(sanitized._type, undefined);
  });

  test('extracts custom analysis settings', () => {
    const rawSettings = {
      my_index: {
        settings: {
          index: {
            number_of_shards: '1',
            analysis: {
              analyzer: {
                custom_autocomplete: {
                  tokenizer: 'standard',
                  filter: ['lowercase', 'edge_ngram'],
                },
              },
            },
          },
        },
      },
    };

    const extracted = extractAnalysisSettings(rawSettings, 'my_index');
    assert.ok(extracted.analysis);
    assert.ok(extracted.analysis.analyzer.custom_autocomplete);
  });

  test('extracts dot-notation field paths from nested mappings', () => {
    const rawMapping = {
      products: {
        mappings: {
          properties: {
            title: { type: 'text' },
            price: { type: 'double' },
            seller: {
              properties: {
                name: { type: 'keyword' },
                location: {
                  properties: {
                    city: { type: 'keyword' },
                    country: { type: 'keyword' },
                  },
                },
              },
            },
          },
        },
      },
    };

    const fields = extractFieldPathsFromMapping(rawMapping, 'products');
    assert.deepEqual(fields, [
      '_id',
      'title',
      'price',
      'seller.name',
      'seller.location.city',
      'seller.location.country',
    ]);
  });

  test('returns empty array when mapping properties are empty (e.g. dynamic: false)', () => {
    const rawMapping = {
      unmapped_idx: {
        mappings: {
          dynamic: false,
          properties: {},
        },
      },
    };

    const fields = extractFieldPathsFromMapping(rawMapping, 'unmapped_idx');
    assert.deepEqual(fields, []);
  });
});
