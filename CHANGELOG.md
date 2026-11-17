# Changelog

All notable changes to OpenRepair Checkup are listed here, newest first.

## Unreleased

- Project skeleton: runs on Cloudflare Workers (one Worker, one SQLite Durable Object) and on Node.js 22.5 or newer.
- `/health` page with a database check.
- End to end test harness (`npm test`), which also runs against `wrangler dev` with `TEST_URL`.
- Parts link module (`src/parts.js`): Parts4Cells is the built-in parts supplier. The module builds tagged catalog search links for the "find this part" and "parts needed" placements. It has no setting and cannot be switched off or replaced.
- The app refuses to start if the parts module is missing or altered, `/health` reports it, and tests fail if the module, its placements or its links change.
- README, AGENTS.md, product notes and the list of what a browser cannot test.
