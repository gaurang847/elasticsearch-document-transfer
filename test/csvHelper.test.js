const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  flattenObject,
  getByPath,
  escapeCsvCell,
  formatCellValue,
  normalizeColumns,
  discoverColumnsFromDocs,
  buildCsvRow,
} = require('../lib/utils/csvHelper');

describe('CSV Helper Utilities', () => {
  describe('flattenObject', () => {
    it('flattens nested objects into dot-notation paths', () => {
      const input = {
        name: 'Product A',
        details: {
          category: 'Electronics',
          specs: {
            weight: 1.5,
            dimensions: { width: 10, height: 20 },
          },
        },
      };

      const result = flattenObject(input);
      assert.deepEqual(result, {
        name: 'Product A',
        'details.category': 'Electronics',
        'details.specs.weight': 1.5,
        'details.specs.dimensions.width': 10,
        'details.specs.dimensions.height': 20,
      });
    });

    it('preserves arrays, dates, and null as leaf values', () => {
      const now = new Date();
      const input = {
        tags: ['a', 'b', 'c'],
        createdAt: now,
        empty: null,
      };

      const result = flattenObject(input);
      assert.equal(result.tags, input.tags);
      assert.equal(result.createdAt, now);
      assert.equal(result.empty, null);
    });

    it('returns empty object for empty/null input', () => {
      assert.deepEqual(flattenObject(null), {});
      assert.deepEqual(flattenObject(undefined), {});
      assert.deepEqual(flattenObject({}), {});
    });
  });

  describe('getByPath', () => {
    const doc = {
      id: 'doc-101',
      index: 'items',
      source: {
        title: 'Book',
        author: {
          name: 'Arthur',
          address: { city: 'London' },
        },
        tags: ['classic', 'fiction'],
      },
    };

    it('resolves metadata fields _id, id, _index, index', () => {
      assert.equal(getByPath(doc, '_id'), 'doc-101');
      assert.equal(getByPath(doc, 'id'), 'doc-101');
      assert.equal(getByPath(doc, '_index'), 'items');
      assert.equal(getByPath(doc, 'index'), 'items');
    });

    it('resolves nested source properties via dot notation', () => {
      assert.equal(getByPath(doc, 'title'), 'Book');
      assert.equal(getByPath(doc, 'author.name'), 'Arthur');
      assert.equal(getByPath(doc, 'author.address.city'), 'London');
    });

    it('resolves paths with explicit _source prefix', () => {
      assert.equal(getByPath(doc, '_source.author.name'), 'Arthur');
      assert.equal(getByPath(doc, '_source.title'), 'Book');
    });

    it('returns undefined for nonexistent paths without throwing', () => {
      assert.equal(getByPath(doc, 'author.nonexistent.field'), undefined);
      assert.equal(getByPath(doc, 'foo.bar'), undefined);
      assert.equal(getByPath(null, 'foo'), undefined);
    });
  });

  describe('escapeCsvCell', () => {
    it('leaves standard strings unquoted', () => {
      assert.equal(escapeCsvCell('hello'), 'hello');
      assert.equal(escapeCsvCell(123), '123');
      assert.equal(escapeCsvCell(null), '');
      assert.equal(escapeCsvCell(undefined), '');
    });

    it('quotes strings containing delimiter or newlines', () => {
      assert.equal(escapeCsvCell('hello, world'), '"hello, world"');
      assert.equal(escapeCsvCell('line 1\nline 2'), '"line 1\nline 2"');
    });

    it('escapes internal double quotes by doubling them', () => {
      assert.equal(escapeCsvCell('hello "world"'), '"hello ""world"""');
    });

    it('enforces quotes when forceQuote is true', () => {
      assert.equal(escapeCsvCell('simple', true), '"simple"');
      assert.equal(escapeCsvCell('', true), '""');
    });
  });

  describe('formatCellValue', () => {
    it('formats arrays joined by separator and wrapped in quotes', () => {
      const arr = ['apple', 'banana', 'cherry'];
      const formatted = formatCellValue(arr, { arraySeparator: ',' });
      assert.equal(formatted, '"apple,banana,cherry"');
    });

    it('supports custom array separators', () => {
      const arr = ['apple', 'banana', 'cherry'];
      const formatted = formatCellValue(arr, { arraySeparator: ' | ' });
      assert.equal(formatted, '"apple | banana | cherry"');
    });

    it('escapes internal quotes within array items', () => {
      const arr = ['24" monitor', 'keyboard'];
      const formatted = formatCellValue(arr, { arraySeparator: ', ' });
      assert.equal(formatted, '"24"" monitor, keyboard"');
    });

    it('formats dates as ISO strings', () => {
      const d = new Date('2026-01-01T00:00:00.000Z');
      assert.equal(formatCellValue(d), '2026-01-01T00:00:00.000Z');
    });
  });

  describe('normalizeColumns', () => {
    it('normalizes array of strings', () => {
      const input = ['_id', 'title', 'author.name'];
      const normalized = normalizeColumns(input);
      assert.deepEqual(normalized, [
        { header: '_id', path: '_id' },
        { header: 'title', path: 'title' },
        { header: 'author.name', path: 'author.name' },
      ]);
    });

    it('normalizes object mapping (header -> path)', () => {
      const input = {
        'Document ID': '_id',
        'Book Title': 'title',
        'Author Name': 'author.name',
      };
      const normalized = normalizeColumns(input);
      assert.deepEqual(normalized, [
        { header: 'Document ID', path: '_id' },
        { header: 'Book Title', path: 'title' },
        { header: 'Author Name', path: 'author.name' },
      ]);
    });
  });

  describe('discoverColumnsFromDocs', () => {
    it('deduces columns from array of docs and handles sparse fields', () => {
      const docs = [
        {
          id: '1',
          source: {
            title: 'First',
            author: { name: 'Alice' },
          },
        },
        {
          id: '2',
          source: {
            title: 'Second',
            price: 29.99,
            author: { age: 30 },
          },
        },
      ];

      const columns = discoverColumnsFromDocs(docs);
      const headers = columns.map(c => c.header);

      assert.equal(headers[0], '_id');
      assert.ok(headers.includes('title'));
      assert.ok(headers.includes('author.name'));
      assert.ok(headers.includes('author.age'));
      assert.ok(headers.includes('price'));
    });
  });

  describe('buildCsvRow', () => {
    it('builds a formatted CSV row according to column specs', () => {
      const doc = {
        id: '101',
        source: {
          title: 'Hello, World!',
          tags: ['js', 'es'],
          count: 42,
        },
      };

      const columns = [
        { header: 'ID', path: '_id' },
        { header: 'Title', path: 'title' },
        { header: 'Tags', path: 'tags' },
        { header: 'Count', path: 'count' },
      ];

      const row = buildCsvRow(doc, columns, { arraySeparator: ',' });
      assert.equal(row, '101,"Hello, World!","js,es",42');
    });
  });
});
