# Decisions — index

**Read this, not the archive.** One or two lines per section of
`docs/DECISIONS.md`: the rule it set, and the trap or failed approach to
avoid. `DECISIONS.md` is the full, untouched archive with the reasoning
and bug stories. Open the matching `§` there when you work in that area.

**New decisions go in both places:** a full section in `DECISIONS.md`
(what, what was rejected, why, what broke), and one line here.

---

## Foundations (§1–§11)

**§1 Data model.**
- Layout contents are JSONB arrays on `layouts` (read and written whole).
- Ids are client-made `text` (a `uuid` FK broke the `quotes` table once).
- The table is `projects`, the UI word is "customer".
- `schema.sql` is idempotent and is the only migration mechanism.

**§2 Pricing.**
- `calculateBOM` takes one required `PricingContext`. Defaults priced hardware at ₹0, twice.
- Rate card: one row, no versioning. Frozen quotes carry their own snapshot.
- Quotes freeze; a revision is `version+1`. The unique `(project_id, version)` index catches double-clicks.
- There is no delete for quotes.
- Staleness is a content fingerprint (FNV-1a over all priced inputs), NOT `updated_at`, which fails in both directions.
- `fingerprintPricedInputs` is the single place the hash input is assembled.
- Surfaces: void → occupied → concealed → exposed.
- Openings and fixtures always print, even at ₹0 or when electrical is off.
- Countertop: one finish per layout, charge behind `priceCountertop`. A material choice is never shown without its price (Principle 10).

**§3 Cabinets.**
- Substrate, finish and front layout are separate axes.
- Snap: 2D push-out with a Z-check and a 0.5mm overlap epsilon. A per-axis push-out was tried and is wrong.
- Hardware is derived from fronts in one pass (`computeFrontBreakdown`). It was once read from a never-written field: ₹0 everywhere.
- `'mixed'` fronts are recursive, one level only.
- Three corner types. Only the carousel has the diagonal (cut 0.4).
- Tambour is a `FrontKind` with per-slot appliance checks.
- Cabinets never get a `modelUrl`; only knobs among handles may be meshes.
- Open bands get 5-panel shells with a `PLASTER_COLOR` liner.
- Sink cutout is a catalogue property, drawn as 4 boxes.
- The sink z-fight fix was tried 3 ways and reverted. Root cause: the catalogue row had height 0. Don't retry speculatively.
- Handles are their own table, per-unit or per-metre.

**§4 Openings.**
- `wallSegments` uses a coordinate grid. A 1-D sweep was wrong for overlaps.
- Overlapping openings are a hard error.
- Door swing checks obstacles too.
- Backdrop plane sits 0.6 m back at 2.6× size.

**§5 Lighting.** The longest bug history; read before touching `lighting3d.ts`.
- Removed fakes: automatic under-cabinet lights, and the shadow-casting sun.
- Fixture `decay=2`. `decay=0` was why lights lit nothing. Window daylight stays at 0.
- A `SpotLight.target` must be mounted in the scene.
- Fixture body is `toneMapped`.
- Environment Lightformers aren't occluded, so they're scaled/untinted per mode (`fixtures-off` 0.6).
- Strip banding is geometric: a 350mm origin standoff fixes it, more samples don't. `RectAreaLight` needs `RectAreaLightUniformsLib.init()` or renders black.
- Glow and output are two separate dials.

**§6 Interaction.**
- One `SelectionRef`.
- The overlap picker opens only on a real overlap.
- Never let a scanner match its own prose (the `usePickAt` guard).
- Overlap mute is per item. Global toggles only hide more, never un-mute.
- Floor and wall gap bands are separate.
- Dimension toggles are session-only.
- L-corner clearance: wall cabinets are excluded; the carousel zone is anchored at the diagonal's midpoint; zones are arcs, not boxes.
- Undo/autosave are debounced per edit signature.
- Quote export renders the FROZEN quote to PDF, uploads it to `quote-pdfs` (deterministic path, upsert), and opens a `wa.me` link.

**§7 Assets.**
- Unwired on purpose: the box-stack GLBs and `kitchen-sink.glb`.
- Albedo is sRGB, data maps are linear.
- No albedo substitute for missing maps.
- Swatch mm is the physical repeat (for tiles, the whole repeat).

**§8 Open questions from the code read.** All resolved or superseded:
- textures load lazily
- `stone-concrete` is 2:1
- derived and real normal maps don't stack
- the reclaimed-wood highlight is in the texture
- bare `tsc --noEmit` is a no-op; use `-p tsconfig.app.json`

**§9 Auth.**
- `business_id` and RLS on every table; `business_users` join table with a role; `super_admins` bypass.
- `business_id` is passed explicitly, never a DB default.
- Seed inserts carry `biz_default`, because re-running hit NOT NULL. `on conflict` doesn't suppress that.
- Composite cross-business FKs are an accepted gap.

**§10 Import/export.**
- The sheet's `id` column is the match key; blank = new.
- One atomic upsert per batch.
- A missing row never deletes; a `delete` column does (upsert and delete are two statements).
- Install SheetJS from its CDN; the npm build is vulnerable.
- `light_fixture_catalog` lacked 4 columns.
- Blank-id starter files create duplicates on re-upload.

**§11 shadcn/ui.**
- The `@/*` alias must also be in the root tsconfig, or the CLI writes to a literal `./@/` folder.
- Toasts on every action.
- `confirmDialog()` instead of `window.confirm`.
- Button has `whitespace-nowrap` built in: add `whitespace-normal h-auto` at long-label call sites; don't change the primitive.
- A mid-session install requires a dev-server restart.

## Pricing evolution (§12–§20)

**§12** Market rates.
- A hinge is priced per PIECE (₹450/pair → 225).
- Tandem box = the `channel` rate.
- Seed updates touch only rows still on the placeholder.

**§13** Material cost by area (an estimate), separate from the cutting list. `unitPrice`'s meaning changed. *Superseded by §42 (real area).*

**§14** Fabrication and others rates; cost basis vs selling basis; the margin idea. *Margin placement superseded by §15.*

**§15**
- `unitPrice` is decorative: never read by `calculateBOM`.
- Margin is distributed into every displayed line, so the lines sum to the total.
- Margin is per PROJECT (`layouts.margin_percent`), not on the rate card.

**§16**
- Quote toggle and margin sit at the top of the sidebar.
- Errors and warnings use `Alert`; amber is a className on `default`, not a new variant.

**§17** First-run checklist.
- "Done" is computed from real state, never a flag.
- Dismissal is per business, in localStorage.

**§18**
- Inspectors and toolbars use shadcn Select and Checkbox.
- Radix `Select.Item` can't take `""`; use a `'__none__'` sentinel.

**§19** Glass doors, priced per sq ft by tint (`glassRates`).

**§20**
- Glass is allowed on single/double door, drawers and open shelf.
- Fixed: glass area was double-charged as board and finish.
- A clear-glass door shows a sealed carcass behind it. That's a known open design question.

## UI, library and checks (§21–§34)

**§21** Inventory and import grids moved to shadcn controls. A control's type is never changed during a mechanical conversion.

**§22**
- Consistency scale written down (`PRINCIPLES.md`).
- Keyboard: Delete, Escape, arrow nudge; gated to the canvas view; `nudgeFootprint`.

**§23** Pantry is a real `ModuleType`. `frontLayout` doesn't survive Excel, so a type was needed. Every `ModuleType` enumeration site must be updated; some aren't compiler-enforced.

**§24** Kitchen checks are advisory.
- Use `nearestWall` (by centre), not `isAgainstWall` (by edge). The edge test caused phantom aisles at corners.
- Landing-counter gap tolerance is 150mm, not 60.

**§25** Gola/edge profile on a trolley goes vertical (it's a FrontKind property).

**§26** Manual gola orientation override, for doors only.

**§27**
- Rectilinear rooms deferred (15–20 files).
- Added fridge, microwave, dishwasher and water-purifier types.
- Stale comments corrected in place.

**§28** Present mode is a new screen. The plan is made read-only with a `pointer-events-none` wrapper. The price reveal is a deliberate act.

**§29** Visual assets.
- Verify current state before doing a stale brief.
- HDRI combined with Lightformers.
- Metal textures on the sink and chimney fallbacks.
- Pendant GLB wired.
- Seed `on conflict do nothing`, never `do update`.

**§30** Present-mode breakdown mirrors the sidebar's rows, including zero-capable ones.

**§31** Issues files: trust neither a filename nor a list's shape; check each item against `ISSUES-FIXED.md`. Got it wrong twice in one investigation.

**§32**
- Fridge work-triangle legs (max distance only).
- Cmd+C / Cmd+V duplicates.
- Cabinet reach vs room walls.
- One `DesignAlertsPanel`, filtered by selection.

**§33** Door swing is a true sector, overlap-tested with SAT.
- The epsilon comparison was backwards; adjacency is now a test case.
- One shared `carouselDoorArc` / `winningReachRow` for both the drawing and the check.

**§34** `sent_at` records the first WhatsApp share only. "Freeze & send" was renamed: it never sent anything.

## Charges (§35–§40)

**§35**
- Area pricing is permanent (Principle 2).
- `sheetWasteFactor` is seeded at 1.
- **Nothing reachable from `PricingContext` may be generated non-deterministically on load.** Random ids made every quote stale.

**§36** Project lump sums at the typed price, no margin. *Superseded by §39.* The invisible Save button was fixed with a sticky bar.

**§37** "Others" is one list with a per-row basis (sq ft / cabinet / lump sum). A rate-card lump sum is a marked-up cost charged once per project.

**§38** Labour is the first two rows of that list (fixed ids). The `showOnQuote` tick only changes presentation. Old labour columns are written as 0 so deletion sticks.

**§39** A project can override the whole list (`layouts.charge_rates`; undefined = follow the business). `applyMargin` per row. Margin = (cost − unmarked) × %.

**§40** "Add margin" tick on the rate card too; both lists are identical.

## Cutting list and boards (§41–§54)

**§41** The carpenter's convention became `construction_settings`, with every alternative selectable and an "assumed" banner until confirmed. Half-mm rounds DOWN (a doubled half-mm made doors 1mm too wide). *"Never priced" is superseded by §42.*

**§42**
- Board lines (material × thickness × ₹/m²).
- Per-panel `PanelSpec`: catalogue default, cabinet override.
- **Board priced on real cut-part area.**
- Construction is a priced input: required in `PricingContext` and fingerprinted.
- Material cost rose roughly 2.5–3×.

**§43**
- Workshop settings page.
- Rails vs full top belongs to the cabinet (`topStyle`).
- A board line in use can't be deleted (`boardUsage.ts`).
- Only priced boards are offered.
- The rate card draft merges a board added elsewhere.
- Never run Prettier.

**§44**
- Cabinets pick a board line (`carcassBoardId`).
- **Adding a board never moves an existing cabinet.** The fallback is the legacy 18mm line, not the thickest.
- Principle 12: workshop settings are optional.

**§45** Cabinet Designer.
- Draft until Save; `normalizePanels` / `samePanels`.
- `updateCabinets` is one undo step.
- The Designer has its own Back slot; reusing `previousView` caused a loop.

**§46**
- Key loading on `session.user.id`, never on `session` identity (it reloaded the catalogue on every tab focus).
- The 3D preview draws the actual parts from `CutPart.boxes`.

**§47**
- Depth convention setting (`depthIncludesFront`).
- Rails follow the top's corner rule.
- Confirmed settings lock.
- Edge banding only on customer-facing edges.

**§48** The cutting list is never edited directly. Changes go upstream: extra shelves (`extraCount`), extra parts, loose parts. The shelf rate became "supports & fitting" ₹80, fixing a §42 double charge.

**§49** Nesting: Jylänki guillotine (panel-saw-cuttable), all rules × orderings. Kerf, trim, grain. An oversize part is reported, never dropped.

**§50** Dimension lines on the sheet drawings. A thin strip gets a compact label. Render to an image and look before shipping.

**§51** One measured waste factor; every sheet counted in full.

**§52** Sheet sizes per board line (`sheetSizes`). Choice rule: fill, then finish on the smallest size that fits.

**§53**
- Waste mode: approx (one factor) or calculated (per board, measured live by `measuredBoardWaste`, cached).
- Calculated mode equals the true sheet cost exactly.

**§54** **A whole-row upsert from a partial source must merge onto the stored row.** The Excel re-import wiped fronts, handles, panels, boards and extra parts; all importers were fixed.

## Tests and production detail (§55–§67)

**§55**
- Vitest, tests beside the code.
- Prices are pinned to the seeded placeholders on purpose.
- Re-adding an old bug proved the tests bite.

**§56** Drawer boxes, tandem or wooden. Runner length is automatic; deductions are Workshop settings. A 3-drawer unit gained +₹1,462 of board.

**§57**
- Fronts are cut from the carcass board by default.
- `stockKey` decides the sheet stack.
- Grain is fixed only for pre-laminated patterned fronts.
- A drawer front replaces door area; drawer boxes add board.

**§58** Edge banding ₹/m on exact metres. Default ₹0, to avoid a double charge with the old per-sq-ft row; the rate card warns if both are set.

**§59** Per-sq-ft charges (labour) bill on TOTAL cut-part area plus glass. Base unit 7.0 → 22.7 sq ft; the ₹150 placeholder needs lowering.

**§60** The cutting list is frozen with each quote (`quotes.cut_list`; boxes dropped; groups rebuilt on thaw). The sheet layout is recomputed, so the parts are what's guaranteed.

**§61** Depth convention everywhere.
- `effectiveConstruction` (project override) is the one resolver.
- `physicalCabinet` grows the FRONT only.
- Drag reads physical and writes stored.
- Editors and pricing keep stored cabinets.

**§62** Corner carousel's real parts:
- returns and two backs
- pentagons priced on their bounding rectangle, with diagonal banding (`extraEdgeBandMm`)
- a 503mm diagonal door (`PartBox.rotY`)

**§63** Glass order sheet (`CutList.glass`), frozen too. The thickness column is left blank.

**§64** Cutting list PDF and part labels (24 per A4). jsPDF Helvetica can't print ₹, arrows or ⟲.

**§65** Shutter thickness comes from the fronts board everywhere (`frontThicknessMm`). Edge-banding tape thickness isn't needed; the carousel simplifications are kept.

**§66** Screen tests (RTL + jsdom, `resetStore`). **A control that only appears in the right state is a control nobody finds.** The frozen-list dropdown is now always shown, and the page loads quotes itself.

**§67** All frozen versions are on the quote, each with its PDF and cutting list. WhatsApp share stays on the latest version only.

**§68** UI overhaul's theme ("Calm workshop") lives in `src/index.css` tokens, incl. new warning/info/success. Rebuilt screens use tokens, never raw greys/hex or text-[11px].

**§69** Pipeline gains Installed and Lost (reason required by the `StatusChange` type). New project columns are written only by `lib/customers.ts`, never `projectToRow`. A changed constraint must be dropped and re-added in `schema.sql`.

**§70** App shell + Home + Customers + Settings built. Pipeline rules in `lib/pipeline.ts`. Card menus are flat (submenus close in jsdom and are fiddly on touch). `businesses` RLS was off; fixed.

**§71** Catalogue = `CatalogueSection` frames, most-used-first order, help behind "How this works"; sidebar sub-list with scroll-spy; cutting list reachable from a customer card.

**§72** Production page (approved + in-production jobs; cutting list, install date, move along). Named Production to avoid clashing with Settings → Workshop. Cabinet Designer needs a scope banner when rebuilt.

**§73** Premium A applied (dark forest sidebar + brass, shadow-card, eyebrow headers, material photos on design cards). Sidebar: Home · Customers · Production · Catalogue · Rate card · Workshop · Settings; phone uses More.

**§74** `npm run screens` = Playwright photos of every shell page at 3 sizes, using a separate read-only test login (`.env.e2e.local`). Sign-in screen redone in Premium A, checked by screenshot.

**§75** First screenshot pass. Phone overflow had 4 causes (unsized grid, fieldset min-width, fixed grid columns, non-wrapping buttons); overflow is now asserted on every screenshot. Customers board columns are fixed 280px and scroll.

**§76** Catalogue = read-only lists + one `EditPanel` (slide-over / full-screen on phone) for every section; shared `CatalogueKit` + `useItemEditor`. Dropdowns need `h-11!`. Duplicate handles/cabinets found in data (not deleted).

**§77** Rate card = 5 SectionCards (general SectionCard from §71), roomy rate rows, charge and board cards (`NamedAmountList comfortable`; sidebar stays compact), one floating save bar.

**§78** Settings → Business renames `businesses.name` (new RLS update policy). A refused RLS update returns 0 rows, not an error, so the code checks the rows.

**§79** Waste factor = board cost only (area × rate × factor); live example on the rate card. Workshop page = SectionCards + option cards whose examples are cut by `cabinetCutParts`.

**§80** Duplicates merge: same normalised name + same kind; move references (designs fresh, open design in memory, catalogue rows) THEN delete; frozen quotes untouched; groups with differing copies flagged. Rate card/Workshop full width.

**§81** Design editor stage 1: `DesignEditor` frame (top bar with Plan/3D/Elevation views, rail with one tool panel, measured plan size shared by all layers, inspector-or-quote right panel, bottom bar with checks/undo/total/Finalise). Old toolbars/inspectors reused until stages 2-3.

**§82** Editor top bar z-40 (Room pop-up was under the quote). Elevation embedded and sized. 3D wall view = `Room3DCanvas wallView` (camera across the room, wall behind hidden).

**§83** Cutting list page redesigned (sticky header with Excel/Labels/Print, view switch, stats strip, board SectionCards, chip cabinet refs). Editor shows a Cutting list icon below lg.

**§84** 3D wall view = only that wall + items against it; neighbour-wall corner pieces as grey ghost blocks (`lib/wallView.ts`). Quote panel toggle in the editor. Cutting-list buttons labelled as downloads.

**§85** Editor stage 2: Cabinets as picture tiles (`CabinetThumb`, front drawing filled with the finish), Appliances tiles, Pillars preset tiles + custom form, other panels restyled.

**§86** Editor stage 3: cabinet inspector (quick actions, big finish swatches, front picture tiles, alerts folded); quote panel pricing fold (closed = Selling), margin note only in Cost view, stacked cabinet rows.

**§87** Editor stage 4: phone top bar (Room icon + More menu), tools as bottom strip, panels as bottom sheet; Add part button.

**§88** Room button toggles; plan display ticks moved to their own Show button (checks button = problems only); cutting-list download caption replaced by a download arrow on each button.

**§89** Present mode restyled, price as right-hand panel; plan origin centred in computeRoomScale (tested); plan display button renamed "Guides".

**§90** 3D controls restyled ("Look from"; 360° tools + calibration in one fold); 3D overlay and 360° viewer restyled; fix: editor main lacked min-h-0, squashing the phone tool strip in 3D.

**§91** Drag to place from Cabinets/Appliances/Pillars tiles: preview outline with front edge; auto-turn to face the room within depth (≥600mm) of a wall; cabinets snap in physical size then convert to stored (§61); touch = hold or sideways move. lib/placement.ts tested.

**§92** Elevation drawing: running dimension chains outside the drawing (base/wall runs, heights, overall, gaps amber; lib/elevationDims.ts, tested; cabinets keep widths under a straddling hob). 3D wall view: neutral backdrop, 20° lens, corner ghosts clipped to the corner, no ceiling pendants, shadow key light, phone fills height. 3D floating inspector only in Present mode.

**§93** 3D wall view backdrop picked to contrast: area-weighted perceptual lightness of units + uncovered wall (lib/backdrop.ts, tested); ≥0.78 → dark backdrop, else light.

**§94** Quote PDF business profile from the businesses row (was .env): phone/logo/GSTIN+show_gstin columns, Settings → Business with logo upload (own-folder storage policy) and header preview; GSTIN check-char validation; PDF embeds Plus Jakarta Sans subset for ₹ (falls back to Helvetica/Rs.); branding is current, not frozen.

**§95** Sidebar business mark shows the uploaded logo on a white tile; initial as fallback (also on image error).

**§96** Customer notes: optional box on New customer, Notes/Add notes in the card menu (dialog), first line shown on the card; updateCustomerNotes checks zero-row RLS refusals.

**§97** Image brief (3D view button): PNG of the current view + `kitchen-render-brief/v1` JSON (`lib/renderBrief.ts`) with mm boxes, per-wall left-to-right order, finishes, fronts, appliance relations, openings, lights, camera, counts, `notInThisRoom`, and generated instructions/prompt/negative prompt. Physical cabinets; no customer data or prices; snapshot rendered on demand (no preserveDrawingBuffer), editor markers hidden.

**§98** Image brief's reference is now ONE four-wall elevation sheet (`lib/elevationSheet.ts`, SVG→PNG via `lib/svgToPng.ts`) drawn from the brief: real fronts and handles, counter, appliances as shapes, openings, hatched pillars, neighbour corner sides; labels outside, no colour. Never draw what the data doesn't say (fridge split, bowl depth). 3D still is opt-in. `referenceImages[]` replaces `referenceImage`.

**§99** Top view: elevation tab's wall picker gains **Top view** (Drawing = `PlanTopView`, the exported plan SVG; 3D = `Room3DCanvas topView`, orthographic, north up, `up` −Z). Sheet is 3×2 (plan + key, four walls). Stored `'in-left'` = hinge at the wall's START = your RIGHT on south/west: brief records `door.hingeSide` as faced (`hingeSideFacingWall`). No duplicate SVG attributes (browser won't load it).

**§100** Condensed prompt: `imagePromptCondensed` (≤200 words, fixed order, materials grouped by run, no refs/mm/brands; whole optional sentences dropped over the cap) alongside the full `imagePrompt`. Negative prompt = generic terms + `notInThisRoom`, deduped, comma-free phrases, never `'island'` generically. The JSON is export-only; nothing in the app reads it.

**§101** Leonardo: Phoenix has NO edge/depth guidance (SDXL-only, preprocessor 19/20), so structure lock = Vision XL + PhotoReal v2 + Alchemy + Edge to Image `strengthType: High`, 1024×576 (Alchemy ≤1024). No "INTERIOR" preset; no "octane render". Guide image = `renderStructure` line render of a STANDING camera (textured still dropped). `-leonardo.json` has ready bodies; nothing calls the API (key must be server-side).

**§102** A camera is a saved VIEW: optional `pitchDeg` (+ up) and `fovDeg` on `CameraNode` (JSONB, no migration). Height/Tilt typed in the Cameras panel (commit on Enter/blur, clamped — never per keystroke). 3D "Save this view" stores heading/tilt/lens via `lookAnglesFromDirection` (same 'YXZ' order as drag-look; round-trip tested). Leonardo pack = guide + JSON only (depth map was uploaded by mistake).

**§103** Cameras panel move pad: hold Forward/Back/Left/Right/Up/Down to glide the picked camera (camera-relative, 300/200 mm/s, clamped in the room); rAF loop on pointer down/up with capture; one undo step per press via the store's signature debounce. Walkthrough effect split: moving re-targets position without resetting an unsaved look-around.

**§104** First Leonardo run (Lightning XL, Edge High): exact geometry but drawn "stitched" edges and lost colour. Request now Edge `Mid`; `LINE_ARTEFACT_TERMS` lead the negative; `promptShort` (≤400 chars, colours first) + `negativePromptShort` (≤300) for the free plan; full `prompt` capped at 1,500 chars (Leonardo's box limit, paid plans too). Prose fixes: a/an by sound ("an RO"), acronyms kept, sizes stripped from labels, no repeated finish words. Next lever, untried: a shaded clay guide.

**§105** Tried Leonardo (Lightning/Flux), Gemini, Qwen on one design: only Gemini (JSON + guide image) kept layout and look. One "Image brief" button, no model named: at a camera → `-guide.png` line drawing + JSON; free orbit → plan/walls sheet + JSON. Leonardo code removed (kept on branch `leonardo-pack`); short prompt/negative now model-neutral in the brief.

**§106** Sign-up with APPROVAL: "Create an account" makes a login only; no business → "Waiting for access" screen; you link them in SQL (`docs/DEPLOY.md`). No browser path to create/join a business (no insert policies). Fixed a hole first: storage uploads/overwrites in 3 buckets needed only a login — now need `current_business_id()`. Re-run `schema.sql` before enabling sign-ups in Supabase.

**§107** Separate businesses: `approve_new_business(user)` (SQL editor) creates a business and COPIES the master starter (`biz_starter`, filled by `refresh_starter_catalog`) in; ids `<biz>:<orig>`, cabinet finish/handle remapped. Each business saves its own default and goes back to it (edits reset, deleted return, added kept). No super-admin bypass in the app's RLS. Storage writes only in `<business_id>/`. `supabase/isolation_check.sql` proves it (rolls back); verified locally, must be run in real Supabase.

**§108** 3D "hang" measured (real design, prod build, writes blocked): first 3D open froze ~4 s compiling shaders (`onFirstUse`), idle 3D burned 26% CPU (60fps loop), reopening rebuilt everything. Fixes: `frameloop="demand"` + `invalidate()` (camera ease, exposure, late textures; hotspot pulse 3 s), `compileAsync` warm-up behind "Preparing 3D…", editor 3D tab kept alive (`active` → frameloop never). Idle 26%→3%, reopen 0.67 s→0. CLAUDE.md was wrong: the React Compiler is NOT enabled, only its lint rules.

**§109** The 360° viewer opened facing the opposite way: the capture centres the image on south (+Z) and the viewer opens on the centre. `panoramaStartView(heading, tilt)` gives it the start yaw (heading + 180° with the default mirror); all three viewers pass the camera's heading and tilt. No re-capture needed. Black top of 360° photos = a transmissive glass material breaking the cube render; capture now turns transmission off for the shot and hides camera markers; ceiling always drawn. Model addresses must end in .glb/.gltf (`lib/modelUrl.ts`).

**§110** Move pad on the 3D view: at a camera it moves the camera; in free orbit it glides the view (forward level, camera + orbit target together; `orbitMove`/`applyOrbitStep`, OrbitControls `makeDefault`, `invalidate()` per step). Sink countertop cut already exists — needs the sink row's cutout size.

**§111** New appliance models were 15–25 MB (≈290k triangles, 3–4k PNGs); `gltf-transform optimize` (meshopt + WebP 1024 + gentle simplify 0.3/0.0003) → 0.84–0.86 MB (faucet sink 4.2 MB, won't simplify). Harder simplify dented the shading. No Draco (CDN decoder). Recipe in `public/models/README.md`. Three duplicate .glb copies in `supabase/` untracked + ignored.

**§112** Gemini Flash Lite painted the refs (C3, O1…) onto the image. Instructions now open with "NEVER DRAW ANY TEXT… codes are for your reasoning only"; full prompt and negatives forbid letters/numbers/labels/codes; short negative leads with "text or labels". Heavier model for customer images.

**§113** Image brief at a camera adds `-colour.png`: the 3D view, same camera and size as the line drawing (aligned pixel-for-pixel), as a placement reference for which finish goes where; the brief says not to copy its CG look. To A/B against line + JSON only.

**§114** Camera route brief has NO codes (`refs: false`: descriptions and counts in all text; `withoutRefs` drops `ref` fields) — a light model painted them. Instructions open with a per-design "ADD NOTHING" list (bare counters, walls/backsplash, only the placed lights, no sockets, no window scenery), mirrored in the negatives. Shortlist: ChatGPT (most photographic, invents styling) vs heavier Gemini.
**§115** Overlap chooser waits out the double-click window (it was catching the 2nd click, so a sink unit couldn't be double-click-turned); double-click turns the SELECTED item if inside it (`rotateTarget`). Inspector floats as a 56px tab when the Quote panel is closed (hover/tap opens, plan never reflows). Hex box keeps its own text; `parseHexInput` accepts no-#/3-digit.
**§116** Blind/magic corners: `cornerPanel {side, widthMm}` = fixed false-front panel where the meeting run sits; doors fill the rest, hinged away. Applied in `cabinetFrontBreakdown` (3D, quote, cutting list "Corner fixed panel"). Fitted on placement (`lib/cornerPanel.ts`: meeting run's physical depth, else the kitchen's usual base depth — not the unit's own 900); inspector None/Left/Right/width/Fit to corner; never refitted on load. Swing = door part only; a corner unit and the run at its panel aren't flagged for crossing paths (box hits still are).
**§117** Style defaults business → kitchen → cabinet (finish, colour, handle, board; base/wall/tall, tall = base until set). COPIED onto cabinets (on placement; on change, cabinets on the old default move, hand-set ones are offered), never inherited. Stored OUTSIDE priced objects (`layouts.style_defaults`, `construction_settings.style_defaults` columns) so a default can't stale a quote. Re-run schema.sql.
**§118** Quote panel starts closed (so the slim inspector tab works from the start). Style colour DRAG bug: "old default" came from the drag-start render, so cabinets stuck on the first drag colour; now read from the store per change. Fixed panel extended to WALL cabinets (meeting run = wall cabinets at overlapping height; auto on placement only where a run really meets it; fallback depth 350). Catalogue's "Back to <customer>'s kitchen" floats bottom-right.
**§119** Countertop slab = a finish whose TYPE is Granite/Quartz/Marble/Sintered stone/Solid surface/Compact laminate (`isSlabMaterial`); Surface Polished/Honed/Leather stored as the finish's gloss values. Surfaces → Countertop is a swatch picker with ₹/m² (slabs first; "Show all finishes"), plus a slab tint (`layouts.countertop_color_override`, re-run schema.sql). Switching = changing it there; saved alternatives declined.
**§120** Room-surface library: 54 CC0 ambientCG textures (tiles, wall tiles/mosaic, marble, granite, terrazzo, travertine, onyx, wooden flooring, microcement, plaster, brick) at 512px, real sizes (plain tiles scaled to 600×600), + 8 paints + 5 "(add your photo)" Indian-stone placeholders; seeded in schema.sql, prices placeholders. Type decides floor/wall/ceiling (`SURFACE_MATERIAL_TYPES`). Surfaces rows open a library picker (chips, search, ₹/m², custom shade). Tints: `floor_/ceiling_color_override` columns, `Wall.colorOverride` (add new wall fields to normalizeWalls). Next: tile size + grout.
**§121** three.js doesn't recompile a material when a map goes null↔texture (and React reused one material across the slab's two branches): slab drew white/black. Every optional-map material is keyed on `textureSetKey(textures)`. Countertop uses the shared library picker (chips by stone).
**§122** Floors/walls "laid as tiles": size, straight/offset, grout width+colour (`floorTiling` column, `Wall.tiling`). Tile PHOTOS rescale (needs `surface_finishes.tile_width_mm/height_mm`, set in Finishes, seeded for the library); seamless finishes get a drawn grout plane (`GroutOverlay`, aligned from the corner, continuous across wall pieces). Re-run schema.sql.
**§123** `priceSurfaces` (column `price_surfaces`): floor/walls/ceiling charged only when on, like the slab; unset = charged (no quote changes). Quote shows "not charged · ₹X if charged". No grout cost (tile rate includes it); backsplash behind units already uncharged; tiling 3D-only.
**§124** Model addresses: a leading `public/` or `/public/` 404s (public/ is served from root), so the fallback box was drawn. `servedModelUrl` strips it on load; `modelUrlProblem` flags it. `sink-topmount-double.glb` is a box placeholder; use the black single-bowl sink; a real double-bowl model is missing. Photo-like camera: ~1500 mm, tilt 0°.
**§125** Cabinet Finish = compact row opening the shared library (`SurfaceFinishPicker` 'cabinet': chips by type, colour inside). Selection shortcuts ignore keys from dialogs/menus (Escape closed the window AND deselected). Sink cut-out size lives on the sink's catalogue row.
**§126** Sinks: fitted UNIFORMLY (tap upright), catalogue height = bowl depth (200 default), and a sink resting on a counter cabinet is drawn dropped to counter top − bowl depth (`lib/sinkPlacement.ts`). A model with height 0 keeps its proportions instead of vanishing (the real cause of the old reverted sink offsets). New sink GLBs optimised and committed; old names kept (catalogue rows use them).
**§127** Image brief: with a colour preview attached, `REPHOTOGRAPH_RULE` in instructions + prompts ("a rough 3D draft to RE-PHOTOGRAPH, not to edit/upscale"; Banana copied our render). Bare/Styled choice (`styling`): Styled allows only `STYLED_PROPS` + soft greenery outside; negatives follow. Round 3: Flash Lite best; OpenAI without the colour image invented materials.
**§128** "Brief + other views (N)": ONE image from the main camera (always the first camera); other cameras' colour views attached as `context-view` (rendered off-screen, `ViewFns.fromCamera`) with a ONE IMAGE ONLY rule. Replaced a per-camera series (user wanted one image, not several).
**§129** Help assistant: `HelpPanel` (sidebar/More/editor "?"), streams from `/api/help`, a Cloudflare Worker (`worker/`, `run_worker_first: ["/api/*"]`) that checks Supabase sign-in, adds the guide + current screen, and calls an OpenAI-compatible model (RunPod vLLM; local Ollama via the Vite dev relay). The RunPod key lives only in Worker secrets. Setup: DEPLOY.md.
**§130** Customers → … → Edit details (`updateCustomerDetails`, four columns only). Quote discount `layout.discount` {percent|amount} off the selling price after margin (`discountRupees`: clamped, whole rupees); grandTotal = what the customer pays; Subtotal/Discount/Grand Total lines in panel, Present, PDF; Cost view shows what's left, warns below cost. Re-run schema.sql. Help button floats in the editor too, beside the right panel. Guide gains "Facts you must get right".
**§131** RunPod's first reply: 200, no text. Relay now reads non-streamed/wrapped replies and says what arrived instead of a blank; keep_vars (deploys wiped dashboard vars) and observability (preview logs) in wrangler.jsonc.
**§132** Make image: brief + pictures → /api/render → Gemini (GEMINI_IMAGE_MODEL, default gemini-3-pro-image; was -preview until 1 Jan 2027) → preview, saved to renders bucket + design_renders. Image-brief downloads + Usage page: super admin only. Limits (images/tokens × day/week/month, IST) per business with defaults, enforced by security-definer usage_check/usage_record called as the user; fail closed. Admin functions are §107's one narrow exception (names + numbers only).
**§133** Forgot password? → resetPasswordForEmail (redirectTo origin; never says whether the account exists) → link → Set a new password (updateUser) before the app. Recovery read from the URL at load (event can fire before subscribe). Needs Supabase Redirect URLs; built-in email only reaches team addresses.
**§134** Usage page for everyone: "Your usage" (my_usage_status(), own business only, DB clock) with used-of-limit bars and a straight-line projection (lib/usageProjection.ts; IST periods; <1 h counts as 1 h). Admin sections stay super-admin only. Re-run schema.sql.
**§135** Gemini 'User location is not supported': from India the Worker ran in SIN or HKG at random, and HKG is refused. Targeted placement didn't apply. Fix: GeminiProxy Durable Object (locationHint enam) makes the Gemini call; only forwards to Gemini.
**§136** Usage → Businesses → Images: one business's AI images (customer · design, date, camera) via admin_business_renders (super admin only; names joined, max 500).
**§137** Prompt lab: render_prompts (platform table, ≤5, one production, ≤3 reference photos in prompt-refs) — opening/closing/brief on-off; super admin Prompt picker + See prompt in 3D, Compare in Images; businesses use production (fallback built-in). design_renders.prompt_name.
**§138** Public demo: businesses.is_demo; all write policies use current_business_id_for_write() (null for demo); usage_check turns AI off; app answers writes locally in demo mode (lib/demoMode.ts), banner; seed_demo_business(demo, source) copies and resets sample data with id renaming.
**§139** Image brief says what's designed in drawable words: lights by mount ("LED strip under <cabinet>"; no self-contradicting "no strips" rule), tile size in words (tileSizeMm; six library tile sizes measured), finish photos attached to Make image (≤6 finish-swatch refs, 512 px, within the 14-picture limit; a failed photo warns), handles by physical look + "No other handles", walls "one unbroken field… no sockets", "eye-level" only at 1.2–1.75 m.
**§140** Downloaded AI images are named design-camera-prompt-styling-date-time (renderFileName); fetched to a blob because <a download> is ignored cross-origin; falls back to opening in a new tab.
**§141** Appliances carry `appearance` (catalogue "Looks like (for AI images)", Excel column; library rows seeded) → brief line "Appliances look like this…, unbranded"; fallback to colour preview. Prompts get "Send the 3D colour preview" (render_prompts.send_colour_preview). Sockets allowed: ≤2 plain plates on the backsplash (user's choice).
**§142** A downloaded sheet must upload unchanged with no errors: tidyModelUrl strips spaces and a public/ prefix on load/save/export/import; appliance unit_price allows 0; roundTrip.test.ts proves all five sheets.
**§143** Prompt picker lists each prompt once, the production one marked "· used by businesses" and chosen by default (the separate "production" entry always duplicated one). Local Make image reads GEMINI_API_KEY from .env too (no VITE_ prefix, never bundled); clear message when missing.
**§144** Bare images: a soft, blurred, overexposed view through the window (user chose b), no sharp buildings or trees; negative "sharp detailed view outside the window". Same test showed the colour preview helps (without it: bigger mosaic, steel tap); keep it on.
**§145** Tile size also as a count: "about 17 rows of tiles in the 610 mm between the counter and the wall cabinets" per tiled wall (tileRowsLine; laid size wins); v2 drew 35 mm hexagons ~70 mm from words alone.
**§146** Open sides: `Wall.open` (Room → Walls, untick a side). lib/openSides.ts is the one rule: no openings (kept for re-closing), zero area, no quote line, dashed in plan/exports, not built in 3D, brief says "NO wall … opens into an adjoining room"; check for unit backs showing. Plus a view-only 3D Hide walls N/E/S/W toggle; captures restore all walls first.
**§147** Standard D×H per business for base/wall/tall (construction_settings.standard_sizes; defaults 600×850, 300×700, 600×2100); corners follow base height, depth exempt. Catalogue → Cabinets lists cabinets off the standard with Use standard / Keep as exception (cabinet_catalog_items.size_exception, carried through Excel re-import). New cabinets start at the standard. A warning, not a lock.
**§148** Corner unit "Inside" on the placed cabinet: Shelves / Magic corner / Carousel / Cylinder trolley (lib/cornerInside.ts → corner-blind/magic/carousel, cylinder = corner-blind + one trolley front; no new rate or module type). Trolley front was already offered for corners (code + browser); not reproduced.
**§149** Wall-cabinet door handles near the bottom edge (knob/bar low, profile on the bottom). Lift-up flap front (one top-hinged panel, handle on the bottom edge, new "Lift-up mechanism" rate ₹3,500 placeholder; old cards get the placeholder, not ₹0). False front label "(fixed panel)". "Wall Corner Unit" seeded. defaultRateCard deep-copies (shared nested objects were mutable).
**§150** Appliances snap flush to same-height neighbours (snapApplianceFootprint; chimney between wall units, hob ignores uppers). "Add wall cabinets above this run" on a base unit: bottom height asked (1500), one wall unit per base unit on that wall at standard D×H, skipping the hob, windows and occupied space, styled like a placement.
**§151** Cabinet lights: LightFixture.edge front (near you, default) / back (near the wall), under or top faces; a front strip under a corner unit adds a second leg along its open side (secondRun), drawn in 3D and plan and priced for both lengths; brief words follow.
**§152** carriesCountertop(item): a base-type unit hung on the wall (e.g. a base corner used as a wall corner) has no slab: not priced, not drawn, not briefed ("hung as a wall unit"). Colours: saturated ones are "vivid", not "dark"; the hex goes beside the words; a recoloured finish reads "custom colour on <finish>".
**§153** Saves are conditional: the layout is written only if its updated_at still equals the version this screen loaded/saved (DesignChangedElsewhereError otherwise, nothing written, autosave stops, red bar with Reload the latest). Fixes a second open copy (tab, phone, live vs localhost) overwriting a newer design.
**§154** BUILT_IN_PROMPT = Photographic v2 (the tested winner); other saved prompts removed by the user on the Prompts page.
**§155** Design agent: own tool, local MCP server, test set from existing designs (user). cabinetFromCatalog shared by toolbar and agent; fill_run lays catalogue modules along a wall from a left offset, code does rotation/position, stops with a reason on overflow, clash or a covered window.
**§156** Delete customer (card …) only when they have no frozen quote; removes their AI images, layouts cascade. A trigger (refuse_delete_quoted_customer) refuses deleting a quoted customer in the database too.
**§157** Cabinets panel: "Wall cabinets above all base runs" (every wall at once, wallCabinetsAboveAllRuns) and a Corner filter chip; the per-run copy moved under the inspector quick actions.
**§158** Patches (layouts.surface_patches): a rectangle of another finish on a wall/floor/ceiling, priced on its visible area (minus openings and items in front), taken off the surface, own quote line; 3D layer cut around openings; Surfaces → Patches with a Backsplash preset; in the image brief and elevation sheet.
**§159** slabOverhang per side (as you face the unit; 20 mm default) via lib/countertop.ts for 3D and quote (old formula when unset). Islands: free-standing countertop units grouped; "Seating overhang on this island" (300 mm on free backs); checks for a bare back and <1000 mm walkway; brief mentions knee space.
**§160** Stools and chairs as appliance types (library seeded; priced only when "Charge for stools and chairs" is ticked, layouts.price_furniture); seat-and-legs 3D; "Add stools along the seating side" (one per 600 mm, under the slab, stool chosen by seat height); seat-height check; brief no longer says "no stools" when there are some.
**§161** Agent tools beside fill_run (src/lib/designTools): list_catalogue (short rows, ids only), create_room (open sides, openings from the left), place_appliance (on a wall, or centred on a host; chimney backs onto the wall; host exempt from clash), run_checks (the editor's own collisions + checks), price (calculateBOM, "estimate, not a quote"). Pure; the MCP server saves.
**§162** Standard inventory (scripts/generate-standard-inventory.ts → claude-reads/standard-inventory/*.xlsx): uniform sizes, width ladder, no duplicate (type, front, width), verified by the app's own parser. Cabinet sheet gains a `front` column (codes; blank/unchanged keeps the stored front); blank finish = first finish; "Replace my whole … list with this file" deletes rows not in the file (off by default).
**§163** Fitting a wall (lib/fitWall): exact → filler ≤ fillerMaxMm → one custom-width unit within the business's range (fewest units first). Rules per business (construction_settings.fit_rules; Settings → Fitting a wall; a Getting started step; defaults 100/300/1000). Agent fit_run uses it via fill_run (custom `{id,widthMm}`; filler as a loose part). run_checks flags units off the standard size.
**§164** Agent MCP server (agent/server.ts, stdio, tsx): ten tools over src/lib/designTools; signs in as AGENT_EMAIL/PASSWORD (RLS applies; no service key); draft in memory; save_design makes a NEW customer "AI draft · <name>" (one design per customer, newest opens, so never under an existing one); all-or-nothing runs; describe_design gives free stretches per wall and level. MCP clients run the tsx binary, not npm run (banner on stdout).
**§165** "Made by AI" marker: projects.made_by_ai, set only by createCustomer (the agent's save_design), sent only when true, never by projectToRow, so renames and saves keep it; grey AI tag on Customers cards and rows; per-business usage SQL in agent/README.md. Agent uses its own login per business, not the owner's (password in .env).
**§166** Sign-ups page (super admin only): admin_waiting_signups / admin_approve_signup (SECURITY DEFINER, check is_super_admin() themselves; new business via approve_new_business, or join an existing one as member); join never defaulted even on a name match, and confirmed; Home notice of how many wait; waiting screen rechecks every 30 s. save_catalog_default's guard tests the ROLE, not auth.uid() (auth.uid() refused in-app approval). Approval stays by hand.
**§167** Setup screen on a new business's sign-in (businesses.setup_finished_at null; existing businesses backfilled as finished by add-with-default-then-drop): Your business (Settings' cards, extracted) → Your main rates (labour, fabrication, hinge, channel, board PER SHEET → ₹/m², lib/keyRates; unchanged numbers write nothing) → Your catalogue → Fitting a wall → Done. Every step skippable; Finish later = this visit only; asks before leaving a step with unsaved edits (store/unsavedEdits). Missing column / error / demo = not due. Getting started gains Add your business details and hides while setup is unfinished.
**§168** Sample-rate warnings per rate (types/rates sampleRates: labour rows, hardware, seeded boards, glass equal to their seed), not "card untouched" (isPlaceholderRateCard, which one changed rate cleared). Named in the Rate card banner, Sample tags on hardware/glass rows; "These are my real prices" confirms the rest (construction_settings.checked_rates, OFF the rate card so the quote fingerprint never moves; disabled while the card has unsaved edits). Home, Getting started and the setup step use it.
**§169** Sign-in help: show/hide password (PasswordInput, sign-in, sign-up, new password); Resend the email on both check-your-email screens and on a sign-in refused "Email not confirmed" (auth.resend type signup; 60 s countdown, Supabase's limit); the sign-up screen says an address that already has an account gets no email (Supabase sends none, by design) without saying whether this one does; Supabase limit errors in words (lib/emailErrors). Site URL found pointing at a preview; Redirect URLs documented.
**§170** Clients page (super admin): per business, three AI service switches (help, images, design_agent) in business_ai_services, enforced by the database (usage_check refuses help/image when off; agent connect() checks my_ai_services, fails closed); new businesses ALL OFF (approve_new_business writes an all-off row; no row = off); table created and backfilled once (existing businesses: help+images on, agent off). Limits, usage and images moved from Usage to Clients; Usage shows a business its own services. Demo: always off.
**§171** Self-checking pictures, Step 1 (docs/SELF_CHECKING_PICTURES_SPEC.md; Step 0 measured in PICTURE_CHECK_SPIKE.md): fourth switch business_ai_services.self_check (off for all; needs images), shown under AI pictures. render_jobs (RLS read-own, NO write policies) written only by render_job_start (claims the press's one picture + checks typical tokens left, under an advisory lock), render_job_claim (before each call: 5 picture/12 inspector checked, 1/0 quick, 6 min; ignores the token limit so a started job finishes), render_job_record (tokens into ai_usage_events as 'image', never refuses), render_job_update (whitelisted keys), render_job_finish. Typical tokens = avg of last 20 done jobs, else 100k checked / 20k quick (render_job_caps = lib/pictureCheck/limits.ts, test checks they match). Clients shows each token limit as "about N checked pictures or M quick ones". supabase/render_jobs_check.sql proves the caps.
**§172** Self-checking pictures, Step 2, the item map: every item's group in the 3D scene carries userData.itemMapId ("cabinet:<id>", countertop, appliance, obstacle, opening, fixture, patch, wall:<side>, floor, ceiling; a mesh belongs to the nearest tagged group). renderItemMap (lib/pictureCheck/itemMapRender.ts) draws one frame into a non-antialiased render target (no tone mapping/sRGB there) with flat MeshBasic colours set in linear space, glass solid, furniture/window photo/lines hidden, all restored in finally; called inside fromCamera (same camera, size, moment). Colour = index × odd constant mod 2^24 (reversible, readable by eye). summariseItemMap: pixels, box, box1000, clear (≥0.3%, off the edge) / partly (≥50 px) / out. Each opening has a map-only pane (ITEM_MAP_ONLY, invisible elsewhere, no raycast): a window is a hole with a hidden photo behind it, so it read as out of view. Owner-only "Item map" button in 3D shows it over the colour preview.
**§173** Self-checking pictures, Step 3, Known problems (owner-only page beside Prompts): picture_known_problems (platform table, super-admin RLS; the owner's words + approved ai_picture/check/repair + approved_words = known_problem_words(what, should, area); ≤200 chars; ≤15 on by trigger; five starting rows seeded approved, on conflict do nothing). Only approved wording is ever used: known_problems_in_use() gives a job the "everyone" and its own business's "testing" rows, no raw words. AI rewrite once per save via /api/known-problems/rewrite (worker/knownProblemHandler.ts, GEMINI_CHECK_MODEL, structured output, the spec's instruction verbatim, note as data; known_problem_rewrite_claim: super admin, ≤50/day IST; tokens as 'image' in the owner's business). Rewrite fails → draft, never raw words. Warnings (no/not/avoid/without in picture text; new numbers; >200). problemsForPrompt: in view only (Lighting/Whole always), ≤6, Must first then most seen.
**§174** Self-checking pictures, Step 4: with self_check (and images) on, Make image and See prompt build an IN-VIEW brief: inViewBriefInput (lib/pictureCheck/inView.ts) keeps only items the item map sees (clear/partly; a cabinet also if its worktop is seen), design named "Kitchen" (brief + file names: no customer name); buildRenderBrief's inView notes: notInThisRoom and zero counts from the WHOLE design (out of view ≠ absent, never named), offCameraLight ("Soft daylight enters from the left, from outside the picture."; lamps by colour only), sizeHints (window vs base units below, chimney vs hob, clear only); entries carry itemId (stripped by withoutRefs). buildChecklist (checklist.ts): counts per kind (min clear, max clear+partly; tap = sink), ≤20 looks (special fronts own line), runs, anchors, chimney/hob pairs, light plan, Known problems in view, allowed extras. Quality notes after the brief under "General quality notes. If any disagrees with the design above, follow the design." Grey "The picture may guess: …" note beside Make image (appliances without Looks like, finishes without photo or colour; links to Catalogue). Lighting mode "Fixtures off" is a viewing mode, not the design.
**§175** Self-checking pictures, Step 5, the two inspectors: POST /api/render/check (worker/checkHandler.ts): render_job_claim('inspector') first (429/404, fails closed), the spec's instruction + answer format from lib/pictureCheck/inspectors.ts (the Worker's, never the browser's), GEMINI_CHECK_MODEL, temperature 0, structured output with seen-before-judged field order, 30 s abort; then render_job_record(…, p_result) saves the answer (or the failure) on the job in the same step as its usage (falls back to counting usage only on a pre-§175 database). Blind: picture + 4 corners, never the design. Compare: picture, colour preview, corners, finish photos, the checklist lines as data. App side (runInspectors.ts): corners cut in the browser (60%, 1,536/1,024 px JPEG), both at once, cleanCompareAnswer drops unknown ids, missing = cannot_tell; boxes clamped. First real run (Neha Verma): 22 s for both, ~18k tokens.
**§176** Self-checking pictures, Step 6, the decision: lib/pictureCheck/decide.ts, pure, no AI. judgePicture → Verdict (faults with stable keys, plain words, tags + boxes, mask kind/growth, rank 1-5; layoutWrong, looksFake, lightingWrong + signs). Missing needs both inspectors (else Minor "Couldn’t tell"); extra needs the blind inspector SURE of more than the design; other_objects that are the room (BUILT_IN: cabinets, shelves, surfaces, fittings) aren't extras, people/animals always are, styled props by shared word. Pendant with no design → extra + strong light sign. Unplaceable Known problem = whole picture (→ redo); Lighting ones → relight. Fit and pairs vs the ITEM MAP, never "centred". turn1/turn2Items/turn2Light (4.6); betterWhole/judgeRelight/judgePatch (4.7), same fault = same key or same category overlapping >30%. Nothing calls it yet (Step 7).
**§177** Self-checking pictures, Step 7, make two/choose/show: with self_check on, Checked picture (default each time the editor opens) or Quick picture beside Make image, "About N checked pictures left {period}" (picturesLeft: remaining tokens ÷ typical, ≤ pictures left, tightest period; my_usage_status returns typicalTokens; also on Your usage). runJob.ts: two pictures at once through /api/render with jobId (claims from the job, render_job_record p_result {image}), each saved on arrival (first = final + not_checked), checked at once, second waited ≤60 s, none in 2 min = failed; betterWhole picks; render_job_choose moves is_final; listRenders shows final only. Failed with no picture → render_job_finish gives the picture back (tokens still count: "It wasn’t counted in your pictures", not the spec's "Nothing was used"); a late picture takes it again. "Matches your design" only with no faults at all. Fault list closed, tap outlines its boxes over the picture.
**§178** Self-checking pictures, Step 8, two turns of repairs: runJob.improve follows 4.6 (turn 1 patch/relight/redo/done; turn 2 items then light; no third turn; nothing new after 5 min), each repair saved on arrival, checked, kept/undone by 4.7 (judgePatch per area group, judgeRelight, betterWhole). Patch: /api/render/patch = Step 0's interactions masked edit (gemini-nano-banana-3, GEMINI_PATCH_MODEL); the ~20 MB reply cut by indexOf (last "data" is the picture); browser builds per-fault areas (item map pixels / boxes, grown), pastes back (outside = old picture byte for byte, PNG), restores areas with a seam (12 px ring > 10/255). Relight/redo via /api/render with the job. Owner's Images label Start A…Turn 2, light, "· shown". Owner-only "Test repairs: pretend an appliance is missing".

