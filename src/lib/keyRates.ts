// src/lib/keyRates.ts
//
// The setup screen's "Your main rates" step (§167): the handful of
// numbers that move a quote most, asked the way the trade knows them,
// written into the full rate card. Board is bought by the sheet, so it's
// asked per 8 × 4 ft sheet (DEFAULT_SHEET_SIZE) and stored per m², the
// Rate card's unit (§42); site labour per sq ft and fabrication per
// cabinet are already the rate card's own units (§38). Everything not
// asked here keeps its value, sample or not.

import { DEFAULT_SHEET_SIZE, LABOUR_FABRICATION_ID, LABOUR_SITE_ID, sampleRates, type RateCard, type SampleRate } from '../types/rates';

export const SHEET_AREA_SQ_M = (DEFAULT_SHEET_SIZE.lengthMm * DEFAULT_SHEET_SIZE.widthMm) / 1e6;

export interface KeyRates {
  siteLabourPerSqFt: number;
  fabricationPerCabinet: number;
  hingePerPiece: number;
  channelPerPair: number;
  // Board line id → ₹ per full sheet.
  boardPerSheet: Record<string, number>;
}

const otherRate = (card: RateCard, id: string) => card.othersRates.find((r) => r.id === id)?.rate ?? 0;

export const sheetPrice = (ratePerSqM: number) => Math.round(ratePerSqM * SHEET_AREA_SQ_M);
export const perSqM = (perSheet: number) => Math.round(perSheet / SHEET_AREA_SQ_M);

export function keyRatesOf(card: RateCard): KeyRates {
  return {
    siteLabourPerSqFt: otherRate(card, LABOUR_SITE_ID),
    fabricationPerCabinet: otherRate(card, LABOUR_FABRICATION_ID),
    hingePerPiece: card.hardware.hinge,
    channelPerPair: card.hardware.channel,
    boardPerSheet: Object.fromEntries(card.boards.map((b) => [b.id, sheetPrice(b.ratePerSqM)])),
  };
}

// Only what changed is written: a board whose sheet price is still what
// keyRatesOf showed keeps its exact ₹/m² (rounding through a sheet price
// would otherwise move it by a rupee and make a sample rate look edited).
export function applyKeyRates(card: RateCard, rates: KeyRates): RateCard {
  const shown = keyRatesOf(card);
  const setOther = (id: string, rate: number) => (r: RateCard['othersRates'][number]) => (r.id === id ? { ...r, rate } : r);
  return {
    ...card,
    othersRates: card.othersRates
      .map(rates.siteLabourPerSqFt !== shown.siteLabourPerSqFt ? setOther(LABOUR_SITE_ID, rates.siteLabourPerSqFt) : (r) => r)
      .map(rates.fabricationPerCabinet !== shown.fabricationPerCabinet ? setOther(LABOUR_FABRICATION_ID, rates.fabricationPerCabinet) : (r) => r),
    hardware: { ...card.hardware, hinge: rates.hingePerPiece, channel: rates.channelPerPair },
    boards: card.boards.map((b) => {
      const sheet = rates.boardPerSheet[b.id];
      return sheet === undefined || sheet === shown.boardPerSheet[b.id] ? b : { ...b, ratePerSqM: perSqM(sheet) };
    }),
  };
}

export function keyRatesChanged(card: RateCard, rates: KeyRates): boolean {
  return JSON.stringify(applyKeyRates(card, rates)) !== JSON.stringify(card);
}

// §168: which of THIS step's rates are still samples (the setup screen's
// warning and its Done step). Every board line counts, as the step asks
// for each.
const KEY_RATE_KEYS = new Set([`other:${LABOUR_SITE_ID}`, `other:${LABOUR_FABRICATION_ID}`, 'hardware:hinge', 'hardware:channel']);
export function keyRateSamples(card: RateCard, checked: readonly string[] = []): SampleRate[] {
  return sampleRates(card, checked).filter((r) => KEY_RATE_KEYS.has(r.key) || r.key.startsWith('board:'));
}
