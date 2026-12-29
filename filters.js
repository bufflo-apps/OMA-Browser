'use strict';
/* uBlock Origin-style filter engine (v22).
   Bundled lists: EasyList + EasyPrivacy + uBlock filters, compiled to
   domain rules (||domain^), exception rules (@@||domain^) and URL
   path patterns. Domain lookup is a Set suffix walk; URL patterns are
   indexed by their longest literal token so a request only tests the
   handful of patterns sharing a token with its URL. */
const fs = require('fs');
const zlib = require('zlib');
const path = require('path');

let domains = new Set();
let exceptions = new Set();
let patternIndex = new Map(); // token -> [RegExp]
let loaded = false;

function patternToRegExp(p) {
  const esc = p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  try { return new RegExp(esc, 'i'); } catch (e) { return null; }
}
function longestToken(p) {
  const toks = p.split(/[^a-z0-9]+/).filter(t => t.length >= 4);
  toks.sort((a, b) => b.length - a.length);
  return toks[0] || '';
}
function loadFilters(file) {
  if (loaded) return stats();
  try {
    const raw = zlib.gunzipSync(fs.readFileSync(
      file || path.join(__dirname, 'filters.json.gz')));
    const data = JSON.parse(raw.toString('utf8'));
    domains = new Set(data.domains || []);
    exceptions = new Set(data.exceptions || []);
    for (const p of data.patterns || []) {
      const tok = longestToken(p);
      const re = patternToRegExp(p);
      if (!tok || !re) continue;
      if (!patternIndex.has(tok)) patternIndex.set(tok, []);
      patternIndex.get(tok).push(re);
    }
  } catch (e) { /* bundled list missing: built-in list still works */ }
  loaded = true;
  return stats();
}
function stats() {
  let patterns = 0;
  for (const v of patternIndex.values()) patterns += v.length;
  return { domains: domains.size, exceptions: exceptions.size, patterns };
}
function hostIn(host, set) {
  const parts = String(host || '').toLowerCase().split('.');
  for (let i = 0; i < parts.length - 1; i++) {
    if (set.has(parts.slice(i).join('.'))) return true;
  }
  return false;
}
/* Returns true when the request should be blocked. pageHost is the
   first-party host; same-site requests are never blocked. */
function shouldBlock(url, pageHost, extraBlock, allow) {
  let u;
  try { u = new URL(url); } catch (e) { return false; }
  const host = u.hostname.toLowerCase();
  if (!host) return false;
  if (allow && hostIn(host, allow)) return false;
  if (hostIn(host, exceptions)) return false;
  const tail = h => String(h || '').split('.').slice(-2).join('.');
  if (pageHost && tail(host) === tail(pageHost)) return false;
  if (hostIn(host, domains)) return true;
  if (extraBlock && hostIn(host, extraBlock)) return true;
  const hay = (u.pathname + u.search).toLowerCase();
  const toks = new Set(hay.split(/[^a-z0-9]+/).filter(t => t.length >= 4));
  for (const tok of toks) {
    const res = patternIndex.get(tok);
    if (!res) continue;
    for (const re of res) if (re.test(hay)) return true;
  }
  return false;
}
module.exports = { loadFilters, shouldBlock, hostIn, stats };
