import { describe, expect, it } from 'vitest';
import { normalizeRange } from './keyboard.js';

describe('normalizeRange', () => {
  it('leaves a white-to-white range alone', () => {
    expect(normalizeRange(60, 72)).toEqual([60, 72]);
  });

  it('widens outward so both ends land on white keys', () => {
    expect(normalizeRange(61, 70)).toEqual([60, 71]); // C#4..A#4 -> C4..B4
  });
});
