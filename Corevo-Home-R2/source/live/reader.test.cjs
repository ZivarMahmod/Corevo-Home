"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { createReader, formatAmount, parse, stockholmDay } = require("./reader.js");

const start = Date.parse("2026-10-25T01:30:00Z");
const areas = ["overview", "kiosks", "stock", "calendar"];

function envelope(data, time = start) {
  return {
    source: "Syntetisk testkälla", day: stockholmDay(time), timezone: "Europe/Stockholm",
    sourceUpdatedAt: new Date(time).toISOString(), data
  };
}

function overview() {
  return { sales: [{ currency: "SEK", minor: "-123456789012345678", scale: 2 }], completedPurchases: 0, alerts: [] };
}

function environment(response, options = {}) {
  let time = start;
  let timerId = 0;
  let calls = [];
  const timers = new Map();
  const origin = "https://corevo-live.invalid";
  const connection = {
    origin,
    endpoints: Object.fromEntries(areas.map((key) => [key, origin + "/" + key])),
    getSession: () => ({ accessToken: "only-test", scope: "test-scope", expiresAt: start + 3600000 })
  };
  const notify = () => {};
  const reader = createReader(Object.assign(connection, options.connection), notify, {
    now: () => time,
    schedule: (callback, wait) => { timers.set(++timerId, { callback, due: time + wait }); return timerId; },
    cancel: (timer) => timers.delete(timer),
    request: async (url, request) => {
      calls.push({ url, request });
      return response(url, request, calls.length, time);
    }
  });
  const flush = () => new Promise(setImmediate);
  async function advance(by = 0) {
    const goal = time + by;
    for (;;) {
      const next = [...timers].sort((a, b) => a[1].due - b[1].due)[0];
      if (!next || next[1].due > goal) break;
      timers.delete(next[0]);
      time = next[1].due;
      next[1].callback();
      await flush();
    }
    time = goal;
    await flush();
  }
  return { reader, advance, calls };
}

function json(data) {
  return new Response(JSON.stringify(data), { headers: { "content-type": "application/json" } });
}

test("an unconfigured or mismatched origin stays disconnected with no reads", async () => {
  const blocked = createReader(null, () => {});
  areas.forEach((area) => assert.equal(blocked.snapshot(area).state, "blocked_source"));
  const { reader, advance, calls } = environment(() => assert.fail("called unapproved endpoint"), {
    connection: { endpoints: { overview: "https://wrong.invalid/overview" } }
  });
  reader.select("overview");
  reader.setVisible(true);
  await advance(600000);
  assert.equal(reader.snapshot("overview").state, "blocked_source");
  assert.equal(calls.length, 0);
});

test("exact minor-unit currencies and null versus zero", () => {
  const value = parse("overview", envelope(overview()), start);
  assert.equal(formatAmount(value.data.sales[0]), "−1\u00a0234\u00a0567\u00a0890\u00a0123\u00a0456,78\u00a0SEK");
  assert.equal(formatAmount({ currency: "JPY", minor: "0", scale: 0 }), "0\u00a0JPY");
  assert.equal(value.data.completedPurchases, 0);
  const unknown = parse("overview", envelope({ sales: null, completedPurchases: null, alerts: null }), start);
  assert.equal(unknown.data.sales, null);
  assert.equal(unknown.data.completedPurchases, null);
  assert.throws(() => parse("overview", envelope({ ...overview(), customers: [] }), start));
  assert.throws(() => parse("overview", envelope({ ...overview(), sales: [{ currency: "SEK", minor: 1, scale: 2 }] }), start));
});

test("kiosk statuses require real heartbeat and stock preserves null, variant and location", () => {
  const kiosk = { name: "Testkiosk", sales: null, technical: "offline", opening: "open", heartbeatAt: "2026-10-25T00:30:00Z" };
  assert.equal(parse("kiosks", envelope([kiosk]), start).data[0].opening, "open");
  assert.throws(() => parse("kiosks", envelope([{ ...kiosk, heartbeatAt: null }]), start));
  const stock = { article: "Testartikel", variant: "1 L", location: "Förråd", unit: "st", physical: "0", available: null, reserved: "0", low: null };
  const observed = parse("stock", envelope([stock]), start).data[0];
  assert.equal(observed.physical, "0");
  assert.equal(observed.available, null);
  assert.equal(observed.location, "Förråd");
  assert.equal(observed.variant, "1 L");
});

test("Stockholm day boundaries, repeated local hour, all-day events and cancellations", () => {
  assert.equal(stockholmDay(Date.parse("2026-07-04T22:01:00Z")), "2026-07-05");
  assert.equal(stockholmDay(Date.parse("2026-01-04T22:01:00Z")), "2026-01-04");
  const allDay = { title: "Helg", start: "2026-10-25", end: "2026-10-26", allDay: true, recurring: false, status: "scheduled" };
  const cancelled = { title: "Möte", start: "2026-10-25T02:10:00+02:00", end: "2026-10-25T02:10:00+01:00", allDay: false, recurring: true, status: "cancelled" };
  const value = parse("calendar", envelope([allDay, cancelled]), start);
  assert.equal(value.data[0].start, "2026-10-25");
  assert.equal(value.data[1].end - value.data[1].start, 3600000);
  assert.equal(value.data[1].recurring, true);
  assert.equal(value.data[1].status, "cancelled");
  assert.throws(() => parse("calendar", envelope([{ ...allDay, attendees: [] }]), start));
  assert.throws(() => parse("calendar", envelope([{ ...allDay, start: "2026-02-30" }]), start));
});

test("GET only, no credentials cookie, no redirects, source freshness separate from successful read", async () => {
  const { reader, advance, calls } = environment(() => json(envelope(overview(), start - 120000)));
  reader.select("overview");
  reader.setVisible(true);
  await advance();
  const snapshot = reader.snapshot("overview");
  assert.equal(snapshot.state, "stale");
  assert.equal(snapshot.value.sourceUpdatedAt, start - 120000);
  assert.equal(snapshot.lastReadAt, start);
  assert.equal(calls[0].request.method, "GET");
  assert.equal(calls[0].request.credentials, "omit");
  assert.equal(calls[0].request.redirect, "error");
  assert.equal(calls[0].request.cache, "no-store");
});

test("aborts on tab change, coalesces refresh and makes no background reads", async () => {
  const neverUntilAbort = (_, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(new Error("abort")));
  });
  const { reader, advance, calls } = environment(neverUntilAbort);
  reader.select("overview");
  reader.setVisible(true);
  for (let index = 0; index < 10; index++) reader.refresh();
  await advance();
  for (let index = 0; index < 10; index++) reader.refresh();
  assert.equal(calls.length, 1);
  reader.select("stock");
  await advance();
  assert.equal(calls[0].request.signal.aborted, true);
  assert.equal(calls[1].url.endsWith("/stock"), true);
  reader.setVisible(false);
  await advance(700000);
  assert.equal(calls[1].request.signal.aborted, true);
  assert.equal(calls.length, 2);
});

test("aborts at timeout, keeps stale values during failure, and clears after rejected authorization", async () => {
  const { reader, advance, calls } = environment((url, request, count, time) => {
    if (count === 1) return json(envelope(overview(), time));
    if (count === 2) return new Promise(() => {});
    return new Response(null, { status: 401 });
  });
  reader.select("overview");
  reader.setVisible(true);
  await advance();
  assert.equal(reader.snapshot("overview").state, "ready");
  await advance(37000);
  assert.equal(calls[1].request.signal.aborted, true);
  assert.equal(reader.snapshot("overview").state, "stale");
  assert.equal(reader.snapshot("overview").lastReadAt, start);
  reader.refresh();
  await advance(30000);
  assert.equal(calls.length, 3);
  assert.equal(reader.snapshot("overview").state, "auth");
  assert.equal(reader.snapshot("overview").value, null);
});

test("session expiry clears current data before the next scheduled fetch", async () => {
  const { reader, advance } = environment(() => json(envelope(overview())), {
    connection: { getSession: () => ({ accessToken: "only-test", scope: "scope", expiresAt: start + 5000 }) }
  });
  reader.select("overview");
  reader.setVisible(true);
  await advance();
  assert.equal(reader.snapshot("overview").state, "ready");
  reader.setOnline(false);
  await advance(5000);
  assert.equal(reader.snapshot("overview").value, null);
  assert.equal(reader.snapshot("overview").state, "auth");
});

test("offline pauses all reads, masks clear cached data, and reconnect uses the same queue", async () => {
  const { reader, advance, calls } = environment((url, request, count, time) => json(envelope(overview(), time)));
  reader.select("overview");
  reader.setVisible(true);
  await advance();
  reader.setOnline(false);
  await advance(300000);
  assert.equal(calls.length, 1);
  assert.equal(reader.snapshot("overview").state, "stale");
  reader.setVisible(false);
  assert.equal(reader.snapshot("overview").value, null);
  reader.setOnline(true);
  await advance(300000);
  assert.equal(calls.length, 1);
  reader.setVisible(true);
  await advance();
  assert.equal(calls.length, 2);
  assert.equal(reader.snapshot("overview").state, "ready");
});

test("unbounded or non-JSON source responses are rejected without values", async () => {
  const large = new Response("x".repeat(65537), { headers: { "content-type": "application/json" } });
  const { reader, advance } = environment(() => large);
  reader.select("overview");
  reader.setVisible(true);
  await advance();
  assert.equal(reader.snapshot("overview").state, "error");
  assert.equal(reader.snapshot("overview").value, null);
});
