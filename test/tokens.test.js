import assert from 'node:assert/strict';
import test from 'node:test';
import { readCssTokens } from '../src/tokens.js';

function fakeRoot(styles) {
  const root = {};
  root.ownerDocument = {
    defaultView: {
      getComputedStyle(element) {
        assert.equal(element, root);
        return { getPropertyValue: (property) => styles[property] ?? '' };
      },
    },
  };
  return root;
}

test('readCssTokens reads, trims and preserves the requested keys', () => {
  const root = fakeRoot({ '--accent': ' #ffcc00 ', '--bg': 'rgb(0, 0, 0)' });
  assert.deepEqual(readCssTokens(['--accent', 'bg', 'missing'], root), {
    '--accent': '#ffcc00',
    bg: 'rgb(0, 0, 0)',
    missing: '',
  });
  assert.deepEqual(readCssTokens('--accent', root), { '--accent': '#ffcc00' });
  assert.deepEqual(readCssTokens([], root), {});
});

test('readCssTokens tolerates missing elements and style failures', () => {
  assert.deepEqual(readCssTokens(['--accent']), { '--accent': '' });
  const root = {
    ownerDocument: {
      defaultView: {
        getComputedStyle() {
          throw new Error('no layout');
        },
      },
    },
  };
  assert.deepEqual(readCssTokens(['--accent'], root), { '--accent': '' });
  assert.deepEqual(readCssTokens(null, root), {});
});
