import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { colorLightness } from './emailHtml.ts';

describe('emailHtml — colour lightness for pasted text', () => {
  it('reads hex, rgb() and names', () => {
    assert.ok(Math.abs((colorLightness('#fff') ?? 0) - 1) < 1e-9);
    assert.equal(colorLightness('black'), 0);
    assert.ok((colorLightness('rgb(230, 230, 230)') ?? 0) > 0.85);
    assert.ok((colorLightness('#d83a03') ?? 1) < 0.85);
  });
  it('ignores transparent and unknown values', () => {
    assert.equal(colorLightness('rgba(0, 0, 0, 0)'), null);
    assert.equal(colorLightness('inherit'), null);
  });
});
