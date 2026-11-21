/* Integrated Module app (Bigjet vs. Fastair): the rules of Tasks 1 and 2 as arithmetic, shared by the class page,
   the instructor page and the checks. Plain script, no dependencies; also loads in node (module.exports).

   What is here is what the brief states: how passengers book, what a plan earns, and how a forecast is scored
   against the truth. What is NOT here, on purpose: anything that finds a best plan, and anything about Task 3.
   The pages are public, so a solver in them would hand out the answers; the benchmarks the instructor page needs
   are worked out privately and arrive with the class's data. Task 3's price rule is in im_task3.js, which the
   class page does not load: the script works out a group's Task 3 results and sends the numbers.

   A market is two lists of the same length: e[i] is passenger i's valuation of an economy seat and b[i] of a
   business-class seat (b[i] >= e[i]). */
var IMCore = (function () {
  "use strict";
  var COSTS = { perM2: 1200, economyM2: 0.5, businessM2: 1.5, loanerM2: 75 };

  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function fmt(x, d, signed) {
    if (x == null || (typeof x === "number" && isNaN(x))) return "–";
    if (d === undefined) d = 0;
    if (Math.abs(x) < 5e-10) x = 0;
    var s = Math.abs(x).toLocaleString("en-GB", { minimumFractionDigits: d, maximumFractionDigits: d });
    return (x < 0 ? "-" : (signed ? "+" : "")) + s;
  }
  function money(x, d, signed) { return x == null || isNaN(x) ? "–" : (x < 0 ? "-$" : (signed ? "+$" : "$")) + fmt(Math.abs(x), d); }
  function costs(c) { c = c || {}; var o = {}; Object.keys(COSTS).forEach(function (k) { o[k] = c[k] === undefined ? COSTS[k] : Number(c[k]); }); return o; }
  function seatCost(c, cls) { c = costs(c); return c.perM2 * (cls === "business" ? c.businessM2 : c.economyM2); }
  function spaceUsed(plan, c) { c = costs(c); return c.economyM2 * (plan.qe || 0) + c.businessM2 * (plan.qb || 0); }
  function loanerCost(c) { c = costs(c); return c.perM2 * c.loanerM2; }

  // ---- Tasks 1 and 2: one airline, seats and prices set in advance ---------------------------------------------
  // The order in which passengers book: the highest valuations first (economy valuation, then business, then the
  // passenger's number, so the order is the same on every machine).
  function bookingOrder(e, b) {
    var idx = e.map(function (_, i) { return i; });
    idx.sort(function (i, j) { return (e[j] - e[i]) || (b[j] - b[i]) || (i - j); });
    return idx;
  }
  // plan = {qe, pe, qb, pb}: seats and price in each class (a class with no seats is not on offer).
  // Each passenger buys the class with the larger gap between valuation and price, if that gap is not negative and a
  // seat in that class is free (a tie goes to business); if that class is full, the other class, if its price is
  // not above the valuation. Returns the seats sold in each class.
  function book(e, b, plan, order) {
    var qe = Math.max(0, plan.qe || 0), qb = Math.max(0, plan.qb || 0), pe = Number(plan.pe) || 0, pb = Number(plan.pb) || 0;
    var se = 0, sb = 0, idx = order || bookingOrder(e, b);
    for (var k = 0; k < idx.length && (se < qe || sb < qb); k++) {
      var i = idx[k], ge = qe > 0 ? e[i] - pe : -1, gb = qb > 0 ? b[i] - pb : -1;
      if (ge < 0 && gb < 0) continue;
      var first = (gb >= 0 && gb >= ge) ? "b" : "e";
      if (first === "b") { if (sb < qb) sb++; else if (ge >= 0 && se < qe) se++; }
      else { if (se < qe) se++; else if (gb >= 0 && sb < qb) sb++; }
    }
    return { soldE: se, soldB: sb };
  }
  // What a plan earns: the revenue from the tickets sold, minus the cost of every seat on the aircraft (or the fixed
  // cost of the loaner), minus the survey waves bought. opts = {costs, fixedCost, surveyCost, order}.
  function realised(e, b, plan, opts) {
    opts = opts || {};
    var s = book(e, b, plan, opts.order), qe = Math.max(0, plan.qe || 0), qb = Math.max(0, plan.qb || 0);
    var revenue = s.soldE * (Number(plan.pe) || 0) + s.soldB * (Number(plan.pb) || 0);
    var cost = opts.fixedCost !== undefined && opts.fixedCost !== null ? Number(opts.fixedCost) : qe * seatCost(opts.costs, "economy") + qb * seatCost(opts.costs, "business");
    return { soldE: s.soldE, soldB: s.soldB, unsoldE: qe - s.soldE, unsoldB: qb - s.soldB, revenue: revenue, cost: cost,
             survey: Number(opts.surveyCost) || 0, profit: revenue - cost - (Number(opts.surveyCost) || 0) };
  }
  // The four cases of Task 2 from a group's answers t2 = {eco: {q, p, profit}, bus: {q, p, profit},
  // mixed: {qe, pe, qb, pb, profit}, loaner: {qe, pe, qb, pb, profit}}; each case's result, or null where unanswered.
  var T2_CASES = ["eco", "bus", "mixed", "loaner"];
  function planOf(kind, a) {
    if (!a) return null;
    if (kind === "eco") return { qe: a.q, pe: a.p, qb: 0, pb: 0 };
    if (kind === "bus") return { qe: 0, pe: 0, qb: a.q, pb: a.p };
    return { qe: a.qe, pe: a.pe, qb: a.qb, pb: a.pb };
  }
  function task2Results(e, b, t2, opts) {
    opts = opts || {};
    var order = bookingOrder(e, b), out = {};
    T2_CASES.forEach(function (kind) {
      var a = t2 && t2[kind], plan = planOf(kind, a);
      if (!plan || checkPlan(kind, a, opts.costs).length) { out[kind] = null; return; }
      var r = realised(e, b, plan, { costs: opts.costs, order: order, surveyCost: opts.surveyCost, fixedCost: kind === "loaner" ? loanerCost(opts.costs) : undefined });
      r.predicted = a.profit === undefined || a.profit === null || a.profit === "" ? null : Number(a.profit);
      out[kind] = r;
    });
    return out;
  }

  // ---- Task 1: a forecast against the truth -------------------------------------------------------------------
  // Root mean squared error over the rows given (all rows if none are given).
  function rmse(pred, truth, rows) {
    var s = 0, n = 0;
    (rows || truth.map(function (_, i) { return i; })).forEach(function (i) { var d = Number(pred[i]) - truth[i]; if (!isNaN(d)) { s += d * d; n++; } });
    return n ? Math.sqrt(s / n) : null;
  }
  function countAtLeast(vals, price) { var n = 0; for (var i = 0; i < vals.length; i++) if (vals[i] >= price) n++; return n; }
  // A range meant to hold the truth 8 times in 10 (alpha = 0.2): its width, plus 2/alpha times the distance by
  // which the truth falls outside it. Lower is better; a narrow range that holds the truth scores best.
  function intervalScore(low, high, truth, alpha) {
    alpha = alpha || 0.2;
    if (low === "" || low == null || high === "" || high == null) return null;
    low = Number(low); high = Number(high);
    if (isNaN(low) || isNaN(high)) return null;
    if (high < low) { var t = low; low = high; high = t; }
    return (high - low) + (2 / alpha) * Math.max(0, low - truth) + (2 / alpha) * Math.max(0, truth - high);
  }
  // Part B from a group's answers t1b = {eco: [{best, low, high} per listed price], bus: [...]} and the truth.
  function forecastResults(e, b, prices, t1b) {
    var out = { rows: [], absError: 0, interval: 0, inside: 0, n: 0 };
    [["eco", e, prices.economy], ["bus", b, prices.business]].forEach(function (it) {
      (it[2] || []).forEach(function (price, k) {
        var a = (t1b && t1b[it[0]] && t1b[it[0]][k]) || {}, truth = countAtLeast(it[1], price);
        var best = a.best === "" || a.best === undefined || a.best === null ? NaN : Number(a.best), sc = intervalScore(a.low, a.high, truth);
        var row = { cls: it[0], price: price, truth: truth, best: isNaN(best) ? null : best, low: a.low === "" || a.low == null ? null : Number(a.low), high: a.high === "" || a.high == null ? null : Number(a.high),
                    absError: isNaN(best) ? null : Math.abs(best - truth), interval: sc };
        row.inside = row.low !== null && row.high !== null && truth >= Math.min(row.low, row.high) && truth <= Math.max(row.low, row.high);
        out.rows.push(row);
        if (row.absError !== null && sc !== null) { out.absError += row.absError; out.interval += sc; out.n++; if (row.inside) out.inside++; }
      });
    });
    out.complete = out.n === out.rows.length && out.n > 0;
    return out;
  }

  // ---- what the pages check before sending ----------------------------------------------------------------------
  function isWhole(v) { var x = Number(v); return v !== "" && v !== null && v !== undefined && !isNaN(x) && x === Math.round(x) && x >= 0; }
  function isPrice(v) { var x = Number(v); return v !== "" && v !== null && v !== undefined && !isNaN(x) && x >= 0 && x <= 1e6; }
  function isNumber(v) { var x = Number(v); return v !== "" && v !== null && v !== undefined && !isNaN(x) && Math.abs(x) <= 1e9; }
  // kind: "eco" | "bus" (answer {q, p, profit}), "mixed" | "loaner" ({qe, pe, qb, pb, profit}), "seats" ({qe, qb, profit}).
  // Returns the problems as sentences (none: the answer can be saved).
  function checkPlan(kind, a, c) {
    var errs = []; a = a || {};
    if (kind === "eco" || kind === "bus") {
      if (!isWhole(a.q)) errs.push("The number of seats must be a whole number.");
      if (!isPrice(a.p)) errs.push("The price must be a number of dollars, without the $ sign.");
    } else {
      if (!isWhole(a.qe)) errs.push("The number of economy seats must be a whole number.");
      if (!isWhole(a.qb)) errs.push("The number of business-class seats must be a whole number.");
      if (kind !== "seats") {
        if (!isPrice(a.pe)) errs.push("The economy price must be a number of dollars, without the $ sign.");
        if (!isPrice(a.pb)) errs.push("The business-class price must be a number of dollars, without the $ sign.");
      }
      if (kind === "loaner" && isWhole(a.qe) && isWhole(a.qb) && spaceUsed({ qe: Number(a.qe), qb: Number(a.qb) }, c) > costs(c).loanerM2 + 1e-9)
        errs.push("These seats need " + fmt(spaceUsed({ qe: Number(a.qe), qb: Number(a.qb) }, c), 1) + " square metres; the loaner has " + fmt(costs(c).loanerM2) + ".");
    }
    if (!isNumber(a.profit)) errs.push("The predicted profit must be a number of dollars, without the $ sign.");
    return errs;
  }
  // Part B: every listed price needs a best guess, a low and a high figure, whole numbers from 0 to n, low <= best <= high.
  function checkForecast(t1b, prices, n) {
    var errs = [];
    [["eco", "economy"], ["bus", "business"]].forEach(function (it) {
      (prices[it[1]] || []).forEach(function (price, k) {
        var a = (t1b && t1b[it[0]] && t1b[it[0]][k]) || {}, label = (it[0] === "eco" ? "Economy" : "Business") + " at " + money(price) + ": ";
        if (![a.best, a.low, a.high].every(function (v) { return isWhole(v) && Number(v) <= n; })) { errs.push(label + "give a best guess, a low and a high figure, each a whole number from 0 to " + n + "."); return; }
        if (!(Number(a.low) <= Number(a.best) && Number(a.best) <= Number(a.high))) errs.push(label + "the best guess must lie between the low and the high figure.");
      });
    });
    return errs;
  }
  // Part A: the uploaded file. Three columns (observation, economy_valuation, business_valuation), one row per
  // passenger 1..n, in any order; a header row is allowed. Returns {ok, eco: [n], bus: [n], errors: [...]}.
  function parsePredictions(text, n) {
    var lines = String(text || "").replace(/^﻿/, "").split(/\r\n|\n|\r/).filter(function (l) { return l.trim() !== ""; });
    var eco = [], bus = [], seen = 0, errors = [];
    lines.forEach(function (line, k) {
      var cells = line.split(/[,;\t]/).map(function (s) { return s.trim().replace(/^"|"$/g, ""); });
      if (k === 0 && isNaN(Number(cells[0]))) return;                                  // the header
      if (errors.length >= 5) return;
      var id = Number(cells[0]), ev = Number(cells[1]), bv = Number(cells[2]);
      if (cells.length < 3 || cells[1] === "" || cells[2] === "" || isNaN(id) || isNaN(ev) || isNaN(bv)) { errors.push("Line " + (k + 1) + " does not have a passenger number and two valuations."); return; }
      if (id !== Math.round(id) || id < 1 || id > n) { errors.push("Line " + (k + 1) + ": the observation must be a passenger number from 1 to " + n + "."); return; }
      if (eco[id - 1] !== undefined) { errors.push("Passenger " + id + " appears twice."); return; }
      eco[id - 1] = ev; bus[id - 1] = bv; seen++;
    });
    if (!errors.length && seen !== n) errors.push("The file has predictions for " + seen + " passengers; it needs all " + n + ".");
    return { ok: !errors.length, eco: eco, bus: bus, errors: errors };
  }
  function csvCell(v) { var s = String(v == null ? "" : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function toCsv(header, rows) { return [header].concat(rows).map(function (r) { return r.map(csvCell).join(","); }).join("\n") + "\n"; }

  return { COSTS: COSTS, T2_CASES: T2_CASES, esc: esc, fmt: fmt, money: money, costs: costs, seatCost: seatCost, spaceUsed: spaceUsed, loanerCost: loanerCost,
           bookingOrder: bookingOrder, book: book, realised: realised, planOf: planOf, task2Results: task2Results,
           rmse: rmse, countAtLeast: countAtLeast, intervalScore: intervalScore, forecastResults: forecastResults,
           isWhole: isWhole, isPrice: isPrice, checkPlan: checkPlan, checkForecast: checkForecast, parsePredictions: parsePredictions, toCsv: toCsv };
})();
if (typeof module !== "undefined" && module.exports) module.exports = IMCore;
