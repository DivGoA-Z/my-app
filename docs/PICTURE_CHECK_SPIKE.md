# Picture-check spike (Step 0 of SELF_CHECKING_PICTURES_SPEC.md)

Two runs, both 1 Jan 2027. **Run 2** (Neha Verma's kitchen, a fuller
design) is at the end, with the combined estimates; read that first.

Run 1 Jan 2027 on the laptop with `scripts/picture-check-spike.ts`, on our
own design "Kitchen - Ground Floor", camera "Sink View" (the saved guide,
colour preview and brief in `claude-reads/`). The pictures and answers are
in `claude-reads/picture-check-spike/` (gitignored).

**One run of each call.** Times vary from run to run: the two identical
starting pictures took 17 s and 28 s. Treat these as first figures, not
averages. Step 10's trial gives the real ones.

This design has no window, hob or sink, so those checks were not tried.

## Models the key can use

Both defaults in the spec are available, so no fallback was needed:
- `gemini-nano-banana-3` for pictures and repairs
- `gemini-3.8-flash` for the inspectors

`gemini-nano-banana-2.1`, `gemini-3-pro-image` and `gemini-helium` are
listed too. `gemini-3-pro-image-preview` is also still listed, although
Google says it was shut down.

## Prices used

From Google's pricing page, 1 Jan 2027, at ₹90 = $1.

| Model | Input | Text and thinking out | Picture out |
| --- | --- | --- | --- |
| `gemini-nano-banana-3` | $1.50 per million tokens | $7.50 per million | $30 per million; a 2K picture is 1,680 tokens ($0.050) |
| `gemini-3.8-flash` | $0.75 per million | $3.75 per million | none |

The 3.8 Flash price is marked "through 31 December 2026" on the page; check
it hasn't risen.

## The six calls

| # | Call | Worked? | Seconds | Tokens | ₹ |
| --- | --- | --- | --- | --- | --- |
| 1 | Starting picture A, 2K | Yes | 17.1 | 16,793 | 7.01 |
| 2 | Starting picture B, 2K, at the same time as A | Yes | 28.3 | 18,290 | 8.02 |
| 3 | Masked edit: add a herb pot in a marked area | Yes, as a real mask | 34.8 | 5,242 | 5.71 |
| 4 | Relight of picture A | Yes | 31.9 | 6,946 | 6.76 |
| 5 | Blind inspector on picture A | Yes, valid JSON | 46.9 | 12,535 | 2.72 |
| 6 | Comparing inspector on picture A | Yes, valid JSON | 18.5 | 5,310 | 1.00 |
| | **Total** | | | **65,116** | **31.22** |

Both starting pictures together took **28.4 s** of waiting. Every picture
came back at 2720×1530.

## What the spec assumed that needed correcting

- **The masked edit doesn't use `generateContent`.** Google's docs put it on a
  separate endpoint, `POST /v1beta/interactions`:
  - it works only with `gemini-nano-banana-3`;
  - the inputs are tagged `annotations: [{type: "image_metadata", reference_type: "base_image" | "mask"}]`;
  - the size is asked for with `response_format: {type: "image", image_size: "2K"}`;
  - usage comes back as `total_input_tokens`, `total_output_tokens` and `total_thought_tokens`.

  It worked first time. Outside the mask, the average change was
  **0.4 of 255**, far below the 10 that §4.7 treats as a seam.
  The paste-back (Step 8) is still worth keeping.
- **The blind inspector is the slow part:** 47 s, not the 5–15 s the spec
  guessed. 6,924 of its 12,535 tokens were thinking. Its cost is small; its
  time is not.
- **A quick picture is about 17,000 tokens** (₹7–8), not the 13,000 guessed.

## What the inspectors said about picture A (a preview of Step 6)

Picture A **invented a window** on the left wall: the design has none, and
`notInThisRoom` says so.
- The **blind inspector counted it** (window: 1).
- The **comparing inspector missed it**: it said layout same, nothing added.

Under §4.5 it is still a **Must-fix**, because *extra* needs only the blind
count (1 against a range of 0, marked sure). Only *missing* needs both
inspectors to agree. This is a good example of why the blind inspector
exists.

Other findings from the inspectors:
- **Cabinets:** the blind inspector counted 8 base cabinets against 9 in the
  design, and 7 wall cabinets, which matches.
- **Nothing else wrong:** no text, no fake signs, no lighting signs, no broken
  shapes.
- **Props and sockets:** they were listed as other objects. The styled props
  and the two plates are allowed.

Picture B had no window and no props.

**The relight also removed the invented window.** That happened to be right
here, but it means a relight does change objects. §4.7's rule is to reject
a relight that adds a must-fix fault; it should also notice what a relight
removes.

## Expected time and cost of a whole press

Built from the figures above. Inspectors run two at a time, so each check
takes as long as the blind inspector.

| Run | Calls | Time | Tokens | ₹ |
| --- | --- | --- | --- | --- |
| **Shortest** (no turns) | 2 pictures + 4 inspectors | about **75 s** (28 + 47) | about **71,000** | about **23** |
| One turn (patch) | + 1 patch + 2 inspectors | about 2 min 40 s | about 94,000 | about 32 |
| **Longest** (two turns, then the final relight) | + 2 patches, 1 relight, 6 inspectors | about **5 min 20 s** | about **142,000** | about **52** |

- The longest run **passes the 5-minute "start nothing new" stop** (Step 8),
  so in practice the final relight would be skipped or the stop raised.
  A redo instead of a patch costs about the same (₹7–8, 17–28 s).
- Cost is within the spec's estimate (₹23 and ₹55). Time is the problem,
  and it comes mostly from the blind inspector.
- Tokens are lower than the spec's 175,000 for the longest run, so
  `limits.ts` can start at **checked 100,000** (about the one-turn figure
  plus a margin) and **quick 17,000**.

## Model default

**The live app uses `gemini-2.5-flash-image`** (the owner checked the
Cloudflare variable, 1 Jan 2027): the cheaper Flash model, not the Pro
one. So the default change below has no effect live. It also means
"today's Make image" in the trial (Step 10) is Flash, and that Step 7's
quick pictures, which use the checked-picture model, will use a different
model from today's pictures.

### The default change

`worker/renderHandler.ts`'s default changed from `gemini-3-pro-image-preview`
to `gemini-3-pro-image`. The live `GEMINI_IMAGE_MODEL` variable lives in
the Cloudflare dashboard and couldn't be read from here: see
**Workers → my-app → Settings → Variables and secrets**.

---

## Run 2: Neha Verma's kitchen ("New Layout", Camera 1, Styled)

Files downloaded fresh from the app (`claude-reads/neha-verma/`); results in
`claude-reads/picture-check-spike-neha/`.

**What the design has:**
- in view: the window and the sink with its tap (north wall), the hob with
  the chimney above it (west wall), the tall unit, the charcoal tambour
  unit, and wall units with black tinted-glass doors on both sides of the
  chimney;
- out of view: the water purifier (east wall, mounted 300–700 mm high,
  behind the units), the door (behind the camera) and the pendant (6°
  above the top of the picture);
- all light fittings set to off, so only daylight from the window.

The script now takes the window and the lights from the design, and labels
the pictures with the brief's own file names (run 1 used slightly different
names).

| # | Call | Worked? | Seconds | Tokens | ₹ |
| --- | --- | --- | --- | --- | --- |
| 1 | Starting picture A, 2K | Yes | 24.3 | 21,571 | 9.08 |
| 2 | Starting picture B, 2K, at the same time | Yes | 18.3 | 20,402 | 8.29 |
| 3 | Masked edit (add a herb pot) | Yes | 32.8 | 5,117 | 5.63 |
| 4 | Relight of A | Yes | 22.5 | 5,208 | 5.66 |
| 5 | Blind inspector on A | Yes, valid JSON | 20.3 | 8,891 | 1.49 |
| 6 | Comparing inspector on A | Yes, valid JSON | 27.8 | 6,737 | 1.47 |
| | **Total** | | | **67,926** | **31.62** |

### What came out (checked by eye against the design)

**Picture A:**
- **Right:**
  - the window is in the right place and shape;
  - the chimney sits over the hob;
  - the tinted-glass wall units on both sides of the chimney are right;
  - the finishes are right: beige fronts, green stone top, wood floor;
  - the daylight is right, with the fittings off.
- **Wrong: a pendant lamp is drawn in the top right.** The design has one,
  but it sits just above the picture, so it shouldn't show.

**Picture B:**
- **Right:**
  - the window;
  - the hob and chimney;
  - the teak ceiling, which is the design's finish.
- **Wrong:**
  - **open shelves instead of the tinted-glass doors** beside the chimney;
  - **the water purifier is drawn on the wall** at the right edge, though the
    design has it low, behind the units.

**Masked edit:** the pot was added inside the marked area, and the rest
changed by 0.4 of 255 again. The marked area overlapped the hob's left
edge, and the pot now covers part of the hob. A patch can damage what shares
its area, so Step 8's masks should stay off items that aren't faulty.

**Relight:** a subtle change; the pendant stayed. That is right: a relight
must not change items.

### What the inspectors said about A

- **Both caught the pendant:**
  - the blind inspector counted one;
  - the comparing inspector answered known problem 1 with "a ceiling pendant
    light has been added… absent in the layout preview".

  Under the spec, with the item map saying the pendant is out of view, that
  is a Must-fix. Here the check works as designed.
- **The comparing inspector said the purifier and the door were missing.**
  - **Step 2's item map is essential:** the inspector marks "missing"
    whatever the design holds. Without the map showing both are out of view,
    that would be a false alarm and a wasted repair.
  - **The check itself is right:** the blind inspector saw neither, and the
    item map turns this into "not expected here".
- **The blind inspector's cabinet counts are unreliable:** 2 wall and 2 base
  units in a kitchen full of them. Cabinets should be judged by the
  comparing inspector's runs and looks (as the spec does), never by counts.
- **B's glass-door fault was not tested,** since the inspectors ran on A
  only. This stand-in checklist gave one line for all the fronts. Step 4's
  checklist must name special fronts (glass, open shelves, tambour) as their
  own looks lines, or this kind of fault goes unnoticed.
- **Lighting and fake look:** the inspectors reported the light as "daylight
  through the north window, interior lights off" (a match), and no fake or
  lighting signs.

## Both runs together: expected time and cost of a press

The inspectors took 47 s and 28 s for the slower of the pair (run 1, run 2),
and the pictures 28 s and 24 s for the slower of the pair.

| Run | Time | Tokens | ₹ |
| --- | --- | --- | --- |
| Quick picture | 18–28 s | 17,000–22,000 | 7–9 |
| **Shortest checked** (no turns) | **about 50–75 s** | **71,000–73,000** | **about 23** |
| **Longest** (two turns and the final relight) | **about 3¾–5⅓ min** | **about 140,000** | **about 49–52** |

- Cost is steady across both runs and within the spec (₹23 and ₹55).
- **Time varies mostly with the blind inspector.** At run 1's speed the
  longest run passes the 5-minute stop. At run 2's speed it fits.
- `limits.ts` starting values: **checked 100,000 tokens, quick 20,000.**
