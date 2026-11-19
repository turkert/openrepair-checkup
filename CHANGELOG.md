# Changelog

All notable changes to OpenRepair Checkup are listed here, newest first.

## Unreleased

- Test templates: a default phone template comes with every new copy. Managers can add, reorder, change and remove items, copy a template and switch one off. Each save of the items is kept as a new version, and old versions can be opened read only.
- Template items are a phone test, a check by hand, or a number read off the device (for example battery health). An item can point at a part category from the fixed list, which is what its "find this part" link uses. Items hold text only and cannot hold a link.
- First run setup: the first visitor creates the admin account. Set `SETUP_CODE` to restrict that to yourself.
- Staff logins with three roles (tech, manager, admin), a staff screen, and a page to change your own password.
- Shop settings screen. Settings are a fixed list; unknown keys are refused and there is no setting for the parts supplier.
- API keys for the REST API, shown once and stored hashed. A key acts as a manager.
- The parts link routes now need a staff login.
- Project skeleton: runs on Cloudflare Workers (one Worker, one SQLite Durable Object) and on Node.js 22.5 or newer.
- `/health` page with a database check.
- End to end test harness (`npm test`), which also runs against `wrangler dev` with `TEST_URL`.
- Parts link module (`src/parts.js`): Parts4Cells is the built-in parts supplier. The module builds tagged catalog search links for the "find this part" and "parts needed" placements. It has no setting and cannot be switched off or replaced.
- The app refuses to start if the parts module is missing or altered, `/health` reports it, and tests fail if the module, its placements or its links change.
- README, AGENTS.md, product notes and the list of what a browser cannot test.
