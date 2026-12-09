/* ──────────────────────────────────────────────────────────────────────────
   Public service catalogue (landing page menu, cart, hero chips, contact form)

   Keep priced services in sync with backend/app/Support/ServiceCatalog.php:
   the cart hands services to the booking form BY NAME, so every priced
   service here must exist in the `services` table with exactly this name.
   Services with `price: null` are "price on request" (asked via WhatsApp) and
   are not booked online.

   Photos: Unsplash (free Unsplash License), each checked against its name.
─────────────────────────────────────────────────────────────────────────── */

/** Unsplash photo URL in the format used across the app. */
export const unsplash = (id, { w = 800, h = 600, crop = "entropy" } = {}) =>
  `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&crop=${crop}&w=${w}&h=${h}&q=75`;

/** 60 → "1 hr", 90 → "1.5 hrs", 30 → "30 min". */
export const durationLabel = (min) => {
  const m = Number(min) || 0;
  if (m < 60) return `${m} min`;
  const h = m / 60;
  return `${Number.isInteger(h) ? h : h.toFixed(1)} ${h === 1 ? "hr" : "hrs"}`;
};

const item = (name, price, minutes, photo, desc, extra = {}) => ({
  name,
  price,
  minutes,
  dur: durationLabel(minutes),
  img: unsplash(photo, extra.crop ? { crop: extra.crop } : undefined),
  thumb: unsplash(photo, { w: 160, h: 160, ...(extra.crop ? { crop: extra.crop } : {}) }),
  desc,
  popular: Boolean(extra.popular),
});

export const SERVICE_CATALOG = {
  massage: {
    label: "Massage Therapy",
    dbCategory: "Massage Therapy",
    short: "Massage",
    icon: "💆",
    note: "From ₱749 · 60–90 min sessions",
    list: [
      item("Swedish Massage", 749, 60, "1639162906614-0603b0ae95fd", "Classic full-body massage with long, gliding strokes to melt everyday tension.", { popular: true }),
      item("Deep Tissue Massage", 849, 60, "1741522509438-a120c0bb5e88", "Firm, slow pressure that reaches deep muscle layers and chronic tightness.", { popular: true }),
      item("Traditional Massage", 749, 60, "1745327883508-b6cd32e5dde5", "Balanced, moderate-pressure massage for everyday relaxation and recovery."),
      item("Thai Massage", 849, 60, "1775133262667-316bd4d9e5b5", "Assisted stretching and acupressure to restore flexibility and energy flow."),
      item("Post Natal Massage", 899, 60, "1519824145371-296894a0daa9", "Gentle restorative therapy supporting mothers as they recover after childbirth."),
      item("Hard Massage", 849, 60, "1591343395082-e120087004b4", "Intense, focused pressure for stubborn knots and severe stiffness."),
      item("Ventosa w/ Massage", 999, 60, "1598555748505-ccca0d9b9f7b", "Cupping therapy paired with a relaxing massage to ease muscles and boost circulation."),
      item("Lymphatic Massage", 999, 60, "1712638932314-e2b185ca0930", "Light, rhythmic drainage strokes that reduce puffiness and support circulation."),
      item("Pre-Natal Massage", 899, 60, "1711313532327-2f47602eb6ba", "Safe, side-lying massage that relieves back and leg strain for expecting mothers."),
      item("Body Scrub / Massage", 999, 90, "1627435600376-3135aa112b47", "Exfoliating body scrub followed by a full-body massage for soft, renewed skin."),
      item("Couple Massage", 999, 60, "1595871151608-bc7abd1caca3", "Side-by-side massage for two, shared in one private treatment room."),
    ],
  },
  spa: {
    label: "Spa & Facial",
    dbCategory: "Spa & Facial",
    short: "Spa",
    icon: "🌸",
    note: "From ₱499 · massages, facials & skin care",
    list: [
      item("Hot Stone Massage", 1199, 90, "1600334129128-685c5582fd35", "Smooth, heated basalt stones and slow strokes warm and loosen tight muscles.", { popular: true }),
      item("Aromatherapy Massage", 899, 60, "1573461160327-b450ce3d8e7f", "Gentle full-body massage with calming essential oils chosen for your mood."),
      item("Head, Neck & Shoulder Massage", 499, 30, "1596178060671-7a80dc8059ea", "Quick, focused relief for desk tension in the scalp, neck and shoulders."),
      item("Relaxing Face Massage", 499, 30, "1512290923902-8a9f81dc236c", "Soothing facial massage that relaxes the jaw and brow and leaves skin glowing."),
      item("Classic Facial", 799, 60, "1616394584738-fc6e612e71b9", "Cleanse, gentle exfoliation, mask and moisturiser for fresh, balanced skin.", { popular: true }),
      item("Detox Clay Facial", 899, 60, "1570172619644-dfd03ed5d881", "Purifying clay mask that draws out oil and impurities for clearer-looking skin."),
      item("Deep Cleansing Facial", 999, 60, "1552693673-1bf958298935", "Steam, extractions and a clarifying mask to unclog pores and refine skin."),
      item("Vitamin C Brightening Facial", 999, 60, "1505944270255-72b8c68c6a70", "Vitamin C serum and mask to brighten dull skin and even out its tone."),
    ],
  },
  nails: {
    label: "Nail Care",
    dbCategory: "Nail Care",
    short: "Nails",
    icon: "💅",
    note: "From ₱299 · polish, gel & extensions",
    list: [
      item("Manicure", 299, 30, "1690749138086-7422f71dc159", "Shaping, cuticle care and your choice of classic polish.", { popular: true }),
      item("Pedicure", 299, 30, "1664643411326-6c589531be3c", "Warm soak, scrub, shaping and polish for clean, happy feet.", { popular: true }),
      item("Regular Nails (Mani & Pedi)", 399, 60, "1693776529070-2cdea397595b", "Classic manicure and pedicure together in one relaxing visit."),
      item("Manigel", 699, 60, "1632345031435-8727f6897d53", "Gel manicure cured under LED light for a glossy, chip-resistant finish."),
      item("Pedigel", 699, 60, "1662132090867-57a37fa1edf8", "Long-wear gel pedicure that stays fresh and shiny for weeks."),
      item("Gel Nails (Mani & Pedi)", 1199, 90, "1612887390768-fb02affea7a6", "Full gel manicure and pedicure package for hands and feet."),
      item("ManePedi Foot Spa", 799, 60, "1519415510236-718bdfcd89c8", "Manicure, pedicure and a soothing foot spa soak in one session."),
      item("Nails Extension", 1499, 120, "1770210257340-dc2b0f44642a", "Full set of durable extensions shaped for a natural, elegant length."),
      item("Nails Extension with Design", 1699, 150, "1754799670410-b282791342c3", "Extensions finished with custom hand-painted nail art."),
      item("Nails Extension Package", 1999, 180, "1777287216954-2b4b22bb6bf2", "Extensions, custom art and cuticle hydration in one complete set."),
    ],
  },
  other: {
    label: "Beauty & Wellness",
    dbCategory: "Beauty & Wellness",
    short: "Beauty",
    icon: "✨",
    note: "Price on request · message us anytime",
    list: [
      item("Eyelash Extensions", null, 90, "1589710751893-f9a6770ad71b", "Lightweight individual lashes for a fuller, longer, natural look.", { popular: true }),
      item("Eyebrow Threading", null, 15, "1790244342917-b08f24662dde", "Precise threading that cleanly shapes and defines your brows."),
      item("Foot Spa", null, 45, "1577117633143-a2437fb9bdda", "Warm foot soak, scrub and moisturising wrap for tired feet."),
      item("Paraffin Treatment (Hand & Foot)", null, 45, "1611073615830-9f76902c10fe", "Warm paraffin dip that deeply hydrates dry hands and feet."),
      item("Ear Wax Candling", null, 30, "1674812709785-9497062872d0", "Calming ear candling session for warmth and a sense of lightness."),
      item("Under Arm Waxing", null, 20, "1696192410531-dc179772a0e8", "Quick, smooth underarm hair removal with gentle premium wax.", { crop: "right" }),
      item("Legs Waxing (Half or Full)", null, 30, "1788014085353-23ecfcc1b670", "Half or full leg waxing for smooth, soft skin that lasts."),
    ],
  },
};

export const CATEGORY_KEYS = Object.keys(SERVICE_CATALOG);

/** Flat list: [{ s, key }] across every category. */
export const ALL_CATALOG_SERVICES = Object.entries(SERVICE_CATALOG).flatMap(([key, cat]) =>
  cat.list.map((s) => ({ s, key }))
);

/** Services that can be booked online (have a price). */
export const BOOKABLE_SERVICE_NAMES = ALL_CATALOG_SERVICES.filter(({ s }) => s.price != null).map(({ s }) => s.name);

/** Landing-page section photos (no photo is used twice). */
export const LANDING_PHOTOS = {
  hero: unsplash("1544161515-4ab6ce6db874", { w: 1600, h: 1100 }),
  story: unsplash("1540555700478-4be289fbecef", { w: 900, h: 1100 }),
  stepBook: unsplash("1741316039916-b09da8daa02c"),
  stepSpecialist: unsplash("1706795033728-9232ef548a16"),
  stepUnwind: unsplash("1630595633877-9918ee257288"),
  promise: unsplash("1620733723572-11c53f73a416", { w: 1600, h: 900 }),
  faq: unsplash("1595871151608-bc7abd1caca3", { w: 900, h: 1100 }),
};
