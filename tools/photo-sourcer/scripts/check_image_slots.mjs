#!/usr/bin/env node
/**
 * check_image_slots.mjs — Pass 2 advisory (decision #3).
 *
 * Compares a fresh scan of the repo against the committed image-slots.lock.json
 * and prints an advisory: image slots that are NEW, have CHANGED surrounding copy
 * (heading/alt — photo may be stale), or were REMOVED. Pure Node, no deps.
 *
 * Wire into Netlify as a NON-FAILING build step and/or a local pre-push hook:
 *   package.json:  "scripts": { "images:check": "node scripts/check_image_slots.mjs" }
 *   netlify build: npm run images:check || true   (it already exits 0 regardless)
 *
 * Mirrors scan_repo.py / slotlock.py: same 3 ref-types, same per-file occurrence
 * index, same match_key (file::ref_type::occ) and text_hash = md5(norm(head+" "+alt))[:12].
 * ALWAYS exits 0 — it never blocks a deploy.
 *
 * Usage: node check_image_slots.mjs [--repo .] [--lock image-slots.lock.json] [--json]
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : def; };
const REPO = path.resolve(opt('--repo', '.'));
const asJson = args.includes('--json');

function findLock() {
  const explicit = opt('--lock', '');
  const cands = explicit ? [explicit]
    : ['image-slots.lock.json', 'src/image-slots.lock.json', 'src/content/image-slots.lock.json'];
  for (const c of cands) { const p = path.resolve(REPO, c); if (fs.existsSync(p)) return p; }
  return null;
}

const IMG_EXT = new Set(['.astro', '.html', '.htm', '.jsx', '.tsx', '.vue', '.svelte']);
const CFG_EXT = new Set(['.ts', '.js', '.mjs']);
const MD_EXT = new Set(['.md', '.mdx']);
const SKIP = new Set(['node_modules', '.git', 'dist', '.astro', '__generated__', '.next', 'build', '.cache']);

const RE_IMG = /<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)["'][^>]*?>/gis;
const RE_ALT = /\balt\s*=\s*["']([^"']*)["']/i;
const RE_CFG = /\bimage\s*:\s*["']([^"']+\.(?:jpg|jpeg|png|webp|avif|gif|svg))["']/gi;
const RE_FM = /^\s*(image|photo)\s*:\s*["']?([^"'\n]+)["']?\s*$/gim;

const norm = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
const thash = (s) => crypto.createHash('md5').update(norm(s)).digest('hex').slice(0, 12);

function headOf(text, idx) {
  const pre = text.slice(Math.max(0, idx - 1400), idx);
  let last = null, m;
  const reH = /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi;
  while ((m = reH.exec(pre))) last = m;
  if (last) return last[1].replace(/<[^>]+>/g, ' ').trim();
  let lm = null; const reM = /^\s{0,3}#{1,3}\s+(.+?)\s*$/gm;
  while ((m = reM.exec(pre))) lm = m;
  return lm ? lm[1].trim() : '';
}

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!SKIP.has(e.name)) yield* walk(path.join(dir, e.name)); }
    else yield path.join(dir, e.name);
  }
}

function scan() {
  const cur = {};
  const occ = {};
  const add = (base, ref, idx, image, alt, text) => {
    const k = base + ' ' + ref; occ[k] = (occ[k] || 0) + 1;
    const key = `${base}::${ref}::${occ[k]}`;
    cur[key] = { key, file: base, ref, image, text_hash: thash((headOf(text, idx) + ' ' + (alt || '')).trim()) };
  };
  for (const fp of walk(REPO)) {
    const ext = path.extname(fp).toLowerCase();
    if (!IMG_EXT.has(ext) && !CFG_EXT.has(ext) && !MD_EXT.has(ext)) continue;
    let text; try { text = fs.readFileSync(fp, 'utf8'); } catch { continue; }
    const base = path.relative(REPO, fp).split(path.sep).join('/');
    let m;
    if (IMG_EXT.has(ext)) { RE_IMG.lastIndex = 0; while ((m = RE_IMG.exec(text))) { const am = m[0].match(RE_ALT); add(base, 'hardcoded', m.index, m[1], am ? am[1] : '', text); } }
    if (CFG_EXT.has(ext) || IMG_EXT.has(ext)) { RE_CFG.lastIndex = 0; while ((m = RE_CFG.exec(text))) add(base, 'config', m.index, m[1], '', text); }
    if (MD_EXT.has(ext)) { RE_FM.lastIndex = 0; while ((m = RE_FM.exec(text))) add(base, 'frontmatter', m.index, (m[2] || '').trim(), '', text); }
  }
  return cur;
}

function main() {
  const lockPath = findLock();
  if (!lockPath) {
    console.log('[images:check] no image-slots.lock.json found — skipping advisory (run a placement or scan_repo --lock to create it).');
    process.exit(0);
  }
  let lock; try { lock = JSON.parse(fs.readFileSync(lockPath, 'utf8')); } catch { console.log('[images:check] lock unreadable — skipping.'); process.exit(0); }
  const base = lock.slots || {};
  const cur = scan();
  const added = [], changed = [], removed = [];
  for (const k in cur) {
    if (!(k in base)) added.push(cur[k]);
    else if (base[k].text_hash && cur[k].text_hash !== base[k].text_hash) changed.push(cur[k]);
  }
  for (const k in base) if (!(k in cur)) removed.push(base[k]);

  if (asJson) { console.log(JSON.stringify({ added, changed, removed }, null, 2)); process.exit(0); }

  const n = added.length + changed.length + removed.length;
  console.log(`\n[images:check] advisory vs ${path.relative(REPO, lockPath)} — ${n} item(s). Non-blocking.`);
  if (!n) { console.log('  all image slots match the committed baseline.\n'); process.exit(0); }
  if (added.length) { console.log(`  + ${added.length} NEW slot(s) (no image chosen yet):`); added.forEach(s => console.log(`      ${s.file}  [${s.ref}]  ${s.image}`)); }
  if (changed.length) { console.log(`  ~ ${changed.length} slot(s) with CHANGED copy (photo may be stale - review keywords):`); changed.forEach(s => console.log(`      ${s.file}  [${s.ref}]  ${s.image}`)); }
  if (removed.length) { console.log(`  - ${removed.length} REMOVED slot(s) (gone from repo; Cloudinary asset retained):`); removed.forEach(s => console.log(`      ${s.file}  [${s.ref}]  ${s.slot_id || ''}`)); }
  console.log('  Run the web-photo-sourcer rescan (scan_repo.py --merge) to reconcile in the contact sheet.\n');
  process.exit(0);
}

main();
