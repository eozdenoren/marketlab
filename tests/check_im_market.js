/* Checks a market file built privately for the Integrated Module app against the public rules (src/im_core.js):
   the stated best plans earn what the file says under the app's booking rule, the valuations are ordered, the survey
   waves are well formed, and Scenario 4's stated result follows from the app's price rule. The market file is
   private and lives outside this repository; this check holds no number from it and prints none.
       node tests/check_im_market.js /path/to/im_market.json */
"use strict";
var fs = require("fs");
var C = require("../src/im_core.js"); require("../src/im_task3.js");
var file = process.argv[2];
if (!file) { console.log("usage: node tests/check_im_market.js /path/to/im_market.json"); process.exit(2); }
var M = JSON.parse(fs.readFileSync(file, "utf8")), failures = 0;
function check(cond, msg) { if (!cond) { failures++; console.log("FAIL:", msg); } }
function near(x, y) { return Math.abs(x - y) <= 1e-6 * Math.max(1, Math.abs(y)); }
function ordered(e, b) {      // a higher economy valuation never comes with a lower upgrade valuation
  var idx = e.map(function (_, i) { return i; }).sort(function (i, j) { return e[j] - e[i]; });
  for (var k = 1; k < idx.length; k++) if (b[idx[k]] - e[idx[k]] > b[idx[k - 1]] - e[idx[k - 1]] && e[idx[k]] < e[idx[k - 1]]) return false;
  return true;
}
var n = M.n, L = M.lima, K = M.nairobi, e = L.economy, b = L.business;
check(e.length === n && b.length === n && L.passengers.length === n && K.economy.length === n && K.business.length === n, "every list has one entry per passenger");
check(e.every(function (v, i) { return b[i] > v; }) && K.economy.every(function (v, i) { return K.business[i] > v; }), "business is valued above economy by everyone");
check(ordered(e, b) && ordered(K.economy, K.business), "economy and upgrade valuations are ordered on both routes");
check(L.passengers.every(function (r) { return r.length === M.columns.length; }), "every passenger has every characteristic");

// the stated best plans, under the app's booking rule
var res = C.task2Results(e, b, L.benchmarks, { costs: M.costs });
C.T2_CASES.forEach(function (kind) { check(res[kind] && near(res[kind].profit, L.benchmarks[kind].profit), "the best " + kind + " plan earns what the file states"); });
check(C.spaceUsed(L.benchmarks.loaner, M.costs) <= C.costs(M.costs).loanerM2 + 1e-9, "the best loaner plan fits the loaner");
// no plan near the stated best does better (a neighbourhood only: the search for the best is private)
C.T2_CASES.forEach(function (kind) {
  var a = L.benchmarks[kind], keys = kind === "eco" || kind === "bus" ? ["q", "p"] : ["qe", "pe", "qb", "pb"], better = 0;
  keys.forEach(function (k) { [-3, -2, -1, 1, 2, 3].forEach(function (d) {
    var t = {}; Object.keys(a).forEach(function (x) { t[x] = a[x]; }); t[k] = a[k] + d;
    if (t[k] < 0 || C.checkPlan(kind, t, M.costs).length) return;
    var r = C.task2Results(e, b, (function () { var o = {}; o[kind] = t; return o; })(), { costs: M.costs })[kind];
    if (r && r.profit > a.profit + 1e-6) better++;
  }); });
  check(better === 0, "no small change to the best " + kind + " plan earns more");
});
// forecast prices
["economy", "business"].forEach(function (cls) {
  var ps = L.forecast_prices[cls], bp = cls === "economy" ? [L.benchmarks.eco.p, L.benchmarks.mixed.pe, L.benchmarks.loaner.pe] : [L.benchmarks.bus.p, L.benchmarks.mixed.pb, L.benchmarks.loaner.pb];
  check(ps.length >= 3 && ps.every(function (p) { return bp.indexOf(p) < 0; }), "no forecast price for " + cls + " is one of the best prices");
  var counts = ps.map(function (p) { return C.countAtLeast(cls === "economy" ? e : b, p); });
  check(counts.every(function (c) { return c > 0.03 * n && c < 0.9 * n; }), "every forecast price for " + cls + " has a share of the market willing to pay it");
});
// the survey
var pool = {}; L.pool.forEach(function (i) { pool[i] = true; });
check(L.waves.length === L.extra.length && L.waves.length >= 1, "one first wave and one set of extra waves per team");
L.waves.forEach(function (w, t) {
  var seen = {}, ok = w.every(function (i) { var fresh = !seen[i] && pool[i] && i >= 0 && i < n; seen[i] = true; return fresh; });
  L.extra[t].forEach(function (x) { ok = ok && x.every(function (i) { var fresh = !seen[i] && pool[i]; seen[i] = true; return fresh; }); });
  check(ok && w.length === L.waves[0].length && L.extra[t].every(function (x) { return x.length === L.extra[0][0].length; }), "team " + (t + 1) + ": waves of the right size, inside the pool, no passenger twice");
});
check(L.wave_cost > 0, "a wave has a price");
// Scenario 4 under the app's price rule
var m = C.sortedMarket(K.economy, K.business), s4 = K.s4, a4 = C.against(m, s4.best, s4.fastair, M.costs);
check(near(a4.profit, s4.best.profit) && !a4.oversupplied, "Scenario 4: the stated reply to Fastair earns what the file states");
var worse = 0;
[["qe", -2], ["qe", -1], ["qe", 1], ["qe", 2], ["qb", -2], ["qb", -1], ["qb", 1], ["qb", 2]].forEach(function (c) {
  var t = { qe: s4.best.qe, qb: s4.best.qb }; t[c[0]] += c[1];
  if (C.against(m, t, s4.fastair, M.costs).profit > s4.best.profit + 1e-6) worse++;
});
check(worse === 0, "Scenario 4: no small change to the stated reply earns more");
console.log(failures ? failures + " failure(s)" : "market file agrees with the app's rules: all checks pass");
process.exit(failures ? 1 : 0);
