/* The seats contest of the Competition Laboratory, in the pricing script (backend/Pricing.gs, or the file named):
   the script runs in a node vm against fake sheets (tests/fake_sheets.js). Checks who may see what in each phase,
   that the last choice counts, and the instructor's calls.
       node tests/check_competition_backend.js [path to the script] */
"use strict";
var path = require("path"), F = require("./fake_sheets.js");
var file = process.argv[2] || path.join(__dirname, "..", "backend", "Pricing.gs");
var failures = 0;
function check(cond, msg) { if (!cond) { failures++; console.log("FAIL:", msg); } }

var own = new F.FakeBook(), marketlab = new F.FakeBook();
marketlab.insertSheet("groups").rows = [["class", "group", "pin", "names", "registered"],
  ["A", "Group 1", 1111, "", ""], ["A", "Group 2", 2222, "", ""], ["A", "Group 3", 3333, "", ""], ["A", "Group 4", 7, "", ""], ["B", "Group 16", 1616, "", ""]];
var S = F.load(file, { active: own, books: { "MARKET-ID": marketlab }, props: { MARKETLAB_SHEET: "MARKET-ID", INSTRUCTOR_PASSWORD: "Sesame-42" } });
var PAGE = S.TOKEN, ADMIN = S.ADMIN_TOKEN, PINS = { 1: "1111", 2: "2222", 3: "3333", 4: "0007", 16: "1616" };
function view(cls, n) { var p = { token: PAGE, action: "contest", "class": cls }; if (n) { p.group = "Group " + n; p.pin = PINS[n]; } return S.get(p); }
function choose(cls, n, seats, guess, pin) { return S.post({ token: PAGE, action: "choose", "class": cls, group: "Group " + n, pin: pin || PINS[n], seats: seats, guess: guess }); }
function phase(cls, ph, token) { return S.post({ token: token || ADMIN, action: "contest_phase", "class": cls, phase: ph }); }
function seatsOf(list) { var o = {}; (list || []).forEach(function (x) { o[x.group] = x.seats; }); return o; }

check(/^7 /.test(S.ctx.VERSION), "the script is version 7: " + S.ctx.VERSION);
function rounds(cls, n, token) { return S.post({ token: token || ADMIN, action: "contest_rounds", "class": cls, rounds: n }); }

// ---- before anything: the game's numbers, phase setup, nothing chosen
var v = view("A");
check(v.ok && v.contest.phase === "setup" && v.contest.game.choke === 210 && v.contest.game.slope === 0.5 && v.contest.game.mc === 30 && v.contest.game.seats === 180 && v.contest.game.rounds === 1, "a class that has not started: setup, the game's numbers, one round: " + JSON.stringify(v));
check(Object.keys(v.contest.rounds).length === 0 && v.contest.chosen === undefined && v.contest.mine === undefined && v.known === undefined, "nothing else before the start");
check(view("A", 1).known === true && view("A", 1).contest.mine.length === 0, "a signed-in group is known and has no choice yet");
check(S.get({ token: PAGE, action: "contest", "class": "A", group: "Group 1", pin: "9999" }).known === false, "a wrong PIN: not known");
check(S.get({ token: PAGE, action: "contest", "class": "A", group: "Group 1", pin: "9999" }).contest.mine === undefined, "a wrong PIN gets no choices");
check(choose("A", 1, 100, 100).error === "no round is open", "no choice before round 1 opens");
check(S.get({ token: "nonsense", action: "contest", "class": "A" }).error === "bad token", "a wrong token is refused");
check(S.get({ token: PAGE, action: "contest" }).error === "class required", "the class is required");

// ---- one round or two: the instructor's choice, per class; class A plays two
check(rounds("A", 2, PAGE).contest === undefined && view("A").contest.game.rounds === 1, "a page token cannot change the number of rounds");
[0, 3, "two", undefined].forEach(function (bad) { check(rounds("A", bad).ok === false, "rounds = " + JSON.stringify(bad) + " is refused"); });
var two = rounds("A", 2);
check(two.ok && two.contest.game.rounds === 2 && two.contest.phase === "setup" && view("A").contest.game.rounds === 2, "class A is set to two rounds, the phase untouched: " + JSON.stringify(two.contest));
check(view("B").contest.game.rounds === 1, "class B still plays one");

// ---- only the instructor moves the phase
check(phase("A", "r1open", PAGE).contest === undefined && view("A").contest.phase === "setup", "a page token cannot open a round: the phase has not moved");
check(phase("A", "nonsense").ok === false, "an unknown phase is refused");
var ph = phase("A", "r1open");
check(ph.ok && ph.contest.phase === "r1open" && ph.contest.choices.length === 0, "the instructor opens round 1: " + JSON.stringify(ph));

// ---- round 1: choices, checked; the last counts; nobody sees another team's seats
check(choose("A", 1, 100, 110).ok, "Group 1 chooses");
check(choose("A", 1, 100, 110, "9999").error === "bad pin", "a wrong PIN cannot choose");
check(choose("A", 9, 100, 110, "1234").error === "bad pin", "an unregistered group cannot choose");
["", null, undefined, "abc", 90.5, -1, 181].forEach(function (bad) {
  check(/seats to sell must be/.test(choose("A", 2, bad, 100).error || ""), "seats " + JSON.stringify(bad) + " are refused");
  check(/guess must be/.test(choose("A", 2, 100, bad).error || ""), "a guess of " + JSON.stringify(bad) + " is refused");
});
check(choose("A", 2, 0, 180).ok && choose("A", 2, 180, 0).ok, "0 and 180 are allowed");
check(choose("A", 2, "120", "90").ok, "numbers sent as text are taken");
check(choose("A", 3, 90, 90).ok && choose("A", 4, 150, 120).ok, "Groups 3 and 4 choose (Group 4's PIN 0007 is stored as 7)");
var c2 = choose("A", 1, 135, 100);
check(c2.ok && c2.round === 1 && c2.contest.mine.length === 1 && c2.contest.mine[0].seats === 135 && c2.contest.mine[0].guess === 100, "Group 1 changes its choice: the last one counts: " + JSON.stringify(c2.contest.mine));
v = view("A", 3);
check(v.contest.round === 1 && v.contest.chosen.slice().sort().join() === "Group 1,Group 2,Group 3,Group 4", "while the round is open the pages see who has chosen: " + JSON.stringify(v.contest.chosen));
check(Object.keys(v.contest.rounds).length === 0, "but nobody's seats");
check(JSON.stringify(v).indexOf("135") < 0 && JSON.stringify(v).indexOf("150") < 0, "no other team's seats anywhere in what Group 3 gets");
check(v.contest.mine.length === 1 && v.contest.mine[0].seats === 90 && v.contest.mine[0].round === 1, "Group 3 sees its own choice");
check(JSON.stringify(view("A")).indexOf("guess") < 0, "the projector gets no guess and no seats while the round is open");

// ---- the instructor sees everything
var a = S.get({ token: ADMIN, action: "contest", "class": "A" });
check(a.ok && a.contest.phase === "r1open" && a.contest.choices.length === 4, "the instructor gets the four choices: " + JSON.stringify(a.contest.choices));
check(a.contest.choices.filter(function (x) { return x.group === "Group 1"; })[0].seats === 135 && a.contest.choices.filter(function (x) { return x.group === "Group 1"; })[0].guess === 100, "with Group 1's last choice and its guess");
check(a.groups.slice().sort().join() === "Group 1,Group 2,Group 3,Group 4", "and the class's registered groups: " + JSON.stringify(a.groups));
check(S.get({ token: "Sesame-42", action: "contest", "class": "A" }).ok, "the instructor password works as well");
check(S.get({ token: PAGE, action: "contest", "class": "A" }).contest.choices === undefined, "the page token never gets the instructor's view");

// ---- round 1 closed, its results held back: no more choices, still nobody's seats
phase("A", "r1closed");
check(choose("A", 1, 100, 100).error === "no round is open", "no choice once round 1 is closed");
v = view("A", 3);
check(v.contest.phase === "r1closed" && v.contest.round === 1 && v.contest.chosen.length === 4 && Object.keys(v.contest.rounds).length === 0 && JSON.stringify(v).indexOf("135") < 0, "round 1 closed and not shown: who has chosen, nobody's seats: " + JSON.stringify(v.contest));
check(view("A").contest.game.rounds === 2, "the number of rounds survives a change of phase");

// ---- round 1 shown: every team's seats, no guesses; choices are refused
phase("A", "r1shown");
check(choose("A", 1, 100, 100).error === "no round is open", "and none once its results are out");
v = view("A", 2);
var s1 = seatsOf(v.contest.rounds[1]);
check(v.contest.phase === "r1shown" && s1["Group 1"] === 135 && s1["Group 2"] === 120 && s1["Group 3"] === 90 && s1["Group 4"] === 150 && v.contest.rounds[1].length === 4, "round 1 shown: " + JSON.stringify(v.contest.rounds));
check(JSON.stringify(v.contest.rounds).indexOf("guess") < 0, "without the guesses");
check(v.contest.rounds[2] === undefined && v.contest.chosen === undefined, "nothing of round 2 yet");
check(seatsOf(view("A").contest.rounds[1])["Group 4"] === 150, "the projector sees round 1 too");

// ---- round 2: its choices stay hidden until shown; round 1 stays in view
phase("A", "r2open");
check(choose("A", 1, 125, 120).ok && choose("A", 2, 120, 120).ok && choose("A", 3, 130, 125).ok, "three groups choose in round 2");
v = view("A", 1);
check(v.contest.round === 2 && v.contest.chosen.length === 3 && v.contest.rounds[1].length === 4 && v.contest.rounds[2] === undefined, "round 2 open: who has chosen, round 1 still shown, round 2's seats hidden");
check(v.contest.mine.length === 2 && v.contest.mine.filter(function (m) { return m.round === 2; })[0].seats === 125, "Group 1 sees both its choices");
phase("A", "r2closed");
check(choose("A", 4, 120, 120).error === "no round is open", "round 2 closed: no more choices");
v = view("A", 4);
check(v.contest.rounds[2] === undefined && v.contest.round === 2 && v.contest.chosen.length === 3, "round 2 closed and not shown: still only who has chosen");
phase("A", "r2shown");
v = view("A");
check(v.contest.rounds[1].length === 4 && v.contest.rounds[2].length === 3 && seatsOf(v.contest.rounds[2])["Group 3"] === 130, "round 2 shown: " + JSON.stringify(v.contest.rounds[2]));
check(JSON.stringify(v).indexOf("guess") < 0 && v.contest.chosen === undefined, "still no guesses; no list of who has chosen");
phase("A", "theory");
v = view("A");
check(v.contest.rounds[1].filter(function (x) { return x.group === "Group 4"; })[0].guess === 120 && v.contest.rounds[2].filter(function (x) { return x.group === "Group 3"; })[0].guess === 125, "the debrief phase sends the guesses: " + JSON.stringify(v.contest.rounds));

// ---- a page's call that reads the sheet while a choice is being written must not leave its older copy in the cache
(function () {
  S.post({ token: ADMIN, action: "contest_reset", "class": "C" }); phase("C", "r1open");
  marketlab.sheets.groups.rows.push(["C", "Group 31", 3131, "", ""], ["C", "Group 32", 3232, "", ""]);
  S.ctx.CacheService.getScriptCache().remove("marketlab-groups");
  PINS[31] = "3131"; PINS[32] = "3232";
  check(choose("C", 31, 100, 100).ok, "Group 31 chooses in class C");
  var cache = S.ctx.CacheService.getScriptCache(), read = S.ctx.classChoices, done = false;
  cache.remove("contest:C");                                    // as if the few seconds had passed
  S.ctx.classChoices = function (cls) {                         // the sheet is read, and before the call ends Group 32's choice arrives
    var out = read(cls);
    if (!done) { done = true; check(choose("C", 32, 140, 120).ok, "Group 32 chooses while another call is reading"); }
    return out;
  };
  var early = view("C", 31);
  S.ctx.classChoices = read;
  check(early.contest.chosen.length === 1, "the call that read first answers with what it read (one team)");
  var after = view("C", 32);
  check(after.contest.chosen.length === 2 && after.contest.mine.length === 1 && after.contest.mine[0].seats === 140, "but the cache holds the newer state: Group 32 finds its choice at once: " + JSON.stringify(after.contest));
})();

// ---- a class that plays one round: its debrief has one round to show, whatever else is in the record
(function () {
  marketlab.sheets.groups.rows.push(["D", "Group 41", 4141, "", ""], ["D", "Group 42", 4242, "", ""], ["D", "Group 43", 4343, "", ""]);
  S.ctx.CacheService.getScriptCache().remove("marketlab-groups");
  PINS[41] = "4141"; PINS[42] = "4242"; PINS[43] = "4343";
  phase("D", "r1open");
  check(choose("D", 41, 100, 110).ok && choose("D", 42, 120, 100).ok && choose("D", 43, 135, 90).ok, "three groups choose in class D");
  phase("D", "r1closed");
  var held = view("D", 41);
  check(held.contest.game.rounds === 1 && Object.keys(held.contest.rounds).length === 0 && held.contest.chosen.length === 3, "one round, closed: results held back");
  phase("D", "r1shown");
  var shown = view("D");
  check(Object.keys(shown.contest.rounds).join() === "1" && shown.contest.rounds[1].length === 3 && JSON.stringify(shown).indexOf("guess") < 0, "one round, shown: " + JSON.stringify(shown.contest.rounds));
  phase("D", "theory");
  var deb = view("D");
  check(Object.keys(deb.contest.rounds).join() === "1" && deb.contest.rounds[1].filter(function (x) { return x.group === "Group 43"; })[0].guess === 90, "the debrief of a one-round class has round 1 only, with the guesses: " + JSON.stringify(deb.contest.rounds));
  // the instructor decides in the room to play a second round after all
  check(rounds("D", 2).contest.phase === "theory", "two rounds chosen later: the phase stays");
  phase("D", "r2open");
  check(choose("D", 41, 125, 120).ok && view("D").contest.game.rounds === 2, "round 2 can then be played");
  phase("D", "r2shown");
  check(Object.keys(view("D").contest.rounds).join() === "1,2", "and both rounds show");
  check(rounds("D", 1).ok && Object.keys(view("D").contest.rounds).join() === "1", "back to one round: round 2 is no longer shown");
  var rs = S.post({ token: ADMIN, action: "contest_reset", "class": "D" });
  check(rs.contest.phase === "setup" && rs.contest.game.rounds === 1 && rounds("D", 2).ok && S.post({ token: ADMIN, action: "contest_reset", "class": "D" }).contest.game.rounds === 2, "starting over keeps the number of rounds");
})();

// ---- classes are separate
check(view("B").contest.phase === "setup" && Object.keys(view("B").contest.rounds).length === 0, "class B has not started");
phase("B", "r1open");
check(choose("B", 16, 110, 100).ok, "Group 16 chooses in class B");
check(choose("B", 1, 110, 100).error === "bad pin", "a group of class A cannot choose in class B");
check(S.get({ token: ADMIN, action: "contest", "class": "A" }).contest.choices.length === 7, "class A's choices are untouched (4 + 3)");

// ---- removing one group's choices, and starting over
var rm = S.post({ token: ADMIN, action: "contest_reset", "class": "A", group: "Group 4" });
check(rm.ok && rm.removed === 1 && rm.contest.phase === "theory" && rm.contest.choices.length === 6, "one group's choices removed, the phase kept: " + JSON.stringify(rm));
check(S.post({ token: PAGE, action: "contest_reset", "class": "A" }).removed === undefined && S.get({ token: ADMIN, action: "contest", "class": "A" }).contest.choices.length === 6, "a page token cannot reset: the choices are still there");
var rs = S.post({ token: ADMIN, action: "contest_reset", "class": "A" });
check(rs.ok && rs.removed === 9 && rs.contest.phase === "setup" && rs.contest.choices.length === 0, "start over: every row of class A deleted (the 9 left, changed choices included), phase setup: " + JSON.stringify(rs));
check(S.get({ token: ADMIN, action: "contest", "class": "B" }).contest.choices.length === 1, "class B keeps its choice");

// ---- the pricing challenge is still there, untouched by all this
check(S.get({ token: PAGE, action: "challenge", "class": "A" }).challenge.phase === "setup", "the pricing challenge still answers");
check(S.get({ token: PAGE, action: "check", "class": "A", group: "Group 1", pin: "1111" }).status === "ok", "sign-in still answers");

console.log(failures ? failures + " failure(s)" : "competition backend: all checks pass (" + path.basename(file) + ")");
process.exit(failures ? 1 : 0);
