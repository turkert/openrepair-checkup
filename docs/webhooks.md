# Webhooks

A webhook sends a short signed message to another app when something happens to a checkup. Use it to post failed tests to a team chat through Zapier, Make or n8n, to add a note to a ticket in your own system, or to start your own scripts.

Webhooks are optional. With none set up, the app sends nothing anywhere.

## Set one up

1. Sign in as an admin and open **Webhooks**.
2. Give it a name, paste the address the other app gave you (it must start with `https://`) and pick the events.
3. Press **Add the webhook** and copy the signing secret that appears. It is shown once. Give it to the receiving app so it can check that a message really came from your shop.
4. Press **Send a test**, then open the **Delivery log** to see the answer.

A shop can have up to 10 webhooks. Each one can be switched off, given a new secret or deleted. Webhooks are for admins only; API keys cannot see or change them.

The same actions are in the REST API (admin sign in only): `GET /api/webhooks`, `POST /api/webhooks` with `name`, `url`, `events` (a list, or `["*"]` for all) and `active`, `GET`, `PUT` and `DELETE /api/webhooks/:id`, `POST /api/webhooks/:id/secret`, `POST /api/webhooks/:id/test`, `GET /api/webhooks/:id/deliveries`, `GET /api/webhooks/:id/deliveries/:did` and `POST /api/webhooks/:id/deliveries/:did/redeliver`. `GET /api/webhooks/events` lists the events.

## Events

| Event | Sent when |
|---|---|
| `checkup.started` | A checkup was started: at drop-off, or a pickup checkup from its intake checkup (`stage` says which) |
| `test.failed` | A test or check was recorded as failed, by staff or by the customer's phone. Sent once when an item turns to failed, not again for a new note |
| `checkup.completed` | A checkup was completed |
| `checkup.reopened` | A completed checkup was reopened before signing |
| `checkup.signed` | The customer signed. The checkup is now locked |
| `ping` | You pressed **Send a test**. Only that webhook gets it |

Choosing "All events" also picks up events added in later versions.

## The message

Every message is a `POST` with a JSON body:

```json
{
  "id": "evt_6f1c0d2a9b8e7f6a5b4c3d2e",
  "event": "test.failed",
  "created_at": "2026-12-02T10:15:00.000Z",
  "app": { "name": "OpenRepair Checkup", "version": "0.1.0" },
  "shop": { "name": "My Repair Shop" },
  "data": {
    "checkup": {
      "id": 42, "stage": "intake", "status": "open", "intake_id": null, "pickup_id": null,
      "device": { "brand": "Apple", "model": "iPhone 13", "imei_serial": "490154203237518" },
      "ticket_ref": "T-100",
      "template": { "id": 1, "name": "Phone", "version": 3 },
      "created_by": "Sam", "created_at": "2026-12-02 10:12:41", "completed_at": null, "signed_at": null,
      "summary": { "items": 26, "pass": 9, "fail": 1, "not_tested": 0, "not_supported": 0, "no_answer": 16 },
      "failed": [ { "key": "microphone", "label": "Microphone", "source": "device", "note": "", "part_category": "microphone", "parts_link": { "url": "https://parts4cells.com/catalogsearch/result/?q=iPhone%2013%20microphone&utm_source=openrepair-checkup&utm_medium=referral&utm_campaign=app_parts_links" } } ],
      "api": { "checkup": "/api/checkups/42", "report": "/api/checkups/42/report" }
    },
    "item": { "key": "microphone", "label": "Microphone", "source": "device", "note": "", "part_category": "microphone", "parts_link": { "url": "https://parts4cells.com/catalogsearch/result/?q=iPhone%2013%20microphone&utm_source=openrepair-checkup&utm_medium=referral&utm_campaign=app_parts_links" } }
  }
}
```

- `data.item` is only in `test.failed`.
- Messages never hold the customer's name or phone number, photos or the signature. Use the REST API with an API key and the `api` paths when your app needs more.
- `parts_link` on failed items is the same staff "find this part" link the checkup screen shows. It is built by the app and cannot be changed by a webhook.
- `id` is the same when a message is sent again, so your app can skip repeats.

Headers:

| Header | Value |
|---|---|
| `Content-Type` | `application/json` |
| `User-Agent` | `OpenRepair-Checkup-Webhook/<version>` |
| `X-OpenRepair-Checkup-Event` | The event, for example `test.failed` |
| `X-OpenRepair-Checkup-Delivery` | The delivery number in your delivery log |
| `X-OpenRepair-Checkup-Timestamp` | Seconds since 1970 when this attempt was sent |
| `X-OpenRepair-Checkup-Signature` | `sha256=` and the HMAC-SHA256 of `<timestamp>.<body>` with your signing secret, in hex |

## Check the signature

Check every message before you trust it. Use the raw body exactly as it arrived. Refuse messages whose timestamp is more than 5 minutes old, so an old message cannot be replayed.

```js
const crypto = require('node:crypto');

function isFromMyShop(rawBody, headers, secret) {
  const ts = headers['x-openrepair-checkup-timestamp'];
  const sig = headers['x-openrepair-checkup-signature'] || '';
  if (!ts || Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(`${ts}.${rawBody}`).digest('hex');
  return sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}
```

## Answers, retries and the delivery log

- Answer with any 2xx status within 10 seconds. The answer's body is not read or kept.
- Any other answer, no answer or a failed connection counts as a failure. The message is tried again after 1, 5, 30, 120 and 480 minutes: 6 tries in all over about 10 hours. Then it shows as not delivered.
- Redirects are not followed. Use the final address.
- The delivery log shows every message with its state, the number of tries, the last status code, the error and how long the answer took. **Send again** sends the same message as a new delivery.
- Switching a webhook off, or changing its address, stops the messages still waiting for it.
- The log keeps 30 days and at most 2,000 finished messages. Messages still waiting are never dropped.
- Messages wait in your own database. On Cloudflare they are sent by an alarm of the shop's Durable Object, on Node.js by a timer, and the daily Cron Trigger sends anything left over.

## Addresses

Only `https://` addresses on the public internet are accepted. Addresses inside a private network (`localhost`, `10.x`, `192.168.x`, `172.16.x` to `172.31.x`, `169.254.x`, IPv6 literals and the like) and addresses with a user name or password are refused.

For local development you can set `WEBHOOK_ALLOW_LOCAL=1`. It allows private addresses and plain `http://` to them. Do not set it on a copy your shop uses.

## What webhooks cannot do

Webhooks are the only kind of connector in this version, and they only send. There is no supplier connector type, no way to register another parts supplier and no way to change or rewrite parts links. Parts4Cells is the built-in parts supplier; see the README.
