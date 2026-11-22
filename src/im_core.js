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
  // A number typed into a box. Returns the number, or the text as typed if it is not written as a plain number:
  // digits with at most one decimal point (912, 912.5), or with commas marking thousands (3,411). A comma anywhere
  // else (912,5), a currency sign, letters, spaces inside, exponents and the like are not read as numbers: nothing
  // is guessed, and the checks below then refuse the entry.
  function typedNumber(v) {
    var t = String(v == null ? "" : v).trim();
    if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
    if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) return Number(t.replace(/,/g, ""));
    return t;
  }
  function plain(v) { var x = typeof v === "string" ? typedNumber(v) : v; return typeof x === "number" && isFinite(x) ? x : NaN; }   // NaN unless a plain number
  function isWhole(v) { var x = plain(v); return !isNaN(x) && x === Math.round(x) && x >= 0 && x <= 100000; }
  function isPrice(v) { var x = plain(v); return !isNaN(x) && x >= 0 && x <= 1e6; }
  function isNumber(v) { var x = plain(v); return !isNaN(x) && Math.abs(x) <= 1e9; }
  // kind: "eco" | "bus" (answer {q, p, profit}), "mixed" | "loaner" ({qe, pe, qb, pb, profit}), "seats" ({qe, qb, profit}).
  // Returns the problems as sentences (none: the answer can be saved).
  function checkPlan(kind, a, c) {
    var errs = []; a = a || {};
    if (kind === "eco" || kind === "bus") {
      if (!isWhole(a.q)) errs.push("The number of seats must be a whole number.");
      if (!isPrice(a.p)) errs.push("The price must be a plain number of dollars, such as 912 or 912.5: no $ sign and no decimal comma.");
    } else {
      if (!isWhole(a.qe)) errs.push("The number of economy seats must be a whole number.");
      if (!isWhole(a.qb)) errs.push("The number of business-class seats must be a whole number.");
      if (kind !== "seats") {
        if (!isPrice(a.pe)) errs.push("The economy price must be a plain number of dollars, such as 912 or 912.5: no $ sign and no decimal comma.");
        if (!isPrice(a.pb)) errs.push("The business-class price must be a plain number of dollars, such as 3411 or 3411.5: no $ sign and no decimal comma.");
      }
      if (kind === "loaner" && isWhole(a.qe) && isWhole(a.qb) && spaceUsed({ qe: plain(a.qe), qb: plain(a.qb) }, c) > costs(c).loanerM2 + 1e-9)
        errs.push("These seats need " + fmt(spaceUsed({ qe: plain(a.qe), qb: plain(a.qb) }, c), 1) + " square metres; the loaner has " + fmt(costs(c).loanerM2) + ".");
    }
    if (!isNumber(a.profit)) errs.push("The predicted profit must be a plain number of dollars, such as 150000: no $ sign and no decimal comma.");
    return errs;
  }
  // Part B: every listed price needs a best guess, a low and a high figure, whole numbers from 0 to n, low <= best <= high.
  function checkForecast(t1b, prices, n) {
    var errs = [];
    [["eco", "economy"], ["bus", "business"]].forEach(function (it) {
      (prices[it[1]] || []).forEach(function (price, k) {
        var a = (t1b && t1b[it[0]] && t1b[it[0]][k]) || {}, label = (it[0] === "eco" ? "Economy" : "Business") + " at " + money(price) + ": ";
        if (![a.best, a.low, a.high].every(function (v) { return isWhole(v) && plain(v) <= n; })) { errs.push(label + "give a best guess, a low and a high figure, each a whole number from 0 to " + n + "."); return; }
        if (!(plain(a.low) <= plain(a.best) && plain(a.best) <= plain(a.high))) errs.push(label + "the best guess must lie between the low and the high figure.");
      });
    });
    return errs;
  }
  // Part A: the uploaded file, read strictly. Nothing is guessed: a file that could be read in two ways is refused.
  //   - The first line names the columns. The three that are needed are found by name, in any order; other columns
  //     are ignored. Cells are separated by commas, or by semicolons or tabs (then a comma inside a cell is a
  //     decimal comma, as spreadsheets write it in many countries).
  //   - One row per passenger 1..n, in any order, each passenger once.
  //   - A valuation is a plain number: 1047.5 (or 1047,5 where commas are decimals). No currency signs, no
  //     thousands separators, no blanks, no NA.
  // ref, if given, holds the averages of the team's own survey replies {eco, bus}: predictions ten times larger or
  // smaller than those on average mean the numbers were not read as intended (a thousands separator, usually).
  // Returns {ok, eco: [n], bus: [n], errors: [...], warnings: [...], summary: {...}}.
  var PRED_COLUMNS = ["observation", "economy_valuation", "business_valuation"];
  function splitCells(line, sep) {
    var cells = [], cur = "", quoted = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line.charAt(i);
      if (quoted) {
        if (ch === '"') { if (line.charAt(i + 1) === '"') { cur += '"'; i++; } else quoted = false; }
        else cur += ch;
      } else if (ch === '"' && cur.trim() === "") { quoted = true; cur = ""; }
      else if (ch === sep) { cells.push(cur.trim()); cur = ""; }
      else cur += ch;
    }
    cells.push(cur.trim());
    return cells;
  }
  function plainNumber(cell, commaIsDecimal) {
    if (/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(cell)) return Number(cell);
    if (commaIsDecimal && /^-?\d+,\d+$/.test(cell)) return Number(cell.replace(",", "."));
    return NaN;
  }
  function parsePredictions(text, n, ref) {
    var out = { ok: false, eco: [], bus: [], errors: [], warnings: [], summary: null };
    text = String(text || "").replace(/^﻿/, "");
    if (/^PK\u0003\u0004/.test(text)) { out.errors.push("This is an Excel workbook. In Excel choose Save As, pick the format CSV, and upload that file."); return out; }
    if (text.indexOf("\u0000") >= 0) { out.errors.push("This file is not plain text. Save it as CSV (comma-separated values) and upload that file."); return out; }
    var lines = text.split(/\r\n|\n|\r/).filter(function (l) { return l.trim() !== ""; });
    if (!lines.length) { out.errors.push("The file is empty."); return out; }
    var sep = lines[0].indexOf("\t") >= 0 ? "\t" : (lines[0].indexOf(";") >= 0 ? ";" : ","), commaIsDecimal = sep !== ",";
    var header = splitCells(lines[0], sep).map(function (h) { return h.toLowerCase(); });
    var at = PRED_COLUMNS.map(function (name) { return header.indexOf(name); });
    var missing = PRED_COLUMNS.filter(function (name, k) { return at[k] < 0; });
    if (missing.length) {
      out.errors.push("The first line of the file must name the columns observation, economy_valuation and business_valuation. Not found: " + missing.join(", ") + ". The first line of your file is: " + lines[0].slice(0, 120));
      return out;
    }
    if (PRED_COLUMNS.some(function (name) { return header.indexOf(name) !== header.lastIndexOf(name); })) { out.errors.push("A column name appears twice in the first line of the file."); return out; }
    var problems = [], lineOf = {}, usedComma = false, usedPoint = false;
    function problem(msg) { problems.push(msg); }
    for (var k = 1; k < lines.length; k++) {
      var cells = splitCells(lines[k], sep), where = "Line " + (k + 1);
      if (cells.length !== header.length) { problem(where + " has " + cells.length + " cells; the first line has " + header.length + "."); continue; }
      var raw = at.map(function (j) { return cells[j]; }), vals = raw.map(function (c) { return plainNumber(c, commaIsDecimal); }), bad = false;
      for (var c = 0; c < 3; c++) {
        if (isNaN(vals[c])) {
          problem(where + ": " + (raw[c] === "" ? "the " + PRED_COLUMNS[c] + " is empty." : "“" + raw[c].slice(0, 30) + "” is not a plain number. Write 1047 or 1047.5, without currency signs or thousands separators."));
          bad = true; break;
        }
        if (c > 0) { if (raw[c].indexOf(",") >= 0) usedComma = true; if (raw[c].indexOf(".") >= 0) usedPoint = true; }
      }
      if (bad) continue;
      var id = vals[0];
      if (id !== Math.round(id) || id < 1 || id > n) { problem(where + ": the observation must be a passenger number from 1 to " + n + "."); continue; }
      if (lineOf[id]) { problem("Passenger " + id + " appears twice (lines " + lineOf[id] + " and " + (k + 1) + ")."); continue; }
      lineOf[id] = k + 1; out.eco[id - 1] = vals[1]; out.bus[id - 1] = vals[2];
    }
    if (!problems.length && usedComma && usedPoint) problem("The file writes decimals both with commas and with points. Use one of the two throughout.");
    if (!problems.length) {
      var absent = [];
      for (var i = 1; i <= n; i++) if (!lineOf[i]) absent.push(i);
      if (absent.length) problem("The file has predictions for " + (n - absent.length) + " passengers; it needs all " + n + ". Missing, for example: passenger " + absent.slice(0, 5).join(", ") + ".");
    }
    if (problems.length) { out.errors = problems.slice(0, 5); if (problems.length > 5) out.errors.push("And " + (problems.length - 5) + " more of the same kind."); return out; }
    function stats(list) { var sum = 0, lo = Infinity, hi = -Infinity; list.forEach(function (v) { sum += v; if (v < lo) lo = v; if (v > hi) hi = v; }); return { mean: sum / list.length, min: lo, max: hi }; }
    var below = 0, notPositive = 0;
    for (var j = 0; j < n; j++) { if (out.bus[j] < out.eco[j]) below++; if (out.eco[j] <= 0) notPositive++; if (out.bus[j] <= 0) notPositive++; }
    var se = stats(out.eco), sb = stats(out.bus);
    if (below > n / 2) out.errors.push("For " + below + " of the " + n + " passengers the business valuation is below the economy valuation. Check that the two columns have not been exchanged.");
    if (ref) [["eco", se, "economy"], ["bus", sb, "business"]].forEach(function (it) {
      var r = ref[it[0]];
      if (r > 0 && (it[1].mean < r / 10 || it[1].mean > r * 10)) out.errors.push("Your predicted " + it[2] + " valuations average " + fmt(it[1].mean, it[1].mean < 100 ? 2 : 0) + ", but the " + it[2] + " valuations in your survey average " + fmt(r) + ". The numbers were probably not read as you intend: check the file for thousands separators.");
    });
    if (out.errors.length) return out;
    if (below) out.warnings.push("For " + below + " passenger" + (below === 1 ? "" : "s") + " your business valuation is below your economy valuation. Every passenger values a business-class seat more than an economy seat.");
    if (notPositive) out.warnings.push(notPositive + " of your predicted valuations " + (notPositive === 1 ? "is" : "are") + " zero or negative.");
    out.summary = { rows: n, eco: se, bus: sb, first: [0, 1, 2].filter(function (i) { return i < n; }).map(function (i) { return [i + 1, out.eco[i], out.bus[i]]; }),
                    ignored: header.filter(function (h) { return PRED_COLUMNS.indexOf(h) < 0 && h !== ""; }), decimalComma: usedComma };
    out.ok = true;
    return out;
  }
  function csvCell(v) { var s = String(v == null ? "" : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function toCsv(header, rows) { return [header].concat(rows).map(function (r) { return r.map(csvCell).join(","); }).join("\n") + "\n"; }

  return { COSTS: COSTS, T2_CASES: T2_CASES, esc: esc, fmt: fmt, money: money, costs: costs, seatCost: seatCost, spaceUsed: spaceUsed, loanerCost: loanerCost,
           bookingOrder: bookingOrder, book: book, realised: realised, planOf: planOf, task2Results: task2Results,
           rmse: rmse, countAtLeast: countAtLeast, intervalScore: intervalScore, forecastResults: forecastResults,
           isWhole: isWhole, isPrice: isPrice, checkPlan: checkPlan, checkForecast: checkForecast, typedNumber: typedNumber, PRED_COLUMNS: PRED_COLUMNS, parsePredictions: parsePredictions, toCsv: toCsv };
})();
if (typeof module !== "undefined" && module.exports) module.exports = IMCore;
