// @ts-check
// Two-way sync between the local repo (LocalStore) and Cloudinary (CloudinaryStore).
// Rules (Stephen, 4 Dec): online is the live truth. Per item / per slot, the newer change wins;
// a tie goes to online. Nothing is ever deleted on either side (archive = tag status:archived).
import { nowIso } from "./util.js";

/**
 * @param {import("./local-store.js").LocalStore} local
 * @param {import("../types").Store} remote
 * @param {{download?: boolean, slotIds?: string[], log?: (s:string)=>void}} [o]
 */
export async function syncStores(local, remote, o = {}) {
  const log = o.log || (() => {});
  const st = await local.load();
  const lastSync = st.lastSync || "";
  const rep = { pushedItems: 0, pulledItems: 0, indexedItems: 0, pushedSlots: 0, pulledSlots: 0, conflicts: /** @type {string[]} */ ([]), errors: /** @type {string[]} */ ([]) };

  await local.scanInbox();

  // ---- library ----
  /** @type {Map<string, import("../types").LibraryItem>} */
  const R = new Map();
  let cursor;
  do {
    const page = await remote.listLibrary({ limit: 500, cursor });
    for (const it of page.items) R.set(it.id, it);
    cursor = page.next;
  } while (cursor);
  const L = new Map(Object.entries(st.library));

  for (const [id, e] of L) {
    const r = R.get(id);
    const lNewer = !r || String(e.updatedAt) > String(r.updatedAt);
    if (lNewer && e.file) {
      try {
        await remote.putItem({ id, bytes: await local.itemBytes(id), filename: e.file, tags: e.tags, ctx: stripLocal(e.ctx), updatedAt: e.updatedAt });
        rep.pushedItems++; log(`↑ ${id}`);
      } catch (err) { rep.errors.push(`push ${id}: ${/** @type {Error} */ (err).message}`); }
    }
  }
  for (const [id, r] of R) {
    const e = L.get(id);
    const remoteNewer = !e || String(r.updatedAt) > String(e.updatedAt);
    const wantFile = o.download && !(e && e.file && !remoteNewer);
    if (!remoteNewer && !wantFile) continue;
    try {
      if (wantFile) { await local.putItem({ id, bytes: await remote.itemBytes(id), tags: r.tags, ctx: r.ctx, updatedAt: r.updatedAt }); rep.pulledItems++; log(`↓ ${id}`); }
      else { await local.putIndexOnly(r); rep.indexedItems++; }
    } catch (err) { rep.errors.push(`pull ${id}: ${/** @type {Error} */ (err).message}`); }
  }

  // ---- slots ----
  const RS = await remote.listSlotStates();
  const LS = await local.listSlotStates();
  const ids = new Set([...(o.slotIds || []), ...Object.keys(RS), ...Object.keys(LS)]);
  for (const id of ids) {
    const l = LS[id], r = RS[id];
    if (!l && !r) continue;
    if (l && r && l.sourceId === r.sourceId && l.assignedAt === r.assignedAt) continue;
    const both = l && r && l.assignedAt > lastSync && r.assignedAt > lastSync && l.sourceId !== r.sourceId;
    const localWins = l && (!r || String(l.assignedAt) > String(r.assignedAt));
    if (both) rep.conflicts.push(`${id}: local ${l.sourceId} @${l.assignedAt} vs online ${r.sourceId} @${r.assignedAt} → ${localWins ? "local" : "online"} kept`);
    try {
      if (localWins) { await remote.assign(id, l.sourceId, { by: l.assignedBy, at: l.assignedAt, hist: l.hist, sourceVer: l.sourceVer }); rep.pushedSlots++; log(`↑ slot ${id}`); }
      else { await local.setSlotState(id, r); rep.pulledSlots++; log(`↓ slot ${id}`); }
    } catch (err) { rep.errors.push(`slot ${id}: ${/** @type {Error} */ (err).message}`); }
  }

  if (!rep.errors.length) { const s = await local.load(); s.lastSync = nowIso(); await local.save(); }
  return rep;
}

function stripLocal(/** @type {Record<string,string>} */ ctx = {}) {
  const { sha1, ...rest } = ctx;
  return { ...rest, ...(sha1 ? { sha1 } : {}) };
}
