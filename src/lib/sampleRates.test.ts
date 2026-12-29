// §168: which prices are still the seeded samples, rate by rate. The old
// card-level check cleared the warning as soon as ANY rate moved.

import { describe, expect, it } from 'vitest';
import { defaultRateCard, isPlaceholderRateCard, sampleRates } from '../types/rates';
import { keyRateSamples } from './keyRates';

describe('sampleRates (§168)', () => {
  it('a seeded card: every price is a sample (2 labour, 7 hardware, 6 boards, 4 glass)', () => {
    const keys = sampleRates(defaultRateCard()).map((r) => r.key);
    expect(keys).toHaveLength(19);
    expect(keys.filter((k) => k.startsWith('other:'))).toHaveLength(2);
    expect(keys.filter((k) => k.startsWith('hardware:'))).toHaveLength(7);
    expect(keys.filter((k) => k.startsWith('board:'))).toHaveLength(6);
    expect(keys.filter((k) => k.startsWith('glass:'))).toHaveLength(4);
  });

  it('the gap: one rate changed leaves the other 18, though the card no longer counts as untouched', () => {
    const card = defaultRateCard();
    const edited = { ...card, hardware: { ...card.hardware, hinge: 90 } };
    expect(isPlaceholderRateCard(edited)).toBe(false);
    const left = sampleRates(edited);
    expect(left).toHaveLength(18);
    expect(left.some((r) => r.key === 'hardware:hinge')).toBe(false);
  });

  it('confirmed keys drop out; a rate edited back to its sample counts again; new lines never count', () => {
    const card = defaultRateCard();
    expect(sampleRates(card, ['hardware:hinge', 'glass:clear'])).toHaveLength(17);
    const added = { ...card, boards: [...card.boards, { id: 'b-new', material: 'BWP' as const, thicknessMm: 12, ratePerSqM: 1500 }] };
    expect(sampleRates(added)).toHaveLength(19);
    const back = { ...card, hardware: { ...card.hardware, channel: 2500 } };
    expect(sampleRates(back).some((r) => r.key === 'hardware:channel')).toBe(true);
  });

  it('labels name the rate', () => {
    const labels = sampleRates(defaultRateCard()).map((r) => r.label);
    expect(labels).toContain('Hinge');
    expect(labels).toContain('Drawer channel');
    expect(labels).toContain('HDMR 6mm');
    expect(labels).toContain('Glass, clear');
  });

  it("the setup screen's step counts only its own rates: labour, fabrication, hinge, channel, boards", () => {
    expect(keyRateSamples(defaultRateCard())).toHaveLength(10);
  });
});
