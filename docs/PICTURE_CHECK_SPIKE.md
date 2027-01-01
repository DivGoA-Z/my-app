# Picture-check spike (Step 0 of SELF_CHECKING_PICTURES_SPEC.md)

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

`worker/renderHandler.ts`'s default changed from `gemini-3-pro-image-preview`
to `gemini-3-pro-image`. The live `GEMINI_IMAGE_MODEL` variable lives in
the Cloudflare dashboard and couldn't be read from here: see
**Workers → my-app → Settings → Variables and secrets**.
