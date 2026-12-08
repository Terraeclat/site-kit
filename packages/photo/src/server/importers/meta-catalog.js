// @ts-check
// WhatsApp / Facebook / Instagram Shop catalogue, ONLY when it lives in Meta Commerce Manager.
// Env: PHOTO_META_CATALOG_ID + PHOTO_META_TOKEN (system-user token with catalog_management).
// A catalogue built inside the WhatsApp Business phone app has no API: export it by hand
// (share each product, or drop the photos into the Drive folder) instead.
// Product codes (retailer_id) are kept: they are what the basket → WhatsApp order should quote.

/** @type {import("./index.js").Importer} */
export const metaCatalog = {
  name: "catalog",
  label: "WhatsApp/Meta catalogue",
  configured: (env) => !!(env.PHOTO_META_CATALOG_ID && env.PHOTO_META_TOKEN),
  async list(env, f) {
    const fields = "id,retailer_id,name,image_url,additional_image_urls,url";
    let url = `https://graph.facebook.com/${encodeURIComponent(String(env.PHOTO_META_CATALOG_ID))}/products?fields=${encodeURIComponent(fields)}&limit=100&access_token=${encodeURIComponent(String(env.PHOTO_META_TOKEN))}`;
    /** @type {import("./index.js").SourcePhoto[]} */
    const out = [];
    while (url) {
      const r = await f(url);
      const j = await r.json();
      if (!r.ok) throw new Error(`Meta catalogue ${r.status}: ${j?.error?.message || ""}`);
      for (const p of j.data || []) {
        const imgs = [p.image_url, ...(p.additional_image_urls || [])].filter(Boolean);
        imgs.forEach((/** @type {string} */ u, /** @type {number} */ i) => out.push({
          sourceId: `${p.retailer_id || p.id}${i ? `-${i + 1}` : ""}`,
          url: u,
          // The image URL changes when the product photo changes: use it as the version marker.
          updatedAt: u.replace(/[?#].*$/, "").slice(-80),
          caption: `${p.name || ""}${p.retailer_id ? ` [${p.retailer_id}]` : ""}`,
          sourceUrl: p.url || "",
        }));
      }
      url = j.paging?.next || "";
    }
    return out;
  },
};
