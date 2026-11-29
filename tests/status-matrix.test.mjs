import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validateMatrix, render} from '../tools/status/matrix.mjs';

const m = JSON.parse(readFileSync(new URL('../docs/status/matrix.json', import.meta.url), 'utf8'));
test('status matrix is valid', () => assert.deepEqual(validateMatrix(m), []));
test('rendered STATUS-MATRIX.md is up to date', () => assert.equal(readFileSync(new URL('../docs/STATUS-MATRIX.md', import.meta.url), 'utf8'), render(m)));
test('validator rejects bad levels and unsupported claims', () => {
  const bad = structuredClone(m); bad.entries[0].decoded = 'maybe'; assert.match(validateMatrix(bad).join(), /decoded must be/);
  const c = structuredClone(m); c.entries[0].interpreted = 'no'; c.entries[0].verified = 'yes'; assert.match(validateMatrix(c).join(), /verified without interpretation/);
});
