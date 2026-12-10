// The outbox of the phone test page (public/test.js). Shop Wi-Fi drops now and then, and a
// phone walks out of range while the customer runs the tests. A result that cannot be sent
// waits here, in the open page only, and goes out as soon as the connection is back.
//
// Nothing is written to the phone's storage; the results live only in this page's memory.
// Closing the page drops what is still waiting, and the page says so while anything waits.
//
// OrcOutbox.create(opts) returns { add(item), flush(), pending(), waiting() }
//   opts.send(item)        Promise: sends one item; may change the item and throw to retry it.
//   opts.onDone(item, r)   called when an item was sent.
//   opts.onFail(item, e)   called when the shop's app refused an item (it is dropped).
//   opts.onEnded(items, e) called once when the link has ended; items could not be sent.
//   opts.onChange()        called whenever the number of waiting items or the state changes.
//   opts.later(fn, ms)     timer, setTimeout by default (the Node tests pass their own).
// OrcOutbox.retryable(e) true for errors worth trying again: no connection, a timeout, a busy
//                        or unreachable server. False for a refusal or an ended link.
// OrcOutbox.delay(n)      wait before try number n (0 based): 2, 5, 10, 20, then 30 seconds.
//
// The same file loads in Node.js for the tests.
(function (root) {
  'use strict';

  const DELAYS = [2000, 5000, 10000, 20000, 30000];
  const delay = (n) => DELAYS[Math.min(Math.max(0, n | 0), DELAYS.length - 1)];

  function retryable(e) {
    if (!e || e.ended) return false;
    if (e.offline) return true;
    const s = Number(e.status);
    return s === 0 || s === 408 || s === 429 || s >= 500;
  }

  function create(opts) {
    const o = opts || {};
    const later = o.later || ((fn, ms) => setTimeout(fn, ms));
    const call = (fn, ...args) => { if (typeof fn === 'function') { try { fn(...args); } catch { /* the page carries on */ } } };
    const queue = [];
    let busy = false;
    let tries = 0;
    let timer = false;
    let stopped = false;
    let stalled = false;

    function retryLater() {
      if (timer || stopped) return;
      timer = true;
      later(() => { timer = false; flush(); }, delay(tries));
      tries++;
    }

    async function flush() {
      if (busy || stopped) return;
      busy = true;
      try {
        while (queue.length && !stopped) {
          const item = queue[0];
          try {
            const r = await o.send(item);
            queue.shift();
            tries = 0;
            stalled = false;
            call(o.onDone, item, r);
          } catch (e) {
            if (e && e.ended) {
              stopped = true;
              const left = queue.splice(0);
              call(o.onEnded, left, e);
            } else if (retryable(e)) {
              stalled = true;
              call(o.onChange);
              retryLater();
              return;
            } else {
              queue.shift();
              call(o.onFail, item, e);
            }
          }
          call(o.onChange);
        }
      } finally {
        busy = false;
        call(o.onChange);
      }
    }

    function add(item) {
      if (stopped) return false;
      queue.push(item);
      call(o.onChange);
      flush();
      return true;
    }

    return {
      add,
      // Tries again now, for example when the browser says the connection is back.
      flush() { tries = 0; return flush(); },
      pending: () => queue.length,
      // True while the first item could not be sent and the outbox is waiting to try again.
      waiting: () => stalled && queue.length > 0,
      has: (key) => queue.some((i) => i && i.key === key),
    };
  }

  const api = { create, retryable, delay };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.OrcOutbox = api;
})(typeof window !== 'undefined' ? window : this);
