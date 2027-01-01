// src/lib/pictureCheck/itemMapRender.ts
//
// Draws the item map (itemMap.ts) from a camera: one frame, off-screen, at
// an exact size, with every mesh in its item's flat, unlit colour. Called in
// the same moment as the line drawing and colour preview (ViewFns.fromCamera,
// §128) with the same camera and size, so all three line up pixel for pixel.
//
// Drawn into its own render target, not the screen, because the screen
// buffer may be antialiased (blended edge pixels would decode as other
// items) and the screen is where three applies tone mapping and the sRGB
// conversion (r170: a render target gets neither). The colours are set in
// linear space so they're stored exactly as written. Glass is drawn solid.
// Editor furniture (HIDE_IN_SNAPSHOT), the photo behind a window
// (HIDE_IN_STRUCTURE), lines, points and fog are left out; the pane that
// fills each window and doorway (ITEM_MAP_ONLY), hidden everywhere else,
// is drawn, so an opening counts as its whole area.
//
// Every material, visibility, the background, fog and the render target go
// back in `finally`: a failed capture must never leave the editor in flat
// colours.

import * as THREE from 'three';
import { HIDE_IN_SNAPSHOT, HIDE_IN_STRUCTURE } from '../viewSnapshot';
import { colourForIndex, ITEM_MAP_ONLY, ITEM_MAP_TAG } from './itemMap';

export interface RawItemMap {
  widthPx: number;
  heightPx: number;
  // RGBA, top row first.
  rgba: Uint8Array;
  // tags[i - 1] is drawn in colourForIndex(i).
  tags: string[];
}

// The tag of the nearest tagged group at or above this object.
function tagOf(o: THREE.Object3D): string | null {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) {
    const t = p.userData[ITEM_MAP_TAG];
    if (typeof t === 'string') return t;
  }
  return null;
}

// What renderItemMap needs of the renderer: enough to fake in a test.
export type ItemMapRenderer = Pick<THREE.WebGLRenderer, 'render' | 'getRenderTarget' | 'setRenderTarget' | 'readRenderTargetPixels'>;

export function renderItemMap(gl: ItemMapRenderer, scene: THREE.Scene, camera: THREE.Camera, widthPx: number, heightPx: number): RawItemMap {
  const restores: (() => void)[] = [];
  const disposables: { dispose(): void }[] = [];
  try {
    scene.traverse((o) => {
      const furniture = o.userData[HIDE_IN_SNAPSHOT] || o.userData[HIDE_IN_STRUCTURE];
      const notGeometry = (o as THREE.Line).isLine || (o as THREE.Points).isPoints || (o as THREE.Sprite).isSprite;
      if ((furniture || notGeometry) && o.visible) {
        o.visible = false;
        restores.push(() => (o.visible = true));
      } else if (o.userData[ITEM_MAP_ONLY] && !o.visible) {
        // The pane in a window or doorway: shown for this frame only.
        o.visible = true;
        restores.push(() => (o.visible = false));
      }
    });

    const tags: string[] = [];
    const indexOf = new Map<string, number>();
    const materials = new Map<string, THREE.MeshBasicMaterial>();
    const flat = (index: number, side: THREE.Side) => {
      const key = `${index}/${side}`;
      let m = materials.get(key);
      if (!m) {
        const [r, g, b] = colourForIndex(index);
        m = new THREE.MeshBasicMaterial({ side, toneMapped: false, fog: false, transparent: false, opacity: 1, depthWrite: true });
        m.color.setRGB(r / 255, g / 255, b / 255, THREE.LinearSRGBColorSpace);
        materials.set(key, m);
        disposables.push(m);
      }
      return m;
    };

    const meshes: THREE.Mesh[] = [];
    scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    for (const mesh of meshes) {
      const original = mesh.material;
      const list = Array.isArray(original) ? original : [original];
      // An invisible material (a hit box, the selection outline's
      // carrier) stays invisible.
      if (!list.some((m) => m.visible)) continue;
      const tag = tagOf(mesh);
      let index = 0;
      if (tag) {
        index = indexOf.get(tag) ?? 0;
        if (!index) {
          tags.push(tag);
          index = tags.length;
          indexOf.set(tag, index);
        }
      }
      mesh.material = flat(index, list[0]?.side ?? THREE.FrontSide);
      restores.push(() => (mesh.material = original));
    }

    const background = scene.background;
    const fog = scene.fog;
    scene.background = new THREE.Color(0, 0, 0);
    scene.fog = null;
    restores.push(() => {
      scene.background = background;
      scene.fog = fog;
    });

    const perspective = (camera as THREE.PerspectiveCamera).isPerspectiveCamera ? (camera as THREE.PerspectiveCamera) : null;
    if (perspective) {
      const aspect = perspective.aspect;
      perspective.aspect = widthPx / heightPx;
      perspective.updateProjectionMatrix();
      restores.push(() => {
        perspective.aspect = aspect;
        perspective.updateProjectionMatrix();
      });
    }

    // samples: 0 = no antialiasing; unsigned bytes, read back exactly.
    const target = new THREE.WebGLRenderTarget(widthPx, heightPx, { samples: 0, type: THREE.UnsignedByteType, depthBuffer: true });
    disposables.push(target);
    const previousTarget = gl.getRenderTarget();
    gl.setRenderTarget(target);
    restores.push(() => gl.setRenderTarget(previousTarget));
    gl.render(scene, camera);
    const bottomUp = new Uint8Array(widthPx * heightPx * 4);
    gl.readRenderTargetPixels(target, 0, 0, widthPx, heightPx, bottomUp);

    // WebGL reads from the bottom row up; the map is kept top row first,
    // like every other picture.
    const rgba = new Uint8Array(bottomUp.length);
    const row = widthPx * 4;
    for (let y = 0; y < heightPx; y++) rgba.set(bottomUp.subarray((heightPx - 1 - y) * row, (heightPx - y) * row), y * row);
    return { widthPx, heightPx, rgba, tags };
  } finally {
    for (const undo of restores.reverse()) undo();
    for (const d of disposables) d.dispose();
  }
}

// The map as a PNG (a data URL), to save with the job and to show.
export function itemMapPng(map: { widthPx: number; heightPx: number; rgba: Uint8Array }): string {
  const canvas = document.createElement('canvas');
  canvas.width = map.widthPx;
  canvas.height = map.heightPx;
  const ctx = canvas.getContext('2d')!;
  ctx.putImageData(new ImageData(new Uint8ClampedArray(map.rgba), map.widthPx, map.heightPx), 0, 0);
  return canvas.toDataURL('image/png');
}

// The colour preview with the map's outlines drawn over it in magenta, for
// the developer view: if the map and the preview line up, every outline
// sits on an item's edge.
export async function outlinedPreview(colourDataUrl: string, edges: Uint8Array, widthPx: number, heightPx: number): Promise<string> {
  const img = new Image();
  img.src = colourDataUrl;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, widthPx, heightPx);
  const data = ctx.getImageData(0, 0, widthPx, heightPx);
  for (let p = 0; p < edges.length; p++) {
    if (!edges[p]) continue;
    data.data[p * 4] = 255;
    data.data[p * 4 + 1] = 0;
    data.data[p * 4 + 2] = 255;
    data.data[p * 4 + 3] = 255;
  }
  ctx.putImageData(data, 0, 0);
  return canvas.toDataURL('image/png');
}
