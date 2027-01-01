// An in-view brief and its checklist (§174, spec Step 4): only what the
// camera sees is described; light from outside the picture is kept without
// naming its source; sizes by comparison; no customer data.

import { describe, expect, it } from 'vitest';
import { buildRenderBrief, type RenderBriefInput, type RenderBriefView } from '../renderBrief';
import { cabinet, layout } from '../../test/fixtures';
import { defaultRateCard } from '../../types/rates';
import type { PlacedApplianceItem } from '../../types/appliance';
import type { WallOpening } from '../../types/opening';
import { buildChecklist, qualityNotes } from './checklist';
import { inViewBriefInput, pictureGuesses } from './inView';
import { promptAsText, QUALITY_NOTES_HEADING, renderParts } from '../renders';
import type { ItemInView, ItemMapSummary, Visibility } from './itemMap';
import type { ProblemInUse } from './knownProblemRules';

const W = 3000;
const D = 2400;

// Standing in the middle of the room, looking at the north wall.
const view: RenderBriefView = {
  mode: 'walkthrough',
  cameraLabel: 'Camera 1',
  positionMm: { x: 1500, y: 1800, z: 1500 },
  headingDeg: 0,
  pitchDeg: 0,
  facingWall: 'north',
  verticalFovDeg: 60,
  imageWidthPx: 1024,
  imageHeightPx: 576,
};

const daylight = { enabled: true, mode: 'diffuse' as const, intensity: 1, colorTempK: 6500 };
const opening = (id: string, wallId: WallOpening['wallId'], offsetMm: number, widthMm: number): WallOpening => ({
  id,
  wallId,
  kind: 'window',
  offsetMm,
  widthMm,
  heightMm: 1000,
  sillMm: 1000,
  suppliedByUs: false,
  daylight,
});

function appliance(extra: Partial<PlacedApplianceItem>): PlacedApplianceItem {
  return { id: 'app', layoutId: 'layout-1', applianceType: 'stove', x: 0, y: 0, widthMm: 600, depthMm: 500, heightMm: 100, elevationMm: 760, rotationDeg: 0, unitPrice: 0, quantity: 1, ...extra };
}

function input(name = 'Test kitchen'): RenderBriefInput {
  return {
    layout: layout({
      name,
      dimensions: { widthMm: W, depthMm: D, ceilingHeightMm: 2700 },
      walls: [
        // North: in view, over the two base units at 900-2100.
        { id: 'w-n', orientation: 'north', lengthMm: W, openings: [opening('win-north', 'north', 900, 1200)] },
        // South: behind the camera. West: to the left, out of the picture.
        { id: 'w-s', orientation: 'south', lengthMm: W, openings: [opening('win-south', 'south', 1000, 1000)] },
        { id: 'w-w', orientation: 'west', lengthMm: D, openings: [opening('win-west', 'west', 800, 800)] },
      ],
    }),
    cabinets: [
      cabinet('base-cabinet', 600, 560, 720, { id: 'b1', x: 900, y: 0, elevationMm: 0 }),
      cabinet('base-cabinet', 600, 560, 720, { id: 'b2', x: 1500, y: 0, elevationMm: 0 }),
      // On the south wall, behind the camera.
      cabinet('base-cabinet', 600, 560, 720, { id: 'b-behind', x: 1200, y: D - 560, elevationMm: 0, rotationDeg: 180 }),
    ],
    appliances: [
      appliance({ id: 'hob', applianceType: 'stove', x: 900, y: 30, widthMm: 600, elevationMm: 800 }),
      appliance({ id: 'chimney', applianceType: 'chimney', x: 900, y: 0, widthMm: 600, depthMm: 400, heightMm: 500, elevationMm: 1450 }),
    ],
    obstacles: [],
    finishes: [],
    handles: [],
    applianceCatalog: [],
    fixtureCatalog: [],
    hardwareRates: defaultRateCard().hardware,
    view,
    referenceImages: [],
    assetOrigin: 'https://app.example',
    generatedAt: '2027-01-02T00:00:00.000Z',
    refs: false,
  };
}

function seen(tag: string, visibility: Visibility, share = 0.02, touchesEdge = false): ItemInView {
  const [kind, id] = tag.split(':') as [ItemInView['kind'], string];
  return { tag, kind, id, pixels: visibility === 'out' ? 0 : 5000, share, box: null, box1000: visibility === 'out' ? null : [300, 300, 500, 500], touchesEdge, visibility };
}

function summary(chimney: Visibility = 'clear'): ItemMapSummary {
  return {
    widthPx: 1024,
    heightPx: 576,
    items: [
      seen('cabinet:b1', 'clear', 0.05),
      seen('cabinet:b2', 'clear', 0.05),
      seen('countertop:b1', 'clear'),
      seen('countertop:b2', 'clear'),
      seen('cabinet:b-behind', 'out'),
      seen('countertop:b-behind', 'out'),
      seen('appliance:hob', 'clear'),
      seen('appliance:chimney', chimney, 0.02, chimney === 'partly'),
      seen('opening:win-north', 'clear', 0.06),
      seen('opening:win-south', 'out'),
      seen('opening:win-west', 'out'),
      seen('wall:north', 'clear', 0.3),
      seen('wall:south', 'out'),
      seen('floor:floor', 'partly', 0.1, true),
    ],
  };
}

const problems: ProblemInUse[] = [
  { id: 'kp-tap', where: 'appliances', severity: 'must', picture: 'The tap has a curved spout over the sink bowl.', check: 'Is the spout absent?', repair: 'Add a curved spout.' },
  { id: 'kp-fridge-door', where: 'cabinets', severity: 'minor', picture: 'Cabinet doors sit flush.', check: '?', repair: '!' },
];

function build(name?: string, chimney: Visibility = 'clear') {
  const narrowed = inViewBriefInput(input(name), summary(chimney));
  const brief = buildRenderBrief(narrowed);
  const checklist = buildChecklist({
    brief,
    summary: summary(chimney),
    applianceTypes: { hob: 'stove', chimney: 'chimney' },
    freestandingCabinetIds: new Set(),
    problems,
    styling: 'bare',
  });
  const text = [brief.prompt.instructions, brief.prompt.imagePrompt, brief.prompt.negativePrompt].join('\n');
  return { brief, checklist, text };
}

describe('an in-view brief', () => {
  it('a window behind the camera appears in neither the prompt nor the checklist', () => {
    const { brief, checklist, text } = build();
    expect(brief.openings.map((o) => o.wall)).toEqual(['north']);
    expect(text).not.toMatch(/south wall/);
    expect(JSON.stringify(checklist)).not.toContain('win-south');
    // ...and the unit behind the camera is gone too.
    expect(brief.cabinets).toHaveLength(2);
    expect(JSON.stringify(checklist)).not.toContain('b-behind');
  });

  it('an out-of-view window gives a daylight direction, but no window', () => {
    const { brief, checklist, text } = build();
    expect(brief.inView?.offCameraLight).toEqual(['Soft daylight enters from behind the camera.', 'Soft daylight enters from the left, from outside the picture.']);
    expect(text).toContain('Soft daylight enters from the left, from outside the picture.');
    expect(checklist.counts.find((c) => c.kind === 'window')).toMatchObject({ min: 1, max: 1, itemIds: ['opening:win-north'] });
  });

  it('never calls something outside the picture "not in this room", or counts it as 0', () => {
    const { brief, text } = build();
    expect(brief.notInThisRoom).not.toContain('windows');
    // The counts follow the picture: 1 window (the one in view), 2 base units.
    expect(brief.inventory.windows).toBe(1);
    expect(brief.inventory['base cabinets (incl. sink, drawer, corner, trolley units)']).toBe(2);
    // Only a kind the room HAS is never counted as 0; "doors: 0" is true
    // here (this design has no door anywhere).
    expect(text).not.toMatch(/windows: 0/);
    expect(text).toMatch(/doors: 0/);
    // Truly absent things still are: there's no fridge anywhere.
    expect(brief.notInThisRoom).toContain('refrigerator');
  });

  it('a chimney cut by the picture’s edge gives a range of 0-1', () => {
    const { checklist } = build(undefined, 'partly');
    expect(checklist.counts.find((c) => c.kind === 'chimney')).toMatchObject({ min: 0, max: 1 });
    expect(checklist.anchors.map((a) => a.kind)).not.toContain('chimney');
    const clear = build().checklist;
    expect(clear.counts.find((c) => c.kind === 'chimney')).toMatchObject({ min: 1, max: 1 });
    expect(clear.pairs).toEqual([{ upperId: 'appliance:chimney', lowerId: 'appliance:hob' }]);
  });

  it('says sizes by comparison, for a clearly visible window and chimney over hob', () => {
    const { brief, text } = build();
    expect(brief.inView?.sizeHints).toEqual(['The window is about as wide as the 2 base units below it.', 'The chimney is the same width as the hob below it.']);
    expect(text).toContain('The chimney is the same width as the hob below it.');
    // Not for a chimney cut by the edge.
    expect(build(undefined, 'partly').brief.inView?.sizeHints).toEqual(['The window is about as wide as the 2 base units below it.']);
  });

  it('known problems: only those whose Where? is in view, in the AI’s wording', () => {
    const { checklist } = build();
    expect(qualityNotes(checklist)).toEqual(['The tap has a curved spout over the sink bowl.', 'Cabinet doors sit flush.']);
    // With no appliance in view, the appliance problem isn't sent.
    const none = { ...summary(), items: summary().items.filter((i) => i.kind !== 'appliance') };
    const brief = buildRenderBrief(inViewBriefInput(input(), none));
    const c = buildChecklist({ brief, summary: none, applianceTypes: {}, freestandingCabinetIds: new Set(), problems, styling: 'bare' });
    expect(qualityNotes(c)).toEqual(['Cabinet doors sit flush.']);
  });

  it('carries no customer data, even when the design is named after the customer', () => {
    const { brief, checklist } = build('Neha Verma kitchen');
    const all = JSON.stringify(brief) + JSON.stringify(checklist);
    expect(all).not.toMatch(/Neha|Verma/);
    expect(brief.designName).toBe('Kitchen');
  });
});

describe('what the picture may guess (the grey note)', () => {
  it('visible appliances with no “Looks like”, each once; none when described', () => {
    const { brief } = build();
    expect(pictureGuesses(brief)).toEqual([
      { words: 'how your hob looks', section: 'appliances' },
      { words: 'how your chimney looks', section: 'appliances' },
    ]);
    const described = { ...brief, appliances: brief.appliances.map((a) => ({ ...a, appearance: 'black glass hob' })) };
    expect(pictureGuesses(described)).toEqual([]);
  });

  it('a visible finish with no photo and no colour, with where to fix it', () => {
    const { brief } = build();
    const walnut = { id: 'f-w', name: 'Walnut', type: 'Laminate', pattern: 'Wood grain', sheen: 'matte' };
    const withFinish = { ...brief, appliances: [], cabinets: brief.cabinets.map((c) => ({ ...c, finish: walnut })) };
    expect(pictureGuesses(withFinish)).toEqual([{ words: 'the laminate photo for ‘Walnut’', section: 'finishes' }]);
    const withPhoto = { ...withFinish, cabinets: withFinish.cabinets.map((c) => ({ ...c, finish: { ...walnut, swatchImageUrl: 'https://x/w.jpg' } })) };
    expect(pictureGuesses(withPhoto)).toEqual([]);
  });
});

describe('the Known problems in the prompt', () => {
  it('come after the design facts, under a heading that says the design wins', () => {
    const { brief, checklist } = build();
    const text = promptAsText(renderParts(brief, [], undefined, [], qualityNotes(checklist)));
    const at = text.indexOf(QUALITY_NOTES_HEADING);
    expect(at).toBeGreaterThan(text.indexOf('"schema"'));
    expect(text.slice(at)).toContain('- The tap has a curved spout over the sink bowl.');
    // Without notes, nothing is added.
    expect(promptAsText(renderParts(brief, []))).not.toContain(QUALITY_NOTES_HEADING);
  });
});
