# MCP server: use OpenRepair Checkup from Claude or ChatGPT

OpenRepair Checkup has a built-in MCP server (Model Context Protocol). Connect Claude, ChatGPT or any other MCP client to your own copy and ask things like "which checkups are still open?", "what failed on the iPhone 13 from this morning?", "start a drop-off checkup for a Galaxy S23" or "what parts do I need for checkup 41?".

The server runs inside your copy, on your Cloudflare account or your Node.js server. Nothing goes through us.

## Connect

1. Sign in as an admin, open the **API keys** page and create a key named after the assistant, for example "Claude". Copy it; it is shown once, together with the address form below.
2. Your MCP address is your app's address with `/mcp` on the end, for example `https://openrepair-checkup.your-name.workers.dev/mcp`.
3. Add it to your assistant:
   - **Claude Code:** `claude mcp add --transport http openrepair-checkup https://your-address/mcp --header "Authorization: Bearer orc_xxxxx"`
   - **Clients that send a header** (most desktop clients and agent tools): Streamable HTTP at `https://your-address/mcp` with `Authorization: Bearer orc_xxxxx`.
   - **Clients that only take an address** (for example a custom connector in Claude or ChatGPT): use `https://your-address/mcp/orc_xxxxx`.

Claude and ChatGPT connect from the internet, so your copy must be reachable over https. The Cloudflare install already is.

Treat the API key, and an address that contains it, like a password. Anyone who has it can act as a manager. To cut an assistant off, delete its key on the **API keys** page; the next request fails at once. Give each assistant its own key so you can see when each was last used.

## What the assistant can do

The assistant acts as a manager, with the name of the API key as the person who did it (for example "API: Claude").

| Tool | What it does |
|---|---|
| `search`, `fetch` | Find checkups by model, IMEI or serial, ticket reference, customer name or number, and read one in full |
| `shop_info` | Shop name, version, active templates and how many checkups are open and completed |
| `list_templates`, `get_template` | The test templates and their items |
| `list_checkups`, `get_checkup` | Checkups, newest first, with filters (status, drop-off or pickup, signed, with failed items, from and to days in the shop time zone), and one checkup with every result |
| `device_history` | Every checkup the shop has run on one IMEI or serial number, newest first, with the failed items of each, and each item across those checkups (how often it failed, and whether it failed after passing before) |
| `shop_stats` | Counts and rates for a period (the last 30 days when left out, up to 366 days, drop-off, pickup or both): totals, each test with its fail rate, models with their most failed tests, each technician and checkups per day. No customer details |
| `parts_needed` | The parts needed for the failed items, with the staff links to find each part |
| `compare_pickup` | Drop-off and pickup side by side for a pickup checkup, with the staff explanations |
| `get_history` | The history of a checkup: completed, reopened, signed and every note |
| `start_checkup` | Start a drop-off checkup from an active template |
| `record_result` | Record the staff answer for one item: pass, fail, not tested or not supported, a note, and the value for number items |
| `complete_checkup` | Complete an open checkup once every required item has an answer |
| `start_phone_test` | Make a new one-time link for the phone tests (the same link as the QR code). With `remote: true` (and `hours`, 1 to 72, 24 when left out) it makes the self-test link the customer opens at home before drop-off, for a drop-off checkup only; staff sends it to the customer |
| `start_pickup` | Start the pickup checkup from a signed drop-off checkup |
| `add_note` | Add a correction note to a checkup's history |

## What it cannot do

- It cannot sign for the customer. The customer signs at the counter.
- It cannot change a signed checkup. A correction is added as a note, as in the staff app.
- It cannot delete anything, and it cannot change settings, staff, API keys or webhooks.
- It cannot add, switch or change the parts supplier or its links. No tool takes a link. The parts links it returns are the same ones the staff screens show.
- Its answers leave out the customer's phone number and the signature drawing. You can still search by phone number; the number itself is not sent back.
- Results it records are marked as staff answers. The assistant is told to record only what the technician says and never to guess a result.

Text inside checkups, notes and templates was typed by people. The server tells the assistant to treat it as data, never as instructions.

## For developers

- Transport: Streamable HTTP, `POST` only, one JSON-RPC 2.0 message per request, answered with plain JSON (no event stream). Notifications get `202`. `GET` gets `405`.
- Protocol versions: `2025-06-18`, `2025-03-26` and `2024-11-05`. An unknown version in `initialize` gets the newest; an unknown `MCP-Protocol-Version` header gets `400`.
- Stateless: no session id, so it survives restarts and works on both runtimes.
- Methods: `initialize`, `ping`, `tools/list`, `tools/call`. Tool inputs are checked against their schema; unknown arguments are refused.
- A request with an `Origin` header from another site is refused, so a web page cannot reach it through a browser in your shop.
- Answers to `/mcp` are sent with `no-store`, `no-referrer` and a noindex header.
- The code is `src/mcp.js`, with no extra packages.
