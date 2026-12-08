// @ts-check
// Instagram posts of a Business or Creator account (the owner must connect it once and give a token).
// Env: PHOTO_IG_TOKEN (long-lived token, "Instagram API with Instagram Login"), optional
// PHOTO_IG_LIMIT (default 100 newest posts). Carousels are expanded; videos are skipped (their cover
// image is imported instead when Instagram gives one). Posts are never edited at the source, so a post
// is imported once; captions are kept for search.
// Note: tokens last 60 days and must be refreshed (GET /refresh_access_token); `site-kit-photo ig-refresh` does it.

/** @type {import("./index.js").Importer} */
export const instagram = {
  name: "instagram",
  label: "Instagram",
  configured: (env) => !!env.PHOTO_IG_TOKEN,
  async list(env, f) {
    const token = encodeURIComponent(String(env.PHOTO_IG_TOKEN));
    const limit = Number(env.PHOTO_IG_LIMIT || 100);
    const fields = "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,children{id,media_type,media_url,thumbnail_url}";
    let url = `https://graph.instagram.com/me/media?fields=${encodeURIComponent(fields)}&limit=50&access_token=${token}`;
    /** @type {import("./index.js").SourcePhoto[]} */
    const out = [];
    let posts = 0;
    while (url && posts < limit) {
      const r = await f(url);
      const j = await r.json();
      if (!r.ok) throw new Error(`Instagram ${r.status}: ${j?.error?.message || ""}`);
      for (const m of j.data || []) {
        if (posts++ >= limit) break;
        const parts = m.media_type === "CAROUSEL_ALBUM" ? (m.children?.data || []) : [m];
        parts.forEach((/** @type {any} */ p, /** @type {number} */ i) => {
          const img = p.media_type === "VIDEO" ? p.thumbnail_url : p.media_url;
          if (!img) return;
          out.push({ sourceId: parts.length > 1 ? `${m.id}-${i + 1}` : m.id, url: img, updatedAt: m.timestamp || "", caption: m.caption || "", sourceUrl: m.permalink || "" });
        });
      }
      url = j.paging?.next || "";
    }
    return out;
  },
};

/** Refresh a long-lived token (valid 60 days; refresh any time after 24 h). Returns the new token. */
export async function refreshInstagramToken(/** @type {string} */ token, f = globalThis.fetch) {
  const r = await f(`https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(token)}`);
  const j = await r.json();
  if (!r.ok) throw new Error(`refresh failed ${r.status}: ${j?.error?.message || ""}`);
  return { token: j.access_token, expiresIn: j.expires_in };
}
