'use strict';
/* Regenerate the bundled offline Shield snapshot (shield-lists/):
 * downloads every list in shield.js LISTS plus the uBlock scriptlet
 * resources, writes <name>.txt.gz + manifest.json (fetchedAt, declared
 * Expires, sha256) and a serialized Ghostery engine (engine.bin.gz)
 * whose cache key matches shield.js cacheKey() for these lists.
 * Run after `npm install`:  node tools/update-shield-snapshot.js
 * This is a build-time tool; the app itself updates lists at runtime
 * when their declared expiry passes (see shield.js). */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { LISTS, RESOURCES_URL, ENGINE_CONFIG, parseExpiresMs, parseCacheControlMs } =
  require('../shield');

const outDir = path.join(__dirname, '..', 'shield-lists');
const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');

async function get(url) {
  let lastErr;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url, { redirect: 'follow' });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return {
        text: await res.text(),
        etag: res.headers.get('etag'),
        lastModified: res.headers.get('last-modified'),
        cacheControl: res.headers.get('cache-control'),
      };
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const manifest = { generatedAt: Date.now(), lists: {}, resources: null };
  const texts = [];
  for (const def of LISTS) {
    const got = await get(def.url);
    if (!got.text || got.text.length < 1000) {
      throw new Error(`suspiciously small list: ${def.name}`);
    }
    fs.writeFileSync(path.join(outDir, def.name + '.txt.gz'),
      zlib.gzipSync(Buffer.from(got.text), { level: 9 }));
    manifest.lists[def.name] = {
      title: def.title, url: def.url, fetchedAt: Date.now(),
      expiresMs: parseExpiresMs(got.text) ?? parseCacheControlMs(got.cacheControl),
      etag: got.etag, lastModified: got.lastModified,
      sha256: sha256(Buffer.from(got.text)), bytes: Buffer.byteLength(got.text),
    };
    texts.push(got.text);
    console.log(def.name, manifest.lists[def.name].bytes,
      'expiresMs', manifest.lists[def.name].expiresMs);
  }
  const res = await get(RESOURCES_URL);
  JSON.parse(res.text);
  fs.writeFileSync(path.join(outDir, 'resources.json.gz'),
    zlib.gzipSync(Buffer.from(res.text), { level: 9 }));
  manifest.resources = {
    fetchedAt: Date.now(), etag: res.etag, lastModified: res.lastModified,
    sha256: sha256(Buffer.from(res.text)), bytes: Buffer.byteLength(res.text),
  };
  fs.writeFileSync(path.join(outDir, 'manifest.json'),
    JSON.stringify(manifest, null, 2));

  const { ElectronBlocker } = require('@ghostery/adblocker-electron');
  const engine = ElectronBlocker.parse(texts.join('\n'), ENGINE_CONFIG);
  engine.updateResources(res.text, sha256(Buffer.from(res.text)));
  fs.writeFileSync(path.join(outDir, 'engine.bin.gz'),
    zlib.gzipSync(Buffer.from(engine.serialize()), { level: 9 }));
  // Same key formula as Shield.cacheKey() for the bundled state.
  const parts = LISTS.map(d => `${d.name}:${manifest.lists[d.name].sha256}`);
  parts.push(`resources:${manifest.resources.sha256}`);
  parts.push(`config:${JSON.stringify(ENGINE_CONFIG)}`);
  parts.push(`ghostery:${require('@ghostery/adblocker-electron/package.json').version}`);
  fs.writeFileSync(path.join(outDir, 'engine-meta.json'),
    JSON.stringify({ key: sha256(Buffer.from(parts.join('|'))) }, null, 2));
  console.log('snapshot written to', outDir);
})().catch(e => { console.error(e); process.exit(1); });
