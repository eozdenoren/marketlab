/* Competition Laboratory page: the group panel (the same sign-in as the Pricing Laboratory, against the same
   script) and the seats game. Depends on PricingCore (pricing_core.js), CompetitionCore (competition_core.js) and
   MLQR (qr.js). ?projector=1 is projector mode: no group; the link to join, who has chosen, and the results.

   The game: each team is an airline; one other airline flies the same route. A team chooses how many seats to
   sell and gives its guess of a typical rival's seats (the guess does not count). Its choice plays a separate
   match against every other team of its class, and its score for a round is its profit averaged over them. One
   round or two (the instructor's choice for the class, game.rounds); the instructor opens and closes a round and
   decides when its results show. Nothing a team types changes
   the page while it types: the page is drawn in four parts, and a part is redrawn only when what it shows has
   changed (a redraw between pressing and releasing a button used to lose the click). */
(function () {
  "use strict";
  var P = PricingCore, K = CompetitionCore, esc = P.esc, fmt = P.fmt, money = P.money;
  var CONFIG = window.COMPETITIONLAB_CONFIG || {};
  var ENDPOINT = (CONFIG.endpoint || "").trim(), TOKEN = CONFIG.token || "";
  var CLASSES = (CONFIG.classes || []).map(function (c) { return String(c).trim().toUpperCase(); }).filter(Boolean);
  var ROUND_COLOR = { 1: P.COLORS.blue, 2: P.COLORS.orange };
  var STUDENT_POLL = 8000, PROJECTOR_POLL = 4000;      // students also wait up to two seconds more, each its own amount
  function normalizeClass(raw) {
    var s = String(raw == null ? "" : raw).trim();
    if (!CLASSES.length) return s;
    var up = s.toUpperCase().replace(/\s+/g, "");
    for (var i = 0; i < CLASSES.length; i++) if (up.indexOf(CLASSES[i]) === 0) return CLASSES[i];
    return null;
  }
  function classLink(code) { return location.origin + location.pathname + "?class=" + encodeURIComponent(code); }
  function $(id) { return document.getElementById(id); }
  function clock(ts) { return ts ? new Date(ts * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }) : ""; }
  function metric(label, value, sub) { return '<div class="metric"><div class="label">' + esc(label) + '</div><div class="value">' + value + '</div>' + (sub ? '<div class="caption">' + esc(sub) + '</div>' : "") + '</div>'; }

  // ---- state ----------------------------------------------------------------------------------------------------
  // view: which result view is in front; round: the round the round-by-round views show; board: the leaderboard's
  // round or "both". shownCount and wasTheory notice a new set of results, to bring it to the front once.
  var S = { classCode: "", rawClass: "", classInvalid: false, projector: false, group: null, editingGroup: false,
            contest: null, contestJson: "", known: null, oldScript: false, refused: "", sending: false, sentAt: 0, error: "", draft: null,
            view: "", round: 0, board: "", shownCount: 0, wasTheory: false, gameOpen: null };
  function groupKey() { return S.group ? "Group " + S.group.number : ""; }
  function groupPin() { return S.group && S.group.pin ? String(S.group.pin) : ""; }
  function groupNames() { return S.group && S.group.names ? S.group.names : ""; }
  function loadStored(key) { try { var s = localStorage.getItem(key); return s ? JSON.parse(s) : null; } catch (e) { return null; } }
  function saveLocal() { try { if (!S.projector) localStorage.setItem("competitionlab:" + S.classCode + ":last", S.group ? JSON.stringify(S.group) : ""); } catch (e) {} }

  // ---- class record: the sign-in (as on the Pricing Laboratory page) -------------------------------------------
  function apiUrl(params) {
    var qs = Object.keys(params).map(function (k) { return k + "=" + encodeURIComponent(params[k]); }).join("&");
    return ENDPOINT + (ENDPOINT.indexOf("?") >= 0 ? "&" : "?") + "token=" + encodeURIComponent(TOKEN) + "&" + qs;
  }
  function checkPin(group, cb) {      // cb(status, answer): "ok" | "new" | "bad" | "unknown"
    if (!ENDPOINT) { cb("unknown", null); return; }
    fetch(apiUrl({ action: "check", "class": S.classCode, group: "Group " + group.number, pin: group.pin || "" })).then(function (r) { return r.json(); })
      .then(function (j) {
        if (j && j.ok && j.status === "new") cb("new", j);
        else if (j && j.ok) cb("ok", j);
        else if (j && /pin/.test(j.error || "")) cb("bad", j);
        else cb("unknown", null);
      })
      .catch(function () { cb("unknown", null); });
  }
  function registerGroup(group, cb) {
    fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
                      body: JSON.stringify({ token: TOKEN, action: "register", "class": S.classCode, group: "Group " + group.number, pin: group.pin, names: group.names || "" }) })
      .then(function (r) { return r.json(); })
      .then(function (j) { cb(j && j.ok ? "registered" : (j && j.error === "taken" ? "taken" : "error")); })
      .catch(function () { cb("error"); });
  }
  function renderFooter() {
    var parts = [];
    if (S.classCode) parts.push("Class " + esc(S.classCode));
    if (S.group) parts.push(esc(groupKey()));
    if (S.projector) parts.push("Projector");
    else if (!ENDPOINT) parts.push("Offline copy: the game needs the class record");
    $("footer-status").innerHTML = parts.join(" · ");
  }
  function renderGroup() {
    var el = $("group-panel");
    if (S.projector) { el.hidden = true; return; }
    if (S.classInvalid) {
      var shown = CLASSES.filter(function (c) { return !/TEST/.test(c); });
      el.innerHTML = '<div class="error" style="margin:0 0 8px 0"><b>' + (S.rawClass ? 'This address has the class code “' + esc(S.rawClass) + '”, which is not one of this term’s classes.' : 'This address has no class code.') + '</b> ' +
        'Your group cannot sign in here. Open the Competition Laboratory with the link for your class:</div>' +
        '<div class="row" style="flex-wrap:wrap;gap:8px">' + shown.map(function (c) { return '<a class="button" href="' + esc(classLink(c)) + '">' + esc(c) + '</a>'; }).join("") + '</div>';
      return;
    }
    if (S.group && !S.editingGroup) {
      el.innerHTML = '<div class="group-line"><div><b>Your group:</b> ' + esc(groupKey()) + (groupNames() ? " · " + esc(groupNames()) : "") + (S.classCode ? " · Class " + esc(S.classCode) : "") + '</div><button type="button" id="group-change">Change</button></div>';
      $("group-change").onclick = function () { S.editingGroup = true; renderGroup(); };
      return;
    }
    var needPin = !!ENDPOINT;
    el.innerHTML = '<form id="group-form" class="group-form' + (needPin ? " with-pin" : "") + '">' +
      '<div><label for="group-number">Group number</label><input type="number" id="group-number" min="1" max="999" step="1" placeholder="12" value="' + (S.group ? S.group.number : "") + '"></div>' +
      (needPin ? '<div><label for="group-pin">PIN</label><input type="text" id="group-pin" inputmode="numeric" maxlength="4" placeholder="4 digits" autocomplete="off" value="' + esc(groupPin()) + '"></div>' : "") +
      '<div><label for="group-names">Names of the group members (optional)</label><input type="text" id="group-names" placeholder="Ana Lopes, Bo Chen, Chidi Okafor" value="' + esc(groupNames()) + '"></div>' +
      '<div><button type="submit" class="primary" id="group-save" style="width:100%">Save</button></div></form>' +
      '<div class="caption" style="margin-top:6px">' + (S.classCode ? "Class " + esc(S.classCode) + ". " : "") + (needPin ? "The same group number and PIN as in the Pricing Laboratory and the Marketplace Laboratory." : "") + '</div>' +
      '<div id="group-error" class="error" hidden></div>';
    $("group-form").onsubmit = function (ev) {
      ev.preventDefault();
      var n = parseInt($("group-number").value, 10), pin = needPin ? ($("group-pin").value || "").trim() : "", errEl = $("group-error");
      if (!(n > 0)) { errEl.textContent = "Please enter your group number."; errEl.hidden = false; return; }
      if (needPin && !/^\d{4}$/.test(pin)) { errEl.textContent = "Please enter the four-digit PIN of your group."; errEl.hidden = false; return; }
      var names = $("group-names").value.split(/[,;\n]|\band\b|&/).map(function (s) { return s.trim(); }).filter(Boolean).join(", ");
      var candidate = { number: n, names: names, pin: pin };
      var finish = function (j) {
        if (!candidate.names && j && j.names) candidate.names = j.names;
        S.group = candidate; S.editingGroup = false; S.known = null; S.draft = null; S.error = ""; S.view = "";
        saveLocal(); renderGroup(); render(); load(true);
      };
      if (!needPin) { finish(null); return; }
      $("group-save").disabled = true; $("group-save").textContent = "Checking…";
      checkPin(candidate, function (status, j) {
        if (status === "bad") {
          $("group-save").disabled = false; $("group-save").textContent = "Save";
          errEl.textContent = "Group " + n + " is registered in this class with a different PIN. Check your PIN, or ask the instructor to reset the group."; errEl.hidden = false; return;
        }
        if (status === "new") { renderRegister(candidate, finish); return; }
        finish(j);
      });
    };
  }
  function renderRegister(candidate, finish) {
    var el = $("group-panel");
    el.innerHTML = '<div class="info"><b>Group ' + candidate.number + '</b> is not registered in class ' + esc(S.classCode) + ' yet. ' +
      'If that is your group number, choose a four-digit PIN for your group and confirm it. If the number is wrong, go back.</div>' +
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
      candidate.pin = p1;
      $("reg-save").disabled = true; $("reg-save").textContent = "Registering…";
      registerGroup(candidate, function (status) {
        if (status === "registered") { finish(null); return; }
        $("reg-save").disabled = false; $("reg-save").textContent = "Register Group " + candidate.number;
        errEl.textContent = status === "taken" ? "Someone has just registered this group number. If it is yours, ask the instructor to reset it." : "Could not reach the class record. Check the wifi and try again.";
        errEl.hidden = false;
      });
    };
  }

  // ---- the class record: the game ------------------------------------------------------------------------------
  var pollTimer = null, loading = false;
  function schedulePoll() {
    clearTimeout(pollTimer);
    if (!ENDPOINT || S.classInvalid || !S.classCode || document.hidden) return;
    pollTimer = setTimeout(function () { load(false, schedulePoll); }, S.projector ? PROJECTOR_POLL : STUDENT_POLL + Math.random() * 2000);
  }
  function behind(now, had) {
    return (had || []).some(function (h) { var m = (now || []).filter(function (x) { return x.round === h.round; })[0]; return !m || m.ts < h.ts; });
  }
  function setContest(ct) {
    var js = JSON.stringify(ct);
    if (js === S.contestJson) return false;
    S.contest = ct; S.contestJson = js; return true;
  }
  function load(force, cb) {
    if (!ENDPOINT || S.classInvalid || !S.classCode || loading) { if (cb) cb(); return; }
    loading = true;
    var p = { action: "contest", "class": S.classCode }, asked = S.group && !S.projector ? groupKey() : "";
    if (asked) { p.group = asked; p.pin = groupPin(); }
    fetch(apiUrl(p)).then(function (r) { return r.json(); })
      .then(function (j) {
        loading = false;
        if (asked !== (S.group && !S.projector ? groupKey() : "")) { if (cb) cb(); return; }      // the group changed while the answer was on its way
        var changed = false;
        if (j && j.ok && j.contest) {
          var known = j.known === undefined ? null : j.known, ct = j.contest;
          // just after the group has sent a choice, an answer that does not have it yet is a copy from before
          if (S.contest && S.sentAt && Date.now() - S.sentAt < 15000 && ct.phase === S.contest.phase && behind(ct.mine, S.contest.mine)) ct.mine = S.contest.mine;
          changed = setContest(ct) || known !== S.known || S.oldScript || !!S.refused; S.known = known; S.oldScript = false; S.refused = "";
        } else if (j && (j.ok || /group and class required/.test(j.error || ""))) { changed = !S.oldScript; S.oldScript = true; }     // a script from before the game: it answers without the game, or asks for a group
        else if (j && j.error) { changed = S.refused !== j.error; S.refused = j.error; }
        if (changed || force) render();
        if (cb) cb();
      })
      .catch(function () { loading = false; if (cb) cb(); });
  }
  // Sends the group's choice. A call that gets no answer is sent once more by itself (the same choice twice does
  // no harm: the last one counts); if the round closed in between and the record already holds this very choice,
  // the first call had gone through.
  function send(seats, guess, again) {
    if (!ENDPOINT || !S.group || (S.sending && !again)) return;
    S.sending = true; S.error = ""; S.draft = { seats: seats, guess: guess }; render();
    fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
                      body: JSON.stringify({ token: TOKEN, action: "choose", "class": S.classCode, group: groupKey(), pin: groupPin(), seats: seats, guess: guess }) })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        S.sending = false;
        var ok = !!(j && j.ok && j.contest);
        if (!ok && again && j && j.contest && /no round is open/.test(j.error || "")) { var mine = j.contest.mine || [], last = mine[mine.length - 1]; ok = !!last && last.seats === seats && last.guess === guess; }
        if (j && j.contest) setContest(j.contest);
        if (ok) { S.draft = null; S.sentAt = Date.now(); } else S.error = sendErrorText(j);
        render();
      })
      .catch(function (err) {
        if (!again) { setTimeout(function () { send(seats, guess, true); }, 1500); return; }
        S.sending = false; S.error = "Could not reach the class record (" + String(err && err.message || err) + "). Check the wifi and send again."; render();
      });
  }
  function sendErrorText(j) {
    var e = String(j && j.error || (j && j.ok ? "the class's script is an older version that does not know this game" : "no answer from the class record"));
    if (/bad pin/.test(e)) return "The class record refused the group number and PIN; press Change at the top and enter them again.";
    if (/no round is open/.test(e)) return "The round has closed: this choice was not counted.";
    return e.charAt(0).toUpperCase() + e.slice(1) + ".";
  }

  // ---- drawing: a part of the page is replaced only when its content has changed ---------------------------------
  var drawn = {};
  function put(id, html, bind) {
    if (drawn[id] === html) return;
    drawn[id] = html; $(id).innerHTML = html;
    if (bind) bind();
  }
  function mineIn(ct, round) { var m = (ct.mine || []).filter(function (x) { return x.round === round; }); return m.length ? m[m.length - 1] : null; }
  // The rounds whose results are out, leaving aside a round in which nobody chose.
  function shownKeys(ct) { return Object.keys(ct.rounds || {}).map(Number).filter(function (k) { return (ct.rounds[k] || []).length > 0; }).sort(function (x, y) { return x - y; }); }
  function oneRound(ct) { return !(ct.game.rounds > 1); }

  // What every team is told, the same words on the students' pages and on the projector. It folds away once there
  // are results to look at (S.gameOpen remembers a reader who opens or closes it).
  function briefHtml(ct) {
    var g = ct.game, open = S.gameOpen == null ? (ct.phase === "setup" || ct.phase === "r1open") : S.gameOpen;
    var ex = { own: 80, rival: 60 }, exFare = K.fare(g, ex.own, ex.rival);
    return '<details class="panel game" id="game"' + (open ? " open" : "") + '><summary>The game</summary>' +
      '<p class="story">Your team runs an airline. One other airline flies the same route, and each of you has one ' + fmt(g.seats) + '-seat plane a week. ' +
      'Each airline decides how many seats to sell, without knowing what the other has decided. Both sell at the same fare, and the more seats the two sell in total, the lower that fare.</p>' +
      '<ul><li>Fare = ' + money(g.choke) + ' − ' + P.plain(g.slope) + ' × (your seats + the rival\'s seats)</li>' +
      '<li>Each passenger costs ' + money(g.mc) + ', so your profit = (fare − ' + money(g.mc) + ') × your seats</li>' +
      '<li>For example, if you sell ' + ex.own + ' seats and the rival ' + ex.rival + ', the fare is ' + money(g.choke) + ' − ' + P.plain(g.slope) + ' × ' + (ex.own + ex.rival) + ' = ' + P.fareText(exFare) +
      ' and your profit is (' + P.fareText(exFare) + ' − ' + money(g.mc) + ') × ' + ex.own + ' = ' + money(Math.round(K.profit(g, ex.own, ex.rival))) + '</li></ul>' +
      '<h4>How the game works</h4>' +
      '<ul><li>Your choice plays a separate match against every other team in your class: each of them is the rival airline in turn.</li>' +
      (oneRound(ct) ? '<li>Your score is your profit, averaged over those matches.</li>' +
                      '<li>There is one round. When its results are shown you see what every team chose and how every match went.</li>' +
                      '<li>The team with the highest score wins.</li>'
                    : '<li>Your score for a round is your profit, averaged over those matches.</li>' +
                      '<li>There are two rounds. After round 1 you see what every team chose and how every match went.</li>' +
                      '<li>The team with the highest total over the two rounds wins.</li>') + '</ul></details>';
  }
  function joinHtml() {
    var link = classLink(S.classCode);
    return '<div class="join"><div><div class="join-title">To play: open this page on one laptop per group</div><div class="linkbox">' + esc(link.replace(/^https?:\/\//, "")) + '</div>' +
           '<p class="caption" style="margin:8px 0 0">Sign in with your group number and PIN, the same as in the Pricing Laboratory.</p></div>' +
           '<div>' + (window.MLQR ? MLQR.svg(link, 170) : "") + '</div></div>';
  }
  function chips(list, cls) {
    return '<span class="chips">' + list.slice().sort(function (x, y) { return K.groupNumber(x) - K.groupNumber(y); }).map(function (grp) { return '<span class="chip' + (cls ? " " + cls : "") + '">' + esc(K.shortName(grp)) + '</span>'; }).join("") + '</span>';
  }
  // Where the game stands: the phase, who has chosen in the round that is open (nobody's seats), and, in round 2,
  // which of round 1's teams have yet to choose.
  function statusHtml(ct) {
    var ph = ct.phase, one = oneRound(ct), cur = K.openRound(ph) || K.closedRound(ph), h = "";
    if (ph === "setup" || cur) h += '<h2>' + (one ? "The round" : "Round " + (cur || 1)) + ' <span class="phase ' + K.phaseClass(ph) + '">' + esc(K.phaseLabel(ph, ct.game.rounds)) + '</span></h2>';
    if (ph === "setup") h += '<div class="info">' + (one ? "The round" : "Round 1") + ' has not opened yet. Read how the game works and agree how you will choose your seats.</div>';
    if (ct.chosen) {
      var n = ct.chosen.length, open = K.openRound(ph) > 0;
      h += '<p class="status-line" id="chosen"><b>' + n + (n === 1 ? " team has" : " teams have") + ' chosen' + (open ? " so far" : "") + '</b>' + (n ? ": " + chips(ct.chosen) : ".") + '</p>';
      if (ct.round === 2 && ct.rounds && ct.rounds[1]) {
        var waiting = ct.rounds[1].map(function (x) { return x.group; }).filter(function (grp) { return ct.chosen.indexOf(grp) < 0; });
        if (waiting.length && open) h += '<p class="status-line" id="waiting">Still to choose: ' + chips(waiting, "wait") + '</p>';
      }
    }
    if (ph === "r1closed") h += '<div class="info">' + (one ? "The round is closed. The results come next." : "Round 1 is closed. Its results come next.") + '</div>';
    if (ph === "r1shown" && !one) h += '<div class="info">Round 1 is over: its results are below. Round 2 opens next.</div>';
    if (ph === "r2closed") h += '<div class="info">Round 2 is closed. Its results come next.</div>';
    return h;
  }
  // The team's own part: the form while a round is open, otherwise what it chose.
  function entryHtml(ct) {
    if (S.projector) return (ct.phase === "setup" || ct.phase === "r1open") ? joinHtml() : "";
    if (!S.group) return '<div class="info">Enter your group number and PIN at the top of the page to play.</div>';
    if (S.known === false) return '<div class="error">The class record does not have ' + esc(groupKey()) + ' with this PIN in class ' + esc(S.classCode) + '. Press Change at the top and enter them again.</div>';
    var g = ct.game, k = K.openRound(ct.phase), one = oneRound(ct), h = "";
    if (k) {
      var saved = mineIn(ct, k), v = S.draft || saved || { seats: "", guess: "" };
      h += '<div class="panel"><form id="choose-form" class="choose-form" novalidate>' +
           '<div><label for="seats">Seats to sell' + (one ? "" : " in round " + k) + ' (0 to ' + fmt(g.seats) + ')</label><input type="number" id="seats" min="0" max="' + g.seats + '" step="1" inputmode="numeric" value="' + esc(v.seats) + '"' + (S.sending ? " disabled" : "") + '></div>' +
           '<div><label for="guess">Your guess: the seats a typical rival will sell</label><input type="number" id="guess" min="0" max="' + g.seats + '" step="1" inputmode="numeric" value="' + esc(v.guess) + '"' + (S.sending ? " disabled" : "") + '></div>' +
           '<div><button type="submit" class="primary" id="choose" style="width:100%"' + (S.sending ? " disabled" : "") + '>' + (S.sending ? "Sending…" : saved ? "Change our choice" : "Send our choice") + '</button></div></form>' +
           '<p class="caption" style="margin:8px 0 0">The guess does not count towards your score. You can change your choice until the round closes: the last one sent counts.</p>' +
           (S.error ? '<div class="error" id="choose-error">' + esc(S.error) + '</div>'
                    : saved ? '<div class="success" id="saved">Your choice' + (one ? "" : " for round " + k) + ' is in: <b>' + fmt(saved.seats) + ' seats</b>, expecting a typical rival to sell ' + fmt(saved.guess) + ' (sent at ' + clock(saved.ts) + ').</div>' : "") + '</div>';
    } else {
      if (S.error) h += '<div class="error" id="choose-error">' + esc(S.error) + '</div>';
      var mine = (one ? [1] : [1, 2]).map(function (r) { var m = mineIn(ct, r); return m ? (one ? "" : 'round ' + r + ': ') + '<b>' + fmt(m.seats) + ' seats</b> (expecting ' + fmt(m.guess) + ' from a typical rival)' : null; }).filter(Boolean);
      if (mine.length) h += '<p class="status-line" id="my-choices">Your choice' + (one ? "" : "s") + ': ' + mine.join("; ") + '.</p>';
      else if (ct.phase !== "setup") h += '<p class="status-line" id="my-choices">Your group has not chosen in this game.</p>';
    }
    return h;
  }
  function bindEntry() {
    var form = $("choose-form");
    if (!form) return;
    form.onsubmit = function (ev) {
      ev.preventDefault();
      var top = S.contest.game.seats, read = function (id) { var raw = $(id).value.trim(), x = Number(raw); return raw === "" || isNaN(x) || x !== Math.round(x) || x < 0 || x > top ? null : x; };
      var seats = read("seats"), guess = read("guess");
      S.draft = { seats: $("seats").value, guess: $("guess").value };
      if (seats === null) { S.error = "Type the seats to sell: a whole number from 0 to " + fmt(top) + "."; render(); return; }
      if (guess === null) { S.error = "Type your guess of a typical rival's seats: a whole number from 0 to " + fmt(top) + "."; render(); return; }
      send(seats, guess);
    };
  }

  // ---- the results ---------------------------------------------------------------------------------------------------
  // Views: Your matches (a signed-in team), All matches (the table of every team against every other), Seats,
  // Leaderboard and, in the debrief, Best replies. The round-by-round views share one choice of round.
  function viewsFor(ct) {
    var v = [];
    if (!S.projector && S.group) v.push(["mine", "Your matches"]);
    v.push(["table", "All matches"], ["seats", "Seats chosen"], ["board", "Leaderboard"]);
    if (ct.phase === "theory") v.push(["replies", "Best replies"]);
    return v;
  }
  function roundPick(keys, current, withBoth) {
    if (keys.length < 2) return "";
    var opts = keys.map(function (k) { return [String(k), "Round " + k]; });
    if (withBoth) opts.push(["both", "Both rounds"]);
    return '<div class="round-pick">' + opts.map(function (o) { return '<button type="button" data-round="' + o[0] + '"' + (String(current) === o[0] ? ' class="active"' : "") + '>' + o[1] + '</button>'; }).join("") + '</div>';
  }
  function resultsHtml(ct) {
    var keys = shownKeys(ct);
    if (!keys.length) return "";
    var g = ct.game, out = {}, one = oneRound(ct), inRound = function (k) { return one ? "" : " in round " + k; };
    keys.forEach(function (k) { out[k] = ct.rounds[k]; });
    var T = K.totals(g, out), me = S.group && !S.projector ? groupKey() : null, theory = ct.phase === "theory";
    var views = viewsFor(ct), names = views.map(function (v) { return v[0]; }), latest = keys[keys.length - 1];
    if (keys.length !== S.shownCount) { S.shownCount = keys.length; S.round = latest; S.board = keys.length > 1 ? "both" : String(latest); if (S.view !== "replies") S.view = ""; }
    if (theory && !S.wasTheory) S.view = "replies";
    S.wasTheory = theory;
    if (names.indexOf(S.view) < 0) S.view = names[0];
    if (keys.indexOf(S.round) < 0) S.round = latest;
    if (S.board !== "both" && keys.indexOf(Number(S.board)) < 0) S.board = String(latest);
    var res = T.results[S.round], h = '<h2>' + (keys.length > 1 ? "Results of both rounds" : one ? "Results" : "Round " + keys[0] + " results") + '</h2><nav class="tabs" id="result-views">' + views.map(function (v) { return '<button type="button" data-view="' + v[0] + '"' + (v[0] === S.view ? ' class="active"' : "") + '>' + v[1] + '</button>'; }).join("") + '</nav>';
    if (S.view === "mine") {
      var t = K.teamOf(res, me);
      h += roundPick(keys, S.round);
      if (!t) h += '<p class="caption">Your group did not choose' + inRound(S.round) + '.</p>';
      else if (t.average == null) h += '<p class="caption">Your group was the only one to choose' + inRound(S.round) + ': there was no match.</p>';
      else {
        h += '<div class="metrics">' + metric("Your seats", fmt(t.seats)) + metric("Your average profit", money(Math.round(t.average))) + metric("Your rank", t.rank + " of " + res.n) + metric("The class's average seats", fmt(res.mean, 1)) + '</div>';
        if (theory) h += '<p class="reveal-line" id="my-reply">The other teams sold ' + fmt(t.others, 1) + ' seats on average. Against them, the most profitable choice was <b>' + fmt(t.reply) + ' seats</b> (' + esc(K.replyText(g, fmt(t.others, 1))) + '); you sold ' + fmt(t.seats) + '.</p>';
        h += K.matchesHtml(g, res, me);
      }
    } else if (S.view === "table") {
      h += roundPick(keys, S.round) + K.matrixHtml(g, res, { me: me });
    } else if (S.view === "seats") {
      var marks = theory ? [{ x: K.shared(g), label: P.plain(K.shared(g)) + " each: the largest joint profit" }, { x: K.mutual(g), label: P.plain(K.mutual(g)) + " each: best replies to each other" }] : [];
      h += K.dotsHtml(g, keys.map(function (k) { return { name: one ? "The class" : "Round " + k, color: ROUND_COLOR[k] || P.COLORS.blue, res: T.results[k] }; }), { me: me, marks: marks });
    } else if (S.view === "board") {
      h += roundPick(keys, S.board, true) + K.boardHtml(g, T, S.board === "both" ? "both" : Number(S.board), { me: me, theory: theory });
    } else if (S.view === "replies") {
      h += roundPick(keys, S.round) + '<div class="cols-5-7"><div><p class="reveal-line">Against a rival selling a given number of seats, one number of seats earns the most: the <b>best reply</b>, ' + esc(K.replyText(g, "the rival's seats")) + '.</p>' +
           '<p class="reveal-line">A dot on the red line is a team that chose the best reply to what it expected. A dot left of the grey line is a team that expected its rivals to sell fewer seats than they did.</p>' +
           '<p class="reveal-line">Only at ' + P.plain(K.mutual(g)) + ' seats each is every airline choosing the best reply to the other.</p></div><div>' + K.guessHtml(g, res, { me: me, color: ROUND_COLOR[S.round] }) + '</div></div>';
    }
    return h;
  }
  function bindResults() {
    Array.prototype.forEach.call($("results").querySelectorAll("button[data-view]"), function (b) { b.onclick = function () { S.view = b.getAttribute("data-view"); render(); }; });
    Array.prototype.forEach.call($("results").querySelectorAll("button[data-round]"), function (b) {
      b.onclick = function () { var r = b.getAttribute("data-round"); if (S.view === "board") S.board = r; else S.round = Number(r); render(); };
    });
  }

  function render() {
    renderFooter();
    var ct = S.contest, msg = "";
    if (!S.classCode || S.classInvalid) msg = '<div class="info">The game runs in class, under your class\'s link.</div>';
    else if (!ENDPOINT) msg = '<div class="info">Offline copy: the game needs the class record.</div>';
    else if (S.oldScript) msg = '<div class="error">The class\'s script is an older version that does not know this game. Please tell the instructor.</div>';
    else if (S.refused && !ct) msg = '<div class="error">The class record refused this page (' + esc(S.refused) + '). Please tell the instructor.</div>';
    else if (!ct) msg = '<p class="caption">Reading the class record…</p>';
    if (msg) { put("brief", msg); put("status", ""); put("entry", ""); put("results", ""); return; }
    put("brief", briefHtml(ct), function () { var d = $("game"); d.querySelector("summary").addEventListener("click", function () { S.gameOpen = !d.open; }); });   // the click comes before the fold
    put("status", statusHtml(ct));
    put("entry", entryHtml(ct), bindEntry);
    put("results", resultsHtml(ct), bindResults);
  }

  function init() {
    var qs = new URLSearchParams(location.search);
    S.rawClass = (qs.get("class") || "").trim();
    S.projector = qs.get("projector") === "1";
    if (S.projector) document.body.classList.add("projector");
    var cls = normalizeClass(S.rawClass);
    S.classInvalid = cls === null && !S.projector;
    S.classCode = cls === null ? S.rawClass : cls;
    if (cls && cls !== S.rawClass && window.history && history.replaceState) { qs.set("class", cls); history.replaceState(null, "", location.pathname + "?" + qs.toString() + location.hash); }
    // The group this browser last signed in as, here or (the same number and PIN) on the Pricing Laboratory page.
    var last = (S.projector || S.classInvalid) ? null : (loadStored("competitionlab:" + S.classCode + ":last") || loadStored("pricinglab:" + S.classCode + ":last"));
    if (last && last.number) S.group = { number: last.number, pin: last.pin || "", names: last.names || "" };
    renderGroup(); render();
    document.addEventListener("visibilitychange", function () { if (!document.hidden) load(false, schedulePoll); else clearTimeout(pollTimer); });
    load(true, schedulePoll);
  }
  document.addEventListener("DOMContentLoaded", init);
  window.CompetitionLabApp = { state: S, render: render, load: load };
})();
