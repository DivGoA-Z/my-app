# Kitchen design agent (MCP server)

Lets Claude design a kitchen with this app's own tools: it places only
units from your catalogue, the code does the millimetre maths, and the
result is checked and priced the way the editor does. DECISIONS §155,
§161, §163, §164.

## Set up (once per computer)

1. In `.env` (repo root), add a designer login for your business:

   ```
   AGENT_EMAIL=you@example.com
   AGENT_PASSWORD=...
   ```

   It sees and saves only what that login can in the app.
2. `npm install`.
3. Connect a client. The command must be the `tsx` binary itself, NOT
   `npm run agent`: npm prints a banner on stdout, which is the
   protocol channel.

   **Claude Code**:

   ```
   claude mcp add kitchen-design -- /ABSOLUTE/PATH/my-app/node_modules/.bin/tsx /ABSOLUTE/PATH/my-app/agent/server.ts
   ```

   **Claude Desktop**: Settings → Developer → Edit config, add to
   `mcpServers`:

   ```json
   "kitchen-design": {
     "command": "/ABSOLUTE/PATH/my-app/node_modules/.bin/tsx",
     "args": ["/ABSOLUTE/PATH/my-app/agent/server.ts"]
   }
   ```

   Restart the client.

## Use

Ask for a kitchen in words, e.g. "An L-shaped kitchen, room 3000 × 2400,
window on the north wall 1000 mm from the left, door at the left end of
the south wall. Sink under the window, hob on the west wall, drawers
wherever possible, budget around ₹2.5 lakh."

The agent saves each attempt as a NEW customer called **AI draft ·
<name>**; it never changes an existing customer. Open it from
**Customers**, check it, and delete the customer if you don't want it.

## Tools

`list_catalogue`, `create_room`, `fill_run`, `fit_run`,
`place_appliance`, `remove_items`, `describe_design`, `run_checks`,
`price`, `save_design`. The code is in `src/lib/designTools/`; this
folder only wraps it.

Type-check: `npm run typecheck:agent`.
