// Story layouts (1080 x 1920). The renderer is src/admin/browser/render.js; layouts A-D come from the
// MOBA review-stories test (make_stories.py v2). Every photo is framed whole, never cropped.
export const TEMPLATES = [
  { id: "A", name: "Photo top", note: "Centred photo, review below" },
  { id: "B", name: "Quote first", note: "Review on top, photo bottom-left" },
  { id: "C", name: "Polaroid", note: "Tilted photo on a tinted background" },
  { id: "D", name: "Big quote", note: "Quote mark, photo right on an accent block" },
];

// Brand defaults per site; editable in Settings (stored as config/brand).
export const DEFAULT_BRAND = {
  name: "moba", tagline: "handmade sausages",
  bg: "#f7f2ea", tint: "#f3e1d6", ink: "#1f1b17", mute: "#6d655c", accent: "#d6452d", line: "#e6ddd0",
  gold: "#e8a317", button: "#25d366", buttonInk: "#06330f",
  rating: "4.9", ratingLabel: "56 GOOGLE REVIEWS",
  serif: "Gelasio", sans: "Lato",
};
