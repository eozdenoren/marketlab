/* A fake of the Apps Script services the two scripts use (SpreadsheetApp, LockService, ContentService,
   PropertiesService, CacheService), enough to run backend/Code.gs or backend/Pricing.gs in a node vm. Cells convert
   typed values the way Google Sheets does ("0001" becomes the number 1). Shared by the backend checks and the
   pricing test server. The cache keeps to the real one's limits (strings of at most 100,000 characters, keys of at
   most 250, an expiry in seconds). stats counts the reads and writes of the sheets and the reads of script properties; a test may set trouble.read or
   trouble.write to a function that throws, to play Google refusing a call. */
"use strict";
var fs = require("fs"), vm = require("vm");

function sheetValue(v) {
  if (typeof v === "string" && /^\s*-?\d+(\.\d+)?\s*$/.test(v)) return Number(v);
  return v;
}
var stats = { reads: 0, writes: 0, props: 0 }, trouble = { read: null, write: null };
function reading(name) { stats.reads++; if (trouble.read) trouble.read(name); }
function writing(name) { stats.writes++; if (trouble.write) trouble.write(name); }
function FakeSheet(name) { this.name = name; this.rows = []; }
FakeSheet.prototype.getLastRow = function () { return this.rows.length; };
FakeSheet.prototype.appendRow = function (r) { writing(this.name); this.rows.push(r.map(sheetValue)); };
FakeSheet.prototype.getDataRange = function () { var rows = this.rows, name = this.name; return { getValues: function () { reading(name); return rows.map(function (r) { return r.slice(); }); } }; };
FakeSheet.prototype.deleteRow = function (i) { writing(this.name); this.rows.splice(i - 1, 1); };
FakeSheet.prototype.getRange = function (r, c) {
  var self = this;
  return {
    setValue: function (v) { writing(self.name); self.rows[r - 1][c - 1] = sheetValue(v); },
    setValues: function (vals) { writing(self.name); vals.forEach(function (row, k) { self.rows[r - 1 + k] = row.map(sheetValue); }); }
  };
};
function FakeBook() { this.sheets = {}; }
FakeBook.prototype.getSheetByName = function (n) { return this.sheets[n] || null; };
FakeBook.prototype.insertSheet = function (n) { return (this.sheets[n] = new FakeSheet(n)); };

// load(path, {books: {id: FakeBook}, active: FakeBook, props: {}}) -> {ctx, get(params), post(data), TOKEN, ADMIN_TOKEN}
function load(path, env) {
  var props = env.props || {}, cache = {}, lock = env.lock || {};
  function live(k) { var e = cache[k]; if (!e) return null; if (e.until && Date.now() > e.until) { delete cache[k]; return null; } return e.v; }
  var cacheApi = {
    get: function (k) { return live(k); },
    getAll: function (keys) { var out = {}; keys.forEach(function (k) { var v = live(k); if (v !== null) out[k] = v; }); return out; },
    put: function (k, v, seconds) {
      if (typeof v !== "string") throw new Error("the cache takes strings");
      if (v.length > 100000 || String(k).length > 250) throw new Error("Argument too large");
      cache[k] = { v: v, until: Date.now() + (seconds || 600) * 1000 };
    },
    remove: function (k) { delete cache[k]; }
  };
  var ctx = {
    SpreadsheetApp: { getActiveSpreadsheet: function () { return env.active; },
                      openById: function (id) { if (!env.books || !env.books[id]) throw new Error("no such sheet " + id); return env.books[id]; } },
    LockService: { getScriptLock: function () { return { waitLock: function (ms) { if (lock.wait) lock.wait(ms); }, releaseLock: function () {} }; } },
    ContentService: { MimeType: { JSON: "json" }, createTextOutput: function (s) { return { setMimeType: function () { return JSON.parse(s); } }; } },
    PropertiesService: { getScriptProperties: function () { return { getProperty: function (k) { stats.props++; return props[k] === undefined || props[k] === null ? null : props[k]; } }; } },
    CacheService: { getScriptCache: function () { return cacheApi; } },
    Date: Date, JSON: JSON, String: String, Number: Number, Math: Math, Object: Object, Error: Error
  };
  vm.createContext(ctx); vm.runInContext(fs.readFileSync(path, "utf8"), ctx);
  return { ctx: ctx, props: props, lock: lock,
           cache: { keys: function () { return Object.keys(cache).filter(function (k) { return live(k) !== null; }); }, clear: function () { Object.keys(cache).forEach(function (k) { delete cache[k]; }); },
                    expire: function (pattern) { Object.keys(cache).forEach(function (k) { if (pattern.test(k)) delete cache[k]; }); } },
           get: function (p) { return ctx.doGet({ parameter: p }); },
           post: function (d) { return ctx.doPost({ postData: { contents: JSON.stringify(d) } }); },
           TOKEN: vm.runInContext("TOKEN", ctx), ADMIN_TOKEN: vm.runInContext("ADMIN_TOKEN", ctx) };
}
module.exports = { FakeSheet: FakeSheet, FakeBook: FakeBook, sheetValue: sheetValue, load: load, stats: stats, trouble: trouble };
