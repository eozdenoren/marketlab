/* Integrated Module app: Task 3's price rule (two airlines choose seats, prices settle). Loaded by the instructor
   page and the checks, NOT by the class page: a group's Task 3 results are worked out by the script, which has the
   same rule (backend/IM.gs; tests/check_im_backend.js checks the two agree). Adds to IMCore. No solver here either:
   nothing in this file finds a best reply or an equilibrium. */
if (typeof module !== "undefined" && module.exports) { var IMCore = require("./im_core.js"); }
(function (C) {
  "use strict";
  var seatCost = C.seatCost;
  // The valuations sorted once: es economy, us upgrades, both from the highest down.
  function sortedMarket(e, b) {
    var es = e.slice().sort(function (x, y) { return y - x; });
    var us = e.map(function (v, i) { return b[i] - v; }).sort(function (x, y) { return y - x; });
    return { n: e.length, es: es, us: us };
  }
  // Prices when the two airlines together carry `passengers` people, `business` of them in business class: the
  // economy price is the highest at which that many people fly, and business costs that plus the highest upgrade
  // price at which that many take business. More seats than the market can fill: the price falls to the lowest
  // valuation and the surplus seats fly empty (fillE, fillB: the share of the seats offered that are sold).
  function clearing(m, passengers, business) {
    var n = m.n, T = Math.max(0, Math.round(passengers)), K = Math.max(0, Math.min(Math.round(business), T));
    var pe = T < 1 ? m.es[0] : m.es[Math.min(T, n) - 1], pu = K < 1 ? m.us[0] : m.us[Math.min(K, n) - 1];
    var soldB = Math.min(K, n), soldE = Math.max(0, Math.min(T, n) - soldB), offeredE = T - K;
    return { pe: pe, pu: pu, pb: pe + pu, fillB: K > 0 ? soldB / K : 1, fillE: offeredE > 0 ? soldE / offeredE : 1, oversupplied: T > n };
  }
  // What `mine` = {qe, qb} earns against `rival` = {qe, qb}. Every seat offered is paid for.
  function against(m, mine, rival, c) {
    var mq = { qe: Math.max(0, mine.qe || 0), qb: Math.max(0, mine.qb || 0) }, rq = { qe: Math.max(0, (rival && rival.qe) || 0), qb: Math.max(0, (rival && rival.qb) || 0) };
    var cl = clearing(m, mq.qe + mq.qb + rq.qe + rq.qb, mq.qb + rq.qb);
    var revenue = mq.qe * cl.fillE * cl.pe + mq.qb * cl.fillB * cl.pb, cost = mq.qe * seatCost(c, "economy") + mq.qb * seatCost(c, "business");
    return { pe: cl.pe, pb: cl.pb, soldE: mq.qe * cl.fillE, soldB: mq.qb * cl.fillB, revenue: revenue, cost: cost, profit: revenue - cost, oversupplied: cl.oversupplied };
  }
  // Scenario 5: the average over every other team's plan (plans = [{qe, qb}, ...], the team's own left out by the caller).
  function fieldAverage(m, mine, plans, c) {
    var n = 0, profit = 0, pe = 0, pb = 0, over = 0;
    (plans || []).forEach(function (r) { var a = against(m, mine, r, c); n++; profit += a.profit; pe += a.pe; pb += a.pb; if (a.oversupplied) over++; });
    return n ? { matches: n, profit: profit / n, pe: pe / n, pb: pb / n, oversupplied: over } : { matches: 0, profit: null, pe: null, pb: null, oversupplied: 0 };
  }

  C.sortedMarket = sortedMarket; C.clearing = clearing; C.against = against; C.fieldAverage = fieldAverage;
})(IMCore);
if (typeof module !== "undefined" && module.exports) module.exports = IMCore;
