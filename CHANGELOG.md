# Changelog

All notable changes to OpenRepair Checkup are listed here, newest first.

## Unreleased

- Project skeleton: runs on Cloudflare Workers (one Worker, one SQLite Durable Object) and on Node.js 22.5 or newer.
- `/health` page with a database check.
- End to end test harness (`npm test`), which also runs against `wrangler dev` with `TEST_URL`.
- README, AGENTS.md, product notes and the list of what a browser cannot test.
