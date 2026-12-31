'use strict';
/* OMA-Browser v36 — Ghostery adblocker engine (@ghostery/adblocker-electron,
 * MPL-2.0) embedded as the Shield engine, replacing the v22-v35 home-grown
 * domain/pattern matcher (filters.js).
 *
 * Memory (v35 intent kept): this module is required at boot but the
 * Ghostery engine itself is only loaded on first shield use, so a
 * shield-off launch never holds it. First use deserializes the bundled
 * serialized engine snapshot (or the userData cache after an update)
 * instead of parsing ~75k filter lines.
 *
 * Updates: each list is refreshed when its own declared expiry passes
 * (the list's "! Expires:" header, or HTTP Cache-Control max-age when
 * the list declares none). No fixed update period is hard-coded here.
 * Lists with no declared expiry (archived uBlock yearly lists) are
 * refreshed only by a new app snapshot. A failed update keeps the old
 * list and is retried on next launch; the engine never blocks on it.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const LISTS = [
  { name: 'easylist', title: 'EasyList', url: 'https://easylist.to/easylist/easylist.txt' },
  { name: 'easyprivacy', title: 'EasyPrivacy', url: 'https://easylist.to/easylist/easyprivacy.txt' },
  { name: 'peter-lowe', title: "Peter Lowe's Ad and tracking server list", url: 'https://pgl.yoyo.org/adservers/serverlist.php?hostformat=adblockplus&showintro=0&mimetype=plaintext' },
  { name: 'ubo-badware', title: 'uBlock filters – Badware risks', url: 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/badware.txt' },
  { name: 'ubo-filters-2020', title: 'uBlock filters (2020)', url: 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/filters-2020.txt' },
  { name: 'ubo-filters-2021', title: 'uBlock filters (2021)', url: 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/filters-2021.txt' },
  { name: 'ubo-filters-2022', title: 'uBlock filters (2022)', url: 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/filters-2022.txt' },
  { name: 'ubo-filters-2023', title: 'uBlock filters (2023)', url: 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/filters-2023.txt' },
  { name: 'ubo-filters-2024', title: 'uBlock filters (2024)', url: 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/filters-2024.txt' },
  { name: 'ubo-filters-2025', title: 'uBlock filters (2025)', url: 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/filters-2025.txt' },
  { name: 'ubo-filters', title: 'uBlock filters', url: 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/filters.txt' },
  { name: 'ubo-quick-fixes', title: 'uBlock filters – Quick fixes', url: 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/quick-fixes.txt' },
  { name: 'ubo-resource-abuse', title: 'uBlock filters – Resource abuse', url: 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/resource-abuse.txt' },
  { name: 'ubo-unbreak', title: 'uBlock filters – Unbreak', url: 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/unbreak.txt' },
  { name: 'ubo-privacy', title: 'uBlock filters – Privacy', url: 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/privacy.txt' },
];
const RESOURCES_URL = 'https://raw.githubusercontent.com/ghostery/adblocker/master/packages/adblocker/assets/ublock-origin/resources.json';
const ENGINE_CONFIG = {
  loadNetworkFilters: true,
  loadCosmeticFilters: true,
  loadCSPFilters: true,
  loadExceptionFilters: true,
  loadGenericCosmeticsFilters: true,
  enableMutationObserver: true,
  guessRequestTypeFromUrl: true,
};

function parseExpiresMs(text) {
  const m = String(text || '').slice(0, 4096)
    .match(/^!\s*Expires:\s*(\d+(?:\.\d+)?)\s*(hour|day|week)s?/im);
  if (!m) return null;
  const n = parseFloat(m[1]);
  const unit = { hour: 3600e3, day: 86400e3, week: 604800e3 }[m[2].toLowerCase()];
  return Math.round(n * unit);
}
function parseCacheControlMs(header) {
  const m = String(header || '').match(/max-age=(\d+)/i);
  return m ? Number(m[1]) * 1000 : null;
}
function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}
function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return null; }
}
function writeFileAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

class Shield {
  constructor(opts) {
    this.snapshotDir = opts.snapshotDir;
    this.stateDir = opts.stateDir; // <userData>/shield
    this.fetchImpl = opts.fetchImpl || ((url, init) => fetch(url, init));
    this.now = opts.now || (() => Date.now());
    this.log = opts.log || (() => {});
    this.engine = null;
    this.ghostery = null; // lazily required module
    this.state = null; // { lists: {name: entry}, resources: entry }
    this.updating = null;
    this.updateTimer = null;
    this.attemptedThisLaunch = false;
  }

  bundledManifest() {
    return readJson(path.join(this.snapshotDir, 'manifest.json')) || { lists: {}, resources: null };
  }
  loadState() {
    if (this.state) return this.state;
    const stored = readJson(path.join(this.stateDir, 'lists-state.json'));
    const bundled = this.bundledManifest();
    const lists = {};
    for (const def of LISTS) {
      const b = (bundled.lists || {})[def.name] || {};
      const s = stored && stored.lists ? stored.lists[def.name] : null;
      // A stored list only wins when it is at least as new as the
      // bundled snapshot (an app update may ship fresher lists).
      lists[def.name] = (s && (s.fetchedAt || 0) >= (b.fetchedAt || 0))
        ? { ...def, ...s, source: 'stored' }
        : { ...def, ...b, source: 'bundled' };
    }
    const bRes = bundled.resources || {};
    const sRes = stored ? stored.resources : null;
    const resources = (sRes && (sRes.fetchedAt || 0) >= (bRes.fetchedAt || 0))
      ? { ...sRes, source: 'stored' } : { ...bRes, source: 'bundled' };
    this.state = { lists, resources };
    return this.state;
  }
  saveState() {
    const out = { lists: {}, resources: this.state.resources };
    for (const def of LISTS) {
      const e = this.state.lists[def.name];
      if (e.source === 'stored') out.lists[def.name] = e;
    }
    try {
      writeFileAtomic(path.join(this.stateDir, 'lists-state.json'),
        JSON.stringify(out, null, 2));
    } catch (e) { this.log(`shield state save failed: ${e.message}`); }
  }
  listText(entry) {
    const file = entry.source === 'stored'
      ? path.join(this.stateDir, 'lists', entry.name + '.txt.gz')
      : path.join(this.snapshotDir, entry.name + '.txt.gz');
    return zlib.gunzipSync(fs.readFileSync(file)).toString('utf8');
  }
  resourcesText() {
    const entry = this.state.resources;
    const file = entry && entry.source === 'stored'
      ? path.join(this.stateDir, 'resources.json.gz')
      : path.join(this.snapshotDir, 'resources.json.gz');
    return zlib.gunzipSync(fs.readFileSync(file)).toString('utf8');
  }
  cacheKey() {
    const parts = LISTS.map(d => {
      const e = this.state.lists[d.name];
      return `${d.name}:${e.sha256 || ''}`;
    });
    parts.push(`resources:${(this.state.resources || {}).sha256 || ''}`);
    parts.push(`config:${JSON.stringify(ENGINE_CONFIG)}`);
    try {
      parts.push(`ghostery:${require('@ghostery/adblocker-electron/package.json').version}`);
    } catch (e) { /* version unknown: key still covers lists */ }
    return sha256(Buffer.from(parts.join('|')));
  }
  buildEngine() {
    const { ElectronBlocker } = this.ghostery;
    const text = LISTS.map(d => this.listText(this.state.lists[d.name])).join('\n');
    const engine = ElectronBlocker.parse(text, ENGINE_CONFIG);
    try {
      const resources = this.resourcesText();
      engine.updateResources(resources, sha256(Buffer.from(resources)));
    } catch (e) { this.log(`shield resources load failed: ${e.message}`); }
    return engine;
  }
  saveEngineCache(engine) {
    try {
      writeFileAtomic(path.join(this.stateDir, 'engine.bin'),
        Buffer.from(engine.serialize()));
      writeFileAtomic(path.join(this.stateDir, 'engine-meta.json'),
        JSON.stringify({ key: this.cacheKey() }));
    } catch (e) { this.log(`shield engine cache save failed: ${e.message}`); }
  }
  /* Load the engine on first shield use. Synchronous so the first
     request can be decided; the bundled serialized snapshot keeps
     this to a deserialize, not a full parse. */
  ensureEngine() {
    if (this.engine) return this.engine;
    this.loadState();
    if (!this.ghostery) this.ghostery = require('@ghostery/adblocker-electron');
    const { ElectronBlocker } = this.ghostery;
    const key = this.cacheKey();
    const meta = readJson(path.join(this.stateDir, 'engine-meta.json'));
    try {
      if (meta && meta.key === key) {
        this.engine = ElectronBlocker.deserialize(
          fs.readFileSync(path.join(this.stateDir, 'engine.bin')));
        this.log('shield engine loaded from serialized cache');
      }
    } catch (e) { this.log(`shield engine cache unusable, rebuilding: ${e.message}`); }
    if (!this.engine) {
      try {
        const bundledMeta = readJson(path.join(this.snapshotDir, 'engine-meta.json'));
        if (bundledMeta && bundledMeta.key === key) {
          this.engine = ElectronBlocker.deserialize(zlib.gunzipSync(
            fs.readFileSync(path.join(this.snapshotDir, 'engine.bin.gz'))));
          this.log('shield engine loaded from bundled snapshot');
        }
      } catch (e) { this.log(`shield bundled engine unusable, rebuilding: ${e.message}`); }
    }
    if (!this.engine) {
      this.engine = this.buildEngine();
      this.log('shield engine built from filter lists');
      this.saveEngineCache(this.engine);
    }
    this.scheduleUpdate();
    return this.engine;
  }
  dueLists(at) {
    this.loadState();
    return LISTS.map(d => this.state.lists[d.name]).filter(e =>
      e.expiresMs != null && at >= (e.fetchedAt || 0) + e.expiresMs);
  }
  nextExpiry(at) {
    this.loadState();
    let next = null;
    for (const def of LISTS) {
      const e = this.state.lists[def.name];
      if (e.expiresMs == null) continue;
      const due = (e.fetchedAt || 0) + e.expiresMs;
      if (due > at && (next === null || due < next)) next = due;
    }
    return next;
  }
  scheduleUpdate() {
    if (this.updateTimer) { clearTimeout(this.updateTimer); this.updateTimer = null; }
    const at = this.now();
    const due = this.dueLists(at);
    if (due.length && !this.attemptedThisLaunch) {
      // Expired lists refresh in the background; blocking keeps
      // working with the current engine meanwhile.
      this.updateLists().catch(e => this.log(`shield update failed: ${e.message}`));
      return;
    }
    const next = this.nextExpiry(at);
    if (next !== null) {
      this.updateTimer = setTimeout(() => {
        this.attemptedThisLaunch = false;
        this.scheduleUpdate();
      }, Math.min(next - at, 2147483647));
      if (this.updateTimer.unref) this.updateTimer.unref();
    }
  }
  async fetchText(url, entry) {
    const headers = {};
    if (entry && entry.etag) headers['If-None-Match'] = entry.etag;
    if (entry && entry.lastModified) headers['If-Modified-Since'] = entry.lastModified;
    let lastErr;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await this.fetchImpl(url, { headers, redirect: 'follow' });
        if (res.status === 304) return { notModified: true };
        if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
        return {
          text: await res.text(),
          etag: res.headers && res.headers.get ? res.headers.get('etag') : null,
          lastModified: res.headers && res.headers.get ? res.headers.get('last-modified') : null,
          cacheControl: res.headers && res.headers.get ? res.headers.get('cache-control') : null,
        };
      } catch (e) { lastErr = e; }
    }
    throw lastErr;
  }
  async updateLists() {
    if (this.updating) return this.updating;
    this.attemptedThisLaunch = true;
    this.updating = (async () => {
      const due = this.dueLists(this.now());
      if (!due.length) return { updated: [], failed: [] };
      const updated = [];
      const failed = [];
      for (const entry of due) {
        try {
          const got = await this.fetchText(entry.url, entry);
          if (got.notModified) {
            entry.fetchedAt = this.now();
            updated.push(entry.name + ' (unchanged)');
            continue;
          }
          if (!got.text || got.text.length < 1000
              || !/^[!#\[]|^\|\||^@@/m.test(got.text)) {
            throw new Error('downloaded list does not look like a filter list');
          }
          writeFileAtomic(
            path.join(this.stateDir, 'lists', entry.name + '.txt.gz'),
            zlib.gzipSync(Buffer.from(got.text)));
          entry.source = 'stored';
          entry.fetchedAt = this.now();
          entry.expiresMs = parseExpiresMs(got.text)
            ?? parseCacheControlMs(got.cacheControl) ?? entry.expiresMs;
          entry.etag = got.etag || null;
          entry.lastModified = got.lastModified || null;
          entry.sha256 = sha256(Buffer.from(got.text));
          entry.bytes = Buffer.byteLength(got.text);
          updated.push(entry.name);
        } catch (e) {
          failed.push(entry.name);
          this.log(`shield list update failed (${entry.name}, keeping old): ${e.message}`);
        }
      }
      if (updated.length) {
        // Scriptlet/redirect resources refresh together with lists;
        // failure keeps the previous resources.
        try {
          const got = await this.fetchText(RESOURCES_URL, this.state.resources);
          if (!got.notModified && got.text) {
            JSON.parse(got.text);
            writeFileAtomic(path.join(this.stateDir, 'resources.json.gz'),
              zlib.gzipSync(Buffer.from(got.text)));
            this.state.resources = {
              source: 'stored', fetchedAt: this.now(),
              etag: got.etag || null, lastModified: got.lastModified || null,
              sha256: sha256(Buffer.from(got.text)),
            };
          }
        } catch (e) {
          this.log(`shield resources update failed (keeping old): ${e.message}`);
        }
        this.saveState();
        if (this.engine) {
          this.engine = this.buildEngine();
          this.saveEngineCache(this.engine);
          this.log(`shield lists updated: ${updated.join(', ')}`);
        }
      }
      this.scheduleUpdate();
      return { updated, failed };
    })();
    try { return await this.updating; } finally { this.updating = null; }
  }
  /* Decide one Electron onBeforeRequest. Returns
     {cancel:true} / {redirectURL} / null (allow). */
  matchRequest(details) {
    const engine = this.ensureEngine();
    if (details.resourceType === 'mainFrame') return null;
    const request = this.ghostery.fromElectronDetails(details);
    if (engine.config.guessRequestTypeFromUrl && request.type === 'other') {
      request.guessTypeOfRequest();
    }
    const { redirect, match } = engine.match(request);
    if (redirect) return { redirectURL: redirect.dataUrl };
    if (match) return { cancel: true };
    return null;
  }
  cspDirectives(details) {
    if (!this.engine) return undefined;
    try {
      return this.engine.getCSPDirectives(
        this.ghostery.fromElectronDetails(details));
    } catch (e) { return undefined; }
  }
  stats() {
    this.loadState();
    const entries = LISTS.map(d => this.state.lists[d.name]);
    return {
      engine: 'ghostery',
      lists: entries.length,
      listNames: entries.map(e => e.title),
      bytes: entries.reduce((a, e) => a + (e.bytes || 0), 0),
      updatedAt: Math.max(...entries.map(e => e.fetchedAt || 0)),
      nextExpiry: this.nextExpiry(this.now()),
      loaded: !!this.engine,
    };
  }
}

module.exports = { Shield, LISTS, RESOURCES_URL, ENGINE_CONFIG, parseExpiresMs, parseCacheControlMs };
