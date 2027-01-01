# Context: what must happen before AI kitchen generation is automated

For the Claude Project (planning, no code access). Written by Claude Code
from the repo on 1 Jan 2027; every fact here was checked against the
code or the repo's docs that day. Where something is a guess or a
recommendation, it says so. Read with `STATUS.md` (full snapshot) and
`DECISIONS-INDEX.md` (§ numbers).

**The question for this discussion:** which steps are urgent before the
kitchen design agent is used to generate kitchens automatically, in what
order, and in enough detail that Claude Code can build them without
asking. The output is an implementation spec in the format the Project
instructions describe.

---

## 1. Where the product is (1 Jan 2027)

- **Live** at my-app.divyanshgoyal240.workers.dev (Cloudflare; rebuilds
  on every push to `main`). Database, logins and files: Supabase, **free
  plan** (no daily backups; pauses after a quiet week).
- **One real business** (ours, `biz_default`) plus test businesses.
  No paying client yet.
- **Tests:** 529 automated tests pass (maths, pricing, cutting list,
  screens). **No browser tests.** 3D and 2D drawing are checked by eye.
- **Built and working** (see STATUS.md for all of it):
  - 2D plan, 3D walkthrough, elevations; cabinets, appliances, pillars,
    doors, windows, lights, surfaces and finish patches.
  - Itemised quote from the business's own rates; margin per customer;
    frozen quote versions that never change; PDF and WhatsApp link.
  - Millimetre cutting list, sheet nesting, labels; Workshop settings.
  - Customer pipeline (Lead → … → Installed / Lost).
  - AI: the **Help assistant** (the ? button) and **Make image**
    (photo-realistic pictures via Google Gemini), both through the
    Worker, with per-business limits per day/week/month.
- **Onboarding, built 29 Dec – 1 Jan** (§166–§170):
  - **Sign-ups** page: the software owner approves each sign-up as a new
    business or into an existing one.
  - **Setup screen** on a new business's first sign-in: business
    details, main rates (board per 8 × 4 sheet), catalogue, fitting a
    wall.
  - **Sample-rate warnings per rate** (§168): the Rate card names every
    rate still at its sample price until changed or confirmed.
  - **Clients** page (§170): per business, switches for **Help
    assistant**, **AI pictures** and **Design agent**, enforced by the
    database; new businesses start with all three **off**; plus each
    business's AI limits, usage and pictures.
  - Sign-in help: show password, resend email.

## 2. The design agent as it is today

**What it is** (§155, §161–§165, §170): a program on OUR computer (an
"MCP server", `agent/`) that gives Claude (in Claude Code or Claude
Desktop) a set of kitchen-design tools. Claude reads a brief in words
and calls the tools; the code does all the geometry. It is **not** in
the web app, and no client can use it.

**How it signs in:** as a normal designer login of one business
(`AGENT_EMAIL` / `AGENT_PASSWORD` in `.env` on that computer), so the
database's business separation applies to it exactly as to a person. It
refuses to start unless **Design agent** is switched on for that
business on Clients (§170). Today it's off for every business,
including ours.

**Cost:** the agent's thinking runs on our own Claude subscription, not
through the Worker, so it is **not counted** in any business's AI usage
or limits. (Fact.) Who would pay if clients used it is undecided.

**The ten tools:**

| Tool | What it does |
| --- | --- |
| list_catalogue | The business's cabinets and appliances: id, type, size, price. The agent may only use these, by id. |
| create_room | A rectangular room: width, depth, ceiling, open sides, doors, windows and pass-throughs (positions "from the left as you face the wall"). |
| fill_run | Places chosen units left to right along a wall; all or nothing: stops with the reason if one would run off the wall, clash, or cover a window. |
| fit_run | Fills an exact stretch of wall with the units chosen; the code picks widths: exact catalogue widths, else a filler strip (up to 100 mm), else one unit made to a custom width (300–1,000 mm). Per-business rules (Settings → Fitting a wall). |
| place_appliance | Hob, chimney, sink, fridge, stools…: against a wall, or centred on a placed unit. |
| remove_items | Removes placed items. |
| describe_design | Per wall: what's there and the FREE stretches at base level and wall-unit level. |
| run_checks | The editor's own checks: clashes, aisle widths, sink–hob–fridge distances, hob under a window, chimney over hob, units off the business's standard sizes. |
| price | The design's price on the business's own rates, the same calculation as the quote. An estimate, not a quote. |
| save_design | Saves as a NEW customer "AI draft · <name>", brief in the notes, marked "made by AI" (grey **AI** tag on Customers, survives renames). Never touches an existing customer. |

**What has been tested:** the tools, with automated tests; one
smoke run through a real MCP client, read-only, on a test login (a
room, a sink unit, two fitted runs, checks, a price). **Not yet
tested:** Claude itself designing from a brief, end to end; `save_design`
against the real database.

**Known gaps in the agent (facts, from the code):**

1. **No pillars or shafts.** `create_room` can't add them, and no tool
   adds them. Pillars and plumbing shafts are normal in Delhi NCR
   kitchens (CLAUDE.md). The checks already respect them if present.
2. **Rectangular rooms only.** L-shaped or irregular rooms are deferred
   in the whole app (§27).
3. **No style choices.** Finishes, colours, handles and boards come from
   the business's style defaults; the agent can't pick them per design.
4. **No lights, surfaces (wall/floor finishes) or islands/stools tool
   beyond place_appliance.**
5. **One design per customer** in the app (it opens a customer's newest
   design), so each attempt is a new customer.
6. **No test set yet.** The plan (§155) was to take existing real
   designs, write each as a brief, let the agent design it, and score
   the result by run_checks and price against the real one. Not built.
7. **Runs on one computer**, one business at a time, one design at a
   time. Nothing runs unattended.
8. **No brief format.** Briefs are free text; nothing says what a brief
   must contain (room size, openings, pillars, appliances, budget…).

## 3. What is not yet true in production (pending, mostly the owner's steps)

Built and tested locally, but **not yet done in the real Supabase** as
far as the repo knows (the owner may have done some since; confirm):

- Re-run `supabase/schema.sql` (adds §165–§170: made-by-AI, Sign-ups,
  setup screen, checked rates, AI service switches).
- Run `supabase/isolation_check.sql` (proves two businesses can't see
  each other's data). **Never run against the real database.**
- `refresh_starter_catalog('biz_default')`, so new businesses get the
  standard inventory.
- Supabase Site URL (was a preview address) and Redirect URLs.
- Switch on **Design agent** for our business on Clients.

From `AFTER_FIRST_CUSTOMERS.md`, **before the first paying client**:

- **Supabase paid plan (~$25/month) for daily backups.** Decided 5 Oct
  2026 to do before the first few customers.
- **A proper domain** (₹800–1,500/year).
- **An email sender** (Supabase's free one allows only a few emails an
  hour, all addresses together).

## 4. What the agent would be building on, and its known weaknesses

An automated designer multiplies whatever is wrong underneath it:

- **Rates are placeholders** until each business changes them (the Rate
  card now names each sample rate). Prices from the agent are only as
  good as these.
- **Workshop settings and the cutting list have never been compared with
  a real carpenter's job** (§41; STATUS "Unverified").
- **The end-to-end walkthrough** (`docs/WALKTHROUGH.md`, written 3 Oct
  2026) has not been done, and its button names predate the UI overhaul
  (§68–§91), so it needs rewriting before use. (Fact: it still says
  "Customer Pipeline", "+ New Lead", "Open 2D Canvas".)
- **Many screens have never been seen in a browser** since they were
  built (long list in STATUS.md "Unverified").
- **Our own catalogue:** replaced with a uniform standard inventory
  (63 cabinets, 23 appliances, §162); finishes blank (first finish used)
  and appliance prices are placeholders unless the owner set them.
- **Open issue:** AI pictures draw small mosaic tiles about twice too
  big (ISSUES.md, parked).

## 5. Precautions Claude Code works under (keep any plan inside these)

- **Prices:** a frozen quote never changes; a revision is a new version.
  Every price goes through one calculation with the business's own
  rates; no defaults. A sample rate is never presented as final.
- **Separation:** every row belongs to a business; the database refuses
  anything across businesses. The software owner sees other businesses
  only through a few narrow admin pages (usage, sign-ups, clients,
  pictures), never their customers' data in the app.
- **AI output is a draft:** the agent saves a NEW customer only, marked
  made-by-AI; it never freezes or sends a quote. (Whether a designer
  must formally "review" a draft before quoting is not built: see
  decisions below.)
- **Secrets** (passwords, API keys) live only in `.env` files, never in
  chat, docs or the repo.
- **Database changes** are added to `supabase/schema.sql`, which is safe
  to re-run; the owner must re-run it after each such change.
- **Every change:** tests pass, type-check and lint clean, the help
  assistant's guide updated, a decision record written. Pushed only when
  the owner says so; a push goes live.
- **Browser checks are look-only** (clicking around the live editor
  autosaves real designs).

## 6. Candidate steps, with Claude Code's recommendation

*Recommendations, not decisions. Ranked by what would do most damage if
skipped. Sizes are rough guesses.*

**A. Safety of real data (recommended first; small)**

1. Confirm the production to-dos in section 3 are done; run the
   isolation check in the real database.
2. Supabase paid plan with daily backups; test one restore.
3. Domain and email sender (can follow, but before clients sign up in
   numbers).

**B. Trust in the numbers the agent will produce (recommended before
any automated generation)**

4. Rewrite `WALKTHROUGH.md` for the current screens, then the owner
   walks it once; fix what it finds. (~1 session to rewrite.)
5. Compare one real job's cutting list and sheet count with the
   carpenter; confirm Workshop settings.
6. Browser tests for the core flow (new customer → design → freeze
   quote → PDF), so a regression is caught before it reaches many
   generated designs. (~1–2 sessions.)
7. Our own rates and appliance prices set (owner).

**C. Agent prerequisites (recommended before generating at any volume)**

8. **Pillars and shafts** in `create_room` (size, position along a wall
   or in a corner, floor-to-ceiling or not). Without it, the agent can't
   design a typical Delhi kitchen.
9. **A brief format**: a fixed set of fields (room size, ceiling, open
   sides, doors/windows with positions, pillars, appliances wanted,
   layout shape if any, storage wishes, budget), and what the agent does
   when one is missing (assume and say so, or ask). Possibly an intake
   form in the app later.
10. **The test set and scoring** (§155): 5–10 of our real designs turned
    into briefs; the agent designs each; score on: no clashes, checks
    passed, price within X% of the real one, units placed vs expected.
    This is the only way to know it's good enough.
11. **First real runs:** switch Design agent on for our business, run
    the test set, try `save_design`, review each draft in the app.
12. **A review step for AI drafts** (if decided): e.g. a draft can't be
    frozen as a quote until a designer marks it "Reviewed".

**D. Only after A–C: automation itself (needs product decisions)**

13. Where it runs: still our computer, driven by us; or hosted, so it
    runs without us (a server, a job queue, its own cost limits).
14. Who uses it: only us (an internal tool to produce first drafts for
    clients) or clients themselves (a customer-facing "Design for me",
    which changes PRINCIPLES.md and needs billing).

## 7. Decisions the discussion must settle

Each with Claude Code's recommendation, for the owner to accept or change:

1. **"Automation" means what, first?** Recommend: we run the agent
   ourselves from our computer on real briefs, in batches, before anything
   unattended or client-facing.
2. **Order of A, B, C.** Recommend: A1 → C8 → C9 → C10/C11, with B4–B7
   alongside; A2 before the first paying client.
3. **Minimum bar to call the agent "good enough".** Recommend: on the
   test set, zero clashes, no failed checks except layout advice the
   owner accepts, and price within ±10% of the real design, for at least
   8 of 10 briefs.
4. **Is "AI proposes, a person decides" a product principle** (a draft
   can't be quoted until reviewed)? Recommend yes, as a principle; the
   "Reviewed" button only when clients use the agent.
5. **Who pays for the agent's AI** if clients ever use it, and how it's
   limited (it's outside today's usage limits).
6. **Pillar detail needed in a brief**: just size and position, or also
   "can a cabinet be built around it" (a cut-out)? Recommend size and
   position first; cut-outs later.
7. **What the agent does with a missing brief field**: assume a stated
   default and note it in the draft's notes (recommended), or stop.
8. **Budget in the brief**: a target the agent designs towards (choose
   cheaper units, fewer drawers), or just reported? Recommend: reported
   first, a target later.
