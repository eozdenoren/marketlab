/* The seats game's arithmetic (src/competition_core.js) against numbers worked by hand, and against the closed form
   on random classes.     node tests/check_competition_core.js */
"use strict";
var path = require("path"), fs = require("fs");
var K = require(path.join(__dirname, "..", "src", "competition_core.js"));
var failures = 0;
function check(cond, msg) { if (!cond) { failures++; console.log("FAIL:", msg); } }
function near(x, y) { return Math.abs(x - y) < 1e-9; }
var G = { choke: 210, slope: 0.5, mc: 30, seats: 180, rounds: 2 };

// ---- one match: fare = 210 - 0.5 x (the two airlines' seats), profit = (fare - 30) x own seats
check(K.fare(G, 120, 120) === 90 && K.profit(G, 120, 120) === 7200, "120 against 120: fare 90, profit 7,200");
check(K.fare(G, 90, 90) === 120 && K.profit(G, 90, 90) === 8100, "90 against 90: fare 120, profit 8,100");
check(K.profit(G, 90, 120) === 6750 && K.profit(G, 120, 90) === 9000, "90 against 120: 6,750 and 9,000");
check(K.fare(G, 135, 90) === 97.5 && K.profit(G, 135, 90) === 9112.5, "135 against 90: fare 97.50, profit 9,112.50");
check(K.fare(G, 180, 180) === 30 && K.profit(G, 180, 180) === 0, "both planes full: fare 30, no profit");
check(K.fare(G, 80, 60) === 140 && K.profit(G, 80, 60) === 8800 && K.fare(G, 120, 60) === 120, "the slide's examples against 60 seats");
check(K.profit(G, 0, 100) === 0, "no seats, no profit");
check(K.fare({ choke: 100, slope: 1, mc: 10, seats: 80 }, 80, 80) === 0, "a fare never falls below zero");

// ---- the phases' names: a class that plays one round has a round without a number
check(K.phaseLabel("r1open", 2) === "Round 1 is open" && K.phaseLabel("r1open", 1) === "Open" && K.phaseLabel("r1closed", 1) === "Closed" && K.phaseLabel("r1shown", 1) === "Results" && K.phaseLabel("r1closed") === "Round 1 is closed" && K.phaseLabel("theory", 1) === "Debrief", "the phases' names for one round and for two");
check(K.phaseClass("r1closed") === "closed" && K.phaseClass("r2closed") === "closed" && K.phaseClass("r1open") === "open" && K.phaseClass("r1shown") === "revealed" && K.phaseClass("setup") === "", "the phases' colours");
check(K.openRound("r2open") === 2 && K.openRound("r1closed") === 0 && K.closedRound("r1closed") === 1 && K.closedRound("r2closed") === 2 && K.closedRound("r1shown") === 0, "which round is open, which is closed and not yet shown");

// ---- best replies and the two benchmarks
check(K.bestReply(G, 90) === 135 && K.bestReply(G, 120) === 120 && K.bestReply(G, 60) === 150 && K.bestReply(G, 0) === 180 && K.bestReply(G, 180) === 90, "best replies: 135 to 90, 120 to 120, 150 to 60, 180 to 0, 90 to 180");
check(K.mutual(G) === 120 && K.shared(G) === 90, "120 each is a best reply to itself; 90 each shares the largest joint profit");
check(K.replyText(G, "the guess") === "180 − 0.5 × the guess", "the reply rule as text: " + K.replyText(G, "the guess"));
for (var r = 0; r <= 180; r += 7) {                  // no whole number of seats beats the best reply
  var br = K.bestReply(G, r), top = -Infinity, arg = -1;
  for (var q = 0; q <= 180; q++) if (K.profit(G, q, r) > top + 1e-9) { top = K.profit(G, q, r); arg = q; }
  check(Math.abs(arg - br) <= 0.5 + 1e-9 && K.profit(G, br, r) >= top - 1e-9, "best reply to " + r + ": " + br + " (the best whole number is " + arg + ")");
}

// ---- a round of four teams, by hand: seats 90, 120, 135, 150
var res = K.roundResults(G, [{ group: "Group 4", seats: 150, guess: 100 }, { group: "Group 1", seats: 90, guess: 90 }, { group: "Group 3", seats: 135, guess: 90 }, { group: "Group 2", seats: 120, guess: 120 }]);
check(res.n === 4 && res.mean === 123.75 && res.teams.map(function (t) { return t.seats; }).join() === "90,120,135,150", "teams in order of seats; average 123.75");
function team(n) { return K.teamOf(res, "Group " + n); }
check(team(1).against.map(function (a) { return a ? a.profit : "x"; }).join() === "x,6750,6075,5400" && near(team(1).average, 6075), "Group 1 (90): 6,750 / 6,075 / 5,400, average 6,075");
check(team(2).against.map(function (a) { return a ? a.profit : "x"; }).join() === "9000,x,6300,5400" && near(team(2).average, 6900), "Group 2 (120): 9,000 / 6,300 / 5,400, average 6,900");
check(team(3).against.map(function (a) { return a ? a.profit : "x"; }).join() === "9112.5,7087.5,x,5062.5" && near(team(3).average, 7087.5), "Group 3 (135): 9,112.50 / 7,087.50 / 5,062.50, average 7,087.50");
check(team(4).against.map(function (a) { return a ? a.profit : "x"; }).join() === "9000,6750,5625,x" && near(team(4).average, 7125), "Group 4 (150): 9,000 / 6,750 / 5,625, average 7,125");
check(team(1).against[1].fare === 105 && team(1).against[1].theirs === 9000 && team(1).against[1].group === "Group 2", "a match carries the fare and the rival's profit");
check(team(1).others === 135 && team(1).reply === 112.5 && team(2).others === 125 && team(2).reply === 117.5 && team(3).others === 120 && team(3).reply === 120 && near(team(4).others, 115) && team(4).reply === 122.5, "the others' average and the best reply to it");
check(res.ranked.map(function (t) { return t.group + ":" + t.rank; }).join() === "Group 4:1,Group 3:2,Group 2:3,Group 1:4", "ranks: " + res.ranked.map(function (t) { return t.group + ":" + t.rank; }).join());

// ---- ties, a class of one, an empty class
var tie = K.roundResults(G, [{ group: "Group 7", seats: 100 }, { group: "Group 2", seats: 100 }, { group: "Group 5", seats: 140 }]);
check(tie.ranked.map(function (t) { return t.group + ":" + t.rank; }).join() === "Group 5:1,Group 2:2,Group 7:2", "equal averages share a rank, lower group number first: " + tie.ranked.map(function (t) { return t.group + ":" + t.rank; }).join());
check(tie.teams.map(function (t) { return t.group; }).join() === "Group 2,Group 7,Group 5" && tie.teams[0].guess === null, "equal seats: in order of group number; a missing guess is null");
var one = K.roundResults(G, [{ group: "Group 1", seats: 100 }]);
check(one.n === 1 && one.teams[0].average === null && one.teams[0].rank === 1 && one.mean === 100, "a team alone has no match");
check(K.roundResults(G, []).n === 0 && K.roundResults(G, null).mean === null, "an empty round");
check(K.roundResults(G, [{ group: "Group 1", seats: "abc" }, { group: "Group 2", seats: "110" }]).n === 1, "a row without a number of seats is left out; a number as text is read");

// ---- on random classes: a team's average is its profit against the others' average, and the reply column is right
var seed = 12345;
function rnd() { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }
for (var c = 0; c < 200; c++) {
  var n = 2 + Math.floor(rnd() * 16), ch = [];
  for (var i = 0; i < n; i++) ch.push({ group: "Group " + (i + 1), seats: Math.floor(rnd() * 181), guess: Math.floor(rnd() * 181) });
  var R = K.roundResults(G, ch);
  R.teams.forEach(function (t) {
    check(near(t.average, K.profit(G, t.seats, t.others)), "average = profit against the others' average (class " + c + ")");
    var here = t.average, at = function (q) { return K.profit(G, q, t.others); };
    check(at(t.reply) >= here - 1e-9 && at(t.reply) >= at(Math.min(180, t.reply + 1)) - 1e-9 && at(t.reply) >= at(Math.max(0, t.reply - 1)) - 1e-9, "nothing near the best reply earns more (class " + c + ")");
  });
  check(R.ranked.every(function (t, k) { return k === 0 || t.average <= R.ranked[k - 1].average + 1e-9; }), "ranked by average (class " + c + ")");
}

// ---- two rounds
var T = K.totals(G, { 1: [{ group: "Group 1", seats: 90 }, { group: "Group 2", seats: 120 }, { group: "Group 3", seats: 135 }, { group: "Group 4", seats: 150 }],
                      2: [{ group: "Group 1", seats: 120 }, { group: "Group 2", seats: 120 }, { group: "Group 3", seats: 120 }] });
check(T.keys.join() === "1,2" && T.results[2].teams.every(function (t) { return near(t.average, 7200); }), "round 2, three teams at 120: 7,200 each");
check(T.rows.map(function (r) { return r.group + ":" + r.rank + ":" + r.total + ":" + r.played; }).join(" ") === "Group 3:1:14287.5:2 Group 2:2:14100:2 Group 1:3:13275:2 Group 4:4:7125:1", "totals: " + T.rows.map(function (r) { return r.group + ":" + r.rank + ":" + r.total + ":" + r.played; }).join(" "));
check(K.totals(G, {}).rows.length === 0 && K.totals(G, { 1: [] }).rows.length === 0, "no rounds, no rows");

// ---- the tables and charts: built without error, with the numbers in them
var m = K.matrixHtml(G, res, { me: "Group 2" });
check(/<tr class="me"><th class="team">Group 2<\/th>/.test(m) && m.indexOf(">9,113<") > 0 && m.indexOf(">7,125<") > 0 && (m.match(/class="self"/g) || []).length === 4, "the table of matches: own row marked, 9,113 and the average 7,125 in it, four empty cells on the diagonal");
check(/class="num heat h0"[^>]*>5,063</.test(m) && /class="num heat h5"[^>]*>9,113</.test(m), "the lowest profit has the palest shade and the highest the darkest");
check(K.matrixHtml(G, one).indexOf("at least two teams") > 0, "one team: no table");
var mt = K.matchesHtml(G, res, "Group 1");
check(mt.indexOf("Group 4") > 0 && mt.indexOf("£5,400") > 0 && mt.indexOf("£6,075") > 0 && mt.indexOf("3 matches") > 0 && K.matchesHtml(G, res, "Group 9") === "", "one team's matches");
var b1 = K.boardHtml(G, T, 1, { me: "Group 4" }), b1t = K.boardHtml(G, T, 1, { theory: true }), bb = K.boardHtml(G, T, "both", {});
check(b1.indexOf("Best reply") < 0 && b1t.indexOf("Best reply to them") > 0 && b1t.indexOf(">135.0<") > 0 && b1t.indexOf(">113<") > 0 && /<tr class="me"><td class="rank">1<\/td><td>Group 4/.test(b1), "a round's leaderboard: the reply columns only in the debrief");
check(bb.indexOf("£14,288") > 0 && bb.indexOf("Round 2: seats") > 0 && /Group 4<\/td><td class="num">150<\/td><td class="num">£7,125<\/td><td class="num">–<\/td>/.test(bb), "both rounds: totals, and a dash for a round not played");
var d = K.dotsHtml(G, [{ name: "Round 1", color: "#2a78d6", res: T.results[1] }, { name: "Round 2", color: "#eb6834", res: T.results[2] }], { me: "Group 2", marks: [{ x: 90, label: "90" }, { x: 120, label: "120" }] });
check((d.match(/<circle/g) || []).length === 14 && d.indexOf("average 123.8") > 0 && d.indexOf("average 120.0") > 0 && d.indexOf("NaN") < 0, "the dots: seven of them, the averages, no NaN");
var ys = (d.match(/<circle cx="[\d.]+" cy="[\d.]+" r="[\d.]+" fill="#fff"\/>/g) || []).slice(4).map(function (s) { return /cy="([\d.]+)"/.exec(s)[1]; });
check(ys.length === 3 && ys[0] !== ys[1] && ys[1] !== ys[2] && ys[0] !== ys[2], "three teams at the same seats stack: " + ys.join());
var gh = K.guessHtml(G, res, {});
check((gh.match(/<circle class="team"/g) || []).length === 4 && (gh.match(/<circle/g) || []).length === 5 && gh.indexOf("180 − 0.5 × the guess") > 0 && gh.indexOf("NaN") < 0, "the guesses chart: four teams and the 120-against-120 point");
// the group numbers beside the dots never cover each other, even when teams sit on the same point
var crowd = K.roundResults(G, [1, 2, 3, 4, 5, 6, 7, 8].map(function (n) { return { group: "Group " + n, seats: n < 6 ? 120 : 118, guess: 120 }; }));
var boxes = (K.guessHtml(G, crowd, {}).match(/<text x="[\d.]+" y="[\d.]+" class="note-text"/g) || []).map(function (t) { var m = /x="([\d.]+)" y="([\d.]+)"/.exec(t); return [Number(m[1]), Number(m[2])]; });
check(boxes.length === 8 && boxes.every(function (b, i) { return boxes.every(function (c, j) { return i === j || Math.abs(b[0] - c[0]) >= 8 || Math.abs(b[1] - c[1]) >= 12; }); }), "eight teams on two points: eight numbers, none on top of another: " + JSON.stringify(boxes));
check(K.guessHtml(G, tie, {}).indexOf("No guesses") > 0, "no guesses, no chart");
var csv = K.csvRows("A", T, { "Group 1|1": "10:00" });
check(csv.length === 8 && csv[1].join("|") === "A|1|Group 1|90||6075|4|135|112.5|10:00", "the CSV rows: " + csv[1].join("|"));

// ---- the public source says nothing that names the model or gives a class's data
var src = fs.readFileSync(path.join(__dirname, "..", "src", "competition_core.js"), "utf8");
check(!/cournot|nash/i.test(src), "the page source does not name the model");

console.log(failures ? failures + " failure(s)" : "competition core: all checks pass");
process.exit(failures ? 1 : 0);
