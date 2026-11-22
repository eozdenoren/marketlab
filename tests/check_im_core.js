/* Checks src/im_core.js (the Integrated Module app's rules) against cases worked by hand, and checks that the file
   holds no solver: the pages are public, so nothing in it may find a best plan or an equilibrium.
       node tests/check_im_core.js */
"use strict";
var fs = require("fs"), path = require("path");
var C = require("../src/im_core.js"); require("../src/im_task3.js");
var failures = 0;
function check(cond, msg) { if (!cond) { failures++; console.log("FAIL:", msg); } }
function near(x, y) { return Math.abs(x - y) < 1e-9; }

// A market of four, upgrades worth 12, 6, 3, 1 (in the same order as the economy valuations).
var e = [10, 8, 6, 4], b = [22, 14, 9, 5];
var cheap = { perM2: 2, economyM2: 0.5, businessM2: 1.5, loanerM2: 3 };          // an economy seat costs 1, a business seat 3

// ---- booking -----------------------------------------------------------------------------------------------------
// economy at 6 (2 seats), business at 16 (1 seat): passenger 1 gains 4 in economy and 6 in business -> business;
// passenger 2 gains 2 in economy, -2 in business -> economy; passenger 3 gains 0 -> economy; passenger 4 does not buy.
var s = C.book(e, b, { qe: 2, pe: 6, qb: 1, pb: 16 });
check(s.soldE === 2 && s.soldB === 1, "mixed plan: 2 economy and 1 business sold");
// business at 12 (1 seat): passenger 1 takes it; passenger 2 gains 2 in each class (tie -> business), business is
// full, so economy; passenger 3 gains 0 in economy -> economy; economy now full.
s = C.book(e, b, { qe: 2, pe: 6, qb: 1, pb: 12 });
check(s.soldE === 2 && s.soldB === 1, "a full business cabin sends the next passenger to economy");
// economy full first: 1 economy seat at 4, 2 business seats at 9. Passenger 1 gains 6 and 13 -> business; passenger 2
// gains 4 and 5 -> business; passenger 3 gains 2 and 0 -> economy; passenger 4 gains 0 in economy, economy is full,
// business is full too -> nothing.
s = C.book(e, b, { qe: 1, pe: 4, qb: 2, pb: 9 });
check(s.soldE === 1 && s.soldB === 2, "both cabins full: the last passenger is turned away");
// a full economy cabin sends a passenger to business when its price is not above the valuation:
// 1 economy seat at 4, 3 business seats at 9: passenger 3 (9) prefers economy (gain 2 against 0) and gets the seat;
// with the economy seat gone, passenger 4 (5) cannot afford business.
s = C.book(e, b, { qe: 1, pe: 4, qb: 3, pb: 9 });
check(s.soldE === 1 && s.soldB === 2, "passenger 4 cannot afford business");
// business at 5 (3 seats), economy at 4 (1 seat): passengers 1 to 3 take the three business seats; passenger 4 gains 0
// in both classes, prefers business on the tie, finds it full and takes the economy seat.
s = C.book(e, b, { qe: 1, pe: 4, qb: 3, pb: 5 });
check(s.soldE === 1 && s.soldB === 3, "a full business cabin sends the last passenger to the economy seat");
// a class with no seats is not on offer
s = C.book(e, b, { qe: 3, pe: 6, qb: 0, pb: 0 });
check(s.soldE === 3 && s.soldB === 0, "economy only: three passengers value it at 6 or more");
s = C.book(e, b, { qe: 0, pe: 0, qb: 4, pb: 14 });
check(s.soldE === 0 && s.soldB === 2, "business only at 14: two buyers");
// the order of the lists does not matter (passengers book by valuation, not by number)
s = C.book([4, 10, 6, 8], [5, 22, 9, 14], { qe: 1, pe: 6, qb: 1, pb: 16 });
check(s.soldE === 1 && s.soldB === 1, "booking goes by valuation, highest first");

// ---- what a plan earns -------------------------------------------------------------------------------------------
var r = C.realised(e, b, { qe: 2, pe: 6, qb: 1, pb: 16 }, { costs: cheap });
check(r.revenue === 28 && r.cost === 5 && r.profit === 23 && r.unsoldE === 0 && r.unsoldB === 0, "revenue 12 + 16, seats cost 2 + 3");
r = C.realised(e, b, { qe: 4, pe: 8, qb: 0, pb: 0 }, { costs: cheap });
check(r.soldE === 2 && r.unsoldE === 2 && r.profit === 16 - 4, "unsold seats are still paid for");
r = C.realised(e, b, { qe: 2, pe: 6, qb: 1, pb: 16 }, { costs: cheap, fixedCost: 6, surveyCost: 2 });
check(r.cost === 6 && r.profit === 28 - 6 - 2, "the loaner's fixed cost and the survey waves come off");
check(C.seatCost(null, "economy") === 600 && C.seatCost(null, "business") === 1800 && C.loanerCost() === 90000, "the briefs' costs");
check(C.spaceUsed({ qe: 80, qb: 30 }) === 85 && C.spaceUsed({ qe: 15, qb: 45 }) === 75, "the briefs' examples of space");

var t2 = { eco: { q: 3, p: 6, profit: 14 }, bus: { q: 2, p: 14, profit: 20 }, mixed: { qe: 2, pe: 6, qb: 1, pb: 16, profit: 23 }, loaner: { qe: 3, pe: 6, qb: 1, pb: 16, profit: 1 } };
var R = C.task2Results(e, b, t2, { costs: cheap, surveyCost: 1 });
check(R.eco.profit === 18 - 3 - 1 && R.bus.profit === 28 - 6 - 1 && R.mixed.profit === 28 - 5 - 1, "Task 2: the three free-size cases net of one survey wave");
check(R.loaner.cost === 6 && R.loaner.profit === 28 - 6 - 1 && R.loaner.predicted === 1, "Task 2: the loaner pays its fixed cost");
check(C.task2Results(e, b, { eco: { q: 2.5, p: 6, profit: 1 } }, { costs: cheap }).eco === null, "an answer that fails the checks is not scored");

// ---- two airlines --------------------------------------------------------------------------------------------------
var m = C.sortedMarket(e, b);
check(m.es.join() === "10,8,6,4" && m.us.join() === "12,6,3,1", "economy valuations and upgrades, highest first");
var cl = C.clearing(m, 3, 1);
check(cl.pe === 6 && cl.pu === 12 && cl.pb === 18 && cl.fillE === 1 && cl.fillB === 1 && !cl.oversupplied, "three passengers, one in business: economy 6, business 18");
cl = C.clearing(m, 6, 1);                      // six seats for four passengers: 5 economy seats offered, 3 filled
check(cl.pe === 4 && cl.oversupplied && near(cl.fillE, 0.6) && cl.fillB === 1, "more seats than passengers: the lowest valuation, three fifths of the economy seats sold");
var a = C.against(m, { qe: 1, qb: 1 }, { qe: 1, qb: 0 }, cheap);
check(a.pe === 6 && a.pb === 18 && a.profit === 6 + 18 - 4, "my plan against a rival flying one economy seat");
a = C.against(m, { qe: 2, qb: 1 }, { qe: 3, qb: 0 }, cheap);
check(a.oversupplied && near(a.soldE, 1.2) && near(a.profit, 1.2 * 4 + 16 - 5), "empty seats are shared in proportion to the seats offered");
var f = C.fieldAverage(m, { qe: 1, qb: 1 }, [{ qe: 1, qb: 0 }, { qe: 0, qb: 0 }], cheap);
// alone: two passengers, one in business: economy price 8, business 20 -> 8 + 20 - 4 = 24; against the first rival 20
check(f.matches === 2 && near(f.profit, 22) && near(f.pe, 7), "the average over the other teams' plans");
check(C.fieldAverage(m, { qe: 1, qb: 1 }, [], cheap).profit === null, "no other team: no result");

// ---- forecasts -----------------------------------------------------------------------------------------------------
check(near(C.rmse([11, 8, 6, 0], e), Math.sqrt((1 + 16) / 4)) && near(C.rmse([11, 8, 6, 0], e, [1, 2]), 0), "root mean squared error, all rows or the rows named");
check(C.countAtLeast(e, 6) === 3 && C.countAtLeast(b, 14) === 2, "passengers willing to pay at least a price");
check(C.intervalScore(2, 5, 3) === 3 && C.intervalScore(2, 5, 7) === 3 + 10 * 2 && C.intervalScore(5, 2, 1) === 3 + 10 * 1 && C.intervalScore("", 5, 3) === null, "a range: its width plus ten times the miss");
var fr = C.forecastResults(e, b, { economy: [6, 8], business: [14] }, { eco: [{ best: 3, low: 2, high: 4 }, { best: 1, low: 1, high: 1 }], bus: [{ best: 2, low: 0, high: 3 }] });
check(fr.complete && fr.rows.length === 3 && fr.absError === 0 + 1 + 0 && fr.interval === 2 + (0 + 10) + 3 && fr.inside === 2, "Part B against the truth");
check(!C.forecastResults(e, b, { economy: [6], business: [] }, { eco: [{ best: 3 }] }).complete, "an unfinished forecast is not complete");

// ---- the checks before sending -------------------------------------------------------------------------------------
check(C.checkPlan("eco", { q: 400, p: 900, profit: 120000 }).length === 0 && C.checkPlan("eco", { q: 400.5, p: 900, profit: 1 }).length === 1 && C.checkPlan("bus", { q: 10, p: "$3,000", profit: 1 }).length === 1, "whole seats, plain numbers");
check(C.checkPlan("loaner", { qe: 15, pe: 1000, qb: 45, pb: 4000, profit: 1 }).length === 0 && C.checkPlan("loaner", { qe: 16, pe: 1000, qb: 45, pb: 4000, profit: 1 }).length === 1, "the loaner's 75 square metres");
check(C.checkPlan("seats", { qe: 100, qb: 50, profit: 1 }).length === 0 && C.checkPlan("seats", { qe: 100, qb: -1, profit: 1 }).length === 1 && C.checkPlan("mixed", { qe: 1, qb: 1, pe: 1, pb: 1 }).length === 1, "Task 3 asks for seats and a predicted profit");
check(C.checkForecast({ eco: [{ best: 3, low: 2, high: 4 }], bus: [{ best: 2, low: 0, high: 3 }] }, { economy: [6], business: [14] }, 4).length === 0, "a complete forecast passes");
check(C.checkForecast({ eco: [{ best: 3, low: 4, high: 4 }], bus: [{ best: 2, low: 0, high: 9 }] }, { economy: [6], business: [14] }, 4).length === 2, "low above best, and a figure above the market");
// typed entries: plain numbers only
check(C.typedNumber("912") === 912 && C.typedNumber(" 912.5 ") === 912.5 && C.typedNumber("3,411") === 3411 && C.typedNumber("1,234,567.5") === 1234567.5 && C.typedNumber("-5000") === -5000 && C.typedNumber(40) === 40, "plain numbers and thousands commas are read as numbers");
check(["912,5", "1.000,50", "$912", "912 dollars", "1e3", "0x10", "Infinity", "1 000", "9,12", "12,3456", ".5", "912.", "abc", "", null].every(function (t) { return typeof C.typedNumber(t) !== "number"; }), "a decimal comma, a currency sign, words, exponents, hex, spaces inside and blanks are not numbers");
check(["912,5", "$912", "1e3", "abc"].every(function (t) { var v = C.typedNumber(t); return C.checkPlan("eco", { q: v, p: 900, profit: 1 }).length === 1 && C.checkPlan("eco", { q: 10, p: v, profit: 1 }).length === 1 && C.checkPlan("mixed", { qe: 1, pe: 1, qb: 1, pb: v, profit: v }).length === 2; }) &&
      C.checkPlan("eco", { q: Infinity, p: 900, profit: 1 }).length === 1 && C.checkPlan("eco", { q: true, p: 900, profit: 1 }).length === 1, "such entries are refused as seats, as prices and as a predicted profit");
check(/decimal comma/.test(C.checkPlan("eco", { q: 10, p: "912,5", profit: 1 })[0]), "the refusal of a price says how to write it");
// Part A's file is read strictly: columns by name, plain numbers, every passenger once; nothing is guessed
var HEAD = "observation,economy_valuation,business_valuation\n";
var p = C.parsePredictions(HEAD + "2,8,14\n1,10,22\n3,6,9\n4,4,5\n", 4);
check(p.ok && p.eco.join() === "10,8,6,4" && p.bus.join() === "22,14,9,5", "predictions in any order, under the three column names");
check(p.summary.rows === 4 && near(p.summary.eco.mean, 7) && p.summary.eco.min === 4 && p.summary.bus.max === 22 && p.summary.first[1].join() === "2,8,14" && !p.warnings.length, "the summary of what was read: count, average, lowest, highest and the first passengers");
function refused(text, n, word, ref) { var r = C.parsePredictions(text, n, ref); return !r.ok && r.eco !== undefined && r.errors.length > 0 && r.errors.join(" ").indexOf(word) >= 0; }
check(refused("1,10,22\n2,8,14\n3,6,9\n4,4,5\n", 4, "first line"), "a file without the column names is refused");
check(refused(HEAD + "1,10,22\n2,8,14\n", 4, "needs all 4") && refused(HEAD + "1,10,22\n1,8,14\n3,6,9\n4,4,5\n", 4, "appears twice") && refused(HEAD + "1,10\n2,8,14\n3,6,9\n4,4,5\n", 4, "cells"), "missing, repeated and short rows are refused");
check(refused(HEAD + "1,NA,22\n2,8,14\n3,6,9\n4,4,5\n", 4, "not a plain number") && refused(HEAD + "1,$10,22\n2,8,14\n3,6,9\n4,4,5\n", 4, "not a plain number") && refused(HEAD + "1,,22\n2,8,14\n3,6,9\n4,4,5\n", 4, "is empty"), "NA, a currency sign and an empty cell are refused");
check(refused(HEAD + '1,"1,047","3,643"\n2,975,3366\n', 2, "thousands") && refused(HEAD + "1,1,047,3,643\n2,975,3366\n", 2, "cells"), "thousands separators are refused, quoted or not");
check(refused(HEAD + "5,10,22\n2,8,14\n3,6,9\n4,4,5\n", 4, "from 1 to 4") && refused(HEAD + "1.5,10,22\n2,8,14\n3,6,9\n4,4,5\n", 4, "from 1 to 4"), "a passenger number outside the market, or not whole, is refused");
p = C.parsePredictions("observation;economy_valuation;business_valuation\n1;1047,5;3643,2\n2;975;3366,4\n", 2);
check(p.ok && p.eco.join() === "1047.5,975" && p.bus.join() === "3643.2,3366.4" && p.summary.decimalComma, "a semicolon file with decimal commas is read as the numbers meant");
check(refused("observation;economy_valuation;business_valuation\n1;1047,5;3643.2\n2;975;3366\n", 2, "both with commas and with points"), "a file that mixes decimal commas and points is refused");
p = C.parsePredictions('"","business_valuation","observation","economy_valuation","note"\n"1",3643,1,1047,"a"\n"2",3366,2,975,"b"\n', 2);
check(p.ok && p.eco.join() === "1047,975" && p.bus.join() === "3643,3366" && p.summary.ignored.join() === "note", "columns are found by name: any order, R's row names and other columns ignored");
check(refused(HEAD + "1,3643,1047\n2,3366,975\n3,3300,1022\n", 3, "exchanged"), "business below economy for most passengers: the columns look exchanged, refused");
p = C.parsePredictions(HEAD + "1,1047,1000\n2,975,3366\n3,-5,3300\n", 3);
check(p.ok && p.warnings.length === 2 && /1 passenger /.test(p.warnings[0]) && /zero or negative/.test(p.warnings[1]), "a few business values below economy, or a negative value, are accepted with a warning");
check(refused("observation;economy_valuation;business_valuation\n1;1.047;3.643\n2;0.975;3.366\n", 2, "thousands separators", { eco: 1010, bus: 3400 }) && C.parsePredictions(HEAD + "1,1047,3643\n2,975,3366\n", 2, { eco: 1010, bus: 3400 }).ok, "predictions a thousand times smaller than the team's own survey are refused; ordinary ones pass");
check(refused("PK\u0003\u0004rubbish", 2, "Excel workbook") && refused("o\u0000b\u0000s\u0000", 2, "not plain text") && refused("", 2, "empty"), "a workbook, a file that is not text and an empty file are refused");
check(C.parsePredictions("﻿Observation,Economy_Valuation,Business_Valuation\r\n1,1e3,3.5e3\r\n2,975,3366\r\n", 2).ok, "a byte-order mark, capital letters, Windows line ends and R's scientific notation are read");
check(C.toCsv(["a", "b"], [[1, "x,y"]]) === 'a,b\n1,"x,y"\n', "CSV with a quoted cell");

// ---- no solver in a public file -----------------------------------------------------------------------------------
var src = fs.readFileSync(path.join(__dirname, "..", "src", "im_core.js"), "utf8") + fs.readFileSync(path.join(__dirname, "..", "src", "im_task3.js"), "utf8");
check(!/function\s+(best|optim|equilibri|solve|respons)/i.test(src), "the public files must not define a function that finds a best plan or an equilibrium");
var shared = fs.readFileSync(path.join(__dirname, "..", "src", "im_core.js"), "utf8") + fs.readFileSync(path.join(__dirname, "..", "src", "im.js"), "utf8");
check(!/upgrade|clearing|sortedMarket|fieldAverage/i.test(shared), "what the class page loads must hold nothing of Task 3's price rule");
check(Object.keys(C).every(function (k) { return !/^(best|optim|equilib|solve)/i.test(k); }), "im_core.js must not export a solver");

console.log(failures ? failures + " failure(s)" : "im_core: all checks pass");
process.exit(failures ? 1 : 0);
