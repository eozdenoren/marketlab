/* Competition Laboratory: the arithmetic of the seats game, and the tables and charts made from the teams' choices,
   shared by the class page (competition.js) and the instructor page (competition_instructor.js). Depends on
   PricingCore (pricing_core.js) for the number formats and the line chart.

   The game g = {choke, slope, mc, seats}: two airlines fly one route and sell q1 and q2 seats. Both sell at the
   fare at which the total sells, choke - slope x (q1 + q2) (never below zero), and a passenger costs mc; `seats`
   is the size of each airline's plane. A team's choice plays a separate match against every other team's choice
   in its class, and the team's score for a round is its profit averaged over those matches. */
var CompetitionCore = (function () {
  "use strict";
  var P = typeof PricingCore !== "undefined" ? PricingCore : require("./pricing_core.js");
  var esc = P.esc, fmt = P.fmt, money = P.money;

  // ---- the game -------------------------------------------------------------------------------------------------
  function fare(g, q1, q2) { return Math.max(0, g.choke - g.slope * (q1 + q2)); }
  function profit(g, q, rival) { return (fare(g, q, rival) - g.mc) * q; }
  // The seats that earn the most against a rival selling `rival` seats (the profit is a hill in one's own seats).
  // Against several rivals the average profit is the profit against their average seats, the fare being a straight
  // line in the rival's seats, so the best reply to a class is the best reply to its average.
  function bestReply(g, rival) { return Math.max(0, Math.min(g.seats, (g.choke - g.mc - g.slope * rival) / (2 * g.slope))); }
  // Each airline's seats when each is a best reply to the other; and half of what one airline alone would sell,
  // which is what the two would sell if they shared the largest joint profit.
  function mutual(g) { return (g.choke - g.mc) / (3 * g.slope); }
  function shared(g) { return (g.choke - g.mc) / (4 * g.slope); }
  function replyText(g, what) { return P.plain((g.choke - g.mc) / (2 * g.slope)) + " − 0.5 × " + what; }
  function groupNumber(name) { var m = /(\d+)\s*$/.exec(String(name || "")); return m ? Number(m[1]) : 0; }
  function shortName(name) { var m = /(\d+)\s*$/.exec(String(name || "")); return m ? m[1] : String(name || ""); }
  function byNumber(x, y) { return groupNumber(x.group) - groupNumber(y.group) || String(x.group).localeCompare(String(y.group)); }

  // ---- the phases (the script's names) --------------------------------------------------------------------------
  // A class plays one round or two (game.rounds, the instructor's choice): with one, the round has no number.
  var PHASES = [["setup", "Not open yet"], ["r1open", "Round 1 is open"], ["r1closed", "Round 1 is closed"], ["r1shown", "Round 1 results"], ["r2open", "Round 2 is open"],
                ["r2closed", "Round 2 is closed"], ["r2shown", "Round 2 results"], ["theory", "Debrief"]];
  var ONE_ROUND = { r1open: "Open", r1closed: "Closed", r1shown: "Results" };
  function phaseLabel(p, rounds) {
    if (rounds === 1 && ONE_ROUND[p]) return ONE_ROUND[p];
    for (var i = 0; i < PHASES.length; i++) if (PHASES[i][0] === p) return PHASES[i][1];
    return String(p || "");
  }
  function phaseClass(p) { return /open$/.test(p) ? "open" : /closed$/.test(p) ? "closed" : p === "setup" ? "" : "revealed"; }
  function openRound(p) { return p === "r1open" ? 1 : p === "r2open" ? 2 : 0; }
  function closedRound(p) { return p === "r1closed" ? 1 : p === "r2closed" ? 2 : 0; }      // closed, its results not yet shown

  // ---- a round: every team against every other team --------------------------------------------------------------
  // choices: [{group, seats, guess}] -> {n, mean, teams (in order of seats), ranked (best average first)}; a team:
  // {group, seats, guess, against: [null for itself | {group, seats, fare, profit, theirs}] in the order of `teams`,
  //  average (its profit over its matches), others (the other teams' average seats), reply (the best reply to
  //  them), rank}. A team alone in its class has no match: its average is null.
  function roundResults(g, choices) {
    var teams = (choices || []).filter(function (c) { return c && c.seats != null && !isNaN(Number(c.seats)); })
      .map(function (c) { return { group: String(c.group), seats: Number(c.seats), guess: c.guess == null || isNaN(Number(c.guess)) ? null : Number(c.guess) }; });
    teams.sort(function (x, y) { return x.seats - y.seats || byNumber(x, y); });
    var n = teams.length, total = teams.reduce(function (s, t) { return s + t.seats; }, 0);
    teams.forEach(function (t, i) {
      var sum = 0;
      t.against = teams.map(function (r, j) {
        if (j === i) return null;
        var a = { group: r.group, seats: r.seats, fare: fare(g, t.seats, r.seats), profit: profit(g, t.seats, r.seats), theirs: profit(g, r.seats, t.seats) };
        sum += a.profit;
        return a;
      });
      t.average = n > 1 ? sum / (n - 1) : null;
      t.others = n > 1 ? (total - t.seats) / (n - 1) : null;
      t.reply = n > 1 ? bestReply(g, t.others) : null;
    });
    var ranked = teams.slice().sort(function (x, y) { return (y.average || 0) - (x.average || 0) || byNumber(x, y); });
    ranked.forEach(function (t, i) { t.rank = i > 0 && Math.abs((t.average || 0) - (ranked[i - 1].average || 0)) < 1e-9 ? ranked[i - 1].rank : i + 1; });
    return { n: n, mean: n ? total / n : null, teams: teams, ranked: ranked };
  }
  function teamOf(res, group) { if (!res) return null; for (var i = 0; i < res.teams.length; i++) if (res.teams[i].group === group) return res.teams[i]; return null; }
  // Several rounds: rounds = {1: choices, 2: choices} -> {keys, results: {k: roundResults}, rows: [{group, r: {k: team},
  // total (its averages summed over the rounds it played), played, rank}] best total first}.
  function totals(g, rounds) {
    var keys = Object.keys(rounds || {}).map(Number).sort(function (x, y) { return x - y; }), results = {}, by = {};
    keys.forEach(function (k) {
      var res = roundResults(g, rounds[k]); results[k] = res;
      res.teams.forEach(function (t) {
        var row = by[t.group] || (by[t.group] = { group: t.group, r: {}, total: 0, played: 0 });
        row.r[k] = t;
        if (t.average != null) { row.total += t.average; row.played++; }
      });
    });
    var rows = Object.keys(by).map(function (k) { return by[k]; }).sort(function (x, y) { return y.total - x.total || byNumber(x, y); });
    rows.forEach(function (r, i) { r.rank = i > 0 && Math.abs(r.total - rows[i - 1].total) < 1e-9 ? rows[i - 1].rank : i + 1; });
    return { keys: keys, results: results, rows: rows };
  }

  // ---- the table of matches: a row per team, a column per rival --------------------------------------------------
  // The cells are shaded from the lowest profit in the table (palest) to the highest: one hue, six steps.
  var HEAT = 6;
  function matrixHtml(g, res, opts) {
    opts = opts || {};
    if (!res || res.n < 2) return '<p class="caption">A table needs at least two teams.</p>';
    var lo = Infinity, hi = -Infinity;
    res.teams.forEach(function (t) { t.against.forEach(function (a) { if (a) { lo = Math.min(lo, a.profit); hi = Math.max(hi, a.profit); } }); });
    var span = Math.max(1e-9, hi - lo);
    var h = '<div class="wide"><table class="grid matrix"><thead><tr><th rowspan="2">Team</th><th rowspan="2" class="num">Seats</th>' +
            '<th colspan="' + res.n + '" class="against">Profit (£) against each rival: its group number, and under it the seats it chose</th>' +
            '<th rowspan="2" class="num">Average</th><th rowspan="2" class="rank">Rank</th></tr><tr>' +
            res.teams.map(function (t) { return '<th class="num rival' + (t.group === opts.me ? " me" : "") + '">' + esc(shortName(t.group)) + '<span class="sub">' + fmt(t.seats) + '</span></th>'; }).join("") + '</tr></thead><tbody>';
    res.teams.forEach(function (t) {
      h += '<tr' + (t.group === opts.me ? ' class="me"' : "") + '><th class="team">' + esc(t.group) + '</th><td class="num">' + fmt(t.seats) + '</td>' +
           t.against.map(function (a) {
             if (!a) return '<td class="self"></td>';
             var k = Math.min(HEAT - 1, Math.floor(HEAT * (a.profit - lo) / span));
             return '<td class="num heat h' + k + '" title="' + esc(t.group + " (" + fmt(t.seats) + " seats) against " + a.group + " (" + fmt(a.seats) + " seats): fare " + P.fareText(a.fare) + ", profit " + money(Math.round(a.profit))) + '">' + fmt(Math.round(a.profit)) + '</td>';
           }).join("") +
           '<td class="num avg">' + fmt(Math.round(t.average)) + '</td><td class="rank">' + t.rank + '</td></tr>';
    });
    return h + '</tbody></table></div><p class="caption">Each row is a team, in order of the seats it chose. Along its row: its profit in the match against each rival. The darker the cell, the higher the profit.</p>';
  }
  // One team's matches, a row per rival.
  function matchesHtml(g, res, me) {
    var t = teamOf(res, me);
    if (!t) return "";
    return '<div class="wide"><table class="grid board"><thead><tr><th>Rival</th><th class="num">Its seats</th><th class="num">Fare</th><th class="num">Your profit</th><th class="num">Its profit</th></tr></thead><tbody>' +
      t.against.filter(Boolean).map(function (a) { return '<tr><td>' + esc(a.group) + '</td><td class="num">' + fmt(a.seats) + '</td><td class="num">' + P.fareText(a.fare) + '</td><td class="num">' + money(Math.round(a.profit)) + '</td><td class="num">' + money(Math.round(a.theirs)) + '</td></tr>'; }).join("") +
      '</tbody><tfoot><tr><th colspan="3">Average over your ' + (res.n - 1) + ' matches</th><th class="num">' + money(Math.round(t.average)) + '</th><th></th></tr></tfoot></table></div>';
  }

  // ---- the leaderboard -------------------------------------------------------------------------------------------
  // which: a round's number (that round, best average first; with opts.theory also what the others sold on average
  // and the best reply to it), or "both" (the rounds side by side, best total first).
  function boardHtml(g, T, which, opts) {
    opts = opts || {};
    var me = function (grp) { return grp === opts.me ? ' class="me"' : ""; };
    if (which !== "both") {
      var res = T.results[which];
      if (!res || !res.n) return '<p class="caption">No team chose in this round.</p>';
      return '<div class="wide"><table class="grid board"><thead><tr><th class="rank">#</th><th>Team</th><th class="num">Seats</th><th class="num">Average profit</th>' +
        (opts.theory ? '<th class="num">The other teams\' average seats</th><th class="num">Best reply to them</th>' : "") + '</tr></thead><tbody>' +
        res.ranked.map(function (t) {
          return '<tr' + me(t.group) + '><td class="rank">' + t.rank + '</td><td>' + esc(t.group) + '</td><td class="num">' + fmt(t.seats) + '</td><td class="num">' + (t.average == null ? "–" : money(Math.round(t.average))) + '</td>' +
            (opts.theory ? '<td class="num">' + (t.others == null ? "–" : fmt(t.others, 1)) + '</td><td class="num">' + (t.reply == null ? "–" : fmt(t.reply)) + '</td>' : "") + '</tr>';
        }).join("") + '</tbody></table></div>' +
        (opts.theory ? '<p class="caption">Best reply: the seats that would have earned the team the most against what the others chose, ' + esc(replyText(g, "the others' average")) + ', to the nearest seat.</p>' : "");
    }
    var cell = function (t) { return t ? '<td class="num">' + fmt(t.seats) + '</td><td class="num">' + (t.average == null ? "–" : money(Math.round(t.average))) + '</td>' : '<td class="num">–</td><td class="num">–</td>'; };
    return '<div class="wide"><table class="grid board"><thead><tr><th class="rank">#</th><th>Team</th>' +
      T.keys.map(function (k) { return '<th class="num">Round ' + k + ': seats</th><th class="num">average profit</th>'; }).join("") + '<th class="num">Total</th></tr></thead><tbody>' +
      T.rows.map(function (r) { return '<tr' + me(r.group) + '><td class="rank">' + r.rank + '</td><td>' + esc(r.group) + '</td>' + T.keys.map(function (k) { return cell(r.r[k]); }).join("") + '<td class="num total">' + money(Math.round(r.total)) + '</td></tr>'; }).join("") +
      '</tbody></table></div>';
  }

  // ---- the seats chosen: a dot per team, a row per round ---------------------------------------------------------
  // sets: [{name, color, res}]; opts.me marks one team; opts.marks = [{x, label}] draws lines across the rows.
  // Dots at the same seats (or too close to sit side by side) stack upwards. The number in a dot is its group.
  function tickStep(top) { var c = [5, 10, 20, 30, 50, 100, 150, 200, 300, 500, 1000]; for (var i = 0; i < c.length; i++) if (top / c[i] <= 9) return c[i]; return top; }
  function dotsHtml(g, sets, opts) {
    opts = opts || {};
    var W = 760, ml = 96, mr = 18, pw = W - ml - mr, R = 12, gap = 2, top = g.seats, pad = top * 0.035, marks = opts.marks || [];
    var X = function (q) { return ml + (q + pad) / (top + 2 * pad) * pw; }, sep = (2 * R + gap) * (top + 2 * pad) / pw;
    var mt = marks.length ? 30 : 8, y = mt, body = [], bands = [];
    sets.forEach(function (s) {
      var levels = [], dots = [];
      (s.res ? s.res.teams : []).forEach(function (t) {         // already in order of seats
        var lv = 0;
        while (levels[lv] != null && t.seats - levels[lv] < sep) lv++;
        levels[lv] = t.seats; dots.push({ t: t, lv: lv });
      });
      var hgt = Math.max(2, levels.length) * (2 * R + gap) + 12;
      bands.push({ s: s, dots: dots, top: y, base: y + hgt });
      y += hgt + 16;
    });
    var axisY = y - 2, H = axisY + 40, step = tickStep(top);
    for (var v = 0; v <= top + 1e-9; v += step) {
      body.push('<line x1="' + X(v) + '" x2="' + X(v) + '" y1="' + mt + '" y2="' + axisY + '" stroke="' + P.COLORS.grid + '"/>');
      body.push('<text x="' + X(v) + '" y="' + (axisY + 16) + '" text-anchor="middle" class="tick">' + fmt(v) + '</text>');
    }
    body.push('<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + axisY + '" y2="' + axisY + '" stroke="' + P.COLORS.text + '" stroke-width="1.2"/>');
    body.push('<text x="' + (ml + pw / 2) + '" y="' + (H - 6) + '" text-anchor="middle" class="axis">Seats chosen</text>');
    marks.forEach(function (m, i) {
      body.push('<line x1="' + X(m.x) + '" x2="' + X(m.x) + '" y1="' + (mt - 4) + '" y2="' + axisY + '" stroke="' + P.COLORS.text + '" stroke-width="1.3" stroke-dasharray="10,4,2,4"/>');
      body.push('<text x="' + (X(m.x) + (i % 2 ? 5 : -5)) + '" y="' + (mt - 10) + '" text-anchor="' + (i % 2 ? "start" : "end") + '" class="tick">' + esc(m.label) + '</text>');
    });
    bands.forEach(function (b) {
      var s = b.s, res = s.res;
      body.push('<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + b.base + '" y2="' + b.base + '" stroke="' + P.COLORS.grid + '" stroke-width="1.2"/>');
      body.push('<text x="8" y="' + (b.base - 20) + '" class="note-text" fill="' + P.COLORS.text + '">' + esc(s.name) + '</text>');
      if (res && res.n) {
        body.push('<text x="8" y="' + (b.base - 5) + '" class="tick">average ' + fmt(res.mean, 1) + '</text>');
        var mx = X(res.mean);
        body.push('<path d="M' + (mx - 6) + ' ' + (b.base + 9) + ' L' + (mx + 6) + ' ' + (b.base + 9) + ' L' + mx + ' ' + (b.base + 1) + ' Z" fill="' + P.COLORS.text + '"><title>' + esc(s.name + ": the teams' average, " + fmt(res.mean, 1) + " seats") + '</title></path>');
      } else body.push('<text x="8" y="' + (b.base - 5) + '" class="tick">no choices</text>');
      b.dots.forEach(function (d) {
        var t = d.t, mine = t.group === opts.me, cx = X(t.seats), cy = b.base - R - 3 - d.lv * (2 * R + gap), label = shortName(t.group);
        body.push('<g class="dot"><title>' + esc(t.group + ": " + fmt(t.seats) + " seats" + (t.average != null ? ", average profit " + money(Math.round(t.average)) : "")) + '</title>' +
                  '<circle cx="' + cx + '" cy="' + cy + '" r="' + (R - 1) + '" fill="#fff"/>' +
                  '<circle cx="' + cx + '" cy="' + cy + '" r="' + (mine ? R - 1.5 : R - 1) + '" fill="' + s.color + '" fill-opacity="' + (mine ? 0.3 : 0) + '" stroke="' + s.color + '" stroke-width="' + (mine ? 3.5 : 2) + '"/>' +
                  '<text x="' + cx + '" y="' + (cy + (label.length > 2 ? 3.2 : 3.8)) + '" text-anchor="middle" class="dot-label' + (label.length > 2 ? " small" : "") + (mine ? " mine" : "") + '">' + esc(label) + '</text></g>');
      });
    });
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" class="chart dots" role="img" aria-label="' + esc(opts.title || "The seats each team chose") + '">' + body.join("") + '</svg>' +
           '<p class="caption">A dot per team, with its group number' + (opts.me ? "; yours is shaded" : "") + '. The triangle under a row marks the teams\' average.</p>';
  }

  // ---- the debrief: each team's guess against its choice, and the best reply to a guess ---------------------------
  // A dot per team (across: what it expected a typical rival to sell; up: what it chose), the line of best replies,
  // the point where each airline's seats are the best reply to the other's, and a grey line at what the teams
  // actually chose on average. The group numbers sit beside the dots, each where it covers no dot and no other number.
  function guessHtml(g, res, opts) {
    opts = opts || {};
    var teams = res ? res.teams.filter(function (t) { return t.guess != null; }) : [];
    if (!teams.length) return '<p class="caption">No guesses to show for this round.</p>';
    var W = 760, H = opts.h || 480, ml = 58, mr = 16, mt = 24, mb = 46, pw = W - ml - mr, ph = H - mt - mb, top = g.seats, xmax = top * 1.05, ymax = top * 1.07;
    var X = function (v) { return ml + v / xmax * pw; }, Y = function (v) { return H - mb - v / ymax * ph; };
    var color = opts.color || P.COLORS.blue, eq = mutual(g), step = tickStep(top), body = [], R = 6;
    for (var v = 0; v <= top + 1e-9; v += step) {
      body.push('<line x1="' + X(v) + '" x2="' + X(v) + '" y1="' + mt + '" y2="' + (H - mb) + '" stroke="' + P.COLORS.grid + '"/><text x="' + X(v) + '" y="' + (H - mb + 16) + '" text-anchor="middle" class="tick">' + fmt(v) + '</text>');
      body.push('<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + Y(v) + '" y2="' + Y(v) + '" stroke="' + P.COLORS.grid + '"/><text x="' + (ml - 6) + '" y="' + (Y(v) + 4) + '" text-anchor="end" class="tick">' + fmt(v) + '</text>');
    }
    body.push('<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + (H - mb) + '" y2="' + (H - mb) + '" stroke="' + P.COLORS.text + '" stroke-width="1.2"/><line x1="' + ml + '" x2="' + ml + '" y1="' + mt + '" y2="' + (H - mb) + '" stroke="' + P.COLORS.text + '" stroke-width="1.2"/>');
    body.push('<text x="' + (ml + pw / 2) + '" y="' + (H - 8) + '" text-anchor="middle" class="axis">The team\'s guess of a typical rival\'s seats</text>');
    body.push('<text transform="translate(14,' + (mt + ph / 2) + ') rotate(-90)" text-anchor="middle" class="axis">Seats the team chose</text>');
    var mx = X(res.mean), left = mx > ml + pw * 0.6;
    body.push('<line x1="' + mx + '" x2="' + mx + '" y1="' + mt + '" y2="' + (H - mb) + '" stroke="' + P.COLORS.grey + '" stroke-width="1.3" stroke-dasharray="10,4,2,4"/>');
    body.push('<text x="' + (mx + (left ? -5 : 5)) + '" y="' + (mt + 11) + '" text-anchor="' + (left ? "end" : "start") + '" class="tick">what the teams chose on average: ' + fmt(res.mean, 1) + '</text>');
    var line = [];
    for (var r = 0; r <= top + 1e-9; r += top / 36) line.push(X(r).toFixed(2) + "," + Y(bestReply(g, r)).toFixed(2));
    body.push('<polyline points="' + line.join(" ") + '" fill="none" stroke="' + P.COLORS.red + '" stroke-width="2.5"/>');
    body.push('<circle cx="' + X(eq) + '" cy="' + Y(eq) + '" r="10" fill="none" stroke="' + P.COLORS.green + '" stroke-width="2.5"><title>' + esc(P.plain(eq) + " seats against " + P.plain(eq) + " seats: each the best reply to the other") + '</title></circle>');
    var pts = teams.map(function (t) { return { t: t, cx: X(t.guess), cy: Y(t.seats), label: shortName(t.group), mine: t.group === opts.me }; });
    pts.sort(function (x, y) { return x.cx - y.cx || x.cy - y.cy; });
    var taken = pts.map(function (p) { return [p.cx - R, p.cy - R, p.cx + R, p.cy + R]; });
    var free = function (bx) { return bx[0] >= ml && bx[2] <= W - 2 && bx[1] >= mt - 6 && bx[3] <= H - mb + 2 && !taken.some(function (q) { return bx[0] < q[2] && bx[2] > q[0] && bx[1] < q[3] && bx[3] > q[1]; }); };
    pts.forEach(function (p) {
      var w = 7.2 * p.label.length + 2, hh = 13, offs = [[R + 2, -hh - 1], [-R - 2 - w, -hh - 1], [R + 2, 1], [-R - 2 - w, 1], [-w / 2, -R - hh - 2], [-w / 2, R + 2],
                                                      [R + 2, -2 * hh - 2], [-R - 2 - w, -2 * hh - 2], [R + 2, hh + 2], [-R - 2 - w, hh + 2], [R + w + 6, -hh / 2], [-R - 2 * w - 6, -hh / 2]], bx = null;
      for (var i = 0; i < offs.length && !bx; i++) { var c = [p.cx + offs[i][0], p.cy + offs[i][1], p.cx + offs[i][0] + w, p.cy + offs[i][1] + hh]; if (free(c)) bx = c; }
      if (!bx) bx = [p.cx + R + 2, p.cy - hh - 1, p.cx + R + 2 + w, p.cy - 1];
      taken.push(bx); p.box = bx;
    });
    pts.forEach(function (p) {
      body.push('<circle class="team" cx="' + p.cx + '" cy="' + p.cy + '" r="' + (p.mine ? R + 2 : R) + '" fill="' + color + '" stroke="#fff" stroke-width="2"><title>' +
                esc(p.t.group + ": expected " + fmt(p.t.guess) + ", chose " + fmt(p.t.seats) + " (best reply to what it expected: " + fmt(bestReply(g, p.t.guess)) + ")") + '</title></circle>');
    });
    pts.forEach(function (p) {
      body.push('<text x="' + (p.box[0] + 1) + '" y="' + (p.box[3] - 2) + '" class="note-text" paint-order="stroke" stroke="white" stroke-width="3.5" fill="' + P.COLORS.text + '">' + esc(p.label) + '</text>');
    });
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" class="chart guesses" role="img" aria-label="Each team\'s guess and its choice">' + body.join("") + '</svg>' +
           '<div class="legend"><span class="legend-item"><span class="sw line" style="border-top:2.5px solid ' + P.COLORS.red + '"></span>Best reply to the guess: ' + esc(replyText(g, "the guess")) + '</span>' +
           '<span class="legend-item"><span class="sw dot" style="border-color:' + color + ';background:' + color + '"></span>A team, with its group number: what it expected and what it chose</span>' +
           '<span class="legend-item"><span class="sw dot" style="border-color:' + P.COLORS.green + '"></span>' + esc(P.plain(eq) + " against " + P.plain(eq)) + ': each the best reply to the other</span></div>';
  }

  // ---- the class's choices as rows for a CSV ---------------------------------------------------------------------
  function csvRows(cls, T, times) {
    var rows = [["class", "round", "group", "seats", "guess", "average profit", "rank in the round", "the others' average seats", "best reply to the others", "sent at"]];
    T.keys.forEach(function (k) {
      T.results[k].teams.slice().sort(byNumber).forEach(function (t) {
        rows.push([cls, k, t.group, t.seats, t.guess == null ? "" : t.guess, t.average == null ? "" : Math.round(t.average * 100) / 100, t.rank, t.others == null ? "" : Math.round(t.others * 100) / 100,
                   t.reply == null ? "" : Math.round(t.reply * 100) / 100, (times && times[t.group + "|" + k]) || ""]);
      });
    });
    return rows;
  }

  return { fare: fare, profit: profit, bestReply: bestReply, mutual: mutual, shared: shared, replyText: replyText, groupNumber: groupNumber, shortName: shortName,
           PHASES: PHASES, phaseLabel: phaseLabel, phaseClass: phaseClass, openRound: openRound, closedRound: closedRound,
           roundResults: roundResults, teamOf: teamOf, totals: totals,
           matrixHtml: matrixHtml, matchesHtml: matchesHtml, boardHtml: boardHtml, dotsHtml: dotsHtml, guessHtml: guessHtml, csvRows: csvRows };
})();
if (typeof module !== "undefined" && module.exports) module.exports = CompetitionCore;
