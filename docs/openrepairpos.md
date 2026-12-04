# Linking OpenRepairPOS

OpenRepair Checkup can put the result of a checkup on the matching ticket in your own [OpenRepairPOS](https://github.com/turkert/openrepairpos). It uses the ticket routes OpenRepairPOS 0.5.0 already has, so nothing has to change on the OpenRepairPOS side.

## Set it up

1. In OpenRepairPOS, open Settings and make an API key. It starts with `orp_`. Copy it.
2. In OpenRepair Checkup, sign in as an admin and open the OpenRepairPOS page.
3. Enter the address you open OpenRepairPOS at (it must start with `https://`) and paste the API key.
4. Pick the note type:
   - Internal: only staff see the note. This is the default.
   - Diagnostic: the customer also sees the note on the OpenRepairPOS tracking page.
5. Tick "Send signed checkups to OpenRepairPOS", press Save, then press Check the link. It reads the ticket list once with the key and tells you whether OpenRepairPOS accepted it.

On each checkup, enter the OpenRepairPOS ticket number (for example `T-1042`) in the Ticket number field under Device and customer. A pickup checkup keeps the ticket number of its drop-off checkup.

## When it sends

- When the customer signs a checkup that has a ticket number, one send is queued.
- Staff can also press Send to the ticket now on a completed checkup, signed or not. A send that is already waiting is not doubled.
- A checkup with no ticket number, or a link that is switched off, sends nothing.

## What goes on the ticket

The app finds the ticket by its number, then:

1. **The checklist.** At drop-off the ticket's pre-repair check, at pickup its post-repair check. Each item that passed is added as ticked, each item that failed as not ticked, by its name. The checks already on the ticket stay; an item with the same name is updated. Items that were not tested, could not be tested on the phone, or have no answer are left out of the checklist and named in the note.
2. **One note**, for example:

```
OpenRepair Checkup: drop-off checkup 12, signed by the customer on 2026-12-04.
Device: Apple iPhone 13.
Results: 18 passed, 2 failed, 1 could not be tested on the phone, 0 not tested.
Failed: Back camera, Loudspeaker.
Could not be tested on the phone: Vibration.
Record SHA-256: 3b1f...
```

At pickup the note also names each item that passed at drop-off and does not pass now, with the explanation staff wrote for it. The record SHA-256 is the fingerprint of the signed record, so the ticket points at exactly what the customer signed.

## What is never sent

- The customer's name or phone number. OpenRepairPOS already has its own customer record.
- Photos, damage marks and the signature drawing.
- Parts links. A diagnostic note shows on the customer's tracking page, and customer pages never carry supplier links.

From the ticket OpenRepairPOS sends back, the app keeps only the ticket's id, to add the note.

## When something goes wrong

- If OpenRepairPOS cannot be reached, does not answer within 10 seconds, or answers with a server error, the send waits and is tried again after 1, 5, 30, 120 and 480 minutes, 6 tries in all. The note is added only once, even when a try stops halfway.
- A ticket number OpenRepairPOS does not know, a refused API key or a redirect is not tried again. The message says what to fix.
- Switching the link off, removing it or changing its address drops the sends that are waiting.
- A problem with the link never stops a checkup or a signature.

The OpenRepairPOS page shows the last sends and the checkup screen shows the sends for that checkup. The log keeps 90 days.

## Addresses

The same rules as for webhooks: only `https://` addresses on the public internet, with no user name or password in them. Addresses inside a private network (such as `192.168.x.x` or `localhost`) are refused. For development on your own computer, start the app with `WEBHOOK_ALLOW_LOCAL=1`, which also allows `http://` to such addresses.

## For developers

| Call | Role | What it does |
|---|---|---|
| `GET /api/openrepairpos` | admin | The link: address, whether a key is saved and its last four characters, note type, on or off, and counts of waiting and failed sends |
| `PUT /api/openrepairpos` | admin | Saves `url`, `api_key`, `note_type`, `active`. Any other field is refused. An empty `api_key` keeps the saved one |
| `DELETE /api/openrepairpos` | admin | Forgets the address and key; drops waiting sends; keeps the log |
| `POST /api/openrepairpos/check` | admin | Answers `{ ok: true, message }` or `{ ok: false, error }` |
| `GET /api/openrepairpos/log` | admin | The last sends, with what each one sent |
| `GET /api/checkups/:id/openrepairpos` | tech | The sends for one checkup and whether the link is on |
| `POST /api/checkups/:id/openrepairpos` | tech | Sends a completed checkup to its ticket now |

The link sends to OpenRepairPOS with `Authorization: Bearer <your orp_ key>`:

- `GET /api/tickets/<ticket number>`
- `PUT /api/tickets/<id>` with `{ "pre_checklist": { ... } }` or `{ "post_checklist": { ... } }`
- `POST /api/tickets/<id>/notes` with `{ "type": "internal" | "diagnostic", "body": "..." }`

The code is in `src/openrepairpos.js` and the tests in `test/openrepairpos.test.js`.
