// The setup screen's main rates (§167): asked per sheet / sq ft / cabinet
// / piece / pair, written into the rate card without touching the rest.

import { describe, expect, it } from 'vitest';
import { applyKeyRates, keyRatesChanged, keyRatesOf, perSqM, sheetPrice, SHEET_AREA_SQ_M } from './keyRates';
import { defaultRateCard, isPlaceholderRateCard, LABOUR_FABRICATION_ID, LABOUR_SITE_ID } from '../types/rates';

describe('key rates (§167)', () => {
  it('an 8 × 4 sheet is 2.98 m², and a sheet price converts both ways', () => {
    expect(SHEET_AREA_SQ_M).toBeCloseTo(2.9768, 4);
    // Sample HDMR 18: ₹1,400/m² is ₹4,168 a sheet.
    expect(sheetPrice(1400)).toBe(4168);
    expect(perSqM(3600)).toBe(1209);
  });

  it('shows the card as it is, and saving it unchanged changes nothing', () => {
    const card = defaultRateCard();
    const k = keyRatesOf(card);
    expect(k.siteLabourPerSqFt).toBe(150);
    expect(k.fabricationPerCabinet).toBe(2500);
    expect(k.hingePerPiece).toBe(225);
    expect(k.channelPerPair).toBe(2500);
    expect(keyRatesChanged(card, k)).toBe(false);
    // Rounding through a sheet price must not make a sample rate look edited.
    expect(isPlaceholderRateCard(applyKeyRates(card, k))).toBe(true);
  });

  it('writes what was changed, and leaves every other rate alone', () => {
    const card = defaultRateCard();
    const k = keyRatesOf(card);
    const hdmr = card.boards[0];
    const next = applyKeyRates(card, {
      ...k,
      siteLabourPerSqFt: 180,
      fabricationPerCabinet: 2000,
      hingePerPiece: 90,
      channelPerPair: 650,
      boardPerSheet: { ...k.boardPerSheet, [hdmr.id]: 3600 },
    });
    expect(next.othersRates.find((r) => r.id === LABOUR_SITE_ID)?.rate).toBe(180);
    expect(next.othersRates.find((r) => r.id === LABOUR_FABRICATION_ID)?.rate).toBe(2000);
    expect(next.hardware).toEqual({ ...card.hardware, hinge: 90, channel: 650 });
    expect(next.boards[0].ratePerSqM).toBe(1209);
    expect(next.boards.slice(1)).toEqual(card.boards.slice(1));
    expect(next.glassRates).toEqual(card.glassRates);
    expect(next.othersRates.length).toBe(card.othersRates.length);
    expect(isPlaceholderRateCard(next)).toBe(false);
  });
});
