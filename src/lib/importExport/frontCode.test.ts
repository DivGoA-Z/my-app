// §162: the cabinet sheet's front column and "replace my whole list".
import { describe, expect, it } from 'vitest';
import { frontCode, parseCabinetCatalogRows, parseFrontCode } from './cabinetImportExport';
import { idsNotInSheet } from './xlsxHelpers';
import type { SurfaceFinish } from '../../types/finish';
import type { CatalogItem } from '../../types/Catalog';

const finishes = [{ id: 'f1', label: 'White Laminate' }, { id: 'f2', label: 'Grey PU' }] as SurfaceFinish[];
const row = (extra: Record<string, string> = {}) => ({
  id: '', label: 'Drawer 600', category: 'Base', module_type: 'drawer-unit', width_mm: '600', depth_mm: '600', height_mm: '850', material: 'HDMR', finish: '', front: '', unit_price: '0', delete: '', ...extra,
});

describe('front codes (§162)', () => {
  it('reads kinds, counts and a right hinge', () => {
    expect(parseFrontCode('drawers:3', undefined).value).toEqual({ kind: 'drawers', count: 3 });
    expect(parseFrontCode(' Single-Door:right ', undefined).value).toEqual({ kind: 'single-door', hinge: 'right' });
    expect(parseFrontCode('lift-up', undefined).value).toEqual({ kind: 'lift-up' });
    expect(parseFrontCode('trolley', undefined).value).toEqual({ kind: 'trolley', count: 1 });
    expect(parseFrontCode('drawers:12', undefined).error).toMatch(/1 to 8/);
    expect(parseFrontCode('sliding', undefined).error).toMatch(/isn't one of/);
  });

  it('keeps the stored front whole when the code is blank or unchanged; mixed is never rebuilt', () => {
    const glass = { kind: 'double-door' as const, glass: { tint: 'clear' as const } };
    expect(parseFrontCode('', glass).value).toBe(glass);
    expect(parseFrontCode(frontCode(glass), glass).value).toBe(glass);
    const mixed = { kind: 'mixed' as const, rows: [] };
    expect(frontCode(mixed)).toMatch(/mixed/);
    expect(parseFrontCode(frontCode(mixed), mixed).value).toBe(mixed);
  });

  it('a new row with a blank finish takes the first finish; a named one must match', () => {
    const [a, b, c] = parseCabinetCatalogRows([row({ front: 'drawers:2' }), row({ finish: 'grey pu' }), row({ finish: 'Teak' })], [], finishes);
    expect(a.errors).toEqual([]);
    expect(a.data).toMatchObject({ finishId: 'f1', frontLayout: { kind: 'drawers', count: 2 } });
    expect(b.data.finishId).toBe('f2');
    expect(c.errors[0]).toMatch(/doesn't match any finish/);
  });
});

describe('replace my whole list (§162)', () => {
  it('lists stored rows the file does not carry', () => {
    const stored = [{ id: 'a' }, { id: 'b' }, { id: 'c' }] as CatalogItem[];
    expect(idsNotInSheet(stored, [{ data: { id: 'b' } }, { data: { id: 'new-1' } }])).toEqual(['a', 'c']);
  });
});
