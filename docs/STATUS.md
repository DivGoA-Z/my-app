# Status

**The bridge between the repo and planning conversations.** Paste this
file into the Claude Project (which can't see the repo). It's a
snapshot, not a history. The reasoning is in `docs/DECISIONS-INDEX.md`
(one line per decision, with `§` pointers into `docs/DECISIONS.md`), and
the history is in `git log`.

**Last updated:** 2 Jan 2027 (§152–§178 added; earlier sections not
re-checked). Everything is on `main`.

---

## Built

**Design**
- 2D plan: room, pillars and shafts, cabinets, appliances, doors and
  windows, light fixtures.
- Overlap picker; collision, door-swing (true arcs) and kitchen
  ergonomics checks in one alerts panel.
- Undo/redo, autosave, keyboard shortcuts, copy/paste.
- 3D walkthrough with camera nodes, 360° panoramas, three lighting
  modes, HDRI + Lightformer environment.
- Wall elevation; present mode (customer view with a price reveal).
- Image brief (§97–§105), one button in the 3D view: standing at a
  camera, a line drawing of that view; otherwise the plan + four-wall
  sheet; always a JSON describing everything, with full, condensed and
  short prompts. No image model is named (Gemini did best in tests).
- Cameras are saved views (§102, §103): height and tilt in the Cameras
  panel, a hold-to-move pad (forward/back/left/right/up/down), and "Save
  this view" in the 3D walkthrough for heading, tilt and lens.
- Top view (§99) in the Elevation tab: a line plan (Drawing) and a 3D
  view from straight above.
- Parametric fronts: mixed rows, tambour, glass in four tints, three
  corner types, pantry; hardware derived from fronts.
- Kitchen style defaults (§117): finish, colour, handle and board for
  base / wall / tall cabinets, at business (Catalogue page), kitchen
  (Style button) and cabinet level; copied onto cabinets, never priced.
- Fixed corner panel on blind/magic corners and wall cabinets in a corner
  (§116, §118), fitted on placement; no false swing clashes.
- Editor polish from the first hand-built kitchen (§115, §118): double-click
  turns a stacked item's selected base; inspector floats as a slim tab;
  hex colour box typeable; quote panel starts closed; Catalogue's "Back to
  <customer>'s kitchen" floats.
- Countertop slab picker (§119): slab materials with surface and ₹/m²,
  plus a slab tint, in Surfaces.
- Room-surface library (§120): 67 floors, walls, stones, wood floors,
  paints and Indian-stone placeholders, picked from a swatch library with
  prices and a custom shade per surface. Prices are placeholders.
- Sinks drop into the counter with their tap upright (§126); room
  surfaces optional on the quote (§123); cabinet Finish is a compact row
  opening the finish library (§125).
- Floors and walls laid as tiles (§122): size, straight/offset, grout
  width and colour; tile photos rescale, seamless finishes get drawn grout.
- Depth convention ("includes shutter" or "carcass only"): business
  setting with a per-project override, followed by the plan, 3D and
  collisions. Shutter thickness comes from each cabinet's fronts board.
- Open sides (§146): Room → Walls, untick a side that has no wall (e.g.
  an L-kitchen open to the living room). Not built or charged, no
  doors/windows, dashed on the plan; a check flags unit backs that show.
  3D tab: Hide walls N/E/S/W, for viewing only.
- Standard cabinet sizes (§147): one depth × height for base, wall and
  tall units per business (Catalogue → Cabinets); cabinets that differ
  are listed with Use standard / Keep as exception.
- Corner units (§148): Inside = Shelves, Magic corner, Carousel or
  Cylinder trolley, chosen on the placed unit.
- Wall cabinets (§149): door handles near the bottom edge; Lift-up flap
  front; "False front (fixed panel)" on any cabinet; a Wall Corner Unit
  in the library catalogue.
- Placement (§150): appliances snap flush to same-height neighbours (a
  chimney between wall cabinets); "Add wall cabinets above this run" on a
  base unit (bottom height asked, 1500 offered; skips the hob, windows,
  occupied space).
- Cabinet lights (§151): Position near you (front edge) or near the wall
  (back edge); a strip under a corner unit follows its L.
- AI images (§139–§145): the brief describes lights by where they're
  mounted, tile size (in words and as rows on the backsplash), handle
  shapes, each appliance's look (new "Looks like (for AI images)" field
  on appliances), and open sides. Finish photos are attached to Make
  image. Up to two plain switch plates and a soft, blurred window view
  are allowed. Prompts can switch off the colour preview. The Prompt
  picker lists each prompt once. Downloaded images are named
  design-camera-prompt-styling-time.

**Pricing and quotes**
- Board priced on the real area of every cut part, per board line
  (material × thickness × ₹/m²).
- Sheet waste: one approximate factor, or calculated per board from that
  project's sheet layout (rate-card switch).
- Edge banding ₹/m on exact metres.
- One "Labour and other charges" list (per sq ft on total cut-part area,
  per cabinet, or lump sum; show-on-quote and add-margin ticks per row),
  overridable per project.
- Margin per project, distributed into every displayed line.
- Quotes freeze as versions with a content-fingerprint staleness check.
- PDF export plus a hosted WhatsApp link; `sent_at` records the first
  share.
- "All frozen versions" dropdown on the quote: each version's PDF and
  cutting list.

**Production** (optional per Principle 12; everything has defaults)
- Workshop settings (corner rules, back fit, drawer-box deductions,
  fronts from the carcass board or pre-laminated, kerf and trim),
  locked once confirmed.
- Cabinet Designer: per-panel built/board choices, extra shelves and
  parts, 3D panel preview.
- Cutting list: drawer boxes, corner carousel parts, loose parts,
  customer-facing edge banding, grain only where it applies.
- Guillotine nesting on each board's sheet sizes.
- Glass order sheet.
- Excel export, printable cutting-list PDF and part labels.
- The cutting list is frozen with each quote.

**Platform**
- Supabase with per-business RLS on every table; real sign-in.
- Sign-up with approval (§106): new accounts wait until linked to a
  business by hand. Approval is a click on the super admin's
  **Sign-ups** page (§166): a new business, or join an existing one
  (confirmed); Home says how many wait; the waiting screen rechecks by
  itself every 30 s.
- **Clients** page (§170, super admin): per business, switches for Help
  assistant, AI pictures and Design agent (enforced by the database;
  new businesses all off), plus its limits, usage and AI images.
- **Self-checking pictures** (§171, in progress,
  `docs/SELF_CHECKING_PICTURES_SPEC.md`): Step 0 measured (all six AI
  calls work; ₹23–52 a checked press, `docs/PICTURE_CHECK_SPIKE.md`).
  Step 1 built: a fourth Clients switch (off for all) and `render_jobs`,
  whose calls the database caps per job. Step 2 built (§172): the item
  map, which knows which items each camera sees (owner-only **Item map**
  button in 3D; checked by the owner on Neha Verma's kitchen). Step 3
  built (§173): the owner's **Known problems** page, with AI rewriting
  each problem once for approval. Step 4 built (§174): with the switch
  on, Make image and See prompt describe only what Camera 1 sees, plus a
  checklist for the inspectors and a "The picture may guess" note. Step
  5 built (§175): the two inspectors' route, run once for real on Neha
  Verma's picture (22 s for both; it found the owner's chimney-shape
  problem; re-run after the schema update, the answers are saved on the
  job). Step 6 built (§176): the decision, plain code with no AI and
  in `src/lib/pictureCheck/decide.ts`. Step 7 built (§177): **Checked
  picture** / **Quick picture** beside Make image where the switch is on,
  two pictures checked and the better shown with "Matches your design",
  "N things to look at" or "Not checked". Not yet seen in a browser or
  pressed for real. Step 8 built (§178): up to two turns of repairs
  (patch, relight, redo), each checked and kept or undone; not yet seen
  in a browser. Step 9 ("Something's wrong") is next.
- **Setup screen** (§167) on a new business's first sign-in: business
  details → main rates (board per sheet) → catalogue → fitting a wall →
  done. Skippable; comes back until finished; existing businesses never
  see it.
- Separate businesses (§107): approving a sign-up as a new business
  copies in the master starter catalogue; each business can save its
  own default catalogue and go back to it; storage writes are per
  business folder; no super-admin bypass in the app; a two-business
  isolation check (`supabase/isolation_check.sql`).
- Excel import/export for all five catalogues (merges onto stored rows).
  A downloaded sheet uploads unchanged with no errors (§142; tested for
  all five).
- Inventory managers; customer pipeline dashboard; first-run checklist
  (five steps, including **Fitting a wall**, §163, and business
  details, §167; hidden while the setup screen is unfinished).
- Cabinet Excel sheet has a `front` column; Cabinets and Appliances
  uploads can **replace the whole list** (§162). A standard, uniform
  inventory is generated by `scripts/generate-standard-inventory.ts`
  (63 cabinets, 23 appliances).

**Editor additions since 23 Nov**
- Save guard: a design changed elsewhere is not overwritten (§153).
- Delete a customer without quotes (§156).
- Copy base units to wall units for every run; Corner filter (§157).
- Patches of another finish on walls, floor, ceiling (§158).
- Countertop overhang per side; island seating overhang and checks
  (§159); stools and chairs, charged only if ticked (§160).
- Settings → **Fitting a wall**: filler and custom-width limits (§163).

**Kitchen design agent** (§155, §161–§165)
- Tools in `src/lib/designTools/`: list_catalogue, create_room,
  fill_run, fit_run, place_appliance, describe_design, run_checks,
  price. Code does the geometry; catalogue ids only.
- Fitting a wall: exact widths, else a filler, else one custom-width
  unit, within the business's limits.
- `agent/`: a local MCP server (stdio) offering them to Claude; signs in
  as a designer login; saves each attempt as a new customer
  "AI draft · <name>", marked `made_by_ai` (a grey **AI** tag on
  Customers that survives renames, §165).
- shadcn/ui throughout.

## Tests

`npm test` (Vitest): **529 tests** in 78 files. Maths tests cover pricing, the cutting list, nesting,
panels, the importer, physical depth, the pipeline rules, and the image
brief with its plan and elevation drawings. Screen tests (React Testing Library) cover the rate card, boards,
Cabinet Designer, charges, the Cutting List, the quote's version list,
Home, Customers, the app shell and catalogue duplicates. 3D and 2D drawing is
still checked by eye.

## Your to-dos before using this branch

0. **From 2 Jan, Step 8 (§178):** re-run `supabase/schema.sql` (only the
   owner's Clients → Images labels need it).

0. **From 2 Jan, Step 7 (§177):** re-run `supabase/schema.sql` BEFORE
   pushing (Checked picture needs `render_job_choose`), then
   `supabase/render_jobs_check.sql` (should end "ALL PICTURE-JOB CHECKS
   PASSED", now with check 7).

0. **From 2 Jan (§173, Known problems):**
   - Re-run `supabase/schema.sql` (the Known problems table and its five
     starting rows), then run `supabase/isolation_check.sql`.
   - After pushing, open **Known problems** in the menu and try
     **Add a problem** → **Next**. The rewrite needs the deployed Worker.
0. **From 1 Jan, later (§171, self-checking pictures, Step 1):**
   - Re-run `supabase/schema.sql` (the switch and `render_jobs`).
   - Run `supabase/render_jobs_check.sql` and `supabase/isolation_check.sql`
     in the real Supabase; each should end with its "PASSED" row.
   - Leave **Self-checking pictures** off on Clients until the trial
     (Step 10).
0. **From 1 Jan (§170, Clients):**
   - Re-run `supabase/schema.sql` (the AI service switches).
   - Open **Clients**: existing businesses keep Help and pictures on;
     switch on **Design agent** for your own business before using the
     agent. New businesses start all off: switch on what each client gets.
00. **From 29 Dec (§166–§169, onboarding):**
   - Supabase → Authentication → URL Configuration: **Site URL** = the
     live address (it was a preview copy); add live, preview and
     `http://localhost:5173` to **Redirect URLs** (DEPLOY.md).
   - Re-run `supabase/schema.sql` (Sign-ups functions, `setup_finished_at`,
     the default-save guard, `checked_rates` for §168).
   - Rate card: the banner now lists every rate still at its sample price
     (§168). Change each, or press **These are my real prices**.
   - Refresh the starter catalogue from your new standard inventory, so
     new businesses get it: `select public.refresh_starter_catalog('biz_default');`
   - Run `supabase/isolation_check.sql` in the real Supabase (never done
     there; passes locally).
   - Check **Sign-ups** appears in your menu (if not:
     `insert into super_admins (user_id) select id from auth.users where email = '<you>';`).
   - Try it with a test sign-up: approve, sign in as them, walk the
     setup screen. Not yet seen in a browser.
000. **From 18 Dec (§152–§165):**
   - Re-run `supabase/schema.sql` again (20 Dec: `projects.made_by_ai`). Earlier: surface patches, stool/chair types and
     library, `price_furniture`, `fit_rules`, the delete-customer guard).
   - Replace the catalogue: Catalogue → Cabinets → Bulk edit via Excel →
     upload `claude-reads/standard-inventory/standard-cabinets.xlsx`, tick
     **Replace my whole cabinet list with this file**, save; the same for
     Appliances with `standard-appliances.xlsx`. Then **Save as my
     default**. Set finishes (blank = your first) and appliance prices.
   - Settings → **Fitting a wall** → Save (100 / 300 / 1,000 unless you
     change them).
   - For the agent: done 20 Dec (its own login, linked to `biz_default`,
     in `.env`). Still to do: connect Claude (agent/README.md).
0000. **From 23 Nov (§139–§151):**
   - Re-run `supabase/schema.sql`. It adds appliance `appearance`,
     `render_prompts.send_colour_preview`, `standard_sizes`,
     `size_exception`, library tile sizes and the Wall Corner Unit. Saves
     of those fail until it's run.
   - Set the **Lift-up mechanism** rate (₹3,500 placeholder).
   - Fill **Looks like (for AI images)** on your own appliances (hob,
     fridge, chimney, sink).
   - For Make image on your laptop: `GEMINI_API_KEY=` in `.env`.
   - Check the fridge in the test design "sid" (a browser check may have
     turned it 180°).

1. **Re-run `supabase/schema.sql`.** Several new columns; saves fail
   without them. Re-run again after 3 Oct for the Installed/Lost stages
   (§69), and after 7 Oct **before switching sign-up on** in Supabase
   (§106: storage writes now need business membership), and after 8 Oct
   for the style-default and surface-tint columns and the surface
   library (§117, §119, §120: until then the library is empty and a style
   default or surface tint can't be saved; everything else works). Then
   `select public.refresh_starter_catalog('biz_default');` so new
   businesses get the library too.
2. **Lower the labour rate.** The ₹150/sq ft placeholder was set against
   the old small area estimate. Labour now bills on total cut-part area
   (a base unit went from 7.0 to 22.7 sq ft).
3. **Set an edge-banding ₹/m** on the rate card and **remove the
   per-sq-ft edge-banding row** from Labour & other charges, or edge
   banding is charged twice. The rate card warns.
4. **Check the placeholders**: HDMR 6mm back board ₹450/m², shelf
   supports & fitting ₹80, and board rates generally. Open quotes' board
   cost rose about 2.5–3× with real-area pricing.
5. **Freeze a new quote version** to get a saved cutting list. Older
   versions don't have one.
6. **Try "carcass only" depth** (Room Settings) and drag a cabinet; look
   at it in 3D.
7. **Compare one real job** with your carpenter (parts and sheet count),
   then confirm and lock Workshop settings.

## Unverified (built, not seen in a browser)

- §116: the corner fixed panel in 3D with a unit pushed into a real
  corner (geometry is tested; the look isn't seen).

- Most of §41–§67:
  - cutting-list screens and exports
  - Workshop settings lock
  - Cabinet Designer and its 3D preview
  - board and waste editors
  - project charges override
  - frozen cutting lists
  - all-versions dropdown
  - carcass-only dragging and 3D
  - board-thickness shutters
  - the diagonal carousel door in the preview

  (The printed PDFs and sheet drawings were checked as rendered images.)
- From earlier: the pendant `.glb` model (`fix_pendant_industrial`) and
  its orientation; the new appliance types' colours.
- No comparison yet against a carpenter's real cutting list or sheet
  count.
- Saved camera views and the move pad (§102, §103): "Save this view",
  the tilted walkthrough and the glide are not yet seen in a browser
  (maths and the panel are tested).
- Sign-up and separate businesses (§106–§107): verified against a local
  Postgres, not yet in the real Supabase. Needs: re-run `schema.sql`,
  `select public.refresh_starter_catalog('biz_default');`, then run
  `supabase/isolation_check.sql` (should say ALL ISOLATION CHECKS
  PASSED), then turn on sign-ups in Supabase.
- Not seen in a browser from 23 Nov: opening a side, the lift-up front,
  low handles in 3D, appliance snapping, Add wall cabinets above, the
  Inside choice on a placed corner, light Position and the corner L, and
  the finish photos and missing-photo warning in Make image. (Seen: the
  Room → Walls tick boxes, Hide walls in 3D, the Standard sizes card,
  the corner's front list, and the new download names.)
- Not seen in a browser from 18 Dec: patches, slab overhang and island
  seating, stools, the replace-list upload and front column, Settings →
  Fitting a wall, the fourth Getting started step.
- The design agent: smoke-tested through a real MCP client (read-only,
  test login); not yet driven by Claude itself; `save_design` not run.
- Image brief and Top view (§97–§105): the guide image was downloaded
  from a real design and used successfully by hand; the Top view was
  checked in a browser only on an empty design (3D top view with units
  not yet seen).

## Not built

Everything parked for after the first customers (self-serve sign-up,
real rates, shared catalogue, carpenter validation, appliance cutouts,
rectilinear rooms, CNC, Draco and others) is listed in
`docs/AFTER_FIRST_CUSTOMERS.md`, including what must be true **before**
customer #1 is onboarded by hand (starter catalogue copy, runbook,
two-business isolation check).

Near term: browser (Playwright) tests, after your end-to-end walkthrough.

## Blocked

Nothing. Production waits only on the carpenter *confirming* the
assumed settings, which is a check, not a blocker.

## Next

0. **UI/UX overhaul in progress** (`docs/UX_PLAN.md`). Built: theme (Premium A),
   app shell, Home, Customers, Production, Catalogue, Rate card, Workshop,
   Settings, sign-in; screenshot checks at 3 sizes (§68–§78). Design editor
   all four stages done (§81–§87): new frame, 3D wall elevation, cutting
   list, tool panels as picture tiles, inspectors with big swatches and
   front pictures, quote panel with pricing folded away, phone layout
   (bottom tool strip, sheet panels, More menu), present mode, 3D
   controls, and drag-to-place with auto-turn (§88–§91). The overhaul is
   functionally complete; the walkthrough follows, on the new UI.
   Unverified: drag on a real touch device.

1. **Your end-to-end walkthrough** (`docs/WALKTHROUGH.md`): a new kitchen from scratch, checking
   functionality and basic calculations (not rates). Anything found goes
   in `docs/ISSUES.md`.
2. ~~Merge `charges-and-cutting-list` into `main`.~~ Done 5 Oct 2026 (fast-forward, §1–§96 now on `main`). Next: host it (Cloudflare Pages, free `.pages.dev` address) and add the co-founder by hand.
3. Browser tests that script the walkthrough's flows.
4. The "before the first customer" list in `docs/AFTER_FIRST_CUSTOMERS.md`.
5. L-shaped / bi-fold wall corner units (not built; blind wall corners are).
7. AI images: Photographic v2 is the built-in prompt (done); 2K
   resolution parked in ISSUES.md.
8. Kitchen design agent: tools and MCP server built (§161–§165). PAUSED
   29 Dec by you. When resumed: connect Claude and design real briefs;
   then a test set of briefs from existing designs, scored by run_checks
   and price.
9. Onboarding (§166–§167), next candidates: an email to you on each
   sign-up (needs an email service, also wanted for Supabase's
   confirmation emails); businesses adding their own colleagues.
   Per-rate sample warnings: done (§168).
6. Tiling extras (§122): backsplash tiles starting at the counter (3D
   only; grout pricing and 2D tiles decided against, §123).

Open issues: one (`docs/ISSUES.md`): AI images draw small mosaic tiles
about twice too big; untried lever: 2K output. Fixed issues are logged in
`docs/ISSUES-FIXED.md`.
