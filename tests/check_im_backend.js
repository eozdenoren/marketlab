/* Runs the Integrated Module script (backend/IM.gs, the template with its example market, or the file named on the
   command line) against fake spreadsheets and checks: sign-in through the Marketplace Laboratory's registrations
   and its own, the times, what a group may read and when, saving, buying survey waves, and the instructor's side.
       node tests/check_im_backend.js [backend/IM.local.gs] */
"use strict";
var path = require("path");
var F = require("./fake_sheets.js");
var file = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, "..", "backend", "IM.gs");
var own = new F.FakeBook(), marketlab = new F.FakeBook();
marketlab.insertSheet("groups").rows = [["class", "group", "pin", "names", "registered"],
  ["CM03AUT26A", "Group 2", 1, "Ana, Bo", "2026-11-09T10:00:00Z"], ["CM03AUT26B", "Group 17", 4321, "", "2026-11-09T10:01:00Z"], ["CM03AUT26C", "Group 33", 2222, "", "2026-11-09T10:02:00Z"],
  ["SOMEWHERE-ELSE", "Group 40", 9999, "", "2026-11-09T10:03:00Z"]];
var S = F.load(file, { active: own, books: { "MARKET-ID": marketlab }, props: { MARKETLAB_SHEET: "https://docs.google.com/spreadsheets/d/MARKET-ID/edit", INSTRUCTOR_PASSWORD: "Sesame-42" } });
var M = S.ctx.CLASS_MARKET, L = M.lima, CLS = "CM17AUT26", failures = 0;
function check(cond, msg) { if (!cond) { failures++; console.log("FAIL:", msg); } }
function get(p) { p.token = p.token || S.TOKEN; return S.get(p); }
function post(d) { d.token = d.token || S.TOKEN; return S.post(d); }
function who(n, pin) { return { "class": CLS, group: "Group " + n, pin: pin }; }
function withAction(o, action, extra) { var r = { action: action }; Object.keys(o).forEach(function (k) { r[k] = o[k]; }); Object.keys(extra || {}).forEach(function (k) { r[k] = extra[k]; }); return r; }
var HOUR = 3600 * 1000;
function iso(dh) { return new Date(Date.now() + dh * HOUR).toISOString(); }
// the times, in hours from now: open, Tasks 1 and 2 due, Task 3 released, round 1 due, round 1 shown, Task 3 due
function setTimes(a) { return post({ token: "Sesame-42", action: "schedule", "class": CLS, schedule: { open: iso(a[0]), t12_due: iso(a[1]), t3_open: iso(a[2]), r1_due: iso(a[3]), r1_show: iso(a[4]), t3_due: iso(a[5]) } }); }
var g2 = who(2, "0001"), g17 = who(17, "4321"), g33 = who(33, "2222");

// ---- sign-in -------------------------------------------------------------------------------------------------------
check(get({ action: "state", "class": CLS, token: "nope" }).error === "bad token", "a wrong token is refused");
var r = get(withAction(g2, "check"));
check(r.ok && r.status === "ok" && r.names === "Ana, Bo" && /^3 /.test(r.version), "Group 2 signs in with its Marketplace Laboratory PIN (stored as the number 1)");
check(get(withAction(who(2, "0002"), "check")).error === "bad pin", "a wrong PIN is refused");
check(get(withAction(g17, "check")).status === "ok" && get(withAction(g33, "check")).status === "ok", "groups of the other two streams sign in too");
check(get(withAction(who(40, "9999"), "check")).status === "new", "a registration under another class does not count");
check(post(withAction(who(40, "5555"), "register", { names: "Zed" })).status === "registered" && get(withAction(who(40, "5555"), "check")).status === "ok", "a group can register here");
check(post(withAction(who(2, "7777"), "register")).error === "taken", "a registered number cannot be taken again");
check(get(withAction(who(46, "1234"), "check")).error === "unknown group" && post(withAction(who(46, "1234"), "register")).error === "unknown group" && get(withAction(who(91, "1234"), "lima")).error === "unknown group", "a number above the class's last group can neither sign in nor register");
// a rehearsal class works on the made-up market, whatever the class's market is
var T = S.ctx.TEST_MARKET, tg = { "class": "LIVE-TEST", group: "Group 99", pin: "9999" };
check(/example/i.test(T.note) && post(withAction(tg, "register")).status === "registered", "any group may register in a rehearsal class");
post({ token: "Sesame-42", action: "schedule", "class": "LIVE-TEST", schedule: { open: iso(-1), t12_due: iso(1), t3_open: iso(-1), r1_due: iso(1), r1_show: iso(2), t3_due: iso(3) } });
var tl = get(withAction(tg, "lima")), tn = get(withAction(tg, "nairobi"));
check(tl.passengers.length === T.n && tl.survey.every(function (s) { return s.economy === T.lima.economy[s.observation - 1]; }) && JSON.stringify(tn.economy) === JSON.stringify(T.nairobi.economy), "a rehearsal class gets the made-up market's data");
check(/example/i.test(get({ token: "Sesame-42", action: "admin", "class": "LIVE-TEST" }).market.note) && get({ token: "Sesame-42", action: "admin", "class": CLS }).market.n === M.n, "the instructor gets the market of the class asked for");

// ---- before anything opens ---------------------------------------------------------------------------------------
var st = get(withAction(g2, "state")).state;
check(!st.flags.lima && !st.flags.t12_open && st.columns === undefined && st.forecast_prices === undefined, "no times set: nothing is open and nothing about the data is sent");
check(get(withAction(g2, "lima")).error === "not open yet", "the Lima data is not sent before the opening time");
check(post(withAction(g2, "save", { item: "t2", value: { eco: { q: 10, p: 900, profit: 1 } } })).error === "closed", "nothing can be saved before the opening time");
check(post({ action: "schedule", "class": CLS, schedule: {} }).ok === false && post(withAction(g2, "schedule", { schedule: { open: iso(-1) } })).ok === false && !get(withAction(g2, "state")).state.flags.lima, "a group cannot set the times, with or without its PIN");

// ---- Tasks 1 and 2 open --------------------------------------------------------------------------------------------
check(setTimes([-1, 2, 3, 4, 5, 6]).ok, "the instructor sets the times with the password");
st = get(withAction(g2, "state")).state;
check(st.flags.lima && st.flags.t12_open && !st.flags.t3 && st.n === M.n && st.wave.bought === 0 && st.wave.first === L.waves[0].length && st.wave.cost === L.wave_cost && !st.task1_closed, "Tasks 1 and 2 are open; the state names the waves and their price");
var d2 = get(withAction(g2, "lima")), d17 = get(withAction(g17, "lima"));
check(d2.ok && d2.passengers.length === M.n && d2.columns.length === d2.passengers[0].length && d2.survey.length === L.waves[0].length, "a group gets every passenger's characteristics and a first wave of replies");
check(d2.survey.every(function (s) { return s.economy === L.economy[s.observation - 1] && s.business === L.business[s.observation - 1] && s.wave === 1; }), "the replies carry the true valuations of the passengers surveyed");
check(JSON.stringify(d2.survey.map(function (s) { return s.observation - 1; })) === JSON.stringify(L.waves[1]) && JSON.stringify(d17.survey.map(function (s) { return s.observation - 1; })) === JSON.stringify(L.waves[16 % L.waves.length]), "each group gets the wave its number gives it");
check(JSON.stringify(d2).indexOf('"benchmarks"') < 0 && d2.economy === undefined && d2.pool === undefined, "no valuations of other passengers, no benchmarks, no pool");
check(get(withAction(who(2, "0002"), "lima")).error === "bad pin", "the data needs the group's PIN");
check(get(withAction(g2, "nairobi")).error === "not released yet" && get(withAction(g2, "field", { round: "r1" })).error === "not shown yet", "Task 3's data and round 1's plans are not out yet");

// saving Task 2
var t2 = { eco: { q: 40, p: 1000, profit: 16000 }, bus: null, mixed: { qe: 10, pe: 1000, qb: 30, pb: 3000, profit: 40000 }, loaner: { qe: 3, pe: 1100, qb: 7, pb: 4000, profit: 15000 } };
r = post(withAction(g2, "save", { item: "t2", value: t2 }));
check(r.ok && r.state.entries.t2.value.mixed.qb === 30 && r.state.entries.t2.value.bus === null, "Task 2 answers are saved, a case may be left for later");
check(/whole numbers/.test(post(withAction(g2, "save", { item: "t2", value: { eco: { q: 40.5, p: 1000, profit: 1 } } })).error), "half a seat is refused");
check(/square metres/.test(post(withAction(g2, "save", { item: "t2", value: { loaner: { qe: 2 * M.costs.loanerM2, pe: 1, qb: M.costs.loanerM2, pb: 1, profit: 1 } } })).error), "a loaner with too many seats is refused");
check(post(withAction(g2, "save", { item: "t2", value: {} })).error === "no answers" && post(withAction(g2, "save", { item: "zz", value: 1 })).error === "unknown item", "empty answers and unknown items are refused");
check(post(withAction(g2, "save", { item: "s4", value: { qe: 10, qb: 2, profit: 1 } })).error === "closed", "Task 3 cannot be answered before its release");

// Task 1 and the waves
check(post(withAction(g2, "buy")).error === "task 1 incomplete", "no wave before Task 1 is complete");
var preds = { eco: L.economy.map(function (v) { return v + 5; }), bus: L.business.map(function (v) { return v - 5; }) };
check(/all/.test(post(withAction(g2, "save", { item: "t1a", value: { eco: [1, 2], bus: [1, 2] } })).error), "predictions for some passengers only are refused");
r = post(withAction(g2, "save", { item: "t1a", value: preds }));
check(r.ok && r.state.entries.t1a.rows === M.n && r.state.entries.t1a.value === undefined, "predictions are saved; the state reports how many, not the numbers");
check(post(withAction(g2, "buy")).error === "task 1 incomplete", "predictions alone do not complete Task 1");
var fc = { eco: L.forecast_prices.economy.map(function () { return { best: 20, low: 10, high: 30 }; }), bus: L.forecast_prices.business.map(function () { return { best: 5, low: 2, high: 9 }; }) };
check(/best guess/.test(post(withAction(g2, "save", { item: "t1b", value: { eco: fc.eco.slice(1), bus: fc.bus } })).error), "a forecast that misses a price is refused");
check(/best guess/.test(post(withAction(g2, "save", { item: "t1b", value: { eco: fc.eco.map(function () { return { best: 5, low: 10, high: 30 }; }), bus: fc.bus } })).error), "a best guess outside its range is refused");
check(post(withAction(g2, "save", { item: "t1b", value: fc })).ok, "the forecast is saved");
r = post(withAction(g2, "buy"));
check(r.ok && r.state.wave.bought === 1 && r.state.task1_closed && r.survey.length === L.waves[0].length + L.extra[0][0].length && r.survey[r.survey.length - 1].wave === 2, "the first extra wave arrives and Task 1 closes");
check(get(withAction(g2, "lima")).survey.length === r.survey.length && get(withAction(g17, "lima")).survey.length === L.waves[0].length, "the wave is the buyer's alone");
check(post(withAction(g2, "save", { item: "t1b", value: fc })).error === "task 1 closed" && post(withAction(g2, "save", { item: "t1a", value: preds })).error === "task 1 closed", "Task 1 cannot change after a wave is bought");
check(post(withAction(g2, "save", { item: "t2", value: t2 })).ok, "Task 2 can still change");
check(/price must be between/.test(post(withAction(g2, "save", { item: "t2", value: { eco: { q: 10, p: -5, profit: 1 } } })).error) && post(withAction(g2, "save", { item: "t2", value: { eco: { q: 10, p: 900, profit: -50 } } })).ok && post(withAction(g2, "save", { item: "t2", value: t2 })).ok, "a negative price is refused; a negative predicted profit is not");
check(post(withAction(g2, "buy")).ok && post(withAction(g2, "buy")).ok, "the second and third waves");
r = post(withAction(g2, "buy"));
check(r.error === "no more waves" && r.state.wave.bought === 3, "three extra waves at most");
var seen = {}; get(withAction(g2, "lima")).survey.forEach(function (s) { seen[s.observation] = (seen[s.observation] || 0) + 1; });
check(Object.keys(seen).length === L.waves[0].length + 3 * L.extra[0][0].length, "no passenger is surveyed twice");

// ---- after the deadline of Tasks 1 and 2, before Task 3 ------------------------------------------------------------
setTimes([-3, -1, 1, 2, 3, 4]);
check(post(withAction(g17, "save", { item: "t2", value: t2 })).error === "closed" && post(withAction(g17, "buy")).error === "closed", "after the deadline nothing of Tasks 1 and 2 can change");
check(get(withAction(g2, "state")).state.entries.t2.value.mixed.qb === 30 && get(withAction(g2, "lima")).ok, "what was saved is still shown, and the data still downloads");

// ---- Task 3 --------------------------------------------------------------------------------------------------------
setTimes([-5, -3, -1, 1, 2, 3]);
var nb = get(withAction(g2, "nairobi"));
check(nb.ok && nb.economy.length === M.n && nb.business.length === M.n && nb.s4 === undefined, "the Nairobi valuations are sent once Task 3 is released, without Fastair's choice");
check(post(withAction(g2, "save", { item: "s5r1", value: { qe: 20, qb: 3, profit: 3000 } })).ok && post(withAction(g17, "save", { item: "s5r1", value: { qe: 25, qb: 2, profit: 2500 } })).ok && post(withAction(g33, "save", { item: "s5r1", value: { qe: 10, qb: 5, profit: 100 } })).ok, "round 1 plans are saved");
check(post(withAction(g2, "save", { item: "s4", value: { qe: 21, qb: 3, profit: 3800 } })).ok && post(withAction(g2, "save", { item: "s5f", value: { qe: 19, qb: 3, profit: 1 } })).ok, "Scenario 4 and the final round can be saved from the release on");
check(/whole numbers/.test(post(withAction(g2, "save", { item: "s4", value: { qe: 21, qb: 3 } })).error), "Scenario 4 needs a predicted profit");
check(get(withAction(g2, "field", { round: "r1" })).error === "not shown yet", "round 1's plans are not shown before the time");
setTimes([-6, -4, -3, -1, 1, 2]);
check(post(withAction(g2, "save", { item: "s5r1", value: { qe: 1, qb: 1, profit: 1 } })).error === "closed" && post(withAction(g2, "save", { item: "s5f", value: { qe: 18, qb: 3, profit: 1 } })).ok, "round 1 is closed, the final round is still open");
check(post(withAction(g2, "save", { item: "s4", value: { qe: 1, qb: 1, profit: 1 } })).error === "closed", "Scenario 4 closes with round 1");
setTimes([-7, -5, -4, -2, -1, 1]);
var fd = get(withAction(g2, "field", { round: "r1" }));
check(fd.ok && fd.field.mine.qe === 20 && fd.field.others.length === 2 && fd.field.others[0].qe === 10 && fd.field.others[1].qe === 25 && JSON.stringify(fd).indexOf("Group") < 0, "from the time set, a group gets its plan and the others' plans, smallest first, without names");
check(get(withAction(g2, "field", { round: "final" })).error === "not shown yet", "the final round's plans wait for the instructor");
var IMC = require("../src/im_core.js"); require("../src/im_task3.js");
var want = IMC.fieldAverage(IMC.sortedMarket(M.nairobi.economy, M.nairobi.business), fd.field.mine, fd.field.others, M.costs);
check(fd.field.result.matches === 2 && Math.abs(fd.field.result.profit - want.profit) < 1e-6 && Math.abs(fd.field.result.pe - want.pe) < 1e-9 && Math.abs(fd.field.result.pb - want.pb) < 1e-9 && fd.field.result.oversupplied === want.oversupplied, "the script's result for the round equals the instructor page's rule");
post(withAction(who(40, "5555"), "save", { item: "s5r1", value: { qe: 1, qb: 1, profit: 1 } }));
S.ctx.useMarket(CLS);
var big = S.ctx.fieldAverage({ qe: M.n, qb: 5 }, [{ qe: M.n, qb: 5 }, { qe: 3, qb: 0 }]), bigWant = IMC.fieldAverage(IMC.sortedMarket(M.nairobi.economy, M.nairobi.business), { qe: M.n, qb: 5 }, [{ qe: M.n, qb: 5 }, { qe: 3, qb: 0 }], M.costs);
check(big.oversupplied === 2 && Math.abs(big.profit - bigWant.profit) < 1e-6, "the two rules agree when there are more seats than passengers");
setTimes([-8, -6, -5, -3, -2, -1]);
check(post(withAction(g2, "save", { item: "s4", value: { qe: 1, qb: 1, profit: 1 } })).error === "closed" && post(withAction(g2, "save", { item: "s5f", value: { qe: 1, qb: 1, profit: 1 } })).error === "closed", "after Task 3's deadline nothing can change");

// ---- the instructor ------------------------------------------------------------------------------------------------
r = get(withAction(g2, "admin"));
check(r.ok === false && r.market === undefined && get({ action: "admin", "class": CLS }).ok === false, "a group cannot read the class, with or without its PIN");
var ad = get({ token: "Sesame-42", action: "admin", "class": CLS });
check(ad.ok && ad.market.lima.economy.length === M.n && ad.market.nairobi.s4.fastair.qe > 0 && ad.groups.length === 4 && ad.registered_here.length === 1 && ad.registered_here[0].pin === "5555", "the instructor gets the market, the groups and the registrations made here");
check(ad.entries["Group 2"].t1a.value.eco.length === M.n && ad.entries["Group 2"].s5f.value.qe === 18 && ad.entries["Group 2"].s4.value.qe === 21 && ad.waves["Group 2"].length === 3 && !ad.entries["Group 40"], "the instructor gets every group's last answers and its waves");
check(get({ token: S.ADMIN_TOKEN, action: "admin", "class": CLS }).ok, "the admin token signs in too");
r = post({ token: "Sesame-42", action: "release", "class": CLS, key: "t12", results: { "Group 2": { t2: { eco: { profit: 123 } } }, "Group 17": { t2: null } } });
check(r.ok && r.released.t12 === true && r.n === 2, "the instructor releases the results of Tasks 1 and 2");
st = get(withAction(g2, "state")).state;
check(st.released.t12 && st.results.t12.t2.eco.profit === 123 && st.results["final"] === undefined && get(withAction(g33, "state")).state.results.t12 === undefined, "a group sees its own results and nobody else's");
post({ token: "Sesame-42", action: "release", "class": CLS, key: "final", results: { "Group 2": { s4: { profit: 5 } } } });
check(get(withAction(g2, "field", { round: "final" })).field.mine.qe === 18 && get(withAction(g2, "state")).state.results["final"].s4.profit === 5, "releasing the final results shows the final round's plans");
check(post({ token: "Sesame-42", action: "release", "class": CLS, key: "t12", results: null }).released.t12 === false && get(withAction(g2, "state")).state.results.t12 === undefined, "results can be withdrawn");
check(post({ token: "Sesame-42", action: "release", "class": CLS, key: "zz", results: {} }).ok === false, "an unknown release is refused");
check(post({ token: "Sesame-42", action: "reopen", "class": CLS, group: "Group 2" }).removed === 3 && get(withAction(g2, "state")).state.wave.bought === 0, "the instructor can take a group's waves back");
check(post({ token: "Sesame-42", action: "reset", "class": CLS, group: "Group 40" }).reset === true && get(withAction(who(40, "5555"), "check")).status === "new", "the instructor can clear a registration made here");
// ---- load: the cache, a busy script, the arrival time ------------------------------------------------------------
function plain(st) { st = JSON.parse(JSON.stringify(st)); delete st.now; return JSON.stringify(st); }
function g17t2() { return get(withAction(g17, "state")).state.entries.t2.value.mixed.qb; }
setTimes([-1, 2, 3, 4, 5, 6]);
get(withAction(g17, "state"));
var reads = F.stats.reads, propReads = F.stats.props;
r = get(withAction(g17, "state")); get(withAction(g17, "check")); get(withAction(g17, "lima")); get({ action: "state", "class": CLS });
check(r.ok && F.stats.reads === reads && F.stats.props === propReads, "once the cache is warm a page's requests read neither the sheet nor a script property");
reads = F.stats.reads;
r = post(withAction(g17, "save", { item: "t2", value: t2 }));
check(r.ok && r.state.entries.t2.value.mixed.qb === 30 && F.stats.reads - reads === 1, "a save reads the class's times and nothing else");
reads = F.stats.reads;
check(g17t2() === 30 && F.stats.reads === reads, "the saved answer shows at once, from the cache");
var warm = plain(get(withAction(g17, "state")).state); S.cache.clear();
check(plain(get(withAction(g17, "state")).state) === warm, "the cached state is the state read from the sheet");
// a reading that reaches the cache late: a page reads the sheet, a save lands meanwhile, the page's old reading is cached after it
var t2b = JSON.parse(JSON.stringify(t2)); t2b.mixed.qb = 29; t2b.mixed.qe = 11;
S.cache.expire(/^val:rec:CM17AUT26:Group 17$/);
var readRecord = S.ctx.readRecord;
S.ctx.readRecord = function (c, g, m) { var rec = readRecord(c, g, m); S.ctx.readRecord = readRecord; post(withAction(g17, "save", { item: "t2", value: t2b })); return rec; };
get(withAction(g17, "state"));
check(S.ctx.readRecord === readRecord && g17t2() === 29, "a reading taken before a save is not used after it");
// the sheet edited by hand
var t2c = JSON.parse(JSON.stringify(t2)); t2c.mixed.qb = 28; t2c.mixed.qe = 12;
own.sheets.entries.rows.push([Date.now() / 1000, CLS, "Group 17", "t2", JSON.stringify(t2c)]);
check(g17t2() === 29, "an edit of the sheet by hand does not show at once");
check(get({ token: "Sesame-42", action: "admin", "class": CLS }).entries["Group 17"].t2.value.mixed.qb === 28, "the instructor page always reads the sheet");
setTimes([-1, 2, 3, 4, 5, 6]);
check(g17t2() === 28, "saving the times again makes every page read the sheet");
// Google refuses a read, or the turn to write does not come
S.cache.clear();
var rowsBefore = own.sheets.entries.rows.length;
F.trouble.read = function () { throw new Error("Too many simultaneous invocations: Spreadsheets"); };
r = get(withAction(g17, "check"));
check(r.ok === false && r.error === "busy" && /simultaneous/.test(r.detail) && /^3 /.test(r.version), "when Google refuses a read the script says it is busy, not that the PIN is wrong");
check(post(withAction(g17, "save", { item: "t2", value: t2 })).error === "busy" && post(withAction(g17, "buy")).error === "busy" && own.sheets.entries.rows.length === rowsBefore, "a busy script writes nothing");
F.trouble.read = null;
check(get(withAction(g17, "check")).status === "ok" && g17t2() === 28, "and answers again afterwards");
S.lock.wait = function () { throw new Error("Lock timeout: another process was holding the lock for too long."); };
r = post(withAction(g17, "save", { item: "t2", value: t2 }));
check(r.error === "busy" && /Lock/.test(r.detail) && own.sheets.entries.rows.length === rowsBefore, "a save whose turn does not come in time is refused as busy and nothing is written");
S.lock.wait = null;
F.trouble.write = function (name) { if (name === "entries") throw new Error("Service Spreadsheets timed out"); };
check(post(withAction(g17, "save", { item: "t2", value: t2 })).error === "busy", "a write that Google refuses is reported as busy");
F.trouble.write = null;
// Task 1, the waves and the cache
check(post(withAction(g17, "save", { item: "t1a", value: preds })).ok && post(withAction(g17, "save", { item: "t1b", value: fc })).ok, "Group 17 completes Task 1");
r = post(withAction(g17, "buy"));
check(r.ok && r.state.wave.bought === 1 && r.state.task1_closed && get(withAction(g17, "lima")).survey.length === L.waves[0].length + L.extra[0][0].length && post(withAction(g17, "save", { item: "t1b", value: fc })).error === "task 1 closed", "a wave bought shows at once: the survey grows and Task 1 is closed");
check(post({ token: "Sesame-42", action: "reopen", "class": CLS, group: "Group 17" }).removed === 1 && get(withAction(g17, "state")).state.wave.bought === 0 && get(withAction(g17, "lima")).survey.length === L.waves[0].length && post(withAction(g17, "save", { item: "t1b", value: fc })).ok, "after the instructor takes the wave back Task 1 is open again at once");
// a save counts from its arrival, not from the moment its turn comes
post({ token: "Sesame-42", action: "schedule", "class": CLS, schedule: { open: iso(-1), t12_due: new Date(Date.now() + 200).toISOString(), t3_open: iso(3), r1_due: iso(4), r1_show: iso(5), t3_due: iso(6) } });
S.lock.wait = function () { var end = Date.now() + 500; while (Date.now() < end) {} };
r = post(withAction(g17, "save", { item: "t2", value: t2 }));
S.lock.wait = null;
check(r.ok && r.state.flags.t12_closed && g17t2() === 30, "a save that arrives before the deadline counts, even if its turn comes after it");
check(post(withAction(g17, "save", { item: "t2", value: t2b })).error === "closed" && g17t2() === 30, "a save that arrives after the deadline is refused");
// the plans of a round
setTimes([-7, -5, -4, -2, -1, 1]);
get(withAction(g2, "field", { round: "r1" })); reads = F.stats.reads;
fd = get(withAction(g17, "field", { round: "r1" }));
check(fd.ok && fd.field.mine.qe === 25 && fd.field.others.length === 2 && F.stats.reads === reads, "round 1's plans are read from the sheet once, not for every group");
check(get({ action: "state", "class": new Array(42).join("X") }).error === "class required", "an over-long class code is refused");
check(S.cache.keys().every(function (k) { return k.length < 100; }), "the cache's keys are short");

var bad = 0; for (var i = 0; i < 12; i++) if (get({ token: "wrong-" + i, action: "admin", "class": CLS }).error === "locked") bad++;
check(bad > 0 && get({ token: "Sesame-42", action: "admin", "class": CLS }).error === "locked", "ten wrong passwords lock the password out");

console.log(failures ? failures + " failure(s)" : "IM backend (" + path.basename(file) + ", " + M.n + " passengers): all checks pass");
process.exit(failures ? 1 : 0);
