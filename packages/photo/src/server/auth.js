// @ts-check
// Admin login: one password per site (env PHOTO_ADMIN_PASSWORD), session cookie signed with
// PHOTO_ADMIN_SECRET (HMAC-SHA256), HttpOnly + Secure + SameSite=Strict, 7 days.
// Writes also need the header x-photo-admin: 1 (a cross-site form cannot send it).
import { hmac, safeEqual } from "./util.js";

export const COOKIE = "photo_admin";
const WEEK = 7 * 24 * 3600;

export function makeAuth(/** @type {{password?:string, secret?:string, disabled?:boolean, secure?:boolean}} */ o) {
  const ready = !!(o.password && o.secret && o.secret.length >= 16);
  return {
    disabled: !!o.disabled,
    ready,
    checkPassword: (/** @type {string} */ p) => ready && safeEqual(String(p || ""), String(o.password)),
    issue(now = Date.now()) {
      const exp = Math.floor(now / 1000) + WEEK;
      const v = `${exp}.${hmac(String(o.secret), `photo-admin:${exp}`)}`;
      return `${COOKIE}=${v}; Path=/; Max-Age=${WEEK}; HttpOnly; SameSite=Strict${o.secure === false ? "" : "; Secure"}`;
    },
    clear: () => `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict${o.secure === false ? "" : "; Secure"}`,
    verify(/** @type {Request} */ req, now = Date.now()) {
      if (o.disabled) return true;
      if (!ready) return false;
      const m = new RegExp(`(?:^|;\\s*)${COOKIE}=(\\d+)\\.([\\w-]+)`).exec(req.headers.get("cookie") || "");
      if (!m) return false;
      const exp = Number(m[1]);
      if (exp * 1000 < now) return false;
      return safeEqual(m[2], hmac(String(o.secret), `photo-admin:${exp}`));
    },
  };
}
