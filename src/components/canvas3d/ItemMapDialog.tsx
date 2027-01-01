// src/components/canvas3d/ItemMapDialog.tsx
//
// The software owner's developer view of the item map (§171, spec Step 2):
// Camera 1's colour preview with the map's outlines drawn over it, the map
// itself, and what the map says about each item (clearly visible, partly
// visible, out of view; its share of the picture; its box). It's how to
// see by eye that the map and the preview line up before anything relies
// on it. Nothing here is saved or sent.

import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { decodeItemMap, itemMapEdges, summariseItemMap, type ItemInView, type ItemMapSummary, type Visibility } from '../../lib/pictureCheck/itemMap';
import { itemMapPng, outlinedPreview, type RawItemMap } from '../../lib/pictureCheck/itemMapRender';

export interface ItemMapCapture {
  cameraLabel: string;
  colour: string;
  map: RawItemMap;
  // Every tagged item in the design, so those the camera can't see are
  // listed as out of view too.
  allTags: string[];
  describe: (tag: string) => string;
}

const VISIBILITY: Record<Visibility, string> = { clear: 'Clearly visible', partly: 'Partly visible', out: 'Out of view' };
const ORDER: Record<Visibility, number> = { clear: 0, partly: 1, out: 2 };

export function ItemMapDialog({ capture, onClose }: { capture: ItemMapCapture | null; onClose: () => void }) {
  const [shown, setShown] = useState<{ capture: ItemMapCapture; summary: ItemMapSummary; outlined: string; mapPng: string } | null>(null);

  useEffect(() => {
    if (!capture) return;
    let live = true;
    const { map } = capture;
    const ids = decodeItemMap(map.rgba, map.tags.length);
    // Tags the camera drew come first (their index is their colour); the
    // rest of the design's items follow with 0 pixels.
    const tags = [...map.tags, ...capture.allTags.filter((t) => !map.tags.includes(t))];
    const summary = summariseItemMap(ids, map.widthPx, map.heightPx, tags);
    outlinedPreview(capture.colour, itemMapEdges(ids, map.widthPx, map.heightPx), map.widthPx, map.heightPx).then(
      (outlined) => live && setShown({ capture, summary, outlined, mapPng: itemMapPng(map) }),
      () => live && setShown({ capture, summary, outlined: capture.colour, mapPng: itemMapPng(map) })
    );
    return () => {
      live = false;
    };
  }, [capture]);

  const view = shown && shown.capture === capture ? shown : null;
  const rows: ItemInView[] = view
    ? [...view.summary.items].sort((a, b) => ORDER[a.visibility] - ORDER[b.visibility] || b.pixels - a.pixels)
    : [];

  return (
    <Dialog open={capture !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>Item map: {capture?.cameraLabel}</DialogTitle>
          <DialogDescription>
            What the self-checking pictures will know this camera sees. Left: the colour preview with the map's outlines in magenta; they should sit on
            every item's edges. Right: the map, one flat colour per item.
          </DialogDescription>
        </DialogHeader>
        {view ? (
          <div className="flex flex-col gap-4">
            <div className="grid gap-3 md:grid-cols-2">
              <img src={view.outlined} alt="Colour preview with the item map's outlines" className="w-full rounded-lg border border-border" />
              <img src={view.mapPng} alt="Item map" className="w-full rounded-lg border border-border [image-rendering:pixelated]" />
            </div>
            <table className="w-full text-left text-[13px] tabular-nums">
              <thead className="text-muted-foreground">
                <tr>
                  <th className="py-1 pr-3 font-semibold">Item</th>
                  <th className="py-1 pr-3 font-semibold">In view</th>
                  <th className="py-1 pr-3 font-semibold">Of the picture</th>
                  <th className="py-1 font-semibold">Box (0–1000: top, left, bottom, right)</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.tag} className="border-t border-border">
                    <td className="py-1 pr-3">{view.capture.describe(r.tag)}</td>
                    <td className="py-1 pr-3">
                      {VISIBILITY[r.visibility]}
                      {r.touchesEdge ? ' · at the edge' : ''}
                    </td>
                    <td className="py-1 pr-3">{r.pixels ? `${(r.share * 100).toFixed(r.share < 0.01 ? 2 : 1)}%` : '—'}</td>
                    <td className="py-1">{r.box1000 ? r.box1000.join(', ') : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-[14px] text-muted-foreground">Drawing the map…</p>
        )}
      </DialogContent>
    </Dialog>
  );
}
