// Default image adapter: Cloudinary delivery URLs, no SDK. Build once per site:
//   import { cloudinaryUrl } from "@site-kit/hero/cloudinary";
//   export const imageUrl = cloudinaryUrl("my-cloud-name");
// Sends f_auto + q_auto, then w, h, c_fill, g_auto — the same URLs Noob District's cld() built.
import type { ImageUrlFn } from "./types";

export interface CloudinaryOptions {
  crop?: string;     // default "fill"
  gravity?: string;  // default "auto"
  quality?: string | number; // default "auto"
}

export function cloudinaryUrl(cloudName: string, opts: CloudinaryOptions = {}): ImageUrlFn {
  const base = `https://res.cloudinary.com/${cloudName}/image/upload`;
  const { crop = "fill", gravity = "auto", quality = "auto" } = opts;
  return (publicId, { w, h }) => {
    const t = ["f_auto", `q_${quality}`];
    if (w) t.push(`w_${w}`);
    if (h) t.push(`h_${h}`);
    if (w || h) t.push(`c_${crop}`);
    if (gravity) t.push(`g_${gravity}`);
    return `${base}/${t.join(",")}/${String(publicId).replace(/^\/+/, "")}`;
  };
}
