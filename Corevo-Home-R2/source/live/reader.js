(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.CorevoLiveReader = factory();
}(typeof window === "undefined" ? this : window, function () {
  "use strict";

  var intervals = { overview: 30000, kiosks: 30000, stock: 60000, calendar: 300000 };
  var maximumBytes = 65536;
  var timeout = 7000;

  function requireValue(condition) {
    if (!condition) throw new Error("invalid_source_response");
  }

  function shape(value, keys) {
    requireValue(value && typeof value === "object" && !Array.isArray(value));
    Object.keys(value).forEach(function (key) { requireValue(keys.indexOf(key) !== -1); });
  }

  function label(value, maximum) {
    requireValue(typeof value === "string" && value.length > 0 && value.length <= (maximum || 96));
    return value;
  }

  function dateOnly(value) {
    requireValue(typeof value === "string" && /^\d{4}-\d\d-\d\d$/.test(value));
    var parsed = new Date(value + "T00:00:00Z");
    requireValue(Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value);
    return value;
  }

  function instant(value) {
    requireValue(typeof value === "string" && /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value));
    dateOnly(value.slice(0, 10));
    var time = Date.parse(value);
    requireValue(Number.isFinite(time));
    return time;
  }

  function decimal(value) {
    if (value === null) return null;
    requireValue(typeof value === "string" && /^-?(?:0|[1-9]\d{0,14})(?:\.\d{1,6})?$/.test(value));
    return value;
  }

  function choice(value, values) {
    requireValue(values.indexOf(value) !== -1);
    return value;
  }

  function many(value, item, maximum) {
    requireValue(Array.isArray(value) && value.length <= maximum);
    return value.map(item);
  }

  function amounts(value) {
    var seen = Object.create(null);
    return many(value, function (amount) {
      shape(amount, ["currency", "minor", "scale"]);
      requireValue(typeof amount.currency === "string" && /^[A-Z]{3}$/.test(amount.currency) && !seen[amount.currency]);
      requireValue(typeof amount.minor === "string" && /^(?:0|-?[1-9]\d{0,17})$/.test(amount.minor));
      requireValue(Number.isInteger(amount.scale) && amount.scale >= 0 && amount.scale <= 4);
      seen[amount.currency] = true;
      return { currency: amount.currency, minor: amount.minor, scale: amount.scale };
    }, 12);
  }

  function kiosk(value) {
    shape(value, ["name", "sales", "technical", "opening", "heartbeatAt"]);
    var technical = choice(value.technical, ["online", "offline", "unknown"]);
    var heartbeat = value.heartbeatAt === null ? null : instant(value.heartbeatAt);
    requireValue(technical === "unknown" || heartbeat !== null);
    return {
      name: label(value.name),
      sales: value.sales === null ? null : amounts(value.sales),
      technical: technical,
      opening: choice(value.opening, ["open", "closed", "unknown"]),
      heartbeatAt: heartbeat
    };
  }

  function stock(value) {
    shape(value, ["article", "variant", "location", "unit", "physical", "available", "reserved", "low"]);
    return {
      article: label(value.article),
      variant: value.variant === null ? null : label(value.variant),
      location: label(value.location),
      unit: label(value.unit, 20),
      physical: decimal(value.physical),
      available: decimal(value.available),
      reserved: decimal(value.reserved),
      low: choice(value.low, [true, false, null])
    };
  }

  function event(value) {
    shape(value, ["title", "start", "end", "allDay", "recurring", "status"]);
    var allDay = choice(value.allDay, [true, false]);
    var start = allDay ? dateOnly(value.start) : instant(value.start);
    var end = allDay ? dateOnly(value.end) : instant(value.end);
    requireValue(end > start);
    return {
      title: label(value.title), start: start, end: end, allDay: allDay,
      recurring: choice(value.recurring, [true, false]),
      status: choice(value.status, ["scheduled", "cancelled"])
    };
  }

  function stockholmDay(time) {
    var parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Stockholm", year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(time);
    var values = {};
    parts.forEach(function (part) { values[part.type] = part.value; });
    return values.year + "-" + values.month + "-" + values.day;
  }

  function parse(area, raw, now) {
    requireValue(Object.prototype.hasOwnProperty.call(intervals, area));
    shape(raw, ["sourceUpdatedAt", "source", "day", "timezone", "data"]);
    requireValue(raw.timezone === "Europe/Stockholm");
    var updatedAt = instant(raw.sourceUpdatedAt);
    requireValue(updatedAt <= now + 60000);
    var source = label(raw.source, 60);
    var day = dateOnly(raw.day);
    requireValue(day === stockholmDay(now));
    var data = raw.data;
    if (area === "overview") {
      shape(data, ["sales", "completedPurchases", "alerts"]);
      var count = data.completedPurchases;
      requireValue(count === null || Number.isSafeInteger(count) && count >= 0);
      data = {
        sales: data.sales === null ? null : amounts(data.sales),
        completedPurchases: count,
        alerts: data.alerts === null ? null : many(data.alerts, function (item) { return label(item, 140); }, 20)
      };
    } else if (area === "kiosks") data = many(data, kiosk, 60);
    else if (area === "stock") data = many(data, stock, 240);
    else data = many(data, event, 100);
    return { source: source, sourceUpdatedAt: updatedAt, day: day, data: data };
  }

  function formatAmount(amount) {
    var negative = amount.minor.charAt(0) === "-";
    var digits = negative ? amount.minor.slice(1) : amount.minor;
    while (digits.length <= amount.scale) digits = "0" + digits;
    var separator = digits.length - amount.scale;
    var whole = digits.slice(0, separator).replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0");
    var fraction = amount.scale > 0 ? "," + digits.slice(separator) : "";
    return (negative ? "−" : "") + whole + fraction + "\u00a0" + amount.currency;
  }

  function readJson(response, controller) {
    if (response.status === 401 || response.status === 403) throw new Error("auth");
    if (!response.ok) throw new Error("network");
    var mime = response.headers.get("content-type") || "";
    var declaredLength = Number(response.headers.get("content-length"));
    if (!/^application\/json(?:\s*;|$)/i.test(mime) || declaredLength > maximumBytes ||
        !response.body || typeof response.body.getReader !== "function") {
      controller.abort();
      throw new Error("invalid_source_response");
    }
    var stream = response.body.getReader();
    var decoder = new TextDecoder("utf-8", { fatal: true });
    var length = 0;
    var decoded = "";

    function next() {
      return stream.read().then(function (chunk) {
        if (chunk.done) return JSON.parse(decoded + decoder.decode());
        length += chunk.value.byteLength;
        if (length > maximumBytes) {
          controller.abort();
          throw new Error("invalid_source_response");
        }
        decoded += decoder.decode(chunk.value, { stream: true });
        return next();
      });
    }
    return next();
  }

  function createReader(connection, notify, options) {
    options = options || {};
    var now = options.now || Date.now;
    var request = options.request || (typeof fetch === "function" && function (url, requestOptions) { return fetch(url, requestOptions); });
    var Controller = options.Controller || (typeof AbortController === "function" && AbortController);
    var schedule = options.schedule || setTimeout;
    var cancel = options.cancel || clearTimeout;
    var items = Object.create(null);
    var active = null;
    var visible = false;
    var timer;
    var lastManual = -Infinity;
    var refreshBlocked = false;
    var sessionScope = null;
    var sessionExpires = null;

    Object.keys(intervals).forEach(function (area) {
      var endpoint = connection && connection.endpoints && connection.endpoints[area];
      var url;
      try { if (endpoint) url = new URL(endpoint); } catch (invalid) { url = null; }
      var safe = url && url.protocol === "https:" && url.origin === connection.origin &&
        !url.username && !url.password && !url.search && !url.hash &&
        typeof connection.getSession === "function" && request && Controller && typeof TextDecoder === "function";
      items[area] = { url: safe ? url.href : null, value: null, readAt: null, status: safe ? "idle" : "blocked_source", due: 0, failures: 0, flight: null };
    });

    function snapshot(area) {
      var item = items[area];
      if (sessionExpires !== null && now() >= sessionExpires) {
        resetData("auth");
        sessionScope = null;
        sessionExpires = null;
      }
      var value = item.value;
      var state = item.status;
      if (value && value.day !== stockholmDay(now())) {
        value = null;
        state = state === "ready" ? "idle" : state;
      }
      if (value && (state === "stale" || now() - value.sourceUpdatedAt > intervals[area] * 2)) state = "stale";
      if (state === "stale" && !value) state = "error";
      return { state: state, value: value, lastReadAt: value ? item.readAt : null, configured: !!item.url };
    }

    function render() {
      if (active) notify(snapshot(active));
    }

    function resetData(status) {
      Object.keys(items).forEach(function (area) {
        items[area].value = null;
        items[area].readAt = null;
        if (status && items[area].url) items[area].status = status;
      });
    }

    function arrange() {
      cancel(timer);
      if (visible && active && items[active].url) {
        var due = !refreshBlocked && !items[active].flight ? items[active].due - now() : Infinity;
        var expiry = sessionExpires !== null ? sessionExpires - now() : Infinity;
        if (Number.isFinite(Math.min(due, expiry))) {
          timer = schedule(function () { render(); pump(); }, Math.max(Math.min(due, expiry), 0));
        }
      }
    }

    function pump() {
      if (!active || !visible || refreshBlocked) return;
      var area = active;
      var item = items[area];
      if (!item.url || item.flight) return;
      if (item.due > now()) { arrange(); return; }
      var controller = new Controller();
      var flight = { controller: controller, paused: false };
      item.flight = flight;
      if (!item.value) item.status = "loading";
      render();

      var deadline;
      var expiration = new Promise(function (resolve, reject) {
        deadline = schedule(function () {
          controller.abort();
          reject(new Error("timeout"));
        }, timeout);
      });
      var operation = Promise.resolve().then(function () {
        if (controller.signal.aborted) throw new Error("aborted");
        return connection.getSession();
      }).then(function (session) {
        if (controller.signal.aborted) throw new Error("aborted");
        if (!session || typeof session.accessToken !== "string" || !session.accessToken ||
            typeof session.scope !== "string" || !session.scope || !Number.isFinite(session.expiresAt) || session.expiresAt <= now()) {
          throw new Error("auth");
        }
        if (sessionScope !== session.scope) { resetData(); render(); }
        sessionScope = session.scope;
        sessionExpires = session.expiresAt;
        arrange();
        return request(item.url, {
          method: "GET", headers: { Accept: "application/json", Authorization: "Bearer " + session.accessToken },
          credentials: "omit", redirect: "error", cache: "no-store", signal: controller.signal
        }).then(function (response) { return readJson(response, controller); }).then(function (response) {
          if (session.expiresAt <= now()) throw new Error("auth");
          return parse(area, response, now());
        });
      });
      Promise.race([operation, expiration]).then(function (value) {
        if (flight.paused) return;
        item.value = value;
        item.readAt = now();
        item.status = "ready";
        item.failures = 0;
        item.due = now() + intervals[area];
      }, function (error) {
        if (flight.paused) return;
        if (error.message === "auth") {
          resetData("auth");
          sessionScope = null;
          sessionExpires = null;
        } else item.status = item.value ? "stale" : "error";
        item.failures = Math.min(item.failures + 1, 3);
        item.due = now() + intervals[area] * Math.pow(2, item.failures - 1);
      }).then(function () {
        cancel(deadline);
        item.flight = null;
        if (flight.paused) {
          item.status = refreshBlocked ? (item.value ? "stale" : "error") : (item.value ? item.status : "idle");
          item.due = 0;
        }
        render();
        arrange();
      });
    }

    function pause(area) {
      var flight = area && items[area].flight;
      if (flight) {
        flight.paused = true;
        flight.controller.abort();
      }
    }

    return {
      select: function (area) {
        requireValue(Object.prototype.hasOwnProperty.call(items, area));
        if (active !== area) pause(active);
        active = area;
        render();
        arrange();
      },
      setVisible: function (value) {
        visible = value;
        if (!visible) {
          pause(active);
          resetData();
          sessionScope = null;
          sessionExpires = null;
          Object.keys(items).forEach(function (area) {
            if (items[area].url) { items[area].status = "idle"; items[area].due = 0; }
          });
        }
        render();
        arrange();
      },
      setOnline: function (value) {
        refreshBlocked = !value;
        if (!active || !items[active].url) return;
        var item = items[active];
        if (refreshBlocked) {
          pause(active);
          item.status = item.value ? "stale" : "error";
          item.due = now() + intervals[active];
        } else if (!item.flight) item.due = now();
        render();
        arrange();
      },
      refresh: function () {
        if (!visible || refreshBlocked || !active || now() - lastManual < 3000) return;
        var item = items[active];
        if (!item.url || item.flight || item.failures > 0 && item.due > now()) return;
        lastManual = now();
        item.due = now();
        arrange();
      },
      snapshot: snapshot
    };
  }

  return { createReader: createReader, formatAmount: formatAmount, parse: parse, stockholmDay: stockholmDay };
}));
