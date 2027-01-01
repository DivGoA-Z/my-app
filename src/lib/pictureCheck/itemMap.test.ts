// The item map (§171, spec Step 2): the colour code, the clearly / partly /
// out-of-view sums on a small made-up map, and that a failed capture puts
// the scene back.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { colourForIndex, decodeItemMap, indexForColour, ITEM_MAP_ONLY, ITEM_MAP_TAG, itemMapEdges, itemTag, summariseItemMap } from './itemMap';
import { renderItemMap, type ItemMapRenderer } from './itemMapRender';

// A made-up map: one index per pixel, as rows of digits.
function mapOf(rows: string[]): { ids: Uint32Array; w: number; h: number } {
  const h = rows.length;
  const w = rows[0].length;
  const ids = new Uint32Array(w * h);
  rows.forEach((r, y) => [...r].forEach((c, x) => (ids[y * w + x] = Number(c))));
  return { ids, w, h };
}

describe('item map colours', () => {
  it('every index decodes back exactly, and neighbours look different', () => {
    for (const i of [0, 1, 2, 3, 255, 256, 4095, 65535, 1 << 20, (1 << 24) - 1]) {
      const [r, g, b] = colourForIndex(i);
      expect(indexForColour(r, g, b)).toBe(i);
    }
    expect(colourForIndex(0)).toEqual([0, 0, 0]);
    const [a, b] = [colourForIndex(1), colourForIndex(2)];
    expect(Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])).toBeGreaterThan(60);
  });

  it('a colour that matches no item counts as nothing', () => {
    const [r, g, b] = colourForIndex(7);
    const ids = decodeItemMap(new Uint8Array([...colourForIndex(1), 255, r, g, b, 255]), 3);
    expect([...ids]).toEqual([1, 0]);
  });
});

describe('what the map says about each item (spec 4.4)', () => {
  // 20 × 10 = 200 pixels, so 0.3% is 0.6 of a pixel: anything drawn and
  // off the edge is clear. Item 1: inside, off the edge. Item 2: touching
  // the right edge. Item 3: not drawn.
  const { ids, w, h } = mapOf([
    '00000000000000000000',
    '01110000000000000022',
    '01110000000000000022',
    '00000000000000000000',
    '00000000000000000000',
    '00000000000000000000',
    '00000000000000000000',
    '00000000000000000000',
    '00000000000000000000',
    '00000000000000000000',
  ]);
  const s = summariseItemMap(ids, w, h, [itemTag('cabinet', 'c1'), itemTag('appliance', 'hob'), itemTag('opening', 'win')]);

  it('counts pixels and finds each box', () => {
    const [c1, hob, win] = s.items;
    expect(c1).toMatchObject({ kind: 'cabinet', id: 'c1', pixels: 6, box: { xMin: 1, yMin: 1, xMax: 3, yMax: 2 }, touchesEdge: false });
    expect(c1.box1000).toEqual([100, 50, 300, 200]);
    expect(hob).toMatchObject({ pixels: 4, touchesEdge: true });
    expect(win).toMatchObject({ pixels: 0, box: null, box1000: null, visibility: 'out' });
  });

  it('clear = big enough and off the edge; under 50 pixels = out of view', () => {
    expect(s.items[0].visibility).toBe('clear');
    // Touching the edge can never be clear; 4 pixels is under 50.
    expect(s.items[1].visibility).toBe('out');
  });

  it('partly = touching the edge with at least 50 pixels, or too small to be clear', () => {
    // 100 × 100 = 10,000 pixels, so clear needs 30 and no edge. A: 60 on
    // the edge → partly. B: 20 inside → under 30 and under 50 → out.
    // C: 40 inside → clear. D: 55 inside → clear.
    const W = 100;
    const H = 100;
    const big = new Uint32Array(W * H);
    for (let x = 0; x < 60; x++) big[x] = 1; // top row, on the edge
    for (let x = 0; x < 20; x++) big[50 * W + 20 + x] = 2; // inside, 20 px
    for (let x = 0; x < 40; x++) big[70 * W + 20 + x] = 3; // inside, 40 px
    for (let y = 0; y < 5; y++) for (let x = 0; x < 11; x++) big[(80 + y) * W + 40 + x] = 4; // inside, 55 px
    const t = summariseItemMap(big, W, H, ['cabinet:a', 'cabinet:b', 'cabinet:c', 'cabinet:d']);
    expect(t.items.map((i) => i.visibility)).toEqual(['partly', 'out', 'clear', 'clear']);
    // The right range for a kind: at least the clear ones, at most those
    // plus the partly visible ones (Step 4 builds it from these).
    expect(t.items.filter((i) => i.visibility === 'clear')).toHaveLength(2);
  });

  it('edges mark where two items meet', () => {
    const e = itemMapEdges(ids, w, h);
    // Row 1: background→item 1 at x=0, item 1→background at x=3.
    expect(e[1 * w + 0]).toBe(1);
    expect(e[1 * w + 3]).toBe(1);
    expect(e[1 * w + 2]).toBe(0);
  });
});

describe('drawing the map', () => {
  function scene() {
    const s = new THREE.Scene();
    s.background = new THREE.Color('#dbeafe');
    const glass = new THREE.MeshPhysicalMaterial({ transparent: true, opacity: 0.2 });
    const cabinet = new THREE.Group();
    cabinet.userData[ITEM_MAP_TAG] = 'cabinet:c1';
    const door: THREE.Mesh = new THREE.Mesh(new THREE.BoxGeometry(), glass);
    cabinet.add(door);
    const untagged: THREE.Mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    s.add(cabinet, untagged);
    return { s, door, glass, untagged };
  }

  const fakeGl = (onRender: (s: THREE.Scene) => void): ItemMapRenderer => ({
    render: (s: THREE.Object3D) => onRender(s as THREE.Scene),
    getRenderTarget: () => null,
    setRenderTarget: () => {},
    readRenderTargetPixels: () => {},
  });

  it('draws each item in its flat colour, glass solid, and names the tags', () => {
    const { s, door, untagged } = scene();
    let seen: { door: THREE.MeshBasicMaterial; untagged: THREE.MeshBasicMaterial } | null = null;
    const map = renderItemMap(
      fakeGl(() => (seen = { door: door.material as THREE.MeshBasicMaterial, untagged: untagged.material as THREE.MeshBasicMaterial })),
      s,
      new THREE.PerspectiveCamera(60, 1),
      4,
      2
    );
    expect(map.tags).toEqual(['cabinet:c1']);
    const { door: d, untagged: u } = seen!;
    expect(d.isMeshBasicMaterial && !d.transparent && d.opacity === 1 && !d.toneMapped).toBe(true);
    const [r, g, b] = colourForIndex(1);
    expect([d.color.r, d.color.g, d.color.b].map((v) => Math.round(v * 255))).toEqual([r, g, b]);
    expect([u.color.r, u.color.g, u.color.b]).toEqual([0, 0, 0]);
  });

  it('the pane in a window is drawn in the map only, as the window', () => {
    const { s } = scene();
    const opening = new THREE.Group();
    opening.userData[ITEM_MAP_TAG] = 'opening:w1';
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial());
    pane.visible = false;
    pane.userData[ITEM_MAP_ONLY] = true;
    opening.add(pane);
    s.add(opening);
    let shownInMap = false;
    const map = renderItemMap(fakeGl(() => (shownInMap = pane.visible)), s, new THREE.PerspectiveCamera(60, 1), 4, 2);
    expect(shownInMap).toBe(true);
    expect(map.tags).toContain('opening:w1');
    expect(pane.visible).toBe(false);
  });

  it('a failed capture puts every material and the background back', () => {
    const { s, door, glass, untagged } = scene();
    const before = untagged.material;
    expect(() =>
      renderItemMap(
        fakeGl(() => {
          throw new Error('context lost');
        }),
        s,
        new THREE.PerspectiveCamera(60, 1),
        4,
        2
      )
    ).toThrow('context lost');
    expect(door.material).toBe(glass);
    expect(untagged.material).toBe(before);
    expect((s.background as THREE.Color).getHexString()).toBe('dbeafe');
  });
});
