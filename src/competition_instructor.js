/* Competition Laboratory instructor page: the steps of the seats game, who has chosen what, and the class's link
   and QR code, read straight from the pricing script (backend/Pricing.gs, version 7 or later). Sign in with the
   instructor password of that script (the same one as on the Pricing Laboratory's instructor page; a password
   remembered there is used here). Depends on PricingCore (pricing_core.js), CompetitionCore (competition_core.js)
   and MLQR (qr.js). The page shows every team's choice as it arrives, so it stays off the room's screen while a
   round is open; what the room sees is the projector page. */
(function () {
  "use strict";
  var P = PricingCore, K = CompetitionCore, esc = P.esc, fmt = P.fmt, money = P.money;
  var CONFIG = window.COMPETITIONLAB_CONFIG || {};
  var ENDPOINT = (CONFIG.endpoint || "").trim();
  var APP_URL = (CONFIG.app_url || "").replace(/\/+$/, "") || location.href.replace(/[?#].*$/, "").replace(/\/[^\/]*$/, "");
  var CLASSES = (CONFIG.classes || []).map(function (c) { return String(c).trim().toUpperCase(); }).filter(Boolean);
  var CRED_KEY = "pricinglab:instructor:cred", CLASS_KEY = "pricinglab:instructor:class";     // shared with the Pricing Laboratory's instructor page
  var VIEWS = ["run", "setup"];
  var NEEDS_VERSION = 7;      // the script version that knows the seats game with one round or two
  // The instructor's steps, in order, for a class that plays one round and for one that plays two; each puts the
  // class in the phase named.
  var STEPS = { 1: [["r1open", "1. Open the round"], ["r1closed", "2. Close the round"], ["r1shown", "3. Show the results"], ["theory", "4. Show the best replies"]],
                2: [["r1open", "1. Open round 1"], ["r1closed", "2. Close round 1"], ["r1shown", "3. Show round 1's results"], ["r2open", "4. Open round 2"],
                    ["r2closed", "5. Close round 2"], ["r2shown", "6. Show round 2's results"], ["theory", "7. Show the best replies"]] };
  var S = { cred: "", classes: CLASSES.slice(), cls: "", view: "run", contest: null, groups: [], version: "", answered: false, readAt: null, busy: false, error: "", msg: "", showChoices: false };

  function $(id) { return document.getElementById(id); }
  function fmtTime(ts, withDate) {
    if (!ts) return "";
    var o = withDate === false ? { hour: "2-digit", minute: "2-digit", second: "2-digit" } : { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" };
    o.timeZone = "Europe/London"; o.hour12 = false;
    return new Date(ts * 1000).toLocaleString("en-GB", o).replace(",", "");
  }
  function plural(n, word) { return n + " " + word + (n === 1 ? "" : "s"); }
  function csvCell(v) { var s = v == null ? "" : String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function csv(rows) { return rows.map(function (r) { return r.map(csvCell).join(","); }).join("\r\n") + "\r\n"; }
  function download(name, text) {
    var a = document.createElement("a"), url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }
  function classLink(cls) { return APP_URL + "/competition.html?class=" + encodeURIComponent(cls); }
  function projectorLink(cls) { return classLink(cls) + "&projector=1"; }
  function selectOptions(values, current) { return values.map(function (v) { return '<option value="' + esc(v) + '"' + (v === current ? " selected" : "") + '>' + esc(v) + '</option>'; }).join(""); }
  function oldScript() { return S.answered && !(parseInt(S.version, 10) >= NEEDS_VERSION); }

  // ---- the class record ------------------------------------------------------------------------------------------
  function api(params) {
    var qs = Object.keys(params).map(function (k) { return k + "=" + encodeURIComponent(params[k]); }).join("&");
    return fetch(ENDPOINT + (ENDPOINT.indexOf("?") >= 0 ? "&" : "?") + qs).then(function (r) { return r.json(); });
  }
  function post(body) { return fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) }).then(function (r) { return r.json(); }); }
  // Reads the class's game. It is also the sign-in check: the script answers "bad token" or "locked" to a wrong
  // password, whatever the class. A script from before the game answers without it.
  function loadContest(cb) {
    api({ token: S.cred, action: "contest", "class": S.cls }).then(function (j) {
      if (j && j.ok) { S.contest = j.contest || null; S.groups = j.groups || []; S.version = j.version || ""; S.answered = true; S.readAt = Date.now() / 1000; }
      if (cb) cb(j && j.ok ? null : ((j && j.error) || "no answer"));
    }).catch(function (err) { if (cb) cb(String(err && err.message || err)); });
  }
  function pickClass() {
    try { var c = localStorage.getItem(CLASS_KEY); if (c != null && S.classes.indexOf(c) >= 0) S.cls = c; } catch (e) {}
    if (S.classes.indexOf(S.cls) < 0) S.cls = S.classes.length ? S.classes[0] : "";
  }

  // ---- sign-in and the top bar ---------------------------------------------------------------------------------
  function storedCred() { try { return localStorage.getItem(CRED_KEY) || sessionStorage.getItem(CRED_KEY) || ""; } catch (e) { return ""; } }
  function storeCred(cred, remember) { try { sessionStorage.setItem(CRED_KEY, cred); if (remember) localStorage.setItem(CRED_KEY, cred); else localStorage.removeItem(CRED_KEY); } catch (e) {} }
  function clearCred() { try { sessionStorage.removeItem(CRED_KEY); localStorage.removeItem(CRED_KEY); } catch (e) {} }
  function renderSignin(error) {
    $("main").hidden = true; $("topbar").innerHTML = "";
    if (!ENDPOINT) { $("signin").innerHTML = '<div class="error">This copy of the instructor page has no class record endpoint. Build it with <code>python3 build.py --config config.json</code> with a "pricing" section in the config.</div>'; return; }
    $("signin").innerHTML = '<div class="panel"><form id="signin-form" class="signin">' +
      '<div><label for="pw">Instructor password</label><input type="password" id="pw" autocomplete="current-password" autofocus></div>' +
      '<div><label class="check"><input type="checkbox" id="remember"> Remember on this computer</label></div>' +
      '<div><button type="submit" class="primary" id="signin-btn" style="width:100%">Sign in</button></div></form>' +
      '<p class="caption">The same password as on the Pricing Laboratory\'s instructor page. Leave "Remember" unticked on a shared computer.</p>' +
      '<div id="signin-error" class="error"' + (error ? "" : " hidden") + '>' + esc(error || "") + '</div></div>';
    $("signin-form").onsubmit = function (ev) {
      ev.preventDefault();
      var pw = $("pw").value, remember = $("remember").checked, btn = $("signin-btn"), errEl = $("signin-error");
      if (!pw) { errEl.textContent = "Please type the password."; errEl.hidden = false; return; }
      btn.disabled = true; btn.textContent = "Checking…"; S.cred = pw; pickClass();
      loadContest(function (err) {
        if (err) {
          S.cred = ""; btn.disabled = false; btn.textContent = "Sign in";
          errEl.textContent = /bad token|locked/.test(err) ? (/locked/.test(err) ? "Too many wrong passwords; the class record refuses sign-ins for a while." : "Wrong password.") : "Could not reach the class record (" + err + ").";
          errEl.hidden = false; return;
        }
        storeCred(pw, remember); start();
      });
    };
  }
  function renderTop() {
    if (!S.cred) return;
    $("topbar").innerHTML = '<span class="caption" id="top-status">' + (S.busy ? "Reading the class record…" : (S.readAt ? "Read at " + fmtTime(S.readAt, false) : "")) + '</span>' +
      '<button type="button" id="refresh"' + (S.busy ? " disabled" : "") + '>Refresh</button><button type="button" id="signout">Sign out</button>';
    $("refresh").onclick = function () { S.busy = true; renderTop(); loadContest(function (err) { S.busy = false; S.error = err || ""; render(); }); };
    $("signout").onclick = function () { clearCred(); S.cred = ""; S.contest = null; S.answered = false; clearTimeout(pollTimer); renderSignin(); };
  }
  function start() {
    $("signin").innerHTML = ""; $("main").hidden = false;
    render(); schedulePoll();
  }
  // While a round is open the choices are read every five seconds.
  var pollTimer = null;
  function schedulePoll() {
    clearTimeout(pollTimer);
    if (!S.cred) return;
    pollTimer = setTimeout(function () {
      if (S.view === "run" && S.contest && K.openRound(S.contest.phase)) loadContest(function () { renderRun(); renderTop(); schedulePoll(); });
      else schedulePoll();
    }, 5000);
  }

  // ---- the page -------------------------------------------------------------------------------------------------------
  function render() {
    renderTop();
    $("footer-status").textContent = (S.readAt ? "Class record read at " + fmtTime(S.readAt, false) : "") + (S.error ? " · " + S.error : "") +
      (S.answered ? " · script version " + (S.version || "unknown (an old deployment)") : "");
    renderClassBar();
    VIEWS.forEach(function (v) { $("view-" + v).hidden = v !== S.view; });
    Array.prototype.forEach.call($("views").querySelectorAll("button"), function (b) { b.classList.toggle("active", b.getAttribute("data-view") === S.view); });
    if (S.view === "run") renderRun();
    else renderSetup(S.cls);
  }
  function renderClassBar() {
    var el = $("class-bar"), ct = S.contest;
    if (!S.classes.length) { el.innerHTML = '<div class="info" style="margin:0">No classes: put this term\'s class codes under "classes" in config.json and rebuild.</div>'; return; }
    el.innerHTML = '<div class="class-bar"><div><label for="class-pick">Class</label><select id="class-pick">' + selectOptions(S.classes, S.cls) + '</select></div>' +
      '<div class="summary">' + plural(S.groups.length, "registered group") + (ct ? "; the game: " + esc(K.phaseLabel(ct.phase, ct.game.rounds).toLowerCase()) : "") + '.</div>' +
      '<div class="projector"><a class="button primary" id="projector-open" target="_blank" rel="noopener" href="' + esc(projectorLink(S.cls)) + '">Open the projector page</a><div class="caption">The link to join, who has chosen, then the results</div></div></div>';
    $("class-pick").onchange = function () { S.cls = this.value; S.msg = ""; S.showChoices = false; try { localStorage.setItem(CLASS_KEY, S.cls); } catch (e) {} loadContest(function () { render(); }); };
  }

  // ---- the game ------------------------------------------------------------------------------------------------------
  // The choices by team: {group, r: {1: choice, 2: choice}}, in order of group number.
  function byTeam(choices) {
    var by = {};
    (choices || []).forEach(function (c) { (by[c.group] || (by[c.group] = { group: c.group, r: {} })).r[c.round] = c; });
    return Object.keys(by).map(function (k) { return by[k]; }).sort(function (x, y) { return K.groupNumber(x.group) - K.groupNumber(y.group); });
  }
  function roundsOf(choices) {
    var rounds = {};
    (choices || []).forEach(function (c) { (rounds[c.round] || (rounds[c.round] = [])).push(c); });
    return rounds;
  }
  // What the numbers of the game imply, for the instructor's eyes: one airline alone, best replies to each other,
  // the largest joint profit shared, both planes full.
  function cheatSheet(g) {
    var alone = K.bestReply(g, 0), eq = K.mutual(g), sh = K.shared(g);
    return '<p class="caption cheat">Fare = ' + money(g.choke) + ' − ' + P.plain(g.slope) + ' × total seats; ' + money(g.mc) + ' a passenger; ' + fmt(g.seats) + '-seat planes (these numbers are in the script and on the slides). ' +
      'Best reply to a rival: ' + esc(K.replyText(g, "its seats")) + '. Best replies to each other: ' + P.plain(eq) + ' each at ' + P.fareText(K.fare(g, eq, eq)) + ', profit ' + money(Math.round(K.profit(g, eq, eq))) + ' each. ' +
      'Largest joint profit: ' + P.plain(sh) + ' each at ' + P.fareText(K.fare(g, sh, sh)) + ', ' + money(Math.round(K.profit(g, sh, sh))) + ' each; the best reply to ' + P.plain(sh) + ' is ' + P.plain(K.bestReply(g, sh)) + '. ' +
      'Alone on the route: ' + P.plain(alone) + ' seats at ' + P.fareText(K.fare(g, alone, 0)) + '. Both planes full: ' + P.fareText(K.fare(g, g.seats, g.seats)) + ', profit ' + money(Math.round(K.profit(g, g.seats, g.seats))) + '.</p>';
  }
  function renderRun() {
    var el = $("view-run"), ct = S.contest;
    if (oldScript() || !ct) {
      el.innerHTML = '<div class="error" id="old-script"><b>The script that answered does not know this game</b> (' + (S.version ? 'it is version ' + esc(S.version) : 'it sent no version number') + '): this page needs version ' + NEEDS_VERSION + ' or later. ' +
        'In the Apps Script editor of the Pricing Laboratory, replace the code with the new <code>Pricing.local.gs</code>, check that its first line says VERSION ' + NEEDS_VERSION + ', then Deploy → Manage deployments → the pencil → Version: New version → Deploy. ' +
        'The address this page uses is <span class="linkbox" style="display:inline">' + esc(ENDPOINT) + '</span>.</div>';
      return;
    }
    var g = ct.game, phase = ct.phase, two = g.rounds > 1, steps = STEPS[two ? 2 : 1], order = steps.map(function (p) { return p[0]; });
    var next = phase === "setup" ? order[0] : (order.indexOf(phase) >= 0 ? order[order.indexOf(phase) + 1] : "");
    var teams = byTeam(ct.choices), rounds = roundsOf(ct.choices), n1 = (rounds[1] || []).length, n2 = (rounds[2] || []).length, open = K.openRound(phase), second = two || n2 > 0;
    var h = '<div class="qblock"><h3>Run the game for class ' + esc(S.cls) + ' <span class="phase ' + K.phaseClass(phase) + '">Now: ' + esc(K.phaseLabel(phase, g.rounds)) + '</span></h3>' + cheatSheet(g) +
      '<div class="row" style="margin:0 0 8px"><label for="rounds" style="margin:0">Rounds</label><select id="rounds" style="width:auto"><option value="1"' + (two ? "" : " selected") + '>One round</option><option value="2"' + (two ? " selected" : "") + '>Two rounds</option></select>' +
      '<span class="caption">It can be changed at any time, also to play a second round after all.</span></div>' +
      '<div class="steps">' + steps.map(function (p) { return '<button type="button" data-phase="' + p[0] + '"' + (next === p[0] ? ' class="primary"' : "") + '>' + esc(p[1]) + '</button>'; }).join("") + '</div>' +
      '<p class="caption">The button for the next step is highlighted; any step can be pressed again to go back to it. While a round is open every team can send its seats and its guess, and change them. ' +
      'Closing a round keeps every choice hidden; the choices go to every page and to the projector only when its results are shown (step ' + (two ? '3 for round 1, step 6 for round 2' : '3') + '). ' +
      'Step ' + (two ? 7 : 4) + ' adds the guesses and the best replies for the debrief.</p>' +
      '<div class="row"><button type="button" class="small" data-phase="setup">Back to not open</button><button type="button" class="small" id="reset-all">Delete every choice and start over</button></div>' +
      (S.msg ? '<div class="' + (/Could not|refused|error/i.test(S.msg) ? "error" : "success") + '" id="run-msg">' + esc(S.msg) + '</div>' : "") + '</div>';
    // who has chosen
    var names = function (list) { return list.map(function (x) { return K.shortName(x.group || x); }).join(", "); };
    h += '<div class="qblock"><h3>Choices <span class="badge" id="count-1">' + (second ? "round 1: " : "") + plural(n1, "team") + '</span>' + (second ? '<span class="badge" id="count-2">round 2: ' + plural(n2, "team") + '</span>' : "") + '</h3>';
    if (open) {
      var have = (rounds[open] || []).map(function (c) { return c.group; });
      var pool = open === 2 && n1 ? (rounds[1] || []).map(function (c) { return c.group; }) : S.groups;
      var waiting = pool.filter(function (grp) { return have.indexOf(grp) < 0; }).sort(function (x, y) { return K.groupNumber(x) - K.groupNumber(y); });
      h += '<p id="waiting" style="margin:0 0 6px">' + (two ? "Round " + open : "The round") + ' is open. ' + (waiting.length ? 'Still to choose (' + (open === 2 && n1 ? "of round 1's teams" : "of the registered groups") + '): <b>' + esc(names(waiting)) + '</b>.' : 'Every ' + (open === 2 && n1 ? "team of round 1" : "registered group") + ' has chosen.') + '</p>';
    }
    h += '<details class="how" id="choices"' + (S.showChoices ? " open" : "") + '><summary>Every team\'s choice (keep this off the room\'s screen while a round is open)</summary>';
    if (!teams.length) h += '<p class="caption">No choices yet.</p>';
    else {
      h += '<div class="wide"><table class="grid board" id="choices-table"><thead><tr><th>Team</th><th class="num">' + (second ? "Round 1: seats" : "Seats") + '</th><th class="num">guess</th><th>sent</th>' + (second ? '<th class="num">Round 2: seats</th><th class="num">guess</th><th>sent</th>' : "") + '<th></th></tr></thead><tbody>' +
        teams.map(function (t) {
          var cell = function (c) { return c ? '<td class="num">' + fmt(c.seats) + '</td><td class="num">' + fmt(c.guess) + '</td><td>' + fmtTime(c.ts, false) + '</td>' : '<td class="num">–</td><td class="num">–</td><td></td>'; };
          return '<tr><td>' + esc(t.group) + '</td>' + cell(t.r[1]) + (second ? cell(t.r[2]) : "") + '<td><button type="button" class="small" data-remove="' + esc(t.group) + '">Remove</button></td></tr>';
        }).join("") + '</tbody></table></div>' +
        '<h4 style="margin:12px 0 4px">Leaderboard on the choices so far</h4>' + K.boardHtml(g, K.totals(g, rounds), Object.keys(rounds).length > 1 ? "both" : Number(Object.keys(rounds)[0]), {}) +
        '<div class="row" style="margin-top:8px"><button type="button" id="csv-choices">Download the choices (CSV)</button></div>';
    }
    h += '</details></div>';
    el.innerHTML = h;
    $("choices").querySelector("summary").addEventListener("click", function () { S.showChoices = !$("choices").open; });      // the click comes before the fold
    Array.prototype.forEach.call(el.querySelectorAll("button[data-phase]"), function (b) {
      b.onclick = function () {
        var ph = b.getAttribute("data-phase");
        post({ token: S.cred, action: "contest_phase", "class": S.cls, phase: ph })
          .then(function (j) { if (!j || !j.ok || !j.contest) throw new Error((j && j.error) || "no answer"); S.contest = j.contest; S.readAt = Date.now() / 1000; S.msg = "Class " + S.cls + ": " + K.phaseLabel(ph, j.contest.game.rounds).toLowerCase() + "."; render(); schedulePoll(); })
          .catch(function (err) { S.msg = "Could not change the step: " + String(err && err.message || err); renderRun(); });
      };
    });
    $("rounds").onchange = function () {
      var n = Number(this.value);
      post({ token: S.cred, action: "contest_rounds", "class": S.cls, rounds: n })
        .then(function (j) { if (!j || !j.ok || !j.contest) throw new Error((j && j.error) || "no answer"); S.contest = j.contest; S.readAt = Date.now() / 1000; S.msg = "Class " + S.cls + " plays " + (n > 1 ? "two rounds" : "one round") + "."; render(); })
        .catch(function (err) { S.msg = "Could not change the number of rounds: " + String(err && err.message || err); renderRun(); });
    };
    $("reset-all").onclick = function () {
      if (!window.confirm("Delete every choice made in class " + S.cls + " and put the game back to 'not open yet'?")) return;
      post({ token: S.cred, action: "contest_reset", "class": S.cls })
        .then(function (j) { if (!j || !j.ok || !j.contest) throw new Error((j && j.error) || "no answer"); S.contest = j.contest; S.msg = plural(j.removed, "choice") + " deleted; the game is back to the start."; render(); })
        .catch(function (err) { S.msg = "Could not reset: " + String(err && err.message || err); renderRun(); });
    };
    Array.prototype.forEach.call(el.querySelectorAll("button[data-remove]"), function (b) {
      b.onclick = function () {
        var grp = b.getAttribute("data-remove");
        if (!window.confirm("Remove " + grp + "'s choices from class " + S.cls + "? (For a group that signed in under a wrong number, or a test.)")) return;
        post({ token: S.cred, action: "contest_reset", "class": S.cls, group: grp })
          .then(function (j) { if (!j || !j.ok || !j.contest) throw new Error((j && j.error) || "no answer"); S.contest = j.contest; S.msg = grp + "'s choices removed."; render(); })
          .catch(function (err) { S.msg = "Could not remove: " + String(err && err.message || err); renderRun(); });
      };
    });
    if ($("csv-choices")) $("csv-choices").onclick = function () {
      var times = {};
      ct.choices.forEach(function (c) { times[c.group + "|" + c.round] = fmtTime(c.ts); });
      download("seats_game_" + S.cls + ".csv", csv(K.csvRows(S.cls, K.totals(g, rounds), times)));
    };
  }

  // ---- links and QR ----------------------------------------------------------------------------------------------
  function renderSetup(cls) {
    var el = $("view-setup");
    if (!cls) { el.innerHTML = ""; return; }
    var link = classLink(cls);
    el.innerHTML = '<div class="setup-grid"><div><p style="margin:4px 0 6px">Link for class <b>' + esc(cls) + '</b> (the group number and PIN are the ones the groups already have):</p>' +
      '<div class="linkbox">' + esc(link) + '</div><div class="row" style="margin-top:8px"><button type="button" id="copy-link">Copy the link</button><span class="caption" id="copy-msg"></span></div>' +
      '<p class="caption">Projector: <span class="linkbox" style="display:inline">' + esc(projectorLink(cls)) + '</span> (it shows this link and its QR code until round 1 closes)</p></div>' +
      '<div>' + MLQR.svg(link, 200).replace("<svg ", '<svg class="qr" ') + '</div></div>';
    $("copy-link").onclick = function () {
      var done = function () { $("copy-msg").textContent = "Copied."; setTimeout(function () { $("copy-msg").textContent = ""; }, 2000); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(link).then(done, function () { $("copy-msg").textContent = "Select the link and copy it."; });
      else $("copy-msg").textContent = "Select the link and copy it.";
    };
  }

  // ---- init -------------------------------------------------------------------------------------------------------------
  function init() {
    Array.prototype.forEach.call($("views").querySelectorAll("button"), function (b) { b.onclick = function () { S.view = b.getAttribute("data-view"); render(); }; });
    var cred = storedCred();
    if (!cred || !ENDPOINT) { renderSignin(); return; }
    S.cred = cred; pickClass(); $("signin").innerHTML = '<p class="caption">Reading the class record…</p>';
    loadContest(function (err) {
      if (err) { S.cred = ""; if (/bad token|locked/.test(err)) clearCred(); renderSignin(/bad token/.test(err) ? "The saved password is no longer accepted; sign in again." : "Could not reach the class record (" + err + ")."); return; }
      start();
    });
  }
  document.addEventListener("DOMContentLoaded", init);
  window.CompetitionLabInstructor = { state: S, render: function () { render(); } };
})();
