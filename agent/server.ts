// agent/server.ts
//
// The kitchen design agent's MCP server (§164): the design tools in
// src/lib/designTools/ offered to an AI over the Model Context Protocol,
// on this computer (stdio), not as a web service. Claude Desktop or
// Claude Code starts it; see agent/README.md.
//
// Run: npm run agent   (an MCP client normally runs it for you)
//
// stdout is the protocol channel: log to stderr only.

import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
try {
  process.loadEnvFile(path.join(root, '.env'));
} catch {
  console.error(`No .env at ${root}. The agent needs VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, AGENT_EMAIL and AGENT_PASSWORD there.`);
  process.exit(1);
}

// After .env: these import the Supabase client, which reads it.
const { McpServer } = await import('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = await import('@modelcontextprotocol/sdk/server/stdio.js');
const { z } = await import('zod');
const S = await import('./session');
const { listCatalogue } = await import('../src/lib/designTools/listCatalogue');
const { createRoom } = await import('../src/lib/designTools/createRoom');
const { fillRun } = await import('../src/lib/designTools/fillRun');
const { fitRun } = await import('../src/lib/designTools/fitRun');
const { placeAppliance } = await import('../src/lib/designTools/placeAppliance');
const { describeDesign } = await import('../src/lib/designTools/describeDesign');
const { runChecks, priceDesign } = await import('../src/lib/designTools/review');

const INSTRUCTIONS = `You design modular kitchens for a small kitchen business in Delhi NCR, inside their own design software.
Every size is in millimetres. Positions along a wall are measured from the wall's LEFT corner as you stand in the room facing it.
Work in this order:
1. list_catalogue: you may only use units the business stocks, by id.
2. create_room: the room, open sides, doors and windows.
3. fill_run: the units that must go in a particular place (sink unit under the window, the hob's unit, corner units, a tall unit at a run's end).
4. describe_design, then fit_run every free base stretch with the storage you want there (e.g. all drawer units); the code chooses widths, a filler, or one custom-width unit.
5. Wall units: fit_run the wall-level free stretches with wall cabinets (leave the space above the hob for the chimney).
6. place_appliance: hob centred on its unit, chimney centred on the hob, sink on the sink unit, fridge against a wall.
7. run_checks and fix every clash and size finding; weigh the layout findings. price to compare options.
8. save_design with a short name and the brief. It saves as a NEW customer called "AI draft · <name>"; tell the designer to open it in Customers.
Indian kitchens: compact rooms, a cylinder trolley near the hob, pillars and shafts are normal. Keep the sink-hob-fridge triangle short.`;

const server = new McpServer({ name: 'kitchen-design', version: '0.1.0' }, { instructions: INSTRUCTIONS });

type Result = { content: { type: 'text'; text: string }[]; isError?: boolean };
const reply = (value: unknown): Result => ({ content: [{ type: 'text', text: JSON.stringify(value, null, 1) }] });
const refuse = (message: string): Result => ({ content: [{ type: 'text', text: message }], isError: true });
// Every tool: signed in, and errors as a message the model can act on.
const tool = <A>(fn: (args: A) => Promise<Result> | Result) => async (args: A): Promise<Result> => {
  try {
    return await fn(args);
  } catch (err) {
    return refuse(err instanceof Error ? err.message : String(err));
  }
};

const wall = z.enum(['north', 'east', 'south', 'west']).describe('Which wall; north is the top of the plan.');

server.registerTool(
  'list_catalogue',
  {
    description: 'The cabinets and appliances the business stocks: id, label, type, width × depth × height (mm), price. Use ids from here in every other tool.',
    inputSchema: {
      kind: z.enum(['cabinets', 'appliances', 'all']).optional(),
      type: z.string().optional().describe('One module type (base-cabinet, wall-cabinet, drawer-unit, sink-unit, corner-blind, tall-unit, ...) or appliance type (stove, chimney, sink, fridge, ...).'),
    },
  },
  tool(async (a: { kind?: 'cabinets' | 'appliances' | 'all'; type?: string }) => {
    const b = await S.connect();
    return reply(listCatalogue({ catalog: b.catalog, applianceCatalog: b.applianceCatalog }, { kind: a.kind, type: a.type as never }));
  })
);

server.registerTool(
  'create_room',
  {
    description: 'Start a NEW design: the room size, sides with no wall, doors and windows. Replaces any unsaved design.',
    inputSchema: {
      name: z.string().describe('A short name for the design, e.g. "L-shape, 3.0 × 2.4".'),
      widthMm: z.number().describe('West to east.'),
      depthMm: z.number().describe('North to south.'),
      ceilingHeightMm: z.number().optional(),
      openSides: z.array(wall).optional(),
      openings: z
        .array(
          z.object({
            wall,
            kind: z.enum(['door', 'window', 'pass-through']),
            fromLeftMm: z.number(),
            widthMm: z.number().optional(),
            heightMm: z.number().optional(),
            sillMm: z.number().optional(),
          })
        )
        .optional(),
    },
  },
  tool(async (a: { name: string } & Parameters<typeof createRoom>[0]) => {
    await S.connect();
    const r = createRoom(a);
    if (!r.room) return refuse(r.problems.join('\n'));
    S.startDraft(r.room, a.name);
    return reply({ created: a.name, dimensions: r.room.dimensions, next: 'list_catalogue, then fill_run the fixed units.' });
  })
);

server.registerTool(
  'fill_run',
  {
    description:
      'Place catalogue units left to right along a wall, starting fromLeftMm. All or nothing: if one would run off the wall, clash or cover a window, nothing is placed and the reason is returned.',
    inputSchema: {
      wall,
      fromLeftMm: z.number(),
      modules: z.array(z.union([z.string(), z.object({ id: z.string(), widthMm: z.number() })])).describe('Catalogue ids, left to right; {id, widthMm} for a custom width.'),
      bottomMm: z.number().optional().describe('Wall units only: height of their bottom off the floor.'),
    },
  },
  tool(async (a: Parameters<typeof fillRun>[1]) => {
    const b = await S.connect();
    const d = S.currentDraft();
    const r = fillRun(S.designContext(b, d), a);
    if (r.stoppedAt) return refuse(`Nothing placed. Module ${r.stoppedAt.index + 1}: ${r.stoppedAt.reason}`);
    S.addCabinets(b, d, r.placed);
    return reply({ placed: r.placed.map((c) => ({ id: c.id, type: c.moduleType, widthMm: c.widthMm })), runEndsAtMm: r.endFromLeftMm });
  })
);

server.registerTool(
  'fit_run',
  {
    description:
      "Fill an exact stretch of wall (from describe_design's free stretches) with the units you choose; the code picks widths: catalogue widths exactly, else a filler strip, else one unit made to a custom width (the business's limits). All units must be one level (base, wall or tall).",
    inputSchema: {
      wall,
      fromLeftMm: z.number(),
      lengthMm: z.number(),
      choices: z.array(z.string()).describe('Catalogue ids it may use, e.g. every drawer unit.'),
      bottomMm: z.number().optional(),
    },
  },
  tool(async (a: Parameters<typeof fitRun>[1]) => {
    const b = await S.connect();
    const d = S.currentDraft();
    const r = fitRun(S.designContext(b, d), a, b.fitRules);
    if (r.problem) return refuse(`Nothing placed. ${r.problem}`);
    S.addCabinets(b, d, r.placed);
    if (r.filler) S.addLooseParts(d, [r.filler.part]);
    return reply({
      placed: r.placed.map((c) => ({ id: c.id, type: c.moduleType, widthMm: c.widthMm })),
      filler: r.filler ? { fromLeftMm: r.filler.fromLeftMm, widthMm: r.filler.widthMm } : null,
      customWidth: r.custom ?? null,
      rules: b.fitRules,
    });
  })
);

server.registerTool(
  'place_appliance',
  {
    description: 'Place one catalogue appliance (or stool, chair): either against a wall (wall + fromLeftMm) or centredOn something placed (hob on its base unit, chimney on the hob, sink on the sink unit).',
    inputSchema: {
      catalogItemId: z.string(),
      wall: wall.optional(),
      fromLeftMm: z.number().optional(),
      centredOn: z.string().optional().describe('Id of a placed cabinet or appliance.'),
      elevationMm: z.number().optional().describe('Bottom height; the catalogue value if left out.'),
    },
  },
  tool(async (a: { catalogItemId: string; wall?: 'north' | 'east' | 'south' | 'west'; fromLeftMm?: number; centredOn?: string; elevationMm?: number }) => {
    const b = await S.connect();
    const d = S.currentDraft();
    let input: Parameters<typeof placeAppliance>[1];
    if (a.centredOn) input = { catalogItemId: a.catalogItemId, centredOn: a.centredOn, elevationMm: a.elevationMm };
    else if (a.wall && a.fromLeftMm !== undefined) input = { catalogItemId: a.catalogItemId, wall: a.wall, fromLeftMm: a.fromLeftMm, elevationMm: a.elevationMm };
    else return refuse('Give either centredOn, or wall and fromLeftMm.');
    const r = placeAppliance(S.designContext(b, d), input);
    if (!r.placed) return refuse(r.problem ?? 'Not placed.');
    d.appliances.push(r.placed);
    return reply({ placed: { id: r.placed.id, type: r.placed.applianceType, elevationMm: r.placed.elevationMm } });
  })
);

server.registerTool(
  'remove_items',
  { description: 'Remove placed cabinets, appliances or fillers by id.', inputSchema: { ids: z.array(z.string()) } },
  tool(async (a: { ids: string[] }) => reply({ removed: S.removeItems(S.currentDraft(), a.ids) }))
);

server.registerTool(
  'describe_design',
  {
    description:
      "The design so far: each wall's length, openings, what stands along it and the FREE stretches at base level and wall-unit level (from the left), plus anything standing free (an island). Use the free stretches for fit_run.",
  },
  tool(async () => {
    const b = await S.connect();
    const d = S.currentDraft();
    return reply({ name: d.layout.name, room: d.layout.dimensions, ...describeDesign(S.designContext(b, d), b.standard), fillers: d.layout.looseParts ?? [] });
  })
);

server.registerTool(
  'run_checks',
  { description: "The editor's own checks: clashes, layout (aisles, sink–hob–fridge distances, hob under a window, chimney over the hob, ...), and units off the business's standard sizes." },
  tool(async () => {
    const b = await S.connect();
    const d = S.currentDraft();
    const findings = runChecks({ layout: d.layout, cabinets: d.cabinets, appliances: d.appliances, standard: b.standard });
    return reply(findings.length ? findings : 'No findings.');
  })
);

server.registerTool(
  'price',
  { description: "The design's price on the business's own rates (the same calculation as the Quote tab): total with margin, and cost by part. An estimate for comparing options, not a quote." },
  tool(async () => {
    const b = await S.connect();
    const d = S.currentDraft();
    return reply(priceDesign(d.cabinets, d.appliances, S.pricingContext(b, d)));
  })
);

server.registerTool(
  'save_design',
  {
    description: 'Save the design as a NEW customer named "AI draft · <name>" (never changes an existing customer). Give the brief you worked from; it goes in the customer notes.',
    inputSchema: { name: z.string(), brief: z.string() },
  },
  tool(async (a: { name: string; brief: string }) => {
    const b = await S.connect();
    const saved = await S.saveDraft(b, S.currentDraft(), a.name, a.brief);
    return reply({ ...saved, tell: `Saved. Open Customers → "${saved.customerName}" in the app to see and edit it.` });
  })
);

await server.connect(new StdioServerTransport());
console.error('kitchen-design MCP server ready (stdio).');
