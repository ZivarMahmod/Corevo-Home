(function () {
  "use strict";

  var client = window.CorevoLiveReader;
  var byId = function (id) { return document.getElementById(id); };
  var tabs = Array.prototype.slice.call(document.querySelectorAll("[data-area]"));
  var status = byId("status");
  var rows = byId("rows");
  var freshness = byId("freshness");
  var filter = byId("filter");
  var refresh = byId("refresh");
  var privacy = byId("privacy");
  var area = "overview";
  var selectedPage = 0;
  var lowOnly = false;
  var masked = true;
  var pageSize = 5;
  var model = null;
  var lastContent = null;
  var expanded = Object.create(null);
  var stockholm = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Stockholm", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit"
  });
  var stockholmEvent = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Stockholm", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZoneName: "short"
  });
  var dateOnly = new Intl.DateTimeFormat("sv-SE", { timeZone: "UTC", month: "short", day: "numeric" });
  var sourceMessages = {
    idle: "",
    blocked_source: "Inte ansluten. Ingen godkänd datakälla är konfigurerad för den här vyn.",
    loading: "Hämtar …",
    auth: "Lässessionen saknas, har gått ut eller har inte åtkomst.",
    stale: "Föråldrat. Visar senast hämtade värden.",
    error: "Källan kunde inte läsas.",
    ready: ""
  };

  function node(type, content) {
    var element = document.createElement(type);
    if (content) element.textContent = content;
    return element;
  }

  function money(values) {
    if (values === null) return "Okänt";
    return values.length ? values.map(client.formatAmount).join("  ·  ") : "Inga belopp";
  }

  function amount(value, unit) {
    return value === null ? "Okänt" : value.replace(".", ",") + " " + unit;
  }

  function listRows(value) {
    var data = value.data;
    if (area === "overview") {
      var items = [
        { title: "Dagens försäljning", details: [money(data.sales)] },
        { title: "Genomförda köp", details: [data.completedPurchases === null ? "Okänt" : String(data.completedPurchases)] },
        { title: "Avvikelser", details: data.alerts === null ? ["Okänt"] : data.alerts.length ? data.alerts : ["Inga registrerade"] }
      ];
      return items;
    }
    if (area === "kiosks") return data.map(function (kiosk) {
      var technical = { online: "Online", offline: "Offline", unknown: "Okänd" };
      var opening = { open: "Öppen", closed: "Stängd", unknown: "Okänt" };
      var details = ["Teknisk status · " + technical[kiosk.technical], "Öppetläge · " + opening[kiosk.opening],
        "Dagens försäljning · " + money(kiosk.sales)];
      if (kiosk.heartbeatAt !== null) details.push("Senaste livstecken · " + stockholm.format(kiosk.heartbeatAt));
      return { title: kiosk.name + "  ·  " + technical[kiosk.technical], details: details };
    });
    if (area === "stock") return data.filter(function (item) {
      return !lowOnly || item.low === true;
    }).map(function (item) {
      var parts = [item.article, item.variant, item.location].filter(Boolean);
      if (item.low) parts.push("Lågt lager");
      return {
        title: parts.join("  ·  "),
        details: [
          "Fysiskt · " + amount(item.physical, item.unit),
          "Disponibelt · " + amount(item.available, item.unit),
          "Reserverat · " + amount(item.reserved, item.unit)
        ]
      };
    });
    return data.map(function (event) {
      var when;
      if (event.allDay) {
        var first = Date.parse(event.start + "T00:00:00Z");
        var last = Date.parse(event.end + "T00:00:00Z") - 86400000;
        when = "Heldag · " + dateOnly.format(first);
        if (last > first) when += " – " + dateOnly.format(last);
      } else when = stockholmEvent.format(event.start) + " – " + stockholmEvent.format(event.end);
      var details = [when];
      if (event.recurring) details.push("Återkommande");
      if (event.status === "cancelled") details.push("Inställd");
      return { title: (event.status === "cancelled" ? "Inställd · " : "") + event.title, details: details };
    });
  }

  function renderList(value) {
    var previousControl = document.activeElement && document.activeElement.getAttribute("data-list-focus");
    var items = listRows(value);
    selectedPage = Math.min(selectedPage, Math.max(0, Math.ceil(items.length / pageSize) - 1));
    var start = selectedPage * pageSize;
    rows.textContent = "";
    items.slice(start, start + pageSize).forEach(function (item, index) {
      var key = area + "-" + String(start + index);
      var entry = node("div");
      entry.className = "entry";
      if (area === "overview") {
        entry.appendChild(node("strong", item.title));
        item.details.forEach(function (line) { entry.appendChild(node("p", line)); });
      } else {
        var button = node("button", item.title);
        button.type = "button";
        button.setAttribute("data-list-focus", key);
        button.setAttribute("aria-controls", "detail-" + key);
        var panel = node("div");
        panel.id = "detail-" + key;
        item.details.forEach(function (line) { panel.appendChild(node("p", line)); });
        var toggle = function () {
          panel.hidden = !expanded[key];
          button.setAttribute("aria-expanded", String(!panel.hidden));
        };
        button.addEventListener("click", function () { expanded[key] = !expanded[key]; toggle(); });
        toggle();
        entry.appendChild(button);
        entry.appendChild(panel);
      }
      rows.appendChild(entry);
    });
    if (!items.length) {
      rows.appendChild(node("p", area === "stock" && lowOnly ? "Inga poster matchar filtret." : "Inga poster i källan."));
    }
    if (items.length > pageSize) {
      var pager = node("div");
      pager.className = "pager";
      var prev = node("button", "Föregående");
      var next = node("button", "Nästa");
      prev.type = next.type = "button";
      prev.setAttribute("data-list-focus", "prev");
      next.setAttribute("data-list-focus", "next");
      prev.disabled = start === 0;
      next.disabled = start + pageSize >= items.length;
      prev.addEventListener("click", function () { selectedPage--; renderList(value); });
      next.addEventListener("click", function () { selectedPage++; renderList(value); });
      pager.appendChild(prev);
      pager.appendChild(node("span", (selectedPage + 1) + " / " + Math.ceil(items.length / pageSize)));
      pager.appendChild(next);
      rows.appendChild(pager);
    }
    if (previousControl) {
      var control = rows.querySelector('[data-list-focus="' + previousControl + '"]');
      if (control && !control.disabled) control.focus();
      else {
        var first = rows.querySelector("button");
        (first || selectedTab()).focus();
      }
    }
  }

  function selectedTab() {
    return tabs.filter(function (tab) { return tab.getAttribute("data-area") === area; })[0];
  }

  function render() {
    if (!model) return;
    var data = masked ? null : model.value;
    var hasFocus = rows.contains(document.activeElement);
    var message = masked && model.configured ? "Affärsdata är dold." : sourceMessages[model.state];
    if (status.textContent !== message) status.textContent = message;
    if (!masked && ["auth", "error", "stale"].indexOf(model.state) !== -1) status.setAttribute("data-alert", "");
    else status.removeAttribute("data-alert");
    filter.hidden = !data || area !== "stock";
    refresh.hidden = masked || !model.configured;
    if (data && lastContent !== data) renderList(data);
    if (!data) {
      rows.textContent = "";
      if (hasFocus || filter.hidden && document.activeElement === filter || refresh.hidden && document.activeElement === refresh) selectedTab().focus();
    }
    lastContent = data;
    var age = data && Math.max(0, Math.floor((Date.now() - data.sourceUpdatedAt) / 60000));
    freshness.textContent = data ? [
      "Källa " + data.source, "Källuppdatering " + stockholm.format(data.sourceUpdatedAt) + " (" + age + " min)",
      "Senast hämtad " + stockholm.format(model.lastReadAt)
    ].join("  ·  ") : "";
  }

  var reader = client.createReader(window.corevoLiveConnection, function (value) {
    model = value;
    render();
  });
  window.corevoLiveConnection = null;

  function updatePrivacy() {
    privacy.textContent = masked ? "Visa affärsdata" : "Dölj affärsdata";
    privacy.setAttribute("aria-pressed", String(masked));
    reader.setVisible(!masked && !document.hidden);
  }

  tabs.forEach(function (tab) {
    tab.addEventListener("click", function () {
      tabs.forEach(function (item) { item.removeAttribute("aria-current"); });
      tab.setAttribute("aria-current", "true");
      area = tab.getAttribute("data-area");
      byId("title").textContent = tab.textContent;
      selectedPage = 0;
      expanded = Object.create(null);
      reader.select(area);
    });
  });
  refresh.addEventListener("click", function () { reader.refresh(); });
  filter.addEventListener("click", function () {
    lowOnly = !lowOnly;
    selectedPage = 0;
    expanded = Object.create(null);
    filter.setAttribute("aria-pressed", String(lowOnly));
    filter.textContent = lowOnly ? "Visa allt lager" : "Visa lågt lager";
    if (model.value) renderList(model.value);
  });
  privacy.addEventListener("click", function () { masked = !masked; updatePrivacy(); });
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) masked = true;
    updatePrivacy();
  });
  window.addEventListener("pagehide", function () { masked = true; updatePrivacy(); });
  window.addEventListener("online", function () { reader.setOnline(true); });
  window.addEventListener("offline", function () { reader.setOnline(false); });

  document.addEventListener("keydown", function (event) {
    var key = event.keyCode;
    if (key === 10009 || key === 27) {
      if (!masked) {
        masked = true;
        updatePrivacy();
        selectedTab().focus();
        event.preventDefault();
      } else if (window.tizen && window.tizen.application) window.tizen.application.getCurrentApplication().exit();
      return;
    }
    if ([37, 38, 39, 40].indexOf(key) === -1) return;
    event.preventDefault();
    var focus = document.activeElement;
    var from = focus.getBoundingClientRect();
    var buttons = Array.prototype.slice.call(document.querySelectorAll("button:not([disabled])"));
    var best = { element: null, distance: Infinity };
    buttons.forEach(function (button) {
      if (button === focus || button.offsetWidth === 0) return;
      var to = button.getBoundingClientRect();
      var x = to.left + to.width / 2 - from.left - from.width / 2;
      var y = to.top + to.height / 2 - from.top - from.height / 2;
      var along = key === 37 ? -x : key === 38 ? -y : key === 39 ? x : y;
      var across = key === 37 || key === 39 ? y : x;
      if (along <= 1) return;
      var distance = along + Math.abs(across) * 2;
      if (distance < best.distance) best = { element: button, distance: distance };
    });
    if (best.element) best.element.focus();
  });

  reader.select(area);
  reader.setOnline(navigator.onLine);
  updatePrivacy();
  selectedTab().focus();
}());
