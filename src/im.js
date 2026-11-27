/* Integrated Module app, the class page: a group signs in (the number and PIN it has in the Marketplace Laboratory),
   downloads its data and enters its answers. Two tabs, one per route. Depends on IMCore (im_core.js).
   Nothing here knows the market: the page gets every passenger's characteristics, the group's own survey replies
   and, once Task 3 is released, the Nairobi valuations; the true Lima valuations stay in the class record. */
(function () {
  "use strict";
  var C = IMCore, esc = C.esc, fmt = C.fmt, money = C.money;
  var CONFIG = window.IM_CONFIG || {};
  var ENDPOINT = (CONFIG.endpoint || "").trim(), TOKEN = CONFIG.token || "";
  var CLASSES = (CONFIG.classes || []).map(function (c) { return String(c).trim().toUpperCase(); }).filter(Boolean);
  var COLUMN_NAMES = { age: "age", income: "annual_household_income", purpose: "purpose_of_trip", trips: "long_haul_trips_last_year", loyalty: "loyalty_member", children: "travels_with_children", distance: "distance_to_airport_km" };
  var CASES = [["eco", "Economy class only", ["q", "p"]], ["bus", "Business class only", ["q", "p"]], ["mixed", "Mixed-class aircraft", ["qe", "pe", "qb", "pb"]], ["loaner", "Fixed-size loaner", ["qe", "pe", "qb", "pb"]]];
  var FIELD = { q: "Number of seats", p: "Price of a seat ($)", qe: "Economy seats", pe: "Economy price ($)", qb: "Business-class seats", pb: "Business-class price ($)", profit: "Predicted weekly profit ($)" };

  function $(id) { return document.getElementById(id); }
  function normalizeClass(raw) {
    var s = String(raw == null ? "" : raw).trim();
    if (!CLASSES.length) return s;
    var up = s.toUpperCase().replace(/\s+/g, "");
    for (var i = 0; i < CLASSES.length; i++) if (up.indexOf(CLASSES[i]) === 0) return CLASSES[i];
    return null;
  }
  function classLink(code) { return location.origin + location.pathname + "?class=" + encodeURIComponent(code); }
  function when(isoText) {
    if (!isoText) return "";
    var d = new Date(isoText);
    return d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/London" }).replace(",", "") + " at " +
           d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Europe/London" });
  }
  function clockTime(ts) { return ts ? new Date(ts * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZone: "Europe/London" }).replace(",", "") : ""; }
  function left(isoText) {
    if (!isoText || !S.state) return "";
    var ms = new Date(isoText).getTime() - serverNow(), m = Math.floor(ms / 60000);
    if (ms <= 0) return "";
    if (m < 60) return " (in " + m + " minute" + (m === 1 ? "" : "s") + ")";
    var h = Math.floor(m / 60);
    if (h < 48) return " (in " + h + " hour" + (h === 1 ? "" : "s") + (h < 6 ? " " + (m % 60) + " min" : "") + ")";
    return " (in " + Math.floor(h / 24) + " days)";
  }
  function onDay(isoText) { return isoText ? "on " + when(isoText) : "at a time to be announced"; }
  function numText(v) { return String(v == null ? "" : v).trim(); }
  function numOrText(v) { return C.typedNumber(v); }      // 912, 912.5 and 3,411 are numbers; anything else stays text and is refused by the checks
  function asNum(v) { var x = C.typedNumber(v); return typeof x === "number" ? x : 0; }
  function download(name, text) {
    var a = document.createElement("a"), url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }

  // ---- state ----------------------------------------------------------------------------------------------------
  var S = { classCode: "", rawClass: "", classInvalid: false, group: null, editingGroup: false, tab: "lima",
            state: null, stateJson: "", readAt: 0, lima: null, nairobi: null, field: {}, draft: {}, touched: {}, msg: {}, busy: {} };
  function groupKey() { return S.group ? "Group " + S.group.number : "_"; }
  function saveLocal() { try { localStorage.setItem("im:" + S.classCode + ":last", S.group ? JSON.stringify(S.group) : ""); localStorage.setItem("im:" + S.classCode + ":tab", S.tab); } catch (e) {} }
  function loadStored(key) { try { var s = localStorage.getItem(key); return s ? JSON.parse(s) : null; } catch (e) { return null; } }
  function serverNow() { return S.state ? new Date(S.state.now).getTime() + (Date.now() - S.readAt) : Date.now(); }
  function entry(item) { return S.state && S.state.entries ? S.state.entries[item] : null; }
  function flag(k) { return !!(S.state && S.state.flags && S.state.flags[k]); }

  // ---- class record ---------------------------------------------------------------------------------------------
  function apiUrl(params) {
    var qs = Object.keys(params).map(function (k) { return k + "=" + encodeURIComponent(params[k]); }).join("&");
    return ENDPOINT + (ENDPOINT.indexOf("?") >= 0 ? "&" : "?") + "token=" + encodeURIComponent(TOKEN) + "&" + qs;
  }
  function me() { return { "class": S.classCode, group: "Group " + S.group.number, pin: S.group.pin || "" }; }
  // The class record can be busy for a moment: it answers "busy", or Google answers in its place with an error page.
  // In both cases nothing was written. A request that gets no proper answer is sent again a few seconds later, up to
  // `tries` times in all; the waits grow and differ from page to page, so the pages do not all return at once.
  function asked(send, tries) {
    var n = 0;
    function again(err) {
      n++;
      if (n >= tries) { if (err && err.message === "busy") return { ok: false, error: "busy" }; throw err; }
      return new Promise(function (ok) { setTimeout(ok, RETRY_MS * n * (1 + 2 * Math.random())); }).then(go);
    }
    function go() {
      return send().then(function (r) { return r.json(); }).then(function (j) { if (j && j.error === "busy") throw new Error("busy"); return j; }).catch(again);
    }
    return go();
  }
  var RETRY_MS = window.IM_RETRY_MS || 1000;      // a test sets a shorter wait
  function get(action, extra) {
    var p = me(); p.action = action; Object.keys(extra || {}).forEach(function (k) { p[k] = extra[k]; });
    var u = apiUrl(p);
    return asked(function () { return fetch(u); }, 4);
  }
  // A save may be sent again: the last answer saved is the one that counts. A purchase or a registration is sent once.
  function post(action, extra, tries) {
    var b = me(); b.token = TOKEN; b.action = action; Object.keys(extra || {}).forEach(function (k) { b[k] = extra[k]; });
    var body = JSON.stringify(b);
    return asked(function () { return fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: body }); }, tries || 1);
  }
  function checkPin(group, cb) {
    var p = { "class": S.classCode, group: "Group " + group.number, pin: group.pin || "", action: "check" }, u = apiUrl(p);
    asked(function () { return fetch(u); }, 4)
      .then(function (j) { cb(j && j.ok ? (j.status === "new" ? "new" : "ok") : (j && /pin/.test(j.error || "") ? "bad" : (j && j.error === "unknown group" ? "nogroup" : "unknown")), j); })
      .catch(function () { cb("unknown", null); });
  }
  function errorText(e) {
    e = String(e || "no answer from the class record");
    if (e === "closed") return "The deadline for this has passed, or it has not opened yet.";
    if (e === "task 1 closed") return "Task 1 closed for your group when you bought a survey wave.";
    if (e === "task 1 incomplete") return "Complete Task 1 first: upload your predicted valuations and save your demand forecast.";
    if (e === "no more waves") return "Your group has bought every extra wave there is.";
    if (e === "busy") return "The class record is busy. Wait a few seconds and try again.";
    if (/bad pin/.test(e)) return "The class record refused the group number and PIN; press Change at the top and enter them again.";
    return e.charAt(0).toUpperCase() + e.slice(1) + ".";
  }
  // Takes a state from the class record. Answers the group has not started to change follow what is saved.
  function setState(st) {
    if (!st) return false;
    S.readAt = Date.now();
    var js = JSON.stringify([st.flags, st.schedule, st.entries, st.wave, st.released, st.results, st.task1_closed]);
    S.state = st;
    if (js === S.stateJson) return false;
    S.stateJson = js;
    ["t1b", "t2", "s4", "s5r1", "s5f"].forEach(function (item) { if (!S.touched[item]) S.draft[item] = fromSaved(item); });
    return true;
  }
  function fromSaved(item) {
    var e = entry(item), v = e ? e.value : null, text = function (x) { return x === null || x === undefined ? "" : String(x); };
    if (item === "t1b") {
      var fp = (S.state && S.state.forecast_prices) || { economy: [], business: [] }, row = function (list, k) { var a = (list && list[k]) || {}; return { best: text(a.best), low: text(a.low), high: text(a.high) }; };
      return { eco: fp.economy.map(function (_, k) { return row(v && v.eco, k); }), bus: fp.business.map(function (_, k) { return row(v && v.bus, k); }) };
    }
    if (item === "t2") {
      var d = {};
      CASES.forEach(function (c) { var a = (v && v[c[0]]) || {}; d[c[0]] = {}; c[2].concat(["profit"]).forEach(function (k) { d[c[0]][k] = text(a[k]); }); });
      return d;
    }
    return { qe: text(v && v.qe), qb: text(v && v.qb), profit: text(v && v.profit) };
  }
  var loadingState = false;
  function loadState(cb) {
    if (!ENDPOINT || !S.group || S.classInvalid || loadingState) { if (cb) cb(); return; }
    loadingState = true;
    get("state").then(function (j) { loadingState = false; if (j && j.ok && setState(j.state)) render(); else renderTimes(); needData(); if (cb) cb(); })
      .catch(function () { loadingState = false; if (cb) cb(); });
  }
  // Fetches what the group may now have and does not have yet: the Lima data, the Nairobi valuations, round 1's plans.
  function needData() {
    if (!S.group || !S.state) return;
    if (flag("lima") && !S.lima && !S.busy.lima) {
      S.busy.lima = true;
      get("lima").then(function (j) { S.busy.lima = false; if (j && j.ok) { S.lima = j; render(); } }).catch(function () { S.busy.lima = false; });
    }
    if (flag("t3") && !S.nairobi && !S.busy.nairobi) {
      S.busy.nairobi = true;
      get("nairobi").then(function (j) { S.busy.nairobi = false; if (j && j.ok) { S.nairobi = j; render(); } }).catch(function () { S.busy.nairobi = false; });
    }
    [["r1", flag("r1_shown")], ["final", !!(S.state.released && S.state.released["final"])]].forEach(function (it) {
      if (!it[1] || S.field[it[0]] || S.busy["field" + it[0]]) return;
      S.busy["field" + it[0]] = true;
      get("field", { round: it[0] }).then(function (j) { S.busy["field" + it[0]] = false; if (j && j.ok) { S.field[it[0]] = j.field; render(); } }).catch(function () { S.busy["field" + it[0]] = false; });
    });
  }
  var pollTimer = null;
  function schedulePoll() {
    clearTimeout(pollTimer);
    pollTimer = setTimeout(function () { if (document.hidden) schedulePoll(); else loadState(schedulePoll); }, 45000 + Math.random() * 30000);
  }

  // ---- the group panel (the same sign-in as the other laboratories) --------------------------------------------
  function renderGroup() {
    var el = $("group-panel");
    if (S.classInvalid) {
      var shown = CLASSES.filter(function (c) { return !/TEST/.test(c); });
      el.innerHTML = '<div class="error" style="margin:0 0 8px 0"><b>' + (S.rawClass ? 'This address has the class code “' + esc(S.rawClass) + '”, which is not one of this module’s classes.' : 'This address has no class code.') + '</b> Open the app with the link for your class:</div>' +
        '<div class="row">' + shown.map(function (c) { return '<a class="button" href="' + esc(classLink(c)) + '">' + esc(c) + '</a>'; }).join("") + '</div>';
      return;
    }
    if (S.group && !S.editingGroup) {
      el.innerHTML = '<div class="group-line"><div><b>Your group:</b> ' + esc(groupKey()) + (S.group.names ? " · " + esc(S.group.names) : "") + (S.classCode ? " · Class " + esc(S.classCode) : "") + '</div><button type="button" id="group-change">Change</button></div>';
      $("group-change").onclick = function () { S.editingGroup = true; renderGroup(); };
      return;
    }
    el.innerHTML = '<form id="group-form" class="group-form with-pin">' +
      '<div><label for="group-number">Group number</label><input type="number" id="group-number" min="1" max="999" step="1" placeholder="12" value="' + (S.group ? S.group.number : "") + '"></div>' +
      '<div><label for="group-pin">PIN</label><input type="text" id="group-pin" inputmode="numeric" maxlength="4" placeholder="4 digits" autocomplete="off" value="' + esc(S.group && S.group.pin || "") + '"></div>' +
      '<div><label for="group-names">Names of the group members (optional)</label><input type="text" id="group-names" placeholder="Ana Lopes, Bo Chen, Chidi Okafor" value="' + esc(S.group && S.group.names || "") + '"></div>' +
      '<div><button type="submit" class="primary" id="group-save" style="width:100%">Sign in</button></div></form>' +
      '<div class="caption" style="margin-top:6px">' + (S.classCode ? "Class " + esc(S.classCode) + ". " : "") + 'The same group number and PIN as in the Marketplace Laboratory.</div><div id="group-error" class="error" hidden></div>';
    $("group-form").onsubmit = function (ev) {
      ev.preventDefault();
      var n = parseInt($("group-number").value, 10), pin = ($("group-pin").value || "").trim(), errEl = $("group-error");
      if (!(n > 0)) { errEl.textContent = "Please enter your group number."; errEl.hidden = false; return; }
      if (!/^\d{4}$/.test(pin)) { errEl.textContent = "Please enter the four-digit PIN of your group."; errEl.hidden = false; return; }
      if (!ENDPOINT) { errEl.textContent = "This copy of the page is not connected to the class record."; errEl.hidden = false; return; }
      var names = $("group-names").value.split(/[,;\n]|\band\b|&/).map(function (s) { return s.trim(); }).filter(Boolean).join(", ");
      var candidate = { number: n, names: names, pin: pin };
      var finish = function (j) {
        if (!candidate.names && j && j.names) candidate.names = j.names;
        S.group = candidate; S.editingGroup = false; S.lima = null; S.nairobi = null; S.field = {}; S.touched = {}; S.draft = {}; S.msg = {}; S.pending = null; S.stateJson = "";
        saveLocal();
        if (j && j.state) { setState(j.state); render(); needData(); } else { render(); loadState(); }
        schedulePoll();
      };
      $("group-save").disabled = true; $("group-save").textContent = "Checking…";
      checkPin(candidate, function (status, j) {
        if (status === "ok") { finish(j); return; }
        if (status === "new") { renderRegister(candidate, finish); return; }
        $("group-save").disabled = false; $("group-save").textContent = "Sign in";
        errEl.textContent = status === "bad" ? "Group " + n + " is registered with a different PIN. Check your PIN, or ask the instructor to reset the group." :
          (status === "nogroup" ? "Group " + n + " is not one of this class’s groups. Check your group number." : "Could not reach the class record. Check the wifi and try again.");
        errEl.hidden = false;
      });
    };
  }
  function renderRegister(candidate, finish) {
    var el = $("group-panel");
    el.innerHTML = '<div class="info"><b>Group ' + candidate.number + '</b> is not registered yet. If that is your group number, choose a four-digit PIN for your group and confirm it. If the number is wrong, go back.</div>' +
      '<form id="register-form" class="group-form with-pin">' +
      '<div><label>Group number</label><div style="font-size:1.6rem;font-weight:600;padding:2px 0">' + candidate.number + '</div></div>' +
      '<div><label for="reg-pin">PIN</label><input type="text" id="reg-pin" inputmode="numeric" maxlength="4" autocomplete="off" value="' + esc(candidate.pin) + '"></div>' +
      '<div><label for="reg-pin2">Confirm PIN</label><input type="text" id="reg-pin2" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="same 4 digits"></div>' +
      '<div><button type="submit" class="primary" id="reg-save" style="width:100%">Register Group ' + candidate.number + '</button></div></form>' +
      '<div class="row" style="margin-top:6px"><button type="button" id="reg-back" class="small">Back</button></div><div id="reg-error" class="error" hidden></div>';
    $("reg-back").onclick = function () { renderGroup(); };
    $("register-form").onsubmit = function (ev) {
      ev.preventDefault();
      var p1 = ($("reg-pin").value || "").trim(), p2 = ($("reg-pin2").value || "").trim(), errEl = $("reg-error");
      if (!/^\d{4}$/.test(p1)) { errEl.textContent = "The PIN must be four digits."; errEl.hidden = false; return; }
      if (p1 !== p2) { errEl.textContent = "The two PINs differ; type the same four digits twice."; errEl.hidden = false; return; }
      candidate.pin = p1; $("reg-save").disabled = true;
      fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ token: TOKEN, action: "register", "class": S.classCode, group: "Group " + candidate.number, pin: p1, names: candidate.names || "" }) })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          if (j && j.ok) { finish(null); return; }
          $("reg-save").disabled = false;
          errEl.textContent = j && j.error === "taken" ? "Someone has just registered this group number. If it is yours, ask the instructor to reset it." : (j && j.error === "busy" ? "The class record is busy. Wait a few seconds and try again." : "Could not register. Try again."); errEl.hidden = false;
        }).catch(function () { $("reg-save").disabled = false; errEl.textContent = "Could not reach the class record. Check the wifi and try again."; errEl.hidden = false; });
    };
  }

  // ---- the times ------------------------------------------------------------------------------------------------
  function renderTimes() {
    var el = $("times"), st = S.state;
    if (!S.group || !st) { el.innerHTML = ""; return; }
    var sc = st.schedule || {}, f = st.flags;
    var due = function (t, closed) {
      if (closed) return '<span class="gone">closed' + (t ? " since " + esc(when(t)) : "") + '</span>';
      return t ? 'due <b>' + esc(when(t)) + '</b>' + esc(left(t)) : 'deadline to be announced';
    };
    var cap = function (x) { return x.replace(/^(<span class="gone">)?([a-z])/, function (_, a, b) { return (a || "") + b.toUpperCase(); }); };
    var lima = f.lima ? cap(due(sc.t12_due, f.t12_closed)) : (sc.open ? 'Open from <b>' + esc(when(sc.open)) + '</b>' + esc(left(sc.open)) + (sc.t12_due ? '; due <b>' + esc(when(sc.t12_due)) + '</b>' : "") : 'Opening time to be announced');
    var nairobi = f.t3 ? '<div>Scenario 4 and Scenario 5, Round 1: ' + due(sc.r1_due, !f.r1_open) + '</div><div>Scenario 5, final round: ' + due(sc.t3_due, f.t3_closed) + '</div>'
                       : (sc.t3_open ? 'Released on <b>' + esc(when(sc.t3_open)) + '</b>' + esc(left(sc.t3_open)) : 'Release time to be announced');
    el.innerHTML = '<div class="when"><div class="when-row"><div><b>Tasks 1 and 2</b> (Lima route)</div><div>' + lima + '</div></div>' +
      '<div class="when-row"><div><b>Task 3</b> (Nairobi route)</div><div>' + nairobi + '</div></div></div>';
  }

  // ---- shared pieces ------------------------------------------------------------------------------------------------
  function badge(open, closedText) { return open ? '<span class="phase open">Open</span>' : '<span class="phase closed">' + esc(closedText || "Closed") + '</span>'; }
  function savedNote(item) { var e = entry(item); return e ? '<span class="saved">Saved ' + esc(clockTime(e.ts)) + '</span>' : '<span class="caption" style="margin-left:10px">Nothing saved yet</span>'; }
  function message(key) {
    var m = S.msg[key];
    if (!m) return "";
    if (m.errors) return '<div class="problem">' + (m.errors.length === 1 ? esc(m.errors[0]) : "<ul>" + m.errors.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>") + '</div>';
    return '<div class="success">' + esc(m.ok) + '</div>';
  }
  function input(id, value, disabled, placeholder) {
    return '<input type="text" inputmode="decimal" id="' + id + '" value="' + esc(value == null ? "" : value) + '"' + (disabled ? " disabled" : "") + (placeholder ? ' placeholder="' + esc(placeholder) + '"' : "") + ' autocomplete="off">';
  }
  function save(item, value, key, done) {
    S.busy[key] = true; S.msg[key] = null; render();
    post("save", { item: item, value: value }, 4).then(function (j) {
      S.busy[key] = false;
      if (j && j.ok) S.touched[item] = false;
      if (j && j.state) setState(j.state); else if (j && j.ok) loadState();
      if (done) done(!!(j && j.ok));
      S.msg[key] = j && j.ok ? { ok: item === "t1a" || item === "t1b" ? "Saved. You can change it until the deadline, or until you buy a survey wave." : "Saved. You can change it until the deadline." } : { errors: [errorText(j && j.error)] };
      render();
    }).catch(function (err) { S.busy[key] = false; if (done) done(false); S.msg[key] = { errors: ["Could not reach the class record (" + String(err && err.message || err) + "). Your answer is not saved; try again."] }; render(); });
  }

  // ---- Lima: data, Task 1, the waves, Task 2 ---------------------------------------------------------------------
  function surveyCsv() {
    var cols = S.lima.columns;
    return C.toCsv(["observation", "economy_valuation", "business_valuation"].concat(cols.map(function (c) { return COLUMN_NAMES[c] || c; })).concat(["survey_wave"]),
                   S.lima.survey.map(function (s) { return [s.observation, s.economy, s.business].concat(s.row).concat([s.wave]); }));
  }
  function passengersCsv() {
    return C.toCsv(["observation"].concat(S.lima.columns.map(function (c) { return COLUMN_NAMES[c] || c; })), S.lima.passengers.map(function (r, i) { return [i + 1].concat(r); }));
  }
  function templateCsv() {      // the first line and the passenger numbers; semicolons where spreadsheets expect them (decimal commas)
    var sep = (1.5).toLocaleString().indexOf(",") >= 0 ? ";" : ",", lines = [C.PRED_COLUMNS.join(sep)];
    for (var i = 1; i <= S.state.n; i++) lines.push(i + sep + sep);
    return lines.join("\n") + "\n";
  }
  function surveyAverages() {
    var sv = S.lima && S.lima.survey;
    if (!sv || !sv.length) return null;
    var e = 0, b = 0; sv.forEach(function (r) { e += r.economy; b += r.business; });
    return { eco: e / sv.length, bus: b / sv.length };
  }
  function t1aKey() { return "im:" + S.classCode + ":" + groupKey() + ":t1a"; }
  function plainNum(x) { return fmt(x, x === Math.round(x) ? 0 : 2); }
  function summaryHtml(sm) {
    var sv = S.lima && S.lima.survey && S.lima.survey.length ? S.lima.survey : null;
    var stat = function (list) { var t = 0, lo = Infinity, hi = -Infinity; list.forEach(function (v) { t += v; lo = Math.min(lo, v); hi = Math.max(hi, v); }); return { mean: t / list.length, min: lo, max: hi }; };
    var line = function (label, count, a, cls) { return '<tr' + (cls ? ' class="' + cls + '"' : "") + '><td>' + label + '</td><td class="num">' + count + '</td><td class="num">' + money(a.mean) + '</td><td class="num">' + money(a.min) + '</td><td class="num">' + money(a.max) + '</td></tr>'; };
    return '<div class="wide"><table class="grid summary"><thead><tr><th></th><th class="num">Passengers</th><th class="num">Average</th><th class="num">Lowest</th><th class="num">Highest</th></tr></thead><tbody>' +
      line("Your file: economy valuations", sm.rows, sm.eco) + line("Your file: business valuations", sm.rows, sm.bus) +
      (sv ? line("For comparison, your survey replies: economy", sv.length, stat(sv.map(function (r) { return r.economy; })), "ref") +
            line("For comparison, your survey replies: business", sv.length, stat(sv.map(function (r) { return r.business; })), "ref") : "") + '</tbody></table></div>' +
      '<p class="caption">' + sm.first.map(function (f) { return "Passenger " + f[0] + ": economy " + plainNum(f[1]) + ", business " + plainNum(f[2]) + "."; }).join(" ") +
      (sm.decimalComma ? " Commas in the file were read as decimal commas." : "") + (sm.ignored && sm.ignored.length ? " Other columns in the file were ignored: " + esc(sm.ignored.join(", ")) + "." : "") + '</p>';
  }
  function partA(open, closedWhy) {
    var st = S.state, e = entry("t1a"), pd = S.pending, kept = loadStored(t1aKey());
    var html = '<div class="task"><h2>Task 1, Part A: predicted valuations ' + badge(open, closedWhy) + '</h2>';
    if (open) html += '<p>Upload <b>one CSV file</b> with your predicted valuations for all ' + st.n + ' passengers in lima_passengers.csv.</p>' +
      '<ul class="format"><li>The first line names the columns: <code>observation</code>, <code>economy_valuation</code>, <code>business_valuation</code>.</li>' +
      '<li>Then one line for each passenger. <code>observation</code> is the passenger’s number in lima_passengers.csv, from 1 to ' + st.n + '. The lines can be in any order.</li>' +
      '<li>A valuation is a plain number in dollars, such as <code>1047.5</code>. Do not write <code>$1,047.50</code>.</li></ul>' +
      '<p class="caption">The file should begin like this (these numbers are made up):</p>' +
      '<pre class="example">observation,economy_valuation,business_valuation\n1,1047.5,3643.2\n2,975,3366\n3,1022.25,3300</pre>' +
      '<p class="caption">The template has the first line and the passenger numbers in place. In R, <code>write.csv(your_table, "predictions.csv", row.names = FALSE)</code> writes a table with these three columns in the right form. In Excel, use Save As and choose CSV. ' +
      'The app checks your file, shows you what it has read, and saves nothing until you confirm.</p>' +
      '<div class="downloads"><button type="button" id="dl-template">Download the template</button>' +
      (pd ? "" : '<button type="button" class="primary" id="t1a-pick"' + (S.busy.t1a ? " disabled" : "") + '>Upload your predictions</button><input type="file" id="t1a-file" accept=".csv,text/csv,text/plain" hidden>') + '</div>';
    else html += '<p><b>' + (st.task1_closed ? "Your group has bought a survey wave, so your Task 1 answers are final. You can no longer upload predictions." : "The deadline has passed. Predictions can no longer be uploaded.") + '</b></p>';
    if (open && pd) {
      html += '<div class="preview"><p><b>This is what the app read from ' + esc(pd.name) + '. Nothing is saved yet.</b> Check that these are the numbers you meant, then save.</p>' + summaryHtml(pd.summary) +
        pd.warnings.map(function (w) { return '<div class="warn">' + esc(w) + '</div>'; }).join("") +
        '<div class="row" style="margin-top:8px"><button type="button" class="primary" id="t1a-confirm">Save these predictions</button><button type="button" id="t1a-discard">Discard this file</button></div></div>';
    }
    html += '<p>' + (e ? '<span class="saved" style="margin-left:0">Saved: predictions for ' + e.rows + ' passengers, ' + esc(clockTime(e.ts)) + '.</span>' + (open ? ' <span class="caption">Upload again to replace them.</span>' : "") : '<span class="caption">No predictions saved yet.</span>') + '</p>';
    if (e && !pd && kept && kept.ts === e.ts && kept.summary) html += '<p class="caption">What was saved' + (kept.name ? " (from " + esc(kept.name) + ")" : "") + ':</p>' + summaryHtml(kept.summary);
    return html + message("t1a") + '</div>';
  }
  function dataSection() {
    var st = S.state, w = st.wave;
    if (!S.lima) return '<div class="task"><h2>Data</h2><p class="caption">Fetching the data…</p></div>';
    return '<div class="task"><h2>Data</h2>' +
      '<p><b>lima_passengers.csv</b> has the characteristics of all ' + st.n + ' potential passengers. It is the same for every team.</p>' +
      '<p><b>lima_survey.csv</b> has the <b>' + S.lima.survey.length + ' passengers</b> who replied to your team’s survey' + (w.bought ? " (your first wave of " + w.first + " and " + w.bought + " extra wave" + (w.bought === 1 ? "" : "s") + " of " + w.size + ")" : "") + ', with their valuations for an economy seat and a business-class seat. Each team has a different survey.</p>' +
      '<div class="downloads"><button type="button" class="primary" id="dl-passengers">Download lima_passengers.csv</button><button type="button" class="primary" id="dl-survey">Download lima_survey.csv</button></div></div>';
  }
  function task1Section() {
    var st = S.state, open = flag("t12_open") && !st.task1_closed, fp = st.forecast_prices, d = S.draft.t1b || fromSaved("t1b");
    var closedWhy = st.task1_closed ? "Closed: a survey wave was bought" : "Closed";
    var row = function (cls, label, price, k) {
      var a = d[cls][k];
      return '<tr><td>' + label + '</td><td class="price num">' + money(price) + '</td>' + ["best", "low", "high"].map(function (f) { return '<td>' + input("fc-" + cls + "-" + k + "-" + f, a[f], !open) + '</td>'; }).join("") + '</tr>';
    };
    return partA(open, closedWhy) +
      '<div class="task"><h2>Task 1, Part B: demand forecast with a range ' + badge(open, closedWhy) + '</h2>' +
      '<p>For each price: your best guess of how many of the ' + st.n + ' passengers value that class at that price or more, and a low and a high figure that you believe hold the true number 8 times out of 10.</p>' +
      '<div class="wide"><table class="grid forecast"><thead><tr><th>Class</th><th class="num">Price</th><th>Best guess</th><th>Low</th><th>High</th></tr></thead><tbody>' +
      fp.economy.map(function (p, k) { return row("eco", "Economy", p, k); }).join("") + fp.business.map(function (p, k) { return row("bus", "Business", p, k); }).join("") + '</tbody></table></div>' +
      (open ? '<div class="row" style="margin-top:8px"><button type="button" class="primary" id="t1b-save"' + (S.busy.t1b ? " disabled" : "") + '>Save the forecast</button>' + savedNote("t1b") + '</div>' : '<p>' + savedNote("t1b") + '</p>') + message("t1b") + '</div>';
  }
  function wavesSection() {
    var st = S.state, w = st.wave, can = flag("t12_open") && w.bought < w.max, ready = !!entry("t1a") && !!entry("t1b");
    var html = '<div class="task"><h2>Task 2: buying more survey replies (optional)</h2>' +
      '<p>Before you make your recommendations, your team can buy up to ' + w.max + ' extra waves of the survey. Each wave adds <b>' + w.size + ' replies</b> to lima_survey.csv and costs Bigjet <b>' + money(w.cost) + ' per weekly flight</b>, taken off your realised profit in every scenario of Task 2.</p>' +
      '<p><b>Finish Task 1 first.</b> You can buy a wave only after you have saved your Task 1 answers (the predictions and the forecast). When you buy, those answers become final: they are the ones scored, and you can no longer change them.</p>' +
      '<p>Bought so far: <b>' + w.bought + ' of ' + w.max + '</b>' + (w.bought ? ", costing " + money(w.bought * w.cost) + " per weekly flight" : "") + '.</p>';
    if (can) html += ready ? '<div class="row"><button type="button" id="buy"' + (S.busy.buy ? " disabled" : "") + '>Buy extra wave ' + (w.bought + 1) + ' for ' + money(w.cost) + '</button></div>'
                           : '<p class="caption">The button to buy a wave appears here once your Task 1 answers are saved (the predictions uploaded and the forecast saved).</p>';
    return html + message("buy") + '</div>';
  }
  function task2Section() {
    var st = S.state, open = flag("t12_open"), d = S.draft.t2 || fromSaved("t2"), c = C.costs(st.costs);
    var card = function (it) {
      var kind = it[0], a = d[kind], space = "";
      if (kind === "loaner") {
        var qe = asNum(a.qe), qb = asNum(a.qb), used = C.spaceUsed({ qe: qe, qb: qb }, st.costs);
        space = '<div class="space' + (used > c.loanerM2 + 1e-9 ? " over" : "") + '" id="loaner-space">Space used: ' + fmt(used, 1) + ' of ' + fmt(c.loanerM2) + ' square metres</div>';
      }
      return '<div class="case"><h3>' + esc(it[1]) + '</h3>' + it[2].concat(["profit"]).map(function (k) { return '<label for="t2-' + kind + "-" + k + '">' + FIELD[k] + '</label>' + input("t2-" + kind + "-" + k, a[k], !open); }).join("") + space + '</div>';
    };
    return '<div class="task"><h2>Task 2: recommendations for the Lima route ' + badge(open) + '</h2>' +
      '<p>Enter numbers only. Seats are whole numbers; prices and the predicted profit are in dollars, written like 912 or 912.5, without the $ sign. The predicted profit is net of the survey waves you bought. A case left empty is not saved.</p>' +
      '<p><b>Scenario 1: single-class aircraft</b> (two cases), <b>Scenario 2: mixed-class aircraft</b>, <b>Scenario 3: fixed-size loaner</b>.</p>' +
      '<div class="cases">' + CASES.map(card).join("") + '</div>' +
      (open ? '<div class="row"><button type="button" class="primary" id="t2-save"' + (S.busy.t2 ? " disabled" : "") + '>Save Task 2</button>' + savedNote("t2") + '</div>' : '<p>' + savedNote("t2") + '</p>') + message("t2") + '</div>';
  }
  function share(profit, best) { return best > 0 ? fmt(100 * profit / best, 1) + "%" : "–"; }
  function resultsT12() {
    var r = S.state.results && S.state.results.t12;
    if (!r) return "";
    var html = '<div class="task"><h2>Your results for Tasks 1 and 2</h2>';
    if (r.t2) {
      html += '<div class="wide"><table class="grid results"><thead><tr><th>Task 2</th><th class="num">Economy sold</th><th class="num">Economy unsold</th><th class="num">Business sold</th><th class="num">Business unsold</th><th class="num">Survey waves</th><th class="num">Realised profit</th><th class="num">Share of the best possible</th><th class="num">You predicted</th></tr></thead><tbody>' +
        CASES.map(function (it) {
          var x = r.t2[it[0]];
          if (!x) return '<tr><td>' + esc(it[1]) + '</td><td colspan="8" class="caption">No answer saved</td></tr>';
          return '<tr><td>' + esc(it[1]) + '</td><td class="num">' + fmt(x.soldE) + '</td><td class="num">' + fmt(x.unsoldE) + '</td><td class="num">' + fmt(x.soldB) + '</td><td class="num">' + fmt(x.unsoldB) + '</td><td class="num">' + (x.survey ? "-" + money(x.survey) : "–") + '</td><td class="num">' + money(x.profit) + '</td><td class="num share">' + share(x.profit, x.best) + '</td><td class="num">' + (x.predicted == null ? "–" : money(x.predicted)) + '</td></tr>';
        }).join("") + '</tbody></table></div>';
    }
    if (r.t1) {
      html += '<p style="margin-top:12px"><b>Task 1, Part A.</b> ' + (r.t1.rmse_eco == null ? "No predictions received." : "Typical error of your predicted valuations (root mean squared error): economy " + money(r.t1.rmse_eco) + ", business " + money(r.t1.rmse_bus) + ".") + '</p>';
      if (r.t1.forecast && r.t1.forecast.length) html += '<div class="wide"><table class="grid results"><thead><tr><th>Task 1, Part B</th><th class="num">Price</th><th class="num">Your best guess</th><th class="num">Your range</th><th class="num">True number</th><th>Inside your range?</th></tr></thead><tbody>' +
        r.t1.forecast.map(function (x) { return '<tr><td>' + (x.cls === "eco" ? "Economy" : "Business") + '</td><td class="num">' + money(x.price) + '</td><td class="num">' + (x.best == null ? "–" : fmt(x.best)) + '</td><td class="num">' + (x.low == null ? "–" : fmt(x.low) + " to " + fmt(x.high)) + '</td><td class="num">' + fmt(x.truth) + '</td><td>' + (x.low == null ? "–" : (x.inside ? "Yes" : "No")) + '</td></tr>'; }).join("") + '</tbody></table></div>';
    }
    return html + '</div>';
  }
  function renderLima() {
    var el = $("tab-lima"), st = S.state;
    if (S.classInvalid) { el.innerHTML = ""; return; }
    if (!S.group) { el.innerHTML = '<div class="info">Sign in with your group number and PIN to download the data and enter your answers.</div>'; return; }
    if (!st) { el.innerHTML = '<p class="caption">Reading the class record…</p>'; return; }
    if (!st.flags.lima) { el.innerHTML = '<div class="info">Tasks 1 and 2 open ' + esc(onDay(st.schedule.open)) + '. The data will be here then.</div>'; return; }
    el.innerHTML = resultsT12() + dataSection() + task1Section() + wavesSection() + task2Section();
    bindLima();
  }
  function bindLima() {
    var st = S.state;
    if ($("dl-passengers")) $("dl-passengers").onclick = function () { download("lima_passengers.csv", passengersCsv()); };
    if ($("dl-survey")) $("dl-survey").onclick = function () { download("lima_survey.csv", surveyCsv()); };
    if ($("dl-template")) $("dl-template").onclick = function () { download("lima_predictions_template.csv", templateCsv()); };
    if ($("t1a-pick")) $("t1a-pick").onclick = function () { $("t1a-file").click(); };
    if ($("t1a-file")) $("t1a-file").onchange = function () {
      var file = this.files && this.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        var p = C.parsePredictions(String(reader.result || ""), st.n, surveyAverages());
        if (!p.ok) { S.pending = null; S.msg.t1a = { errors: ["Nothing was saved. " + p.errors[0]].concat(p.errors.slice(1)) }; render(); return; }
        S.pending = { name: file.name, eco: p.eco, bus: p.bus, summary: p.summary, warnings: p.warnings }; S.msg.t1a = null; render();
      };
      reader.onerror = function () { S.msg.t1a = { errors: ["The file could not be read."] }; render(); };
      reader.readAsText(file);
    };
    if ($("t1a-discard")) $("t1a-discard").onclick = function () { S.pending = null; S.msg.t1a = null; render(); };
    if ($("t1a-confirm")) $("t1a-confirm").onclick = function () {
      var pd = S.pending;
      if (!pd) return;
      S.pending = null;
      save("t1a", { eco: pd.eco, bus: pd.bus }, "t1a", function (ok) {
        if (!ok) { S.pending = pd; return; }
        try { localStorage.setItem(t1aKey(), JSON.stringify({ ts: entry("t1a") && entry("t1a").ts, name: pd.name, summary: pd.summary })); } catch (e) {}
      });
    };
    Array.prototype.forEach.call(document.querySelectorAll("#tab-lima table.forecast input"), function (inp) {
      inp.oninput = function () { var m = /^fc-(eco|bus)-(\d+)-(best|low|high)$/.exec(this.id); S.draft.t1b[m[1]][Number(m[2])][m[3]] = this.value; S.touched.t1b = true; };
    });
    if ($("t1b-save")) $("t1b-save").onclick = function () {
      var d = S.draft.t1b, value = { eco: d.eco.map(clean3), bus: d.bus.map(clean3) }, errs = C.checkForecast(value, st.forecast_prices, st.n);
      if (errs.length) { S.msg.t1b = { errors: errs }; render(); return; }
      save("t1b", value, "t1b");
    };
    Array.prototype.forEach.call(document.querySelectorAll("#tab-lima .case input"), function (inp) {
      inp.oninput = function () {
        var m = /^t2-(\w+)-(\w+)$/.exec(this.id); S.draft.t2[m[1]][m[2]] = this.value; S.touched.t2 = true;
        if (m[1] === "loaner" && $("loaner-space")) {
          var a = S.draft.t2.loaner, used = C.spaceUsed({ qe: asNum(a.qe), qb: asNum(a.qb) }, st.costs), cap = C.costs(st.costs).loanerM2;
          $("loaner-space").textContent = "Space used: " + fmt(used, 1) + " of " + fmt(cap) + " square metres"; $("loaner-space").className = "space" + (used > cap + 1e-9 ? " over" : "");
        }
      };
    });
    if ($("t2-save")) $("t2-save").onclick = function () {
      var value = {}, errs = [], any = false;
      CASES.forEach(function (it) {
        var a = S.draft.t2[it[0]], keys = it[2].concat(["profit"]), empty = keys.every(function (k) { return numText(a[k]) === ""; });
        if (empty) { value[it[0]] = null; return; }
        var v = {}; keys.forEach(function (k) { v[k] = numOrText(a[k]); });
        var e = C.checkPlan(it[0], v, st.costs);
        if (e.length) errs = errs.concat(e.map(function (x) { return it[1] + ": " + x; })); else { value[it[0]] = v; any = true; }
      });
      if (errs.length) { S.msg.t2 = { errors: errs }; render(); return; }
      if (!any) { S.msg.t2 = { errors: ["Nothing to save yet: fill in at least one case."] }; render(); return; }
      save("t2", value, "t2");
    };
    if ($("buy")) $("buy").onclick = function () {
      var w = st.wave;
      if (!window.confirm("Buy extra wave " + (w.bought + 1) + " for " + money(w.cost) + " per weekly flight?\n\nYour Task 1 answers become final: your predictions and your forecast can no longer be changed. This cannot be undone.")) return;
      S.busy.buy = true; S.msg.buy = null; render();
      post("buy").then(function (j) {
        S.busy.buy = false;
        if (j && j.state) setState(j.state); else loadState();
        if (j && j.ok) { if (S.lima) S.lima.survey = j.survey; S.msg.t1a = null; S.msg.t1b = null; S.msg.buy = { ok: "Wave bought: your survey now has " + j.survey.length + " replies. Download lima_survey.csv again." }; }
        else S.msg.buy = { errors: [errorText(j && j.error)] };
        render();
      }).catch(function () { S.busy.buy = false; S.msg.buy = { errors: ["Could not reach the class record. Look at “Bought so far” before you try again: the wave may have been bought."] }; S.lima = null; render(); loadState(); });
    };
  }
  function clean3(a) { return { best: numOrText(a.best), low: numOrText(a.low), high: numOrText(a.high) }; }

  // ---- Nairobi: Task 3 ---------------------------------------------------------------------------------------------
  function seatsForm(item, open, label) {
    var d = S.draft[item] || fromSaved(item);
    return '<div class="seats-form">' + [["qe", "Economy seats for Bigjet"], ["qb", "Business-class seats for Bigjet"], ["profit", "Predicted weekly profit ($)"]].map(function (f) {
      return '<div><label for="' + item + "-" + f[0] + '">' + f[1] + '</label>' + input(item + "-" + f[0], d[f[0]], !open) + '</div>'; }).join("") +
      (open ? '<div><button type="button" class="primary" id="' + item + '-save"' + (S.busy[item] ? " disabled" : "") + '>' + esc(label) + '</button></div>' : "<div></div>") + '</div>' +
      '<p>' + savedNote(item).replace('style="margin-left:10px"', "").replace('class="saved"', 'class="saved" style="margin-left:0"') + '</p>' + message(item);
  }
  // A round's result: the group's plan against every other team's, and a picture of what the teams chose.
  function fieldResult(round, title) {
    var fd = S.field[round], st = S.state;
    if (!fd) return "";
    if (!fd.mine) return '<div class="info"><b>' + esc(title) + '.</b> Your group saved no plan for this round. ' + fd.others.length + ' other teams did.</div>';
    var avg = fd.result;
    if (!avg || !avg.matches) return '<div class="info"><b>' + esc(title) + '.</b> No other team has saved a plan.</div>';
    var pts = fd.others.map(function (o) { return { x: o.qe + o.qb, y: o.qb, me: false }; }).concat([{ x: fd.mine.qe + fd.mine.qb, y: fd.mine.qb, me: true }]);
    var xs = pts.map(function (p) { return p.x; }), ys = pts.map(function (p) { return p.y; }), x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = 0, y1 = Math.max.apply(null, ys);
    var W = 560, H = 230, L = 46, B = 34, sx = function (x) { return L + (W - L - 12) * (x1 > x0 ? (x - x0) / (x1 - x0) : 0.5); }, sy = function (y) { return H - B - (H - B - 12) * (y1 > y0 ? (y - y0) / (y1 - y0) : 0.5); };
    var svg = '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" style="max-width:' + W + 'px"><line x1="' + L + '" y1="' + (H - B) + '" x2="' + (W - 8) + '" y2="' + (H - B) + '" stroke="#b5b4ae"/><line x1="' + L + '" y1="8" x2="' + L + '" y2="' + (H - B) + '" stroke="#b5b4ae"/>' +
      '<text class="tick" x="' + L + '" y="' + (H - B + 14) + '" text-anchor="middle">' + fmt(x0) + '</text><text class="tick" x="' + (W - 12) + '" y="' + (H - B + 14) + '" text-anchor="end">' + fmt(x1) + '</text>' +
      '<text class="tick" x="' + (L - 6) + '" y="' + (H - B) + '" text-anchor="end">0</text><text class="tick" x="' + (L - 6) + '" y="16" text-anchor="end">' + fmt(y1) + '</text>' +
      '<text class="axis" x="' + ((W + L) / 2) + '" y="' + (H - 4) + '" text-anchor="middle">Passengers the team plans to carry (economy + business seats)</text>' +
      '<text class="axis" transform="translate(12,' + ((H - B) / 2) + ') rotate(-90)" text-anchor="middle">Business seats</text>' +
      pts.map(function (p) { return '<circle cx="' + sx(p.x).toFixed(1) + '" cy="' + sy(p.y).toFixed(1) + '" r="' + (p.me ? 7 : 5) + '" fill="' + (p.me ? "#eb6834" : "#2a78d6") + '" fill-opacity="' + (p.me ? 1 : 0.55) + '"/>'; }).join("") + '</svg>';
    var med = function (list) { var s = list.slice().sort(function (a, b) { return a - b; }), k = Math.floor(s.length / 2); return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
    var ox = fd.others.map(function (o) { return o.qe + o.qb; }), ob = fd.others.map(function (o) { return o.qb; });
    return '<div class="briefing"><p class="story"><b>' + esc(title) + '.</b> Your plan (' + fmt(fd.mine.qe) + ' economy, ' + fmt(fd.mine.qb) + ' business) against each of the ' + avg.matches + ' other teams:</p>' +
      '<div class="metrics"><div class="metric"><div class="label">Average weekly profit</div><div class="value">' + money(avg.profit) + '</div></div>' +
      '<div class="metric"><div class="label">Average economy price</div><div class="value">' + money(avg.pe) + '</div></div>' +
      '<div class="metric"><div class="label">Average business price</div><div class="value">' + money(avg.pb) + '</div></div>' +
      '<div class="metric"><div class="label">Matches with more seats than passengers</div><div class="value">' + avg.oversupplied + '</div></div></div>' +
      '<p>The other teams: passengers from ' + fmt(Math.min.apply(null, ox)) + ' to ' + fmt(Math.max.apply(null, ox)) + ' (half of them above ' + fmt(med(ox)) + '); business seats from ' + fmt(Math.min.apply(null, ob)) + ' to ' + fmt(Math.max.apply(null, ob)) + ' (half above ' + fmt(med(ob)) + ').</p>' +
      svg + '<p class="caption">Each dot is a team; yours is the orange one.</p></div>';
  }
  function resultsFinal() {
    var r = S.state.results && S.state.results["final"];
    if (!r) return "";
    var html = '<div class="task"><h2>Your results for Task 3</h2>';
    if (r.s4) html += '<p><b>Scenario 4.</b> Fastair offered ' + fmt(r.s4.fastair.qe) + ' economy seats. Economy sold at ' + money(r.s4.pe) + ' and business at ' + money(r.s4.pb) + '. Your weekly profit: <b>' + money(r.s4.profit) + '</b>, ' + share(r.s4.profit, r.s4.best) + ' of the best reply to Fastair' + (r.s4.predicted == null ? "" : "; you predicted " + money(r.s4.predicted)) + '.</p>';
    else html += '<p><b>Scenario 4.</b> No answer saved.</p>';
    return html + '</div>' + fieldResult("final", "Scenario 5, final round");
  }
  function renderNairobi() {
    var el = $("tab-nairobi"), st = S.state;
    if (S.classInvalid) { el.innerHTML = ""; return; }
    if (!S.group) { el.innerHTML = '<div class="info">Sign in with your group number and PIN.</div>'; return; }
    if (!st) { el.innerHTML = '<p class="caption">Reading the class record…</p>'; return; }
    if (!st.flags.t3) { el.innerHTML = '<div class="info">Task 3 is released ' + esc(onDay(st.schedule.t3_open)) + '. The Nairobi data and the two scenarios will be here then.</div>'; return; }
    var open = flag("t3_open"), r1 = flag("r1_open");
    el.innerHTML = resultsFinal() +
      '<div class="task"><h2>Data</h2>' + (S.nairobi ? '<p><b>nairobi_valuations.csv</b> has the valuations of all ' + st.n + ' passengers on the Nairobi route, for an economy seat and a business-class seat. It is the same for every team.</p><div class="downloads"><button type="button" class="primary" id="dl-nairobi">Download nairobi_valuations.csv</button></div>' : '<p class="caption">Fetching the data…</p>') + '</div>' +
      '<div class="task"><h2>Scenario 4: Fastair enters with an all-economy flight ' + badge(r1) + '</h2><p>Fastair is a well-run airline that offers economy seats only. It uses two LBS professors as consultants! Scenario 4 has one round, due together with Round 1 of Scenario 5.</p>' + seatsForm("s4", r1, "Save Scenario 4") + '</div>' +
      '<div class="task"><h2>Scenario 5, Round 1 ' + badge(r1) + '</h2><p>Fastair is run by the other teams: your plan is matched with every other team’s plan in turn, and your result is the average.</p>' + seatsForm("s5r1", r1, "Save Round 1") +
      (flag("r1_shown") ? fieldResult("r1", "Round 1") : (r1 ? "" : '<p class="caption">Round 1’s results appear here ' + esc(onDay(st.schedule.r1_show)) + '.</p>')) + '</div>' +
      '<div class="task"><h2>Scenario 5, final round ' + badge(open) + '</h2><p>You may keep your Round 1 plan or change it. The results are announced at the closing session.</p>' +
      (open && entry("s5r1") && !entry("s5f") ? '<p><button type="button" class="small" id="copy-r1">Start from my Round 1 plan</button></p>' : "") + seatsForm("s5f", open, "Save the final round") + '</div>';
    bindNairobi();
  }
  function bindNairobi() {
    var st = S.state;
    if ($("dl-nairobi")) $("dl-nairobi").onclick = function () { download("nairobi_valuations.csv", C.toCsv(["observation", "economy_valuation", "business_valuation"], S.nairobi.economy.map(function (v, i) { return [i + 1, v, S.nairobi.business[i]]; }))); };
    ["s4", "s5r1", "s5f"].forEach(function (item) {
      ["qe", "qb", "profit"].forEach(function (k) { var inp = $(item + "-" + k); if (inp) inp.oninput = function () { S.draft[item][k] = this.value; S.touched[item] = true; }; });
      if ($(item + "-save")) $(item + "-save").onclick = function () {
        var d = S.draft[item], v = { qe: numOrText(d.qe), qb: numOrText(d.qb), profit: numOrText(d.profit) }, errs = C.checkPlan("seats", v, st.costs);
        if (errs.length) { S.msg[item] = { errors: errs }; render(); return; }
        save(item, v, item);
      };
    });
    if ($("copy-r1")) $("copy-r1").onclick = function () { var v = entry("s5r1").value; S.draft.s5f = { qe: String(v.qe), qb: String(v.qb), profit: "" }; S.touched.s5f = true; render(); };
  }

  // ---- the page ---------------------------------------------------------------------------------------------------
  function showTab(name) {
    if (name !== "lima" && name !== "nairobi") name = "lima";
    S.tab = name;
    ["lima", "nairobi"].forEach(function (t) { $("tab-" + t).hidden = t !== name; });
    Array.prototype.forEach.call($("main-tabs").querySelectorAll("button"), function (b) { b.classList.toggle("active", b.getAttribute("data-tab") === name); });
    saveLocal();
  }
  // Redraws, keeping the box being typed in (and the place in it).
  function render() {
    var a = document.activeElement, id = a && a.id, pos = null;
    try { if (id && a.selectionStart != null) pos = [a.selectionStart, a.selectionEnd]; } catch (e) {}
    renderGroup(); renderTimes(); renderLima(); renderNairobi();
    $("footer-status").textContent = (S.classCode ? "Class " + S.classCode : "") + (S.group ? " · " + groupKey() : "") + (S.readAt && S.state ? " · class record read " + clockTime(S.readAt / 1000) : "") + (!ENDPOINT ? " · this copy is not connected to the class record" : "");
    if (id && $(id) && $(id) !== document.activeElement) { $(id).focus(); try { if (pos) $(id).setSelectionRange(pos[0], pos[1]); } catch (e) {} }
  }
  function init() {
    var q = new URLSearchParams(location.search);
    S.rawClass = (q.get("class") || "").trim();
    var code = normalizeClass(S.rawClass);
    if (CLASSES.length && (code === null || !S.rawClass)) S.classInvalid = true; else S.classCode = code || S.rawClass;
    Array.prototype.forEach.call($("main-tabs").querySelectorAll("button"), function (b) { b.onclick = function () { showTab(b.getAttribute("data-tab")); }; });
    if (!S.classInvalid) {
      var last = loadStored("im:" + S.classCode + ":last");
      if (last && last.number) S.group = last;
      var tab = null; try { tab = localStorage.getItem("im:" + S.classCode + ":tab"); } catch (e) {}
      S.tab = q.get("tab") || tab || "lima";
    }
    showTab(S.tab); render();
    if (S.group && ENDPOINT) checkPin(S.group, function (status, j) {
      if (status === "ok" && j.state) { setState(j.state); render(); needData(); schedulePoll(); }
      else if (status === "bad" || status === "new" || status === "nogroup") { S.editingGroup = true; render(); }
      else { loadState(); schedulePoll(); }
    });
    document.addEventListener("visibilitychange", function () { if (!document.hidden && S.group) loadState(); });
  }
  init();
})();
