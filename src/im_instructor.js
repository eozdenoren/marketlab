/* Integrated Module app, the instructor page: the class's times, who has saved what, and the results, worked out
   here from the market the script sends to the instructor only, then released to the groups. Sign in with the
   instructor password of the module's script. Depends on IMCore (im_core.js). The page shows the true valuations'
   consequences (best profits, Fastair's seats), so it stays off the room's screen. */
(function () {
  "use strict";
  var C = IMCore, esc = C.esc, fmt = C.fmt, money = C.money;
  var CONFIG = window.IM_CONFIG || {};
  var ENDPOINT = (CONFIG.endpoint || "").trim();
  var APP_URL = (CONFIG.app_url || "").replace(/\/+$/, "") || location.href.replace(/[?#].*$/, "").replace(/\/[^\/]*$/, "");
  var CLASSES = (CONFIG.classes || []).map(function (c) { return String(c).trim().toUpperCase(); }).filter(Boolean);
  var CRED_KEY = "im:instructor:cred", CLASS_KEY = "im:instructor:class";
  var VIEWS = ["times", "answers", "t12", "t3"];
  var TIMES = [["open", "Tasks 1 and 2 open (the Lima data appears)"], ["t12_due", "Tasks 1 and 2 due"], ["t3_open", "Task 3 released (the Nairobi data appears)"],
               ["r1_due", "Scenario 4 and Scenario 5, Round 1 due"], ["r1_show", "Round 1's plans shown to the groups"], ["t3_due", "Scenario 5, final round due (Task 3 closes)"]];
  var ITEMS = [["t1a", "Predictions"], ["t1b", "Forecast"], ["t2", "Task 2"], ["s4", "Scenario 4"], ["s5r1", "S5 Round 1"], ["s5f", "S5 final"]];
  var CASES = [["eco", "Economy only"], ["bus", "Business only"], ["mixed", "Mixed"], ["loaner", "Loaner"]];
  var S = { cred: "", cls: "", view: "times", data: null, version: "", readAt: 0, busy: false, error: "", msg: "" };

  function $(id) { return document.getElementById(id); }
  function num(group) { var m = /(\d+)\s*$/.exec(String(group)); return m ? Number(m[1]) : 0; }
  function clockTime(ts) { return ts ? new Date(ts * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).replace(",", "") : ""; }
  function localInput(isoText) {       // an ISO time as the text a datetime-local box takes, in this computer's time zone
    if (!isoText) return "";
    var d = new Date(isoText), p = function (x) { return (x < 10 ? "0" : "") + x; };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "T" + p(d.getHours()) + ":" + p(d.getMinutes());
  }
  function download(name, text) {
    var a = document.createElement("a"), url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }
  function api(params) {
    var qs = Object.keys(params).map(function (k) { return k + "=" + encodeURIComponent(params[k]); }).join("&");
    return fetch(ENDPOINT + (ENDPOINT.indexOf("?") >= 0 ? "&" : "?") + qs).then(function (r) { return r.json(); });
  }
  function post(body) { body.token = S.cred; body["class"] = S.cls; return fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) }).then(function (r) { return r.json(); }); }
  function load(cb) {
    api({ token: S.cred, action: "admin", "class": S.cls }).then(function (j) {
      if (j && j.ok) { S.data = j; S.version = j.version || ""; S.readAt = Date.now() / 1000; }
      if (cb) cb(j && j.ok ? null : ((j && j.error) || "no answer"));
    }).catch(function (err) { if (cb) cb(String(err && err.message || err)); });
  }
  function groups() {       // every group that is registered or has saved something, in order of number
    var d = S.data, seen = {};
    (d.groups || []).concat(Object.keys(d.entries || {})).forEach(function (g) { seen[g] = true; });
    return Object.keys(seen).sort(function (a, b) { return num(a) - num(b); });
  }
  function entryOf(g, item) { var e = S.data.entries[g]; return e && e[item] ? e[item] : null; }
  function wavesOf(g) { return (S.data.waves[g] || []).length; }
  function pinOf(g) {       // only groups registered on the module's page have their PIN in this class record
    var r = (S.data.registered_here || []).filter(function (x) { return x.group === g; })[0];
    return r ? r.pin : "";
  }

  // ---- sign-in -------------------------------------------------------------------------------------------------------
  function storedCred() { try { return localStorage.getItem(CRED_KEY) || sessionStorage.getItem(CRED_KEY) || ""; } catch (e) { return ""; } }
  function storeCred(cred, remember) { try { sessionStorage.setItem(CRED_KEY, cred); if (remember) localStorage.setItem(CRED_KEY, cred); else localStorage.removeItem(CRED_KEY); } catch (e) {} }
  function clearCred() { try { sessionStorage.removeItem(CRED_KEY); localStorage.removeItem(CRED_KEY); } catch (e) {} }
  function pickClass() {
    try { var c = localStorage.getItem(CLASS_KEY); if (c != null && CLASSES.indexOf(c) >= 0) S.cls = c; } catch (e) {}
    if (CLASSES.indexOf(S.cls) < 0) S.cls = CLASSES.length ? CLASSES[0] : "";
  }
  function renderSignin(error) {
    $("main").hidden = true; $("topbar").innerHTML = "";
    if (!ENDPOINT) { $("signin").innerHTML = '<div class="error">This copy of the instructor page has no class record endpoint. Put the script’s address under "im" in config.json and rebuild.</div>'; return; }
    $("signin").innerHTML = '<div class="panel"><form id="signin-form" class="signin">' +
      '<div><label for="pw">Instructor password</label><input type="password" id="pw" autocomplete="current-password" autofocus></div>' +
      '<div><label class="check"><input type="checkbox" id="remember"> Remember on this computer</label></div>' +
      '<div><button type="submit" class="primary" id="signin-btn" style="width:100%">Sign in</button></div></form>' +
      '<div id="signin-error" class="error"' + (error ? "" : " hidden") + '>' + esc(error || "") + '</div></div>';
    $("signin-form").onsubmit = function (ev) {
      ev.preventDefault();
      var pw = $("pw").value, remember = $("remember").checked, btn = $("signin-btn"), errEl = $("signin-error");
      if (!pw) { errEl.textContent = "Please type the password."; errEl.hidden = false; return; }
      btn.disabled = true; btn.textContent = "Checking…"; S.cred = pw; pickClass();
      load(function (err) {
        if (err) {
          S.cred = ""; btn.disabled = false; btn.textContent = "Sign in";
          errEl.textContent = /locked/.test(err) ? "Too many wrong passwords; the class record refuses sign-ins for a while." : (/bad token/.test(err) ? "Wrong password." : "Could not reach the class record (" + err + ").");
          errEl.hidden = false; return;
        }
        storeCred(pw, remember); $("signin").innerHTML = ""; $("main").hidden = false; render();
      });
    };
  }
  function refresh(after) { S.busy = true; renderTop(); load(function (err) { S.busy = false; S.error = err || ""; render(); if (after) after(); }); }
  function renderTop() {
    if (!S.cred) return;
    $("topbar").innerHTML = '<span class="caption">' + (S.busy ? "Reading the class record…" : (S.readAt ? "Read at " + clockTime(S.readAt) : "")) + '</span><button type="button" id="refresh"' + (S.busy ? " disabled" : "") + '>Refresh</button><button type="button" id="signout">Sign out</button>';
    $("refresh").onclick = function () { refresh(); };
    $("signout").onclick = function () { clearCred(); S.cred = ""; S.data = null; renderSignin(); };
  }

  // ---- the results, worked out here -----------------------------------------------------------------------------
  function resultsT12() {
    var d = S.data, M = d.market, L = M.lima, order = C.bookingOrder(L.economy, L.business), out = {};
    groups().forEach(function (g) {
      var a = entryOf(g, "t1a"), b = entryOf(g, "t1b"), t2 = entryOf(g, "t2"), survey = wavesOf(g) * L.wave_cost;
      var fr = C.forecastResults(L.economy, L.business, L.forecast_prices, b ? b.value : null);
      var r2 = C.task2Results(L.economy, L.business, t2 ? t2.value : null, { costs: M.costs, surveyCost: survey, order: order }), shares = [];
      C.T2_CASES.forEach(function (k) { if (r2[k]) { r2[k].best = L.benchmarks[k].profit; shares.push(r2[k].profit / r2[k].best); } else shares.push(0); });
      out[g] = { waves: wavesOf(g),
                 t1: { rmse_eco: a ? C.rmse(a.value.eco, L.economy) : null, rmse_bus: a ? C.rmse(a.value.bus, L.business) : null, forecast: fr.rows, abs_error: fr.complete ? fr.absError : null, interval: fr.complete ? fr.interval : null, inside: fr.complete ? fr.inside : null },
                 t2: r2, score: t2 ? shares.reduce(function (x, y) { return x + y; }, 0) / shares.length : null };
    });
    return out;
  }
  function resultsT3() {
    var d = S.data, M = d.market, K = M.nairobi, m = C.sortedMarket(K.economy, K.business), gs = groups(), out = {};
    var plans = function (item) { return gs.filter(function (g) { return entryOf(g, item); }).map(function (g) { var v = entryOf(g, item).value; return { g: g, qe: v.qe, qb: v.qb }; }); };
    var r1 = plans("s5r1"), fin = plans("s5f");
    gs.forEach(function (g) {
      var o = { s4: null, s5r1: null, s5f: null }, e4 = entryOf(g, "s4");
      if (e4) { var a = C.against(m, e4.value, K.s4.fastair, M.costs); o.s4 = { qe: e4.value.qe, qb: e4.value.qb, profit: a.profit, pe: a.pe, pb: a.pb, best: K.s4.best.profit, predicted: e4.value.profit, fastair: K.s4.fastair }; }
      [["s5r1", r1], ["s5f", fin]].forEach(function (it) {
        var e = entryOf(g, it[0]);
        if (!e) return;
        var avg = C.fieldAverage(m, e.value, it[1].filter(function (p) { return p.g !== g; }), M.costs);
        o[it[0]] = { qe: e.value.qe, qb: e.value.qb, profit: avg.profit, pe: avg.pe, pb: avg.pb, matches: avg.matches, predicted: e.value.profit };
      });
      out[g] = o;
    });
    return out;
  }
  function release(key, results, button) {
    button.disabled = true;
    post({ action: "release", key: key, results: results }).then(function (j) {
      S.msg = j && j.ok ? (results ? "Released to " + j.n + " groups." : "Withdrawn: the groups no longer see these results.") : "Could not release: " + ((j && j.error) || "no answer");
      refresh();
    }).catch(function (err) { S.msg = "Could not release: " + String(err && err.message || err); render(); });
  }

  // ---- the views ---------------------------------------------------------------------------------------------------
  function renderClassBar() {
    var d = S.data, f = d.flags, now = [];
    if (f.t12_open) now.push("Tasks 1 and 2 open"); if (f.r1_open) now.push("Scenario 4 and Round 1 open"); if (f.t3_open) now.push("final round open");
    $("class-bar").innerHTML = '<div class="class-bar"><div><label for="class-pick">Class</label><select id="class-pick">' + CLASSES.map(function (c) { return '<option' + (c === S.cls ? " selected" : "") + '>' + esc(c) + '</option>'; }).join("") + '</select></div>' +
      '<div>' + groups().length + ' groups. Now: ' + (now.length ? esc(now.join(", ")) : "nothing is open") + '. Data: ' + (/example/i.test(d.market.note || "") ? '<b>the made-up example market</b> (' + d.market.n + ' passengers), as in every rehearsal class' : 'the class’s market (' + d.market.n + ' passengers, a different survey for each of ' + d.market.lima.waves.length + ' groups)') + '.</div>' +
      '<div><a class="button" target="_blank" rel="noopener" href="' + esc(APP_URL + "/im.html?class=" + encodeURIComponent(S.cls)) + '">Open the students’ page</a></div></div>' +
      (S.msg ? '<div class="info" style="margin-bottom:0">' + esc(S.msg) + '</div>' : "");
    $("class-pick").onchange = function () { S.cls = this.value; S.msg = ""; try { localStorage.setItem(CLASS_KEY, S.cls); } catch (e) {} refresh(); };
  }
  function renderTimes() {
    var sc = S.data.schedule || {};
    $("view-times").innerHTML = '<div class="panel"><h2 style="margin-top:0">The class’s times</h2><p class="caption">In this computer’s time zone. The script opens and closes everything by these times; nothing needs pressing during the week. A time left empty never arrives.</p>' +
      '<div class="times-form">' + TIMES.map(function (t) { return '<div><label for="time-' + t[0] + '">' + esc(t[1]) + '</label><input type="datetime-local" id="time-' + t[0] + '" value="' + localInput(sc[t[0]]) + '"></div>'; }).join("") + '</div>' +
      '<div class="row" style="margin-top:12px"><button type="button" class="primary" id="times-save">Save the times</button><span class="caption">Link for the groups: ' + esc(APP_URL + "/im.html?class=" + S.cls) + '</span></div></div>';
    $("times-save").onclick = function () {
      var schedule = {}, last = -Infinity, okOrder = true;
      TIMES.forEach(function (t) { var v = $("time-" + t[0]).value; if (v) { schedule[t[0]] = new Date(v).toISOString(); var ms = new Date(v).getTime(); if (ms < last) okOrder = false; last = ms; } });
      if (!okOrder && !window.confirm("These times are not in order (each should be no earlier than the one before). Save them anyway?")) return;
      this.disabled = true;
      post({ action: "schedule", schedule: schedule }).then(function (j) { S.msg = j && j.ok ? "Times saved." : "Could not save the times: " + ((j && j.error) || "no answer"); refresh(); }).catch(function (err) { S.msg = "Could not save the times: " + String(err && err.message || err); render(); });
    };
  }
  function renderAnswers() {
    var gs = groups();
    $("view-answers").innerHTML = '<div class="wide"><table class="grid answers"><thead><tr><th>Group</th><th>PIN</th>' + ITEMS.map(function (i) { return '<th>' + i[1] + '</th>'; }).join("") + '<th class="num">Waves bought</th><th></th></tr></thead><tbody>' +
      gs.map(function (g) {
        return '<tr><td>' + esc(g) + '</td><td>' + (pinOf(g) ? esc(pinOf(g)) : '<span class="caption">Marketplace Laboratory</span>') + '</td>' + ITEMS.map(function (i) { var e = entryOf(g, i[0]); return e ? '<td class="yes">' + esc(clockTime(e.ts)) + '</td>' : '<td class="no">–</td>'; }).join("") +
          '<td class="num">' + wavesOf(g) + '</td><td>' + (wavesOf(g) ? '<button type="button" class="small" data-reopen="' + esc(g) + '">Take the waves back</button>' : "") + '</td></tr>';
      }).join("") + '</tbody></table></div>' +
      '<div class="row" style="margin-top:10px"><button type="button" id="answers-csv">Download every answer (CSV)</button><span class="caption">The last answer each group saved; predictions are left out of this file.</span></div>' +
      '<p class="caption">"Take the waves back" deletes a group’s extra waves (and their cost) and reopens its Task 1, for a group that bought by mistake.</p>' +
      '<p class="caption">PIN: shown for a group that registered on this module’s page. A group marked "Marketplace Laboratory" signs in with the PIN it has there.</p>';
    $("answers-csv").onclick = function () {
      var rows = [];
      gs.forEach(function (g) { ITEMS.forEach(function (i) { var e = entryOf(g, i[0]); if (e && i[0] !== "t1a") rows.push([S.cls, g, i[0], new Date(e.ts * 1000).toISOString(), JSON.stringify(e.value)]); }); });
      download("im_answers_" + S.cls + ".csv", C.toCsv(["class", "group", "item", "saved", "value"], rows));
    };
    Array.prototype.forEach.call(document.querySelectorAll("button[data-reopen]"), function (b) {
      b.onclick = function () {
        var g = b.getAttribute("data-reopen");
        if (!window.confirm("Delete " + g + "’s extra survey waves and reopen its Task 1?")) return;
        post({ action: "reopen", group: g }).then(function () { S.msg = g + ": waves taken back."; refresh(); });
      };
    });
  }
  function pctText(x) { return x == null || isNaN(x) ? "–" : fmt(100 * x, 1) + "%"; }
  function renderT12() {
    var d = S.data, R = resultsT12(), gs = groups(), L = d.market.lima, released = !!(d.released && d.released.t12);
    var bench = CASES.map(function (c) { var b = L.benchmarks[c[0]]; return '<li>' + c[1] + ': ' + (b.q !== undefined ? fmt(b.q) + " seats at " + money(b.p) : fmt(b.qe) + " economy at " + money(b.pe) + ", " + fmt(b.qb) + " business at " + money(b.pb)) + ', profit ' + money(b.profit) + '</li>'; }).join("");
    $("view-t12").innerHTML = '<div class="panel shaded"><b>' + (released ? "These results are released: each group sees its own." : "Not released: the groups see nothing yet.") + '</b> ' +
      '<div class="row" style="margin-top:8px"><button type="button" class="primary" id="t12-release">' + (released ? "Release again (after a change)" : "Release to the groups") + '</button>' + (released ? '<button type="button" id="t12-withdraw">Withdraw</button>' : "") + '<button type="button" id="t12-csv">Download (CSV)</button></div></div>' +
      '<details class="panel"><summary>The best plans on the true valuations</summary><ul>' + bench + '</ul></details>' +
      '<h2>Task 2: share of the best possible profit</h2><div class="wide"><table class="grid results"><thead><tr><th>Group</th>' + CASES.map(function (c) { return '<th class="num">' + c[1] + '</th>'; }).join("") + '<th class="num">Average</th><th class="num">Waves</th><th class="num">Unsold seats (economy, business) in the mixed case</th></tr></thead><tbody>' +
      gs.map(function (g) {
        var r = R[g];
        return '<tr><td>' + esc(g) + '</td>' + CASES.map(function (c) { var x = r.t2[c[0]]; return '<td class="num">' + (x ? pctText(x.profit / x.best) : "–") + '</td>'; }).join("") + '<td class="num share">' + pctText(r.score) + '</td><td class="num">' + r.waves + '</td><td class="num">' + (r.t2.mixed ? r.t2.mixed.unsoldE + ", " + r.t2.mixed.unsoldB : "–") + '</td></tr>';
      }).join("") + '</tbody></table></div>' +
      '<h2>Task 1</h2><div class="wide"><table class="grid results"><thead><tr><th>Group</th><th class="num">Error of predictions, economy</th><th class="num">Error of predictions, business</th><th class="num">Forecast: total miss of the best guesses</th><th class="num">Forecast: range score (lower is better)</th><th class="num">True numbers inside the range</th></tr></thead><tbody>' +
      gs.map(function (g) {
        var t = R[g].t1;
        return '<tr><td>' + esc(g) + '</td><td class="num">' + (t.rmse_eco == null ? "–" : fmt(t.rmse_eco, 1)) + '</td><td class="num">' + (t.rmse_bus == null ? "–" : fmt(t.rmse_bus, 1)) + '</td><td class="num">' + (t.abs_error == null ? "–" : fmt(t.abs_error)) + '</td><td class="num">' + (t.interval == null ? "–" : fmt(t.interval)) + '</td><td class="num">' + (t.inside == null ? "–" : t.inside + " of " + t.forecast.length) + '</td></tr>';
      }).join("") + '</tbody></table></div>';
    $("t12-release").onclick = function () {
      var payload = {};
      gs.forEach(function (g) { payload[g] = { t1: { rmse_eco: R[g].t1.rmse_eco, rmse_bus: R[g].t1.rmse_bus, forecast: R[g].t1.forecast }, t2: R[g].t2 }; });
      if (window.confirm("Show each group its own results for Tasks 1 and 2 now?")) release("t12", payload, this);
    };
    if ($("t12-withdraw")) $("t12-withdraw").onclick = function () { release("t12", null, this); };
    $("t12-csv").onclick = function () {
      var head = ["group", "waves", "rmse_economy", "rmse_business", "forecast_abs_error", "forecast_range_score", "forecast_inside"], rows;
      CASES.forEach(function (c) { head = head.concat([c[0] + "_profit", c[0] + "_share", c[0] + "_predicted", c[0] + "_unsold_economy", c[0] + "_unsold_business"]); });
      rows = gs.map(function (g) {
        var r = R[g], row = [g, r.waves, r.t1.rmse_eco, r.t1.rmse_bus, r.t1.abs_error, r.t1.interval, r.t1.inside];
        CASES.forEach(function (c) { var x = r.t2[c[0]]; row = row.concat(x ? [x.profit, x.profit / x.best, x.predicted, x.unsoldE, x.unsoldB] : ["", "", "", "", ""]); });
        return row.concat([r.score]);
      });
      download("im_results_tasks_1_2_" + S.cls + ".csv", C.toCsv(head.concat(["task2_average_share"]), rows));
    };
  }
  function renderT3() {
    var d = S.data, R = resultsT3(), gs = groups(), K = d.market.nairobi, released = !!(d.released && d.released["final"]);
    var cell = function (x, withShare) { return x ? '<td class="num">' + fmt(x.qe) + ' + ' + fmt(x.qb) + '</td><td class="num">' + money(x.profit) + '</td>' + (withShare ? '<td class="num share">' + pctText(x.profit / x.best) + '</td>' : '<td class="num">' + (x.matches || 0) + '</td>') : '<td class="num">–</td><td class="num">–</td><td class="num">–</td>'; };
    $("view-t3").innerHTML = '<div class="panel shaded"><b>' + (released ? "The final results are released: each group sees its Scenario 4 result and the final round of Scenario 5." : "Not released. Round 1 of Scenario 5 shows itself to the groups at the time set; Scenario 4 and the final round wait for this button.") + '</b> ' +
      '<div class="row" style="margin-top:8px"><button type="button" class="primary" id="t3-release">' + (released ? "Release again (after a change)" : "Release the final results") + '</button>' + (released ? '<button type="button" id="t3-withdraw">Withdraw</button>' : "") + '<button type="button" id="t3-csv">Download (CSV)</button></div></div>' +
      '<details class="panel"><summary>Scenario 4 on the true valuations</summary><p>Fastair offers ' + fmt(K.s4.fastair.qe) + ' economy seats. Bigjet’s best reply: ' + fmt(K.s4.best.qe) + ' economy and ' + fmt(K.s4.best.qb) + ' business seats, profit ' + money(K.s4.best.profit) + '.</p></details>' +
      '<div class="wide"><table class="grid results"><thead><tr><th rowspan="2">Group</th><th colspan="3">Scenario 4</th><th colspan="3">Scenario 5, Round 1</th><th colspan="3">Scenario 5, final round</th></tr>' +
      '<tr><th class="num">Economy + business seats</th><th class="num">Profit</th><th class="num">Share of the best reply</th><th class="num">Seats</th><th class="num">Average profit</th><th class="num">Matches</th><th class="num">Seats</th><th class="num">Average profit</th><th class="num">Matches</th></tr></thead><tbody>' +
      gs.map(function (g) { var r = R[g]; return '<tr><td>' + esc(g) + '</td>' + cell(r.s4, true) + cell(r.s5r1) + cell(r.s5f) + '</tr>'; }).join("") + '</tbody></table></div>';
    $("t3-release").onclick = function () {
      var payload = {};
      gs.forEach(function (g) { payload[g] = { s4: R[g].s4 }; });
      if (window.confirm("Show each group its Scenario 4 result and the final round of Scenario 5 now?")) release("final", payload, this);
    };
    if ($("t3-withdraw")) $("t3-withdraw").onclick = function () { release("final", null, this); };
    $("t3-csv").onclick = function () {
      var rows = gs.map(function (g) {
        var r = R[g], row = [g];
        [r.s4, r.s5r1, r.s5f].forEach(function (x, k) { row = row.concat(x ? [x.qe, x.qb, x.profit, x.predicted, k === 0 ? x.profit / x.best : x.matches] : ["", "", "", "", ""]); });
        return row;
      });
      download("im_results_task_3_" + S.cls + ".csv", C.toCsv(["group", "s4_economy", "s4_business", "s4_profit", "s4_predicted", "s4_share", "r1_economy", "r1_business", "r1_average_profit", "r1_predicted", "r1_matches", "final_economy", "final_business", "final_average_profit", "final_predicted", "final_matches"], rows));
    };
  }
  function render() {
    renderTop();
    if (!S.data) return;
    $("footer-status").textContent = (S.readAt ? "Class record read at " + clockTime(S.readAt) : "") + (S.error ? " · " + S.error : "") + " · script version " + (S.version || "unknown");
    renderClassBar();
    VIEWS.forEach(function (v) { $("view-" + v).hidden = v !== S.view; });
    Array.prototype.forEach.call($("views").querySelectorAll("button"), function (b) { b.classList.toggle("active", b.getAttribute("data-view") === S.view); });
    if (S.view === "times") renderTimes(); else if (S.view === "answers") renderAnswers(); else if (S.view === "t12") renderT12(); else renderT3();
  }
  function init() {
    Array.prototype.forEach.call($("views").querySelectorAll("button"), function (b) { b.onclick = function () { S.view = b.getAttribute("data-view"); S.msg = ""; render(); }; });
    var cred = storedCred();
    if (!cred || !ENDPOINT) { renderSignin(); return; }
    S.cred = cred; pickClass();
    load(function (err) { if (err) { S.cred = ""; renderSignin(/bad token|locked/.test(err) ? "" : "Could not reach the class record (" + err + ")."); return; } $("main").hidden = false; render(); });
  }
  init();
})();
