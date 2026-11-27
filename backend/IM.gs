// ==== INTEGRATED MODULE SCRIPT, VERSION 3 (27 Nov 2026): most requests are answered from the script's cache, not the sheet; a busy script says so; a save counts from its arrival ====
// (The instructor page shows this version number at the bottom once this code is the live deployment.)
/* Integrated Module app (Bigjet vs. Fastair): class record endpoint (Google Apps Script, bound to the module's own
   Google Sheet). A third script, separate from the Marketplace Laboratory's and the Pricing Laboratory's.

   Groups sign in with the number and PIN they registered in the Marketplace Laboratory: the script reads the
   "groups" tab of that sheet (script property MARKETLAB_SHEET = its ID or URL), looking under the classes listed for
   the module's class in SOURCE_CLASSES, and falls back to a "groups" tab of its own for groups registered here.
   TOKEN is baked into the student page; ADMIN_TOKEN is known only to the instructor page, which may also sign in
   with the instructor password (script property INSTRUCTOR_PASSWORD; LOCK_AFTER wrong credentials within
   LOCK_MINUTES lock the password out for LOCK_MINUTES).

   The market (CLASS_MARKET below) is the module's data: the Lima route's 600 passengers with their characteristics and
   valuations, the survey waves, the Nairobi route's valuations, and the benchmarks the instructor page needs. THIS
   FILE IS PUBLIC AND HOLDS A SMALL MADE-UP EXAMPLE ONLY; the market used in class is in the deployed copy and
   nowhere else (tools/im_script.py writes that copy). A group receives: every passenger's characteristics, its own
   survey replies (its first wave and the waves it has bought), and, once Task 3 is released, the Nairobi
   valuations. The true Lima valuations and the benchmarks go to the instructor only.

   Tabs: "groups"  (class | group | pin | names | registered)     groups registered on the module's page
         "module"  (class | schedule | released | updated)       one row per class: the times, what has been released
         "entries" (ts | class | group | item | value)            every answer saved; the last row per group and item counts
         "waves"   (ts | class | group | wave)                    survey waves bought
         "results" (class | key | group | value | updated)        results released to the groups (key t12 or final)

   Items: t1a predicted valuations {eco: [n], bus: [n]}; t1b forecast {eco: [{best, low, high}], bus: [...]};
          t2 {eco: {q, p, profit}, bus: {...}, mixed: {qe, pe, qb, pb, profit}, loaner: {...}} (a case may be null);
          s4, s5r1, s5f {qe, qb, profit} (Scenario 4; Scenario 5 round 1 and final round).
   Times (schedule, ISO strings): open (the Lima data and Tasks 1 and 2 open), t12_due, t3_open, r1_due, r1_show,
   t3_due. Tasks 1 and 2 are saved between open and t12_due; buying a survey wave needs complete Task 1 answers and
   closes Task 1 for the group; s4 and s5r1 are saved between t3_open and r1_due, s5f between t3_open and t3_due;
   from r1_show every group gets the round 1 plans of the other teams, without names.
   A save or a purchase counts from the moment it reaches the script, not from the moment its turn comes.

   Load. A page asks for its group's state when it opens and about once a minute after that. Reading the sheet takes
   seconds, and Google refuses every request in flight when too many read it at once ("Too many simultaneous
   invocations: Spreadsheets"), so the times, the registrations and each group's saved answers are kept in the
   script's cache (see "the script's cache" below) and the sheet is read only when the cache has nothing current.
   Writes still go to the sheet, one at a time. When the script cannot answer (its turn did not come within 50
   seconds, or Google refused a read) the reply is {ok:false, error:"busy"} and nothing has been written; the page
   tries again by itself. After editing the sheet by hand, the pages follow within 10 minutes, or at once when the
   times are saved again on the instructor page.

   GET  ?token=<page>&action=check&class=&group=&pin=   -> {status:"new"} | {status:"ok", names, state}
        ?token=<page>&action=state&class=[&group=&pin=] -> {state}: times, what is open, the group's saved answers
        ?token=<page>&action=lima&class=&group=&pin=    -> {columns, passengers, survey, forecast_prices}
        ?token=<page>&action=nairobi&class=&group=&pin= -> {economy, business} once Task 3 is released
        ?token=<page>&action=field&class=&group=&pin=&round=r1|final -> {mine, others, result} once shown
        ?token=<admin>&action=admin&class=              -> everything: schedule, groups, answers, waves, the market
   POST {token:<page>, action:"register", class, group, pin, names}
        {token:<page>, action:"save", class, group, pin, item, value}
        {token:<page>, action:"buy", class, group, pin}
        {token:<admin>, action:"schedule", class, schedule}
        {token:<admin>, action:"release", class, key, results: {group: {...}}} (results null: withdraw)
        {token:<admin>, action:"reset", class, group}                       -> clears a registration made here
        {token:<admin>, action:"reopen", class, group}                      -> deletes the group's waves (Task 1 reopens) */
var GROUPS = "groups", MODULE = "module", ENTRIES = "entries", WAVES = "waves", RESULTS = "results";
var TOKEN = "PAGE-TOKEN";          // same value as "token" under "im" in the page's build config
var ADMIN_TOKEN = "ADMIN-TOKEN";   // instructor page only
var LOCK_AFTER = 10, LOCK_MINUTES = 15;
var LOCK_WAIT_MS = 50000;         // how long a save waits for its turn (a save holds its turn for about a second)
var VERSION = "3 (27 Nov 2026)";   // sent with every reply; the same number as in the first line of this file
// The Marketplace Laboratory classes whose registrations count for a class of the module (a class not listed here
// is looked up under its own name).
var SOURCE_CLASSES = { "CM17AUT26": ["CM03AUT26A", "CM03AUT26B", "CM03AUT26C"] };
var MAX_WAVES = 3;
var ITEMS = ["t1a", "t1b", "t2", "s4", "s5r1", "s5f"];
var TIMES = ["open", "t12_due", "t3_open", "r1_due", "r1_show", "t3_due"];
// The market a class works on. A class whose code contains TEST (rehearsals) always gets the made-up example, so the
// class's market cannot be reached through a rehearsal class. In this public file both are the example.
/*MARKET-BEGIN*/
var CLASS_MARKET = {"note":"A small made-up example market (60 passengers); the market used in class is private","costs":{"perM2":1200,"economyM2":0.5,"businessM2":1.5,"loanerM2":12},"n":60,"columns":["age","income","purpose","trips","loyalty","children","distance"],"lima":{"passengers":[[54,133000,"family",3,1,0,85],[69,138000,"business",3,0,0,16],[63,145000,"family",1,0,1,91],[32,56000,"leisure",3,1,0,37],[37,105000,"leisure",3,0,0,33],[68,71000,"family",3,0,1,132],[20,98000,"family",1,0,1,34],[65,46000,"leisure",0,1,0,71],[64,195000,"business",4,1,0,114],[46,67000,"family",5,0,0,108],[37,144000,"business",0,1,0,85],[35,81000,"business",0,1,0,122],[34,179000,"business",1,0,0,73],[44,143000,"business",1,0,0,95],[48,52000,"family",0,0,0,124],[50,174000,"leisure",1,1,0,103],[75,191000,"business",1,0,0,98],[64,184000,"business",3,1,1,64],[54,127000,"leisure",2,0,0,86],[74,55000,"leisure",1,1,1,62],[32,63000,"business",3,0,0,113],[29,188000,"family",1,1,0,60],[54,124000,"family",0,1,0,73],[22,61000,"leisure",3,1,0,115],[22,180000,"family",1,0,1,78],[48,139000,"leisure",2,0,0,54],[46,127000,"business",3,1,1,125],[70,94000,"business",4,0,0,60],[55,100000,"business",3,0,0,127],[48,71000,"family",0,0,0,119],[47,36000,"business",2,1,1,70],[34,179000,"leisure",2,1,0,108],[21,110000,"business",2,1,0,10],[31,123000,"family",1,1,0,62],[58,85000,"business",3,1,0,130],[31,158000,"leisure",1,0,0,89],[40,34000,"family",1,1,0,86],[20,93000,"leisure",1,1,0,101],[66,35000,"family",2,0,0,103],[28,51000,"family",0,0,0,90],[35,194000,"family",1,1,0,66],[68,142000,"family",0,0,1,32],[48,103000,"leisure",0,1,0,47],[67,119000,"leisure",0,0,0,47],[55,178000,"family",2,1,1,67],[61,89000,"leisure",2,0,0,150],[25,130000,"family",3,0,1,56],[50,146000,"family",0,0,0,70],[48,90000,"leisure",4,1,0,59],[68,118000,"leisure",0,0,0,89],[40,160000,"family",2,0,0,142],[53,185000,"family",2,1,0,134],[23,56000,"business",1,1,0,60],[41,189000,"business",2,1,1,44],[38,31000,"business",6,0,0,133],[28,158000,"leisure",2,0,0,77],[65,168000,"business",2,1,0,104],[41,53000,"leisure",1,0,1,16],[74,101000,"leisure",3,1,0,131],[52,169000,"family",4,0,0,50]],"economy":[1089,1162,1205,919,964,1055,886,1086,1178,996,1019,978,1056,1076,923,1132,1353,1271,1098,1076,848,1065,1105,849,1027,1065,1069,1140,1114,1053,935,1066,918,971,1045,1040,870,908,1029,874,1111,1181,1016,1156,1176,1096,970,1078,1027,1127,1072,1184,787,1141,891,1022,1214,923,1142,1155],"business":[3252,4166,4851,1926,2196,2911,1754,3220,4407,2419,2598,2291,2921,3116,1948,3757,8449,6177,3350,3116,1579,3007,3430,1584,2663,3007,3046,3861,3535,2893,2017,3016,1920,2243,2820,2775,1677,1866,2680,1696,3499,4453,2573,4080,4376,3328,2236,3137,2663,3693,3076,4501,1343,3874,1778,2622,5010,1948,3888,4066],"pool":[0,1,5,6,7,8,9,11,13,17,18,21,22,23,25,30,31,33,34,35,36,37,38,41,43,44,45,53,55,56],"waves":[[8,11,18,22,30,31,34,41,43,45,53,56],[0,8,13,17,18,21,31,35,38,41,45,56],[1,7,9,13,17,30,31,33,34,36,43,56],[5,9,11,13,17,23,25,31,34,37,41,55],[0,9,17,21,23,30,31,34,35,38,55,56]],"extra":[[[5,7,23,44],[6,17,25,37],[9,33,36,38]],[[5,25,30,53],[22,37,43,44],[7,9,34,55]],[[6,18,41,45],[5,21,44,55],[8,22,23,37]],[[8,21,38,43],[0,36,53,56],[1,7,22,30]],[[7,18,33,43],[5,8,25,36],[1,6,13,22]]],"forecast_prices":{"economy":[930.0,1040.0,1080.0,1140.0],"business":[3000.0,3450.0,4100.0,4850.0]},"wave_cost":500,"benchmarks":{"eco":{"q":42,"p":1016.0,"profit":17472.0},"bus":{"q":31,"p":3007.0,"profit":37417.0},"mixed":{"qe":11,"pe":1016.0,"qb":31,"pb":2958.0,"profit":40474.0},"loaner":{"qe":0,"pe":1176.0,"qb":8,"pb":4376.0,"profit":20608.0}}},"nairobi":{"economy":[792,782,695,989,724,810,754,877,718,801,860,976,796,734,883,908,664,729,701,845,915,713,866,820,825,763,749,955,965,778,759,681,889,850,929,744,654,1054,1023,773,937,855,739,806,768,922,787,1004,639,815,895,946,871,840,901,688,707,673,830,835],"business":[1360,1325,1062,2368,1143,1426,1233,1710,1125,1393,1632,2277,1375,1172,1739,1866,984,1157,1078,1566,1904,1111,1659,1465,1484,1262,1217,2139,2203,1312,1249,1026,1768,1588,1982,1202,959,2902,2630,1295,2028,1610,1187,1411,1278,1942,1343,2480,925,1445,1799,2083,1682,1545,1829,1044,1095,1006,1504,1525],"s4":{"fastair":{"qe":25,"qb":0},"best":{"qe":21,"qb":3,"profit":3804.0}},"s5":{"passengers_each":[24,25],"business_pairs":[[2,2]]}}};
/*MARKET-END*/
/*TEST-MARKET-BEGIN*/
var TEST_MARKET = {"note":"A small made-up example market (60 passengers); the market used in class is private","costs":{"perM2":1200,"economyM2":0.5,"businessM2":1.5,"loanerM2":12},"n":60,"columns":["age","income","purpose","trips","loyalty","children","distance"],"lima":{"passengers":[[54,133000,"family",3,1,0,85],[69,138000,"business",3,0,0,16],[63,145000,"family",1,0,1,91],[32,56000,"leisure",3,1,0,37],[37,105000,"leisure",3,0,0,33],[68,71000,"family",3,0,1,132],[20,98000,"family",1,0,1,34],[65,46000,"leisure",0,1,0,71],[64,195000,"business",4,1,0,114],[46,67000,"family",5,0,0,108],[37,144000,"business",0,1,0,85],[35,81000,"business",0,1,0,122],[34,179000,"business",1,0,0,73],[44,143000,"business",1,0,0,95],[48,52000,"family",0,0,0,124],[50,174000,"leisure",1,1,0,103],[75,191000,"business",1,0,0,98],[64,184000,"business",3,1,1,64],[54,127000,"leisure",2,0,0,86],[74,55000,"leisure",1,1,1,62],[32,63000,"business",3,0,0,113],[29,188000,"family",1,1,0,60],[54,124000,"family",0,1,0,73],[22,61000,"leisure",3,1,0,115],[22,180000,"family",1,0,1,78],[48,139000,"leisure",2,0,0,54],[46,127000,"business",3,1,1,125],[70,94000,"business",4,0,0,60],[55,100000,"business",3,0,0,127],[48,71000,"family",0,0,0,119],[47,36000,"business",2,1,1,70],[34,179000,"leisure",2,1,0,108],[21,110000,"business",2,1,0,10],[31,123000,"family",1,1,0,62],[58,85000,"business",3,1,0,130],[31,158000,"leisure",1,0,0,89],[40,34000,"family",1,1,0,86],[20,93000,"leisure",1,1,0,101],[66,35000,"family",2,0,0,103],[28,51000,"family",0,0,0,90],[35,194000,"family",1,1,0,66],[68,142000,"family",0,0,1,32],[48,103000,"leisure",0,1,0,47],[67,119000,"leisure",0,0,0,47],[55,178000,"family",2,1,1,67],[61,89000,"leisure",2,0,0,150],[25,130000,"family",3,0,1,56],[50,146000,"family",0,0,0,70],[48,90000,"leisure",4,1,0,59],[68,118000,"leisure",0,0,0,89],[40,160000,"family",2,0,0,142],[53,185000,"family",2,1,0,134],[23,56000,"business",1,1,0,60],[41,189000,"business",2,1,1,44],[38,31000,"business",6,0,0,133],[28,158000,"leisure",2,0,0,77],[65,168000,"business",2,1,0,104],[41,53000,"leisure",1,0,1,16],[74,101000,"leisure",3,1,0,131],[52,169000,"family",4,0,0,50]],"economy":[1089,1162,1205,919,964,1055,886,1086,1178,996,1019,978,1056,1076,923,1132,1353,1271,1098,1076,848,1065,1105,849,1027,1065,1069,1140,1114,1053,935,1066,918,971,1045,1040,870,908,1029,874,1111,1181,1016,1156,1176,1096,970,1078,1027,1127,1072,1184,787,1141,891,1022,1214,923,1142,1155],"business":[3252,4166,4851,1926,2196,2911,1754,3220,4407,2419,2598,2291,2921,3116,1948,3757,8449,6177,3350,3116,1579,3007,3430,1584,2663,3007,3046,3861,3535,2893,2017,3016,1920,2243,2820,2775,1677,1866,2680,1696,3499,4453,2573,4080,4376,3328,2236,3137,2663,3693,3076,4501,1343,3874,1778,2622,5010,1948,3888,4066],"pool":[0,1,5,6,7,8,9,11,13,17,18,21,22,23,25,30,31,33,34,35,36,37,38,41,43,44,45,53,55,56],"waves":[[8,11,18,22,30,31,34,41,43,45,53,56],[0,8,13,17,18,21,31,35,38,41,45,56],[1,7,9,13,17,30,31,33,34,36,43,56],[5,9,11,13,17,23,25,31,34,37,41,55],[0,9,17,21,23,30,31,34,35,38,55,56]],"extra":[[[5,7,23,44],[6,17,25,37],[9,33,36,38]],[[5,25,30,53],[22,37,43,44],[7,9,34,55]],[[6,18,41,45],[5,21,44,55],[8,22,23,37]],[[8,21,38,43],[0,36,53,56],[1,7,22,30]],[[7,18,33,43],[5,8,25,36],[1,6,13,22]]],"forecast_prices":{"economy":[930.0,1040.0,1080.0,1140.0],"business":[3000.0,3450.0,4100.0,4850.0]},"wave_cost":500,"benchmarks":{"eco":{"q":42,"p":1016.0,"profit":17472.0},"bus":{"q":31,"p":3007.0,"profit":37417.0},"mixed":{"qe":11,"pe":1016.0,"qb":31,"pb":2958.0,"profit":40474.0},"loaner":{"qe":0,"pe":1176.0,"qb":8,"pb":4376.0,"profit":20608.0}}},"nairobi":{"economy":[792,782,695,989,724,810,754,877,718,801,860,976,796,734,883,908,664,729,701,845,915,713,866,820,825,763,749,955,965,778,759,681,889,850,929,744,654,1054,1023,773,937,855,739,806,768,922,787,1004,639,815,895,946,871,840,901,688,707,673,830,835],"business":[1360,1325,1062,2368,1143,1426,1233,1710,1125,1393,1632,2277,1375,1172,1739,1866,984,1157,1078,1566,1904,1111,1659,1465,1484,1262,1217,2139,2203,1312,1249,1026,1768,1588,1982,1202,959,2902,2630,1295,2028,1610,1187,1411,1278,1942,1343,2480,925,1445,1799,2083,1682,1545,1829,1044,1095,1006,1504,1525],"s4":{"fastair":{"qe":25,"qb":0},"best":{"qe":21,"qb":3,"profit":3804.0}},"s5":{"passengers_each":[24,25],"business_pairs":[[2,2]]}}};
/*TEST-MARKET-END*/
var MARKET = null, SORTED = null;
function useMarket(cls) { MARKET = /TEST/i.test(String(cls)) ? TEST_MARKET : CLASS_MARKET; SORTED = null; }
// The highest group number of a class. A class listed here has only the groups 1 to that number: no other number
// can sign in or register, so nobody can collect another team's survey under a made-up group.
var CLASS_GROUPS = { "CM17AUT26": 45 };
function groupAllowed(cls, group) {
  if (!/^Group \d+$/.test(group)) return false;
  var max = CLASS_GROUPS[cls];
  return max === undefined || (groupNumber(group) >= 1 && groupNumber(group) <= max);
}

var BOOK = {};                     // the tabs already looked up while answering this request
function sheet(name, header) {
  if (BOOK[name]) return BOOK[name];
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(name) || ss.insertSheet(name);
  if (sh.getLastRow() === 0) sh.appendRow(header);
  return (BOOK[name] = sh);
}
function groupsSheet() { return sheet(GROUPS, ["class", "group", "pin", "names", "registered"]); }
function moduleSheet() { return sheet(MODULE, ["class", "schedule", "released", "updated"]); }
function entriesSheet() { return sheet(ENTRIES, ["ts", "class", "group", "item", "value"]); }
function wavesSheet() { return sheet(WAVES, ["ts", "class", "group", "wave"]); }
function resultsSheet() { return sheet(RESULTS, ["class", "key", "group", "value", "updated"]); }

// ---- the script's cache ------------------------------------------------------------------------------------------
// What the sheet says is kept here so that most requests do not read the sheet. A cached reading counts only while
// its mark is the current one. Whoever writes to the sheet sets a new mark afterwards (newMark, or cacheWrite with
// the new reading), so a reading taken before a write is never used after it, even if it reaches the cache late.
var CACHE = null;
function cache() { return CACHE || (CACHE = CacheService.getScriptCache()); }
function cachePut(key, obj, seconds) { try { cache().put(key, JSON.stringify(obj), seconds); } catch (err) {} }
function cacheGet(key) { try { var s = cache().get(key); return s ? JSON.parse(s) : null; } catch (err) { return null; } }
function newMark(key) {
  var mark = String(Date.now()) + "-" + Math.floor(Math.random() * 1e9);
  try { cache().put("mark:" + key, mark, 21600); } catch (err) { try { cache().remove("val:" + key); } catch (err2) {} }
  return mark;
}
function cacheWrite(key, seconds, v) { cachePut("val:" + key, { mark: newMark(key), v: v }, seconds); }
function cachedRead(key, seconds, read, valid) {
  var mark = "0", hit = null;
  try {
    var got = cache().getAll(["mark:" + key, "val:" + key]) || {};
    mark = String(got["mark:" + key] || "0");
    hit = got["val:" + key] ? JSON.parse(got["val:" + key]) : null;
  } catch (err) { hit = null; }
  if (hit && hit.mark === mark && (!valid || valid(hit.v))) return hit.v;
  var v = read();
  cachePut("val:" + key, { mark: mark, v: v }, seconds);
  return v;
}
var MARKETLAB_CACHE_SECONDS = 300, GROUPS_CACHE_SECONDS = 300, MODULE_CACHE_SECONDS = 30, RECORD_CACHE_SECONDS = 600, PLANS_CACHE_SECONDS = 60;
// The Marketplace Laboratory's registrations. If its sheet cannot be read the request fails (the page tries again):
// a group must not be told that its PIN is wrong, or that it is not registered, because Google was busy.
// The script property is read only when the cache has nothing: Google allows 50,000 property reads a day, and the
// pages of a class ask for their state more often than that.
function marketlabGroupsRows() {
  var hit = cacheGet("marketlab-groups-3");
  if (hit) return hit.rows;
  var ref = PropertiesService.getScriptProperties().getProperty("MARKETLAB_SHEET"), rows = null;
  if (ref) {
    var m = /\/d\/([A-Za-z0-9_-]+)/.exec(ref), id = m ? m[1] : String(ref).trim();
    var sh = SpreadsheetApp.openById(id).getSheetByName("groups");
    rows = (sh ? sh.getDataRange().getValues() : []).map(function (r) { return [r[0], r[1], r[2], String(r[3] === undefined || r[3] === null ? "" : r[3]).slice(0, 300), r[4]]; });
  }
  cachePut("marketlab-groups-3", { rows: rows }, MARKETLAB_CACHE_SECONDS);
  return rows;
}
// The registrations made on the module's own page.
function ownGroupsRows(fresh) {
  if (fresh) return groupsSheet().getDataRange().getValues();
  return cachedRead("own-groups", GROUPS_CACHE_SECONDS, function () { return groupsSheet().getDataRange().getValues(); });
}
function adminStatus(token) {
  if (token === undefined || token === null || token === "" || token === TOKEN) return "no";
  if (token === ADMIN_TOKEN) return "yes";
  var cache = CacheService.getScriptCache(), fails = Number(cache.get("admin-fails") || 0);
  if (fails >= LOCK_AFTER) return "locked";
  var password = PropertiesService.getScriptProperties().getProperty("INSTRUCTOR_PASSWORD");
  if (password && token === password) return "yes";
  cache.put("admin-fails", String(fails + 1), LOCK_MINUTES * 60);
  return "no";
}
// The sheet turns a PIN typed as "0001" into the number 1, so read it back as four digits.
function pinText(v) {
  var s = String(v === undefined || v === null ? "" : v).trim();
  return /^\d{1,3}$/.test(s) ? ("0000" + s).slice(-4) : s;
}
function findGroupIn(values, classes, group, source) {
  if (!values) return null;
  for (var i = 1; i < values.length; i++) {
    if (classes.indexOf(String(values[i][0])) >= 0 && String(values[i][1]) === group)
      return { row: i + 1, pin: pinText(values[i][2]), names: String(values[i][3] || ""), registered: values[i][4], source: source };
  }
  return null;
}
// The Marketplace Laboratory's registration first (the number and PIN the group already has), then this sheet's.
function findGroup(cls, group, fresh) {
  return findGroupIn(marketlabGroupsRows(), SOURCE_CLASSES[cls] || [cls], group, "marketlab") || findGroupIn(ownGroupsRows(fresh), [cls], group, "module");
}
function pinOk(cls, group, pin) {
  var g = findGroup(cls, group);
  return !!g && g.pin === String(pin || "");
}
function classGroups(cls, own) {
  var seen = {}, out = [];
  [[marketlabGroupsRows(), SOURCE_CLASSES[cls] || [cls]], [own || ownGroupsRows(true), [cls]]].forEach(function (it) {
    if (!it[0]) return;
    for (var i = 1; i < it[0].length; i++) {
      var g = String(it[0][i][1]);
      if (it[1].indexOf(String(it[0][i][0])) >= 0 && !seen[g] && groupAllowed(cls, g)) { seen[g] = true; out.push(g); }
    }
  });
  return out;
}
function groupNumber(group) { var m = /(\d+)\s*$/.exec(String(group || "")); return m ? Number(m[1]) : 1; }
// The team's place in the market's lists of waves: by its number, in turn.
function teamIndex(group) { var n = MARKET.lima.waves.length; return ((groupNumber(group) - 1) % n + n) % n; }

// ---- the class: its times and what has been released -----------------------------------------------------------
// stamp: when the row was last written. A group's cached answers count only under the stamp they were read with, so
// saving the times or releasing results makes every page read the sheet again.
function readModule(cls, fresh) {
  var hit = fresh ? null : cacheGet("module:" + cls);
  if (hit) return hit;
  var values = moduleSheet().getDataRange().getValues(), m = { row: 0, schedule: {}, released: {}, stamp: "" };
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]) !== cls) continue;
    m.row = i + 1; m.stamp = values[i][3] instanceof Date ? values[i][3].toISOString() : String(values[i][3] || "");
    try { m.schedule = JSON.parse(values[i][1] || "{}") || {}; } catch (err) {}
    try { m.released = JSON.parse(values[i][2] || "{}") || {}; } catch (err) {}
    break;
  }
  cachePut("module:" + cls, m, MODULE_CACHE_SECONDS);
  return m;
}
function writeModule(cls, schedule, released) {
  var m = readModule(cls, true), sh = moduleSheet(), stamp = new Date().toISOString();
  if (m.stamp && stamp <= m.stamp && !isNaN(new Date(m.stamp).getTime())) stamp = new Date(new Date(m.stamp).getTime() + 1).toISOString();   // never the same stamp twice
  var row = [cls, JSON.stringify(schedule), JSON.stringify(released), stamp];
  if (m.row) sh.getRange(m.row, 1, 1, 4).setValues([row]); else sh.appendRow(row);
  cachePut("module:" + cls, { row: m.row || sh.getLastRow(), schedule: schedule, released: released, stamp: stamp }, MODULE_CACHE_SECONDS);
}
function cleanSchedule(s) {
  var out = {}; s = s || {};
  TIMES.forEach(function (k) { var t = s[k] ? new Date(s[k]) : null; if (t && !isNaN(t.getTime())) out[k] = t.toISOString(); });
  return out;
}
// What is open now. A time that is not set never arrives.
function flags(schedule, now) {
  function at(k) { return schedule[k] ? new Date(schedule[k]).getTime() : Infinity; }
  var f = { lima: now >= at("open"), t3: now >= at("t3_open") };
  f.t12_open = f.lima && now < at("t12_due");
  f.t12_closed = now >= at("t12_due");
  f.r1_open = f.t3 && now < at("r1_due");
  f.r1_shown = f.t3 && now >= at("r1_show");
  f.t3_open = f.t3 && now < at("t3_due");
  f.t3_closed = now >= at("t3_due");
  return f;
}

// ---- answers and waves ---------------------------------------------------------------------------------------------
function classEntries(cls) {      // {group: {item: {ts, value}}}: the last row per group and item
  var values = entriesSheet().getDataRange().getValues(), out = {};
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][1]) !== cls) continue;
    var g = String(values[i][2]), v = null;
    try { v = JSON.parse(values[i][4]); } catch (err) { continue; }
    (out[g] || (out[g] = {}))[String(values[i][3])] = { ts: Number(values[i][0]), value: v };
  }
  return out;
}
function classWaves(cls) {        // {group: [ts, ...]}
  var values = wavesSheet().getDataRange().getValues(), out = {};
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][1]) !== cls) continue;
    (out[String(values[i][2])] || (out[String(values[i][2])] = [])).push(Number(values[i][0]));
  }
  return out;
}
function classResults(cls) {      // {key: {group: value}}
  var values = resultsSheet().getDataRange().getValues(), out = {};
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]) !== cls) continue;
    var v = null; try { v = JSON.parse(values[i][3]); } catch (err) { continue; }
    (out[String(values[i][1])] || (out[String(values[i][1])] = {}))[String(values[i][2])] = v;
  }
  return out;
}
function isNum(v) { return typeof v === "number" && !isNaN(v) && isFinite(v); }
function isWhole(v) { return isNum(v) && v === Math.round(v) && v >= 0 && v <= 100000; }
function planOk(a, keys, whole) {
  if (!a || typeof a !== "object") return false;
  return keys.every(function (k) { return whole.indexOf(k) >= 0 ? isWhole(a[k]) : (isNum(a[k]) && Math.abs(a[k]) <= 1e9); });
}
function spaceOf(a) { return MARKET.costs.economyM2 * a.qe + MARKET.costs.businessM2 * a.qb; }
// Returns an error sentence, or "" if the value has the item's shape.
function checkValue(item, v) {
  var n = MARKET.n, fp = MARKET.lima.forecast_prices;
  if (item === "t1a") {
    if (!v || !v.eco || !v.bus || v.eco.length !== n || v.bus.length !== n) return "predictions for all " + n + " passengers are required";
    for (var i = 0; i < n; i++) if (!isNum(v.eco[i]) || !isNum(v.bus[i])) return "every prediction must be a number";
    return "";
  }
  if (item === "t1b") {
    var bad = false;
    [["eco", fp.economy.length], ["bus", fp.business.length]].forEach(function (it) {
      var list = v && v[it[0]];
      if (!list || list.length !== it[1]) { bad = true; return; }
      list.forEach(function (a) { if (!a || !isWhole(a.best) || !isWhole(a.low) || !isWhole(a.high) || a.best > n || a.high > n || !(a.low <= a.best && a.best <= a.high)) bad = true; });
    });
    return bad ? "every listed price needs a best guess between a low and a high figure, whole numbers up to " + n : "";
  }
  if (item === "t2") {
    if (!v || typeof v !== "object") return "no answers";
    var some = false, err = "";
    [["eco", ["q", "p", "profit"], ["q"]], ["bus", ["q", "p", "profit"], ["q"]], ["mixed", ["qe", "pe", "qb", "pb", "profit"], ["qe", "qb"]], ["loaner", ["qe", "pe", "qb", "pb", "profit"], ["qe", "qb"]]].forEach(function (c) {
      var a = v[c[0]];
      if (a === null || a === undefined) return;
      some = true;
      if (!planOk(a, c[1], c[2])) err = "seats must be whole numbers, prices and the predicted profit numbers";
      else if (["p", "pe", "pb"].some(function (k) { return a[k] !== undefined && (a[k] < 0 || a[k] > 1e6); })) err = "a price must be between 0 and 1,000,000 dollars";
      else if (c[0] === "loaner" && spaceOf(a) > MARKET.costs.loanerM2 + 1e-9) err = "the loaner's seats need more than its " + MARKET.costs.loanerM2 + " square metres";
    });
    return err || (some ? "" : "no answers");
  }
  return planOk(v, ["qe", "qb", "profit"], ["qe", "qb"]) ? "" : "seats must be whole numbers and the predicted profit a number";
}
function surveyRows(group, bought) {
  var L = MARKET.lima, t = teamIndex(group), ids = L.waves[t].slice(), waveOf = L.waves[t].map(function () { return 1; });
  for (var k = 0; k < Math.min(bought, L.extra[t].length); k++) L.extra[t][k].forEach(function (i) { ids.push(i); waveOf.push(k + 2); });
  return ids.map(function (i, j) { return { observation: i + 1, wave: waveOf[j], economy: L.economy[i], business: L.business[i], row: L.passengers[i] }; });
}
// A group's record: its last answers as the state shows them (the predictions as a count), the waves it has bought
// and its released results.
function summaryOf(item, e) { return item === "t1a" ? { ts: e.ts, rows: e.value.eco.length } : { ts: e.ts, value: e.value }; }
function readRecord(cls, group, m) {
  var mine = classEntries(cls)[group] || {}, rec = { stamp: m.stamp, entries: {}, bought: (classWaves(cls)[group] || []).length, results: {} };
  ITEMS.forEach(function (it) { if (mine[it]) rec.entries[it] = summaryOf(it, mine[it]); });
  if (m.released.t12 || m.released["final"]) {
    var res = classResults(cls);
    if (m.released.t12 && res.t12 && res.t12[group]) rec.results.t12 = res.t12[group];
    if (m.released["final"] && res["final"] && res["final"][group]) rec.results["final"] = res["final"][group];
  }
  return rec;
}
function recordKey(cls, group) { return "rec:" + cls + ":" + group; }
function recordOf(cls, group, m, fresh) {
  if (fresh) return readRecord(cls, group, m);
  return cachedRead(recordKey(cls, group), RECORD_CACHE_SECONDS, function () { return readRecord(cls, group, m); }, function (v) { return !!v && v.stamp === m.stamp; });
}
function withEntry(rec, item, e) {       // the record with one more answer, the items in their usual order
  var out = {};
  ITEMS.forEach(function (it) { if (it === item) out[it] = e; else if (rec.entries[it]) out[it] = rec.entries[it]; });
  rec.entries = out;
  return rec;
}
// Everything a page may know about the class and, with a group, about that group.
function stateOf(cls, group, m, rec) {
  m = m || readModule(cls);
  var now = Date.now(), f = flags(m.schedule, now), L = MARKET.lima;
  var st = { now: new Date(now).toISOString(), schedule: m.schedule, flags: f, n: MARKET.n, costs: MARKET.costs,
             released: { t12: !!m.released.t12, final: !!m.released.final },
             wave: { cost: L.wave_cost, max: Math.min(MAX_WAVES, L.extra[0].length), first: L.waves[0].length, size: L.extra[0][0].length } };
  if (f.lima) { st.columns = MARKET.columns; st.forecast_prices = L.forecast_prices; }
  if (!group) return st;
  rec = rec || recordOf(cls, group, m);
  st.wave.bought = rec.bought; st.task1_closed = rec.bought > 0;
  st.entries = rec.entries; st.results = rec.results;
  return st;
}
// ---- Task 3's price rule (the same as src/im_task3.js) ----------------------------------------------------------
function sortedNairobi() {
  if (SORTED) return SORTED;
  var e = MARKET.nairobi.economy, b = MARKET.nairobi.business;
  SORTED = { n: e.length, es: e.slice().sort(function (x, y) { return y - x; }), us: e.map(function (v, i) { return b[i] - v; }).sort(function (x, y) { return y - x; }) };
  return SORTED;
}
// Prices when the two airlines together carry `passengers` people, `business` of them in business class; with more
// seats than the market can fill, the lowest valuation, and the surplus seats fly empty.
function clearing(m, passengers, business) {
  var n = m.n, T = Math.max(0, Math.round(passengers)), K = Math.max(0, Math.min(Math.round(business), T));
  var pe = T < 1 ? m.es[0] : m.es[Math.min(T, n) - 1], pu = K < 1 ? m.us[0] : m.us[Math.min(K, n) - 1];
  var soldB = Math.min(K, n), soldE = Math.max(0, Math.min(T, n) - soldB), offeredE = T - K;
  return { pe: pe, pb: pe + pu, fillB: K > 0 ? soldB / K : 1, fillE: offeredE > 0 ? soldE / offeredE : 1, oversupplied: T > n };
}
function against(m, mine, rival) {
  var c = MARKET.costs, cl = clearing(m, mine.qe + mine.qb + rival.qe + rival.qb, mine.qb + rival.qb);
  var revenue = mine.qe * cl.fillE * cl.pe + mine.qb * cl.fillB * cl.pb, cost = c.perM2 * (c.economyM2 * mine.qe + c.businessM2 * mine.qb);
  return { pe: cl.pe, pb: cl.pb, profit: revenue - cost, oversupplied: cl.oversupplied };
}
function fieldAverage(mine, plans) {
  var m = sortedNairobi(), n = 0, profit = 0, pe = 0, pb = 0, over = 0;
  plans.forEach(function (r) { var a = against(m, mine, r); n++; profit += a.profit; pe += a.pe; pb += a.pb; if (a.oversupplied) over++; });
  return n ? { matches: n, profit: profit / n, pe: pe / n, pb: pb / n, oversupplied: over } : { matches: 0, profit: null, pe: null, pb: null, oversupplied: 0 };
}
// The other teams' plans in a round of Scenario 5, without names, in order of size; the group's own; and what the
// group's plan earns on average against the others.
function plansOf(cls, item) {            // {group: {qe, qb}}: every group's plan in a round
  return cachedRead("plans:" + cls + ":" + item, PLANS_CACHE_SECONDS, function () {
    var all = classEntries(cls), out = {};
    Object.keys(all).forEach(function (g) { var e = all[g][item]; if (e) out[g] = { qe: e.value.qe, qb: e.value.qb }; });
    return out;
  });
}
function fieldOf(cls, group, item) {
  var plans = plansOf(cls, item), others = [], mine = null;
  Object.keys(plans).forEach(function (g) { if (g === group) mine = plans[g]; else others.push(plans[g]); });
  others.sort(function (x, y) { return (x.qe + x.qb) - (y.qe + y.qb) || x.qb - y.qb; });
  return { mine: mine, others: others, result: mine ? fieldAverage(mine, others) : null };
}

// When the script cannot answer (Google refused a read, or the turn to write did not come in time): nothing has been
// written, and the page tries again.
function busy(err) { return reply({ ok: false, error: "busy", detail: String((err && err.message) || err).slice(0, 200) }); }
function doGet(e) {
  BOOK = {};
  try { return answerGet(e); } catch (err) { return busy(err); }
}
function answerGet(e) {
  var p = e.parameter || {};
  var status = adminStatus(p.token), admin = status === "yes";
  if (status === "locked") return reply({ ok: false, error: "locked" });
  if (!admin && p.token !== TOKEN) return reply({ ok: false, error: "bad token" });
  var cls = String(p["class"] === undefined ? "" : p["class"]);
  useMarket(cls);
  if (admin) {
    if (p.action !== "admin") return reply({ ok: false, error: "unknown action" });
    var am = readModule(cls, true), own = ownGroupsRows(true), reg = [];
    for (var i = 1; i < own.length; i++) if (String(own[i][0]) === cls) reg.push({ group: String(own[i][1]), pin: pinText(own[i][2]), names: String(own[i][3] || "") });
    return reply({ ok: true, now: new Date().toISOString(), schedule: am.schedule, released: am.released, flags: flags(am.schedule, Date.now()),
                   groups: classGroups(cls, own), registered_here: reg, entries: classEntries(cls), waves: classWaves(cls), results: classResults(cls), market: MARKET });
  }
  if (!cls || cls.length > 40) return reply({ ok: false, error: "class required" });
  var m = readModule(cls);
  if (p.action === "state" && p.group === undefined) return reply({ ok: true, state: stateOf(cls, null, m) });
  if (p.group === undefined) return reply({ ok: false, error: "group and class required" });
  var group = String(p.group);
  if (!groupAllowed(cls, group)) return reply({ ok: false, error: "unknown group" });
  var g = findGroup(cls, group);
  if (!g) return reply(p.action === "check" ? { ok: true, status: "new" } : { ok: false, error: "bad pin" });
  if (g.pin !== String(p.pin || "")) return reply({ ok: false, error: "bad pin" });
  if (p.action === "check") return reply({ ok: true, status: "ok", names: g.names, state: stateOf(cls, group, m) });
  if (p.action === "state") return reply({ ok: true, state: stateOf(cls, group, m) });
  var f = flags(m.schedule, Date.now());
  if (p.action === "lima") {
    if (!f.lima) return reply({ ok: false, error: "not open yet" });
    return reply({ ok: true, columns: MARKET.columns, passengers: MARKET.lima.passengers, forecast_prices: MARKET.lima.forecast_prices,
                   survey: surveyRows(group, recordOf(cls, group, m).bought) });
  }
  if (p.action === "nairobi") {
    if (!f.t3) return reply({ ok: false, error: "not released yet" });
    return reply({ ok: true, economy: MARKET.nairobi.economy, business: MARKET.nairobi.business });
  }
  if (p.action === "field") {
    var round = String(p.round || "r1");
    if (round === "r1" ? !f.r1_shown : !m.released["final"]) return reply({ ok: false, error: "not shown yet" });
    return reply({ ok: true, round: round, field: fieldOf(cls, group, round === "r1" ? "s5r1" : "s5f") });
  }
  return reply({ ok: false, error: "unknown action" });
}

function doPost(e) {
  var arrived = Date.now();
  BOOK = {};
  try { return answerPost(e, arrived); } catch (err) { return busy(err); }
}
function answerPost(e, arrived) {
  var data;
  try { data = JSON.parse(e.postData.contents); } catch (err) { return reply({ ok: false, error: "bad JSON" }); }
  if (!data) return reply({ ok: false, error: "bad JSON" });
  var status = adminStatus(data.token), admin = status === "yes";
  if (status === "locked") return reply({ ok: false, error: "locked" });
  if (!admin && data.token !== TOKEN) return reply({ ok: false, error: "bad token" });
  var cls = String(data["class"] || ""), group = String(data.group || "");
  if (!cls || cls.length > 40) return reply({ ok: false, error: "class required" });
  useMarket(cls);
  var lock = LockService.getScriptLock();
  lock.waitLock(LOCK_WAIT_MS);
  try {
    if (admin) {
      var m = readModule(cls, true);
      if (data.action === "schedule") {
        var schedule = cleanSchedule(data.schedule);
        writeModule(cls, schedule, m.released);
        return reply({ ok: true, schedule: schedule, flags: flags(schedule, Date.now()) });
      }
      if (data.action === "release") {
        var key = String(data.key || "");
        if (key !== "t12" && key !== "final") return reply({ ok: false, error: "key must be t12 or final" });
        var sh = resultsSheet(), vals = sh.getDataRange().getValues();
        for (var i = vals.length - 1; i >= 1; i--) if (String(vals[i][0]) === cls && String(vals[i][1]) === key) sh.deleteRow(i + 1);
        var groups = data.results ? Object.keys(data.results) : [], now = new Date().toISOString();
        if (groups.length) sh.getRange(sh.getLastRow() + 1, 1, groups.length, 5).setValues(groups.map(function (g) { return [cls, key, g, JSON.stringify(data.results[g]), now]; }));
        m.released[key] = groups.length > 0;
        writeModule(cls, m.schedule, m.released);
        return reply({ ok: true, released: m.released, n: groups.length });
      }
      if (data.action === "reset") {
        var gr = findGroupIn(ownGroupsRows(true), [cls], group, "module");
        if (gr) { groupsSheet().deleteRow(gr.row); newMark("own-groups"); }
        return reply({ ok: true, reset: !!gr });
      }
      if (data.action === "reopen") {
        var ws = wavesSheet(), wv = ws.getDataRange().getValues(), removed = 0;
        for (var k = wv.length - 1; k >= 1; k--) if (String(wv[k][1]) === cls && String(wv[k][2]) === group) { ws.deleteRow(k + 1); removed++; }
        newMark(recordKey(cls, group));
        return reply({ ok: true, removed: removed });
      }
      return reply({ ok: false, error: "unknown action" });
    }
    if (data.action === "register") {
      var pin = String(data.pin || "");
      if (!/^\d{4}$/.test(pin) || !/^Group \d+$/.test(group)) return reply({ ok: false, error: "a four-digit PIN and a group number are required" });
      if (!groupAllowed(cls, group)) return reply({ ok: false, error: "unknown group" });
      if (findGroup(cls, group, true)) return reply({ ok: false, error: "taken" });
      groupsSheet().appendRow([cls, group, pin, String(data.names || "").slice(0, 300), new Date().toISOString()]);
      newMark("own-groups");
      return reply({ ok: true, status: "registered" });
    }
    if (!groupAllowed(cls, group) || !pinOk(cls, group, data.pin)) return reply({ ok: false, error: "bad pin" });
    // The times are read from the sheet here, and what is open is judged at the moment the request arrived.
    var gm = readModule(cls, true), f = flags(gm.schedule, arrived), st = null;
    if (data.action === "save") {
      var item = String(data.item || "");
      if (ITEMS.indexOf(item) < 0) return reply({ ok: false, error: "unknown item" });
      var rec = recordOf(cls, group, gm);
      var open = item === "s4" || item === "s5r1" ? f.r1_open : (item === "s5f" ? f.t3_open : f.t12_open);
      if (!open) return reply({ ok: false, error: "closed", state: stateOf(cls, group, gm, rec) });
      if ((item === "t1a" || item === "t1b") && rec.bought > 0) return reply({ ok: false, error: "task 1 closed", state: stateOf(cls, group, gm, rec) });
      var problem = checkValue(item, data.value);
      if (problem) return reply({ ok: false, error: problem });
      entriesSheet().appendRow([String(arrived / 1000), cls, group, item, JSON.stringify(data.value)]);
      // The answer is in the sheet. From here on nothing may fail the request: the page would save it again.
      try {
        cacheWrite(recordKey(cls, group), RECORD_CACHE_SECONDS, withEntry(rec, item, summaryOf(item, { ts: arrived / 1000, value: data.value })));
        if (item === "s5r1" || item === "s5f") newMark("plans:" + cls + ":" + item);
        st = stateOf(cls, group, gm, rec);
      } catch (err) { newMark(recordKey(cls, group)); st = null; }
      return reply(st ? { ok: true, state: st } : { ok: true });
    }
    if (data.action === "buy") {
      var cur = recordOf(cls, group, gm, true);     // a purchase reads the sheet itself
      if (!f.t12_open) return reply({ ok: false, error: "closed", state: stateOf(cls, group, gm, cur) });
      if (!cur.entries.t1a || !cur.entries.t1b) return reply({ ok: false, error: "task 1 incomplete", state: stateOf(cls, group, gm, cur) });
      if (cur.bought >= Math.min(MAX_WAVES, MARKET.lima.extra[0].length)) return reply({ ok: false, error: "no more waves", state: stateOf(cls, group, gm, cur) });
      wavesSheet().appendRow([String(arrived / 1000), cls, group, cur.bought + 1]);
      // The wave is in the sheet. From here on nothing may fail the request.
      cur.bought += 1;
      try { cacheWrite(recordKey(cls, group), RECORD_CACHE_SECONDS, cur); st = stateOf(cls, group, gm, cur); } catch (err) { newMark(recordKey(cls, group)); st = null; }
      return reply(st ? { ok: true, state: st, survey: surveyRows(group, cur.bought) } : { ok: true, survey: surveyRows(group, cur.bought) });
    }
    return reply({ ok: false, error: "unknown action" });
  } finally { lock.releaseLock(); }
}

function reply(obj) {
  obj.version = VERSION;
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
