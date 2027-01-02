// The decision (§176, spec Step 6): every row of 4.1, the two inspectors
// disagreeing (4.5), each line of turns 1 and 2 (4.6), keeping the better
// picture (4.7), appliance fit (4.8), windows (4.9) and lighting (4.10).
import { describe, expect, it } from 'vitest';
import { betterWhole, coverage, itemFaults, judgePatch, judgePicture, judgeRelight, turn1, turn2Items, turn2Light, type Fault, type Verdict } from './decide';
import type { Checklist } from './checklist';
import type { ItemInView, ItemMapSummary } from './itemMap';
import type { BlindAnswer, Box1000, CompareAnswer } from './inspectors';
import { STYLED_PROPS } from '../renderBrief';
import { ITEM_KINDS } from './kinds';

// A 1000 × 1000 picture, so 0-1000 boxes are pixels. A hob with its
// chimney above, a sink, a window, a light strip, the counter and units.
const BOXES: Record<string, Box1000> = {
  'appliance:hob': [600, 400, 650, 600],
  'appliance:ch': [200, 420, 400, 580],
  'appliance:sink': [600, 700, 650, 850],
  'opening:win': [200, 650, 450, 900],
  'fixture:strip': [420, 100, 440, 380],
  'countertop:c1': [650, 0, 700, 990],
  'cabinet:c1': [700, 10, 990, 500],
  'cabinet:c2': [700, 500, 990, 990],
};
const summaryOf = (boxes: Record<string, Box1000>): ItemMapSummary => ({
  widthPx: 1000,
  heightPx: 1000,
  items: Object.entries(boxes).map(([tag, b]): ItemInView => {
    const [kind, id] = tag.split(':') as [ItemInView['kind'], string];
    const pixels = (b[2] - b[0]) * (b[3] - b[1]);
    return { tag, kind, id, pixels, share: pixels / 1e6, box: { xMin: b[1], yMin: b[0], xMax: b[3], yMax: b[2] }, box1000: b, touchesEdge: false, visibility: 'clear' };
  }),
});
const summary = summaryOf(BOXES);

const IN_DESIGN: Partial<Record<(typeof ITEM_KINDS)[number], string[]>> = {
  hob: ['appliance:hob'],
  chimney: ['appliance:ch'],
  sink: ['appliance:sink'],
  tap: ['appliance:sink'],
  window: ['opening:win'],
};
const checklistWith = (over: Partial<Checklist> = {}): Checklist => ({
  counts: ITEM_KINDS.map((kind) => ({ kind, min: IN_DESIGN[kind]?.length ?? 0, max: IN_DESIGN[kind]?.length ?? 0, itemIds: IN_DESIGN[kind] ?? [] })),
  looks: [
    { id: 'countertop', words: 'Countertop: Black Galaxy granite', itemIds: ['countertop:c1'], severity: 'must' },
    { id: 'cabinets-1', words: 'Base cabinets: walnut laminate', itemIds: ['cabinet:c1', 'cabinet:c2'], severity: 'must' },
    { id: 'handles', words: 'Handles: black matte bar', itemIds: ['cabinet:c1', 'cabinet:c2'], severity: 'minor' },
  ],
  runs: [{ wall: 'north wall, lower units', itemIds: ['cabinet:c1', 'cabinet:c2'], words: 'sink base unit, drawer unit' }],
  anchors: (['appliance:hob', 'appliance:ch', 'appliance:sink', 'opening:win'] as const).map((itemId) => ({
    itemId,
    kind: ({ 'appliance:hob': 'hob', 'appliance:ch': 'chimney', 'appliance:sink': 'sink', 'opening:win': 'window' } as const)[itemId],
    box: BOXES[itemId],
  })),
  pairs: [{ upperId: 'appliance:ch', lowerId: 'appliance:hob' }],
  lightPlan: { words: 'Daylight through the window in view. One light in view is on: led strip.', onItemIds: ['fixture:strip'], daylightFrom: 'front' },
  knownProblems: [
    { id: 'kp-must', where: 'appliances', severity: 'must', picture: 'p', check: 'Is the chimney a plain box?', repair: 'r' },
    { id: 'kp-light', where: 'lighting', severity: 'must', picture: 'p', check: 'Is the light flat?', repair: 'r' },
    { id: 'kp-minor', where: 'cabinets', severity: 'minor', picture: 'p', check: 'Are the plinths missing?', repair: 'r' },
  ],
  allowedExtras: [],
  ...over,
});
const checklist = checklistWith();

// The answers of a picture that matches.
const cleanBlind = (): BlindAnswer => ({
  objects: [
    { what: 'hob', kind: 'hob', box: BOXES['appliance:hob'], sure: true },
    { what: 'chimney', kind: 'chimney', box: BOXES['appliance:ch'], sure: true },
    { what: 'sink', kind: 'sink', box: BOXES['appliance:sink'], sure: true },
    { what: 'tap', kind: 'tap', box: [560, 760, 600, 790], sure: true },
    { what: 'window', kind: 'window', box: BOXES['opening:win'], sure: true },
  ],
  counts: [
    { kind: 'hob', count: 1 },
    { kind: 'chimney', count: 1 },
    { kind: 'sink', count: 1 },
    { kind: 'tap', count: 1 },
    { kind: 'window', count: 1 },
  ],
  other_objects: [{ what: 'wall cabinets with glass doors', box: [100, 0, 300, 400], sure: true }],
  text_seen: [],
  light_sources: [
    { what: 'LED strip under the wall units', on: true, box: [425, 110, 438, 370], sure: true },
    { what: 'window daylight', on: true, box: BOXES['opening:win'], sure: true },
  ],
  light_signs: [
    { sign: 'burnt_out_or_black', present: false, where: '' },
    { sign: 'flat_light', present: false, where: '' },
    { sign: 'shadows_disagree', present: false, where: '' },
  ],
  broken_shapes: [],
  fake_signs: [{ sign: 'outlines', present: false, where: '' }],
});
const cleanCompare = (): CompareAnswer => ({
  layout_same: 'yes',
  items: ['appliance:hob', 'appliance:ch', 'appliance:sink', 'opening:win'].map((itemId) => ({ itemId, present: 'yes', fit: 'right', fit_why: '' })),
  runs: [{ wall: 'north wall, lower units', seen_left_to_right: 'sink unit, drawers', verdict: 'same' }],
  looks: checklist.looks.map((l) => ({ id: l.id, seen: '', verdict: 'match' })),
  light: { seen: 'daylight and a strip', daylight_side: 'match', colour: 'match' },
  known_problems: checklist.knownProblems.map((k) => ({ id: k.id, seen: '', present: 'no', box: null })),
});

type Edit = { blind?: (b: BlindAnswer) => void; compare?: (c: CompareAnswer) => void; checklist?: Checklist; summary?: ItemMapSummary };
const judge = (e: Edit = {}) => {
  const blind = cleanBlind();
  const compare = cleanCompare();
  e.blind?.(blind);
  e.compare?.(compare);
  return judgePicture({ checklist: e.checklist ?? checklist, summary: e.summary ?? summary, blind, compare });
};
const item = (c: CompareAnswer, id: string) => c.items.find((i) => i.itemId === id)!;
const dropBlind = (b: BlindAnswer, kind: string) => {
  b.objects = b.objects.filter((o) => o.kind !== kind);
  b.counts = b.counts.filter((c) => c.kind !== kind);
};
const keys = (v: Verdict, severity?: 'must' | 'minor') => v.faults.filter((f) => !severity || f.severity === severity).map((f) => f.key);

describe('a picture that matches', () => {
  it('has no faults, and turn 1 is done', () => {
    const v = judge();
    expect(v.faults).toEqual([]);
    expect(v).toMatchObject({ checked: true, layoutWrong: false, looksFake: false, lightingWrong: false });
    expect(turn1(v)).toEqual({ action: 'done' });
    expect(v.checkedThings).toBe(4 + 3 + 1 + 3 + 1);
  });
  it('a missing answer is "Not checked"', () => {
    expect(judgePicture({ checklist, summary, blind: null, compare: cleanCompare() }).checked).toBe(false);
  });
});

describe('4.1 and 4.5: each fault', () => {
  it('missing needs both inspectors; one alone is "Couldn’t tell"', () => {
    const both = judge({ blind: (b) => dropBlind(b, 'hob'), compare: (c) => (item(c, 'appliance:hob').present = 'no') });
    expect(keys(both, 'must')).toContain('missing:hob:appliance:hob');
    expect(both.faults.find((f) => f.key === 'missing:hob:appliance:hob')!.words).toBe('The hob is missing.');

    const blindOnly = judge({ blind: (b) => dropBlind(b, 'hob') });
    expect(itemFaults(blindOnly)).toEqual([]);
    expect(blindOnly.faults[0]).toMatchObject({ severity: 'minor', words: 'Couldn’t tell: is the hob there?' });

    const compareOnly = judge({ compare: (c) => (item(c, 'appliance:hob').present = 'no') });
    expect(itemFaults(compareOnly)).toEqual([]);
    expect(compareOnly.faults[0].severity).toBe('minor');
  });
  it('a missing window, and the tap with its sink', () => {
    const v = judge({ blind: (b) => dropBlind(b, 'window'), compare: (c) => (item(c, 'opening:win').present = 'no') });
    expect(keys(v, 'must')).toContain('missing:window:opening:win');
    const t = judge({ blind: (b) => dropBlind(b, 'tap'), compare: (c) => (item(c, 'appliance:sink').present = 'no') });
    expect(keys(t, 'must')).toContain('missing:tap:appliance:sink');
  });
  it('an extra appliance: must-fix when sure, Minor when not', () => {
    const sure = judge({ blind: (b) => (b.objects.push({ what: 'fridge', kind: 'fridge', box: [300, 0, 900, 150], sure: true }), b.counts.push({ kind: 'fridge', count: 1 })) });
    expect(itemFaults(sure)[0]).toMatchObject({ key: 'extra:fridge:0', words: 'There’s an extra fridge.', boxes: [[300, 0, 900, 150]], mask: 'box' });
    const unsure = judge({ blind: (b) => (b.objects.push({ what: 'fridge?', kind: 'fridge', box: [300, 0, 900, 150], sure: false }), b.counts.push({ kind: 'fridge', count: 1 })) });
    expect(itemFaults(unsure)).toEqual([]);
    expect(unsure.faults[0].severity).toBe('minor');
  });
  it('the real Step 5 run: a pendant the design doesn’t have is extra, though the comparing inspector says the light matches', () => {
    const v = judge({
      blind: (b) => {
        b.objects.push({ what: 'pendant light', kind: 'pendant', box: [0, 740, 120, 800], sure: true });
        b.counts.push({ kind: 'pendant', count: 1 });
        b.light_sources.push({ what: 'pendant lamp', on: true, box: [60, 745, 125, 795], sure: true });
      },
    });
    expect(keys(v, 'must')).toEqual(['extra:pendant:0', 'light']); // one fault for the pendant, not two
    expect(v.lightingWrong).toBe(true);
  });
  it('extra objects by the style: Bare allows none, Styled allows only its props; a person never', () => {
    const things = (b: BlindAnswer) =>
      b.other_objects.push(
        { what: 'wooden cutting board', box: [580, 100, 620, 200], sure: true },
        { what: 'electric kettle', box: [560, 250, 640, 320], sure: true },
        { what: 'a cat', box: [800, 600, 900, 700], sure: true }
      );
    const bare = judge({ blind: things });
    expect(keys(bare, 'must').sort()).toEqual(['extra:other:a cat', 'extra:other:electric kettle', 'extra:other:wooden cutting board']);
    const styled = judge({ blind: things, checklist: checklistWith({ allowedExtras: STYLED_PROPS.split(', ') }) });
    // The first live press's words for "a small potted herb".
    const plant = judge({ blind: (b) => b.other_objects.push({ what: 'small potted plant', box: null, sure: true }), checklist: checklistWith({ allowedExtras: STYLED_PROPS.split(', ') }) });
    expect(plant.faults).toEqual([]);
    expect(keys(styled, 'must').sort()).toEqual(['extra:other:a cat', 'extra:other:electric kettle']);
    expect(judge({ blind: (b) => b.other_objects.push({ what: 'a vase', box: null, sure: false }) }).faults[0].severity).toBe('minor');
  });
  it('the room itself isn’t an extra object', () => {
    expect(judge({ blind: (b) => b.other_objects.push({ what: 'tambour roller shutter cabinet', box: null, sure: true }, { what: 'open shelves', box: null, sure: true }) }).faults).toEqual([]);
  });
  it('any writing', () => {
    const v = judge({ blind: (b) => b.text_seen.push({ text: 'BOSCH', box: [610, 450, 620, 480] }) });
    expect(itemFaults(v)[0]).toMatchObject({ category: 'text', words: 'There’s writing in the picture: “BOSCH”.' });
  });
  it('an appliance that doesn’t fit: the wrong size, or the comparing inspector says so', () => {
    const wide = judge({ blind: (b) => (b.objects[0].box = [600, 350, 650, 650]) }); // 300 wide, designed 200
    expect(itemFaults(wide)[0]).toMatchObject({ key: 'fit:appliance:hob', category: 'fit', mask: 'item+box' });
    const floating = judge({ compare: (c) => Object.assign(item(c, 'appliance:sink'), { fit: 'wrong', fit_why: 'floats above the counter.' }) });
    expect(itemFaults(floating)[0].words).toBe('The sink doesn’t fit: floats above the counter.');
  });
  it('a look says what the inspector saw', () => {
    const v = judge({
      compare: (c) => {
        c.looks[1] = { id: 'cabinets-1', seen: 'Corner base cabinet has a solid matte beige door rather than glass.', verdict: 'near' };
        c.looks[0] = { id: 'countertop', seen: 'Light grey speckled granite', verdict: 'different' };
      },
    });
    expect(v.faults.map((f) => f.words)).toEqual([
      'Countertop: Light grey speckled granite (the design: Black Galaxy granite).',
      'Base cabinets: close, but corner base cabinet has a solid matte beige door rather than glass (the design: walnut laminate).',
    ]);
  });
  it('a cabinet run, and a colour or material clearly different', () => {
    const v = judge({
      compare: (c) => {
        c.runs[0].verdict = 'different';
        c.looks[0].verdict = 'different';
      },
    });
    // Equal in importance, so the bigger one first.
    expect(keys(v, 'must')).toEqual(['run:north wall, lower units', 'look:countertop']);
    expect(v.faults[0].words).toBe('The lower units on the north wall are different from the design.');
    expect(v.faults[1].words).toBe('Countertop: not as in the design (Black Galaxy granite).');
  });
  it('Minor: a slightly different shade, the handles, more than 2 switch plates, anything unsure', () => {
    const v = judge({
      blind: (b) => b.other_objects.push(...[1, 2, 3].map((n) => ({ what: `switch plate ${n}`, box: null, sure: true }))),
      compare: (c) => {
        c.looks[1].verdict = 'near';
        c.looks[2].verdict = 'different';
        c.runs[0].verdict = 'cannot_tell';
      },
    });
    expect(itemFaults(v)).toEqual([]);
    expect(v.faults.map((f) => f.words).sort()).toEqual([
      'Base cabinets: a slightly different shade from the design (walnut laminate).',
      'Handles: not as in the design (black matte bar).',
      'There are 3 switch plates; 2 plain ones are allowed.',
      'Couldn’t tell: the lower units on the north wall.',
    ].sort());
    expect(itemFaults(judge({ blind: (b) => b.other_objects.push({ what: 'switch plate', box: null, sure: true }, { what: 'socket', box: null, sure: true }) }))).toEqual([]);
  });
  it('Known problems by their severity; a Lighting one is fixed by a relight', () => {
    const v = judge({
      compare: (c) => {
        c.known_problems[0] = { id: 'kp-must', seen: 'The chimney is a rectangular metal box.', present: 'yes', box: [200, 420, 400, 580] };
        c.known_problems[2] = { id: 'kp-minor', seen: 'No plinths.', present: 'yes', box: null };
      },
    });
    expect(itemFaults(v)).toEqual([expect.objectContaining({ key: 'known:kp-must', words: 'The chimney is a rectangular metal box.', boxes: [[200, 420, 400, 580]] })]);
    expect(v.faults.find((f) => f.key === 'known:kp-minor')!.severity).toBe('minor');
    const light = judge({ compare: (c) => (c.known_problems[1].present = 'yes') });
    expect(itemFaults(light)).toEqual([]);
    expect(light.lightingWrong).toBe(true);
    expect(turn1(light)).toEqual({ action: 'relight' });
  });
  it('a Known problem it can’t place covers the whole picture, so it can’t be patched', () => {
    const v = judge({ compare: (c) => (c.known_problems[0] = { id: 'kp-must', seen: 'boxy', present: 'yes', box: null }) });
    expect(turn1(v).action).toBe('redo');
  });
  it('a bent shape has its own box; unsure is Minor', () => {
    expect(itemFaults(judge({ blind: (b) => b.broken_shapes.push({ what: 'melted tap', box: [560, 760, 600, 790], sure: true }) }))[0]).toMatchObject({ category: 'broken', boxes: [[560, 760, 600, 790]] });
    expect(judge({ blind: (b) => b.broken_shapes.push({ what: 'tap', box: null, sure: false }) }).faults[0].severity).toBe('minor');
  });
});

describe('4.2 looks fake', () => {
  const fake = (...signs: BlindAnswer['fake_signs'][number]['sign'][]) => judge({ blind: (b) => (b.fake_signs = signs.map((sign) => ({ sign, present: true, where: 'x' }))) }).looksFake;
  it('the strong sign, or two of the others', () => {
    expect(fake('outlines')).toBe(true);
    expect(fake('plastic')).toBe(false);
    expect(fake('plastic', 'too_clean')).toBe(true);
  });
});

describe('4.3 layout wrong', () => {
  const move = (b: BlindAnswer, kind: string, dx: number) => {
    const o = b.objects.find((x) => x.kind === kind)!;
    o.box = [o.box![0], o.box![1] + dx, o.box![2], o.box![3] + dx];
  };
  it('two anchors moved', () => {
    expect(judge({ blind: (b) => (move(b, 'sink', -300), move(b, 'window', -400)) }).layoutWrong).toBe(true);
  });
  it('one moved among several is a fault on that item', () => {
    const v = judge({ blind: (b) => move(b, 'sink', -200) });
    expect(v.layoutWrong).toBe(false);
    expect(itemFaults(v)[0]).toMatchObject({ key: 'fit:appliance:sink', words: 'The sink is in a different place from the design.' });
  });
  it('the only anchor moved', () => {
    const only = checklistWith({ anchors: [checklist.anchors[2]] });
    expect(judge({ checklist: only, blind: (b) => move(b, 'sink', -200) }).layoutWrong).toBe(true);
  });
  it('an anchor with no box of its kind is missing, not moved', () => {
    expect(judge({ blind: (b) => (dropBlind(b, 'sink'), dropBlind(b, 'window')) }).layoutWrong).toBe(false);
  });
  it('an area under half is moved', () => {
    expect(itemFaults(judge({ blind: (b) => (b.objects[2].box = [610, 720, 640, 800]) })).map((f) => f.key)).toContain('fit:appliance:sink');
  });
  it('no anchors in view: the comparing inspector’s answer', () => {
    const none = checklistWith({ anchors: [] });
    expect(judge({ checklist: none, compare: (c) => (c.layout_same = 'no') }).layoutWrong).toBe(true);
    expect(judge({ checklist: none }).layoutWrong).toBe(false);
  });
});

describe('4.8 the chimney and the hob', () => {
  // From an angled camera the chimney's centre is 50 left of the hob's in
  // the item map, and so in a right picture too.
  const angled = summaryOf({ ...BOXES, 'appliance:ch': [200, 370, 400, 530] });
  const angledList = checklistWith({ anchors: checklist.anchors.map((a) => (a.itemId === 'appliance:ch' ? { ...a, box: [200, 370, 400, 530] } : a)) });
  it('one that only looks off because of the camera angle is right', () => {
    const v = judge({ summary: angled, checklist: angledList, blind: (b) => (b.objects[1].box = [200, 370, 400, 530]) });
    expect(v.faults).toEqual([]);
  });
  it('one that is off the hob is a fault', () => {
    // Centred on the hob in the picture: 50 off the design, more than 15% of the hob's 200.
    const v = judge({ summary: angled, checklist: angledList, blind: (b) => (b.objects[1].box = [200, 420, 400, 580]) });
    expect(itemFaults(v)).toEqual([expect.objectContaining({ key: 'fit:appliance:ch', category: 'fit', rank: 2 })]);
    expect(itemFaults(v)[0].words).toBe('The chimney isn’t lined up with the hob as in the design.');
  });
});

describe('4.9 windows and doors', () => {
  it('a window 20% too wide', () => {
    const v = judge({ blind: (b) => (b.objects[4].box = [200, 625, 450, 925]) }); // 300 wide, designed 250
    expect(itemFaults(v)[0]).toMatchObject({ key: 'opening:opening:win', category: 'opening', rank: 3, boxes: [BOXES['opening:win'], [200, 625, 450, 925]] });
  });
  it('10% is within the rule', () => {
    expect(judge({ blind: (b) => (b.objects[4].box = [200, 637, 450, 912]) }).faults).toEqual([]);
  });
  it('one cut off by the picture’s edge: the comparing inspector decides', () => {
    const cut = summaryOf(BOXES);
    const win = cut.items.find((i) => i.tag === 'opening:win')!;
    Object.assign(win, { touchesEdge: true, visibility: 'partly' });
    const list = checklistWith({ counts: checklist.counts.map((c) => (c.kind === 'window' ? { ...c, min: 0 } : c)), anchors: checklist.anchors.filter((a) => a.kind !== 'window') });
    expect(judge({ summary: cut, checklist: list, blind: (b) => (b.objects[4].box = [200, 500, 450, 999]) }).faults).toEqual([]);
    expect(keys(judge({ summary: cut, checklist: list, compare: (c) => (item(c, 'opening:win').fit = 'wrong') }), 'must')).toEqual(['opening:opening:win']);
  });
});

describe('4.10 lighting', () => {
  it('an extra glowing strip: a strong sign, and an extra to patch first', () => {
    const v = judge({ blind: (b) => b.light_sources.push({ what: 'glowing LED strip on the ceiling', on: true, box: [0, 200, 20, 800], sure: true }) });
    expect(v.lightSigns).toEqual(['extra_light']);
    expect(v.lightingWrong).toBe(true);
    expect(keys(v, 'must')).toEqual(['extra:light:2', 'light']);
    expect(turn1(v)).toMatchObject({ action: 'patch', faults: [expect.objectContaining({ key: 'extra:light:2' })] });
  });
  it('a designed light missing or off', () => {
    const v = judge({ blind: (b) => (b.light_sources = b.light_sources.filter((s) => !s.what.includes('LED'))) });
    expect(v.lightSigns).toEqual(['designed_light_off']);
    expect(v.lightingWrong).toBe(true);
  });
  it('one weak sign isn’t enough; two are', () => {
    expect(judge({ compare: (c) => (c.light.daylight_side = 'different') }).lightingWrong).toBe(false);
    const two = judge({ compare: (c) => (c.light.daylight_side = 'different'), blind: (b) => (b.light_signs[1].present = true) });
    expect(two.lightSigns).toEqual(['daylight_side', 'flat_light']);
    expect(two.faults[0].words).toBe('The light doesn’t match the design: the daylight comes from the wrong side, the light is flat, with no soft shadows.');
  });
});

// ---- 4.6 ----------------------------------------------------------------

const fault = (key: string, over: Partial<Fault> = {}): Fault => ({ key, severity: 'must', category: 'extra', words: key, itemIds: [], boxes: [], mask: 'box', grow: 0.03, rank: 1, ...over });
const verdict = (faults: Fault[], over: Partial<Verdict> = {}): Verdict => ({ checked: true, layoutWrong: false, looksFake: false, lightingWrong: false, fakeSigns: [], lightSigns: [], faults, checkedThings: 10, ...over });
const small = (y: number, x: number): Box1000 => [y, x, y + 50, x + 50];

describe('4.6 turn 1', () => {
  it('layout wrong → redo', () => expect(turn1(verdict([], { layoutWrong: true })).action).toBe('redo'));
  it('4 item faults → redo', () => expect(turn1(verdict([1, 2, 3, 4].map((n) => fault(`f${n}`, { boxes: [small(n * 100, 0)] })))).action).toBe('redo'));
  it('item faults over 40% of the picture → redo', () => {
    expect(coverage([[0, 0, 700, 700]])).toBeCloseTo(0.49);
    expect(turn1(verdict([fault('big', { boxes: [[0, 0, 700, 700]] })])).action).toBe('redo');
  });
  it('1–3 item faults → patch them all', () => {
    const faults = [fault('a', { boxes: [small(0, 0)] }), fault('b', { boxes: [small(500, 500)] })];
    expect(turn1(verdict(faults))).toEqual({ action: 'patch', faults });
  });
  it('lighting wrong or looks fake → relight', () => {
    expect(turn1(verdict([fault('light', { category: 'light' })], { lightingWrong: true })).action).toBe('relight');
    expect(turn1(verdict([], { looksFake: true })).action).toBe('relight');
  });
  it('only Minor faults → done', () => expect(turn1(verdict([fault('m', { severity: 'minor' })]))).toEqual({ action: 'done' }));
});

describe('4.6 turn 2', () => {
  // Four faults in the order of importance, as judgePicture sorts them.
  const four = judge({
    blind: (b) => {
      b.objects[0].box = [600, 350, 650, 650]; // the hob: fit
      b.objects[4].box = [200, 625, 450, 925]; // the window: opening
      b.text_seen.push({ text: 'LG', box: [610, 720, 620, 740] }); // text
    },
    compare: (c) => (c.looks[0].verdict = 'different'), // countertop: look
  });
  it('chooses the top two of four', () => {
    expect(itemFaults(four).map((f) => f.category)).toEqual(['text', 'fit', 'opening', 'look']);
    expect(turn1(four).action).toBe('redo');
    expect(turn2Items(four, [])).toMatchObject({ action: 'patch', faults: [{ category: 'text' }, { category: 'fit' }] });
  });
  it('ignores the 40% limit, and grows a fault patched before twice as far', () => {
    const v = verdict([fault('big', { boxes: [[0, 0, 900, 900]] })]);
    const next = turn2Items(v, ['big'])!;
    expect(next.action).toBe('patch');
    expect(next.faults[0].grow).toBe(0.06);
    expect(turn2Items(v, [])!.faults[0].grow).toBe(0.03);
  });
  it('layout wrong → redo; no item faults → straight to the light', () => {
    expect(turn2Items(verdict([], { layoutWrong: true }), [])!.action).toBe('redo');
    expect(turn2Items(verdict([fault('m', { severity: 'minor' })]), [])).toBeNull();
  });
  it('relights after the items if the light is still wrong, even with faults left', () => {
    expect(turn2Light(verdict([fault('a')], { lightingWrong: true }))).toBe(true);
    expect(turn2Light(verdict([fault('a')]))).toBe(false);
  });
});

// ---- 4.7 ----------------------------------------------------------------

describe('4.7 whole pictures', () => {
  it('the first difference decides', () => {
    expect(betterWhole(verdict([], { layoutWrong: true }), verdict([fault('a'), fault('b')]))).toBe('later');
    expect(betterWhole(verdict([fault('a')]), verdict([], { lightingWrong: true, lightSigns: ['extra_light'] }))).toBe('earlier'); // 1 vs 1, then signs
    expect(betterWhole(verdict([fault('a')], { looksFake: true }), verdict([fault('b')]))).toBe('later');
    expect(betterWhole(verdict([fault('m', { severity: 'minor' })]), verdict([]))).toBe('later');
  });
  it('a tie keeps the earlier picture', () => {
    expect(betterWhole(verdict([fault('a')]), verdict([fault('b')]))).toBe('earlier');
  });
  it('a picture whose check failed never beats a checked one', () => {
    expect(betterWhole(verdict([fault('a'), fault('b'), fault('c')], { layoutWrong: true }), verdict([], { checked: false }))).toBe('earlier');
    expect(betterWhole(verdict([], { checked: false }), verdict([fault('a')]))).toBe('later');
  });
  it('a redo that is worse is rejected', () => {
    expect(betterWhole(verdict([fault('a')]), verdict([fault('a'), fault('b')]))).toBe('earlier');
  });
  it('a relight that moves the window is rejected, and names what it spoiled', () => {
    const before = judge({ compare: (c) => (c.light.colour = 'different'), blind: (b) => (b.light_signs[1].present = true) });
    expect(before.lightingWrong).toBe(true);
    const after = judge({ blind: (b) => (b.objects[4].box = [200, 500, 450, 750]) });
    expect(judgeRelight(before, after)).toMatchObject({ keep: false, spoiled: [{ key: 'opening:opening:win' }] });
    expect(judgeRelight(before, judge())).toEqual({ keep: true, spoiled: [] });
  });
});

describe('4.7 a patch, area by area', () => {
  const a = fault('extra:vase', { boxes: [small(100, 100)] });
  const b = fault('text:lg', { category: 'text', boxes: [small(100, 800)] });
  const c = fault('fit:appliance:hob', { category: 'fit', rank: 2, itemIds: ['appliance:hob'], boxes: [small(600, 450)], mask: 'item+box', grow: 0.02 });
  const elsewhere = fault('look:floor', { severity: 'minor', category: 'look', boxes: [small(900, 0)] });
  const before = verdict([a, b, c, elsewhere]);

  it('three areas, one spoiled: two kept, one restored, and the right fault list', () => {
    // The vase and the writing are gone; the hob now fits, but a melted
    // shape appeared in its area.
    const melted = fault('broken:melted knob', { category: 'broken', rank: 5, boxes: [small(610, 460)] });
    const after = verdict([melted, elsewhere]);
    const r = judgePatch(before, [a, b, c], after);
    expect(r.rejected).toBe(false);
    expect(r.groups.map((g) => [g.faultKeys, g.keep])).toEqual([
      [['extra:vase'], true],
      [['text:lg'], true],
      [['fit:appliance:hob'], false],
    ]);
    // The floor (outside every area, listed but never counted against the
    // patch) and the hob fault again, because its area is restored.
    expect(r.verdict.faults.map((f) => f.key)).toEqual(['fit:appliance:hob', 'look:floor']);
  });
  it('two overlapping areas are one: kept together when one fault is gone', () => {
    const near = fault('extra:bowl', { boxes: [small(120, 120)] });
    const r = judgePatch(verdict([a, near]), [a, near], verdict([near]));
    expect(r.groups).toEqual([expect.objectContaining({ faultKeys: ['extra:vase', 'extra:bowl'], keep: true })]);
    expect(r.verdict.faults.map((f) => f.key)).toEqual(['extra:bowl']);
  });
  it('…and dropped together when neither is; no area kept rejects the patch', () => {
    const near = fault('extra:bowl', { boxes: [small(120, 120)] });
    const r = judgePatch(verdict([a, near]), [a, near], verdict([a, near]));
    expect(r.groups).toHaveLength(1);
    expect(r.groups[0].keep).toBe(false);
    expect(r.rejected).toBe(true);
    expect(r.verdict.faults.map((f) => f.key)).toEqual(['extra:vase', 'extra:bowl']);
  });
  it('a box-placed fault reworded by the inspector is still the same fault', () => {
    const reworded = fault('extra:flower vase', { boxes: [[105, 105, 155, 155]] });
    expect(judgePatch(verdict([a]), [a], verdict([reworded])).rejected).toBe(true);
  });
});
