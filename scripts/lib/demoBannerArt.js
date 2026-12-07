// backend/scripts/lib/demoBannerArt.js
//
// Sticker-style brand artwork for the demo banners, drawn in code (no text, no fonts, no external files).
// It follows the storefront's "Tag Shop" look: Velvet palette, thick plum outlines, hard offset shadows,
// rounded shapes, paw-print texture. Every scene returns an SVG string at the exact size its placement needs.
//
//   hero            1000 x 1250  (4:5, sits inside the hanging tag card)
//   category_tile    800 x  800  (cropped to a circle: the subject lives inside the central circle)
//   home_banner     1000 x  625  (16:10, shown small on the ticket stub)
//   menu_promo       900 x  320  (wide strip in the Shop mega-menu card, centre-weighted)
//   promo_carousel  1000 x  625  (16:10, ready for when the sticker cards show an image)

export const C = {
  purple: '#5C3975',
  purpleDark: '#4A2D5E',
  plum: '#2B1536',
  plumSoft: '#432553',
  gold: '#CBB26A',
  goldDark: '#B89D5A',
  goldLight: '#E4D49A',
  cream: '#FAF6F1',
  lavender: '#F3E8FA',
  lavenderDeep: '#E6D3F3',
  page: '#F6EEFB',
  white: '#FFFFFF',
};

/* ───────────────────────────── motifs (drawn around 0,0 in a ~100 unit box) ───────────────────────────── */

const paw = (f = C.purple) =>
  `<g fill="${f}"><path d="M0 4 C-15 4 -24 16 -20 27 C-16 36 -7 31 0 31 C7 31 16 36 20 27 C24 16 15 4 0 4Z"/>` +
  `<ellipse cx="-23" cy="-6" rx="8" ry="11" transform="rotate(-22 -23 -6)"/><ellipse cx="-8" cy="-21" rx="8.5" ry="12"/>` +
  `<ellipse cx="8" cy="-21" rx="8.5" ry="12"/><ellipse cx="23" cy="-6" rx="8" ry="11" transform="rotate(22 23 -6)"/></g>`;

const bone = (f = C.cream) =>
  `<g fill="${f}"><circle cx="-34" cy="-9" r="13"/><circle cx="-34" cy="9" r="13"/><circle cx="34" cy="-9" r="13"/><circle cx="34" cy="9" r="13"/>` +
  `<rect x="-32" y="-10" width="64" height="20" stroke="none"/><path d="M-32 -10 H32 M-32 10 H32" fill="none"/></g>`;

const heart = (f = C.gold) =>
  `<path d="M0 30 C-42 4 -30 -28 -12 -23 C-4 -21 0 -15 0 -10 C0 -15 4 -21 12 -23 C30 -28 42 4 0 30Z" fill="${f}"/>`;

const sparkle = (f = C.gold) =>
  `<path d="M0 -24 Q2 -2 24 0 Q2 2 0 24 Q-2 2 -24 0 Q-2 -2 0 -24Z" fill="${f}" stroke-width="3.5"/>`;

const moon = (f = C.goldLight) =>
  `<path d="M22 -31 A38 38 0 1 0 22 31 A31.5 31.5 0 0 1 22 -31Z" fill="${f}"/>`;

const ball = (f = C.gold) =>
  `<g><circle r="32" fill="${f}"/><path d="M-27 -16 Q0 -2 -27 16 M27 -16 Q0 -2 27 16" fill="none" stroke="${C.white}" stroke-width="3.5"/></g>`;

const yarn = (f = C.purple) =>
  `<g><circle r="30" fill="${f}"/><path d="M-26 -12 Q0 -26 26 -12 M-30 2 Q0 -14 30 2 M-26 16 Q0 2 26 16 M-14 28 Q4 14 20 24" fill="none" stroke="${C.lavenderDeep}" stroke-width="3"/>` +
  `<path d="M24 22 C40 30 46 40 34 46" fill="none" stroke-width="4.5"/></g>`;

const bowl = (f = C.purple) =>
  `<g><path d="M-42 -2 H42 C42 24 26 40 0 40 C-26 40 -42 24 -42 -2Z" fill="${f}"/>` +
  `<ellipse cx="0" cy="-2" rx="42" ry="10" fill="${C.lavenderDeep}"/>` +
  `<g stroke-width="2.5"><circle cx="-18" cy="-3" r="5" fill="${C.gold}"/><circle cx="-4" cy="-6" r="5" fill="${C.goldDark}"/><circle cx="10" cy="-3" r="5" fill="${C.gold}"/><circle cx="23" cy="-5" r="4.5" fill="${C.goldDark}"/></g>` +
  `<g transform="translate(0 20) scale(0.42)" stroke="none">${paw(C.goldLight)}</g></g>`;

const tag = (f = C.gold) =>
  `<g><circle cx="0" cy="-34" r="6" fill="none"/><circle r="24" cy="-2" fill="${f}"/><g transform="translate(0 -1) scale(0.5)" stroke="none">${paw(C.plum)}</g></g>`;

const collar = (band = C.purple, tagFill = C.gold) =>
  `<g><path fill-rule="evenodd" fill="${band}" d="M-46 0 a46 28 0 1 0 92 0 a46 28 0 1 0 -92 0Z M-35 0 a35 16 0 1 0 70 0 a35 16 0 1 0 -70 0Z"/>` +
  `<ellipse cx="0" cy="0" rx="40.5" ry="22" fill="none" stroke="${C.goldLight}" stroke-width="2.5" stroke-dasharray="5 5"/>` +
  `<rect x="-38" y="12" width="20" height="13" rx="4" fill="${C.gold}" transform="rotate(14 -28 18)"/>` +
  `<g transform="translate(0 50)">${tag(tagFill)}</g></g>`;

const leash = (c = C.purple) =>
  `<g fill="none"><path d="M-44 22 C-64 -22 -16 -42 -8 -8 C0 24 24 24 44 -12" stroke="${C.plum}" stroke-width="13"/>` +
  `<path d="M-44 22 C-64 -22 -16 -42 -8 -8 C0 24 24 24 44 -12" stroke="${c}" stroke-width="7"/>` +
  `<circle cx="46" cy="-14" r="8" fill="${C.gold}" stroke-width="4"/></g>`;

const gift = (box = C.purple, ribbon = C.gold) =>
  `<g><rect x="-34" y="-6" width="68" height="42" rx="6" fill="${box}"/><rect x="-39" y="-22" width="78" height="18" rx="6" fill="${box}"/>` +
  `<rect x="-7" y="-22" width="14" height="58" fill="${ribbon}"/>` +
  `<path d="M0 -22 C-26 -54 -42 -24 0 -22Z" fill="${ribbon}"/><path d="M0 -22 C26 -54 42 -24 0 -22Z" fill="${ribbon}"/></g>`;

const bed = (f = C.purple) =>
  `<g><path d="M-48 0 C-48 -22 48 -22 48 0 C48 28 32 36 0 36 C-32 36 -48 28 -48 0Z" fill="${f}"/>` +
  `<ellipse cx="0" cy="-2" rx="35" ry="11" fill="${C.lavenderDeep}"/>` +
  `<g transform="translate(0 -2) scale(0.28)" stroke="none">${paw(C.purple)}</g></g>`;

const carrier = (f = C.purple) =>
  `<g><path d="M-20 -18 C-20 -42 20 -42 20 -18" fill="none" stroke="${C.plum}" stroke-width="12"/><path d="M-20 -18 C-20 -42 20 -42 20 -18" fill="none" stroke="${C.gold}" stroke-width="5"/>` +
  `<rect x="-44" y="-20" width="88" height="56" rx="14" fill="${f}"/><rect x="-26" y="-6" width="52" height="28" rx="9" fill="${C.lavenderDeep}"/>` +
  `<g fill="${C.purple}" stroke="none"><circle cx="-14" cy="2" r="2.4"/><circle cx="0" cy="2" r="2.4"/><circle cx="14" cy="2" r="2.4"/><circle cx="-14" cy="12" r="2.4"/><circle cx="0" cy="12" r="2.4"/><circle cx="14" cy="12" r="2.4"/></g></g>`;

const leaf = (f = C.gold) =>
  `<g><path d="M0 36 C-32 12 -28 -24 0 -38 C28 -24 32 12 0 36Z" fill="${f}"/><path d="M0 34 V-18" fill="none" stroke-width="3"/><path d="M0 8 L-12 -4 M0 -4 L12 -16" fill="none" stroke-width="3"/></g>`;

const bottle = (f = C.lavenderDeep) =>
  `<g><rect x="-10" y="-40" width="20" height="14" rx="4" fill="${C.gold}"/><path d="M-12 -26 H12 V-20 C28 -12 28 6 26 30 Q26 40 16 40 H-16 Q-26 40 -26 30 C-28 6 -28 -12 -12 -20Z" fill="${f}"/>` +
  `<g transform="translate(0 12) scale(0.36)" stroke="none">${paw(C.purple)}</g></g>`;

const burst = (f = C.gold, spikes = 14) => {
  const pts = [];
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 ? 38 : 48;
    const a = (Math.PI * i) / spikes - Math.PI / 2;
    pts.push(`${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)}`);
  }
  return `<polygon points="${pts.join(' ')}" fill="${f}"/>`;
};

const bubble = (f = C.white) => `<circle r="9" fill="${f}" stroke-width="3"/><path d="M-4 -3 Q-3 -6 0 -6" fill="none" stroke="${C.lavenderDeep}" stroke-width="2.5"/>`;

const eyes = (y = -4, dx = 15) =>
  `<g stroke="none"><circle cx="${-dx}" cy="${y}" r="5"/><circle cx="${dx}" cy="${y}" r="5"/><g fill="${C.white}"><circle cx="${-dx + 1.6}" cy="${y - 1.8}" r="1.7"/><circle cx="${dx + 1.6}" cy="${y - 1.8}" r="1.7"/></g></g>`;

const dogFace = (coat = C.goldLight, ear = C.goldDark, band = C.purple) =>
  `<g><ellipse cx="-39" cy="-2" rx="14" ry="27" transform="rotate(24 -39 -2)" fill="${ear}"/><ellipse cx="39" cy="-2" rx="14" ry="27" transform="rotate(-24 39 -2)" fill="${ear}"/>` +
  `<ellipse cx="0" cy="0" rx="40" ry="37" fill="${coat}"/>${eyes(-6, 15)}` +
  `<ellipse cx="0" cy="14" rx="19" ry="14" fill="${C.cream}"/><ellipse cx="0" cy="7" rx="7.5" ry="5.5" fill="${C.plum}" stroke="none"/>` +
  `<path d="M0 12 V19 M-9 22 Q0 29 0 19 Q0 29 9 22" fill="none" stroke-width="3"/>` +
  `<circle cx="-27" cy="12" r="6" fill="${C.lavenderDeep}" stroke="none" opacity="0.9"/><circle cx="27" cy="12" r="6" fill="${C.lavenderDeep}" stroke="none" opacity="0.9"/>` +
  `<path d="M-30 33 Q0 50 30 33 L27 47 Q0 63 -27 47Z" fill="${band}"/><g transform="translate(0 66) scale(0.62)">${tag(C.gold)}</g></g>`;

const catFace = (coat = C.lavenderDeep, band = C.gold) =>
  `<g><path d="M-38 -12 L-34 -46 L-8 -28Z" fill="${coat}"/><path d="M38 -12 L34 -46 L8 -28Z" fill="${coat}"/>` +
  `<path d="M-32 -18 L-30 -36 L-18 -27Z" fill="${C.goldLight}" stroke="none"/><path d="M32 -18 L30 -36 L18 -27Z" fill="${C.goldLight}" stroke="none"/>` +
  `<ellipse cx="0" cy="0" rx="42" ry="34" fill="${coat}"/>` +
  `<g stroke="none"><ellipse cx="-16" cy="-4" rx="5" ry="7"/><ellipse cx="16" cy="-4" rx="5" ry="7"/><g fill="${C.white}"><circle cx="-14.5" cy="-7" r="1.9"/><circle cx="17.5" cy="-7" r="1.9"/></g></g>` +
  `<path d="M-5 8 H5 L0 14Z" fill="${C.purple}" stroke-width="2.5"/><path d="M0 14 V18 M-9 21 Q0 26 0 18 Q0 26 9 21" fill="none" stroke-width="3"/>` +
  `<path d="M-46 8 L-26 12 M-46 18 L-26 17 M46 8 L26 12 M46 18 L26 17" fill="none" stroke-width="2.5"/>` +
  `<path d="M-30 30 Q0 46 30 30 L27 43 Q0 58 -27 43Z" fill="${band}"/><circle cx="0" cy="55" r="9" fill="${C.purple}" stroke-width="3.5"/><path d="M-4 55 H4" stroke="${C.goldLight}" stroke-width="2.5"/></g>`;

const MOTIFS = { paw, bone, heart, sparkle, moon, ball, yarn, bowl, tag, collar, leash, gift, bed, carrier, leaf, bottle, burst, bubble, dogFace, catFace };

/* ───────────────────────────── scene plumbing ───────────────────────────── */

/** Place a motif: m('paw', [C.gold], x, y, scale, rotation, withShadow) */
const m = (name, args, x, y, s = 1, r = 0, shadow = true) =>
  `<g transform="translate(${x} ${y}) rotate(${r}) scale(${s})"${shadow ? ' filter="url(#hs)"' : ''}>${MOTIFS[name](...args)}</g>`;

/** Big sticker disc behind the hero subject. */
const disc = (x, y, r, fill) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke-width="${Math.max(6, r / 38)}" filter="url(#hs2)"/>`;

const pawField = (w, h, color, opacity, gap) => {
  let out = `<g fill="${color}" opacity="${opacity}" stroke="none">`;
  let row = 0;
  for (let y = gap * 0.55; y < h + gap; y += gap * 0.8, row++) {
    for (let x = row % 2 ? gap : gap / 2; x < w + gap; x += gap * 1.4) {
      const rot = ((x * 7 + y * 13) % 50) - 25;
      out += `<use href="#pawU" transform="translate(${x.toFixed(0)} ${y.toFixed(0)}) rotate(${rot}) scale(${(gap / 330).toFixed(2)})"/>`;
    }
  }
  return out + '</g>';
};

const svg = (w, h, bg, body, { pattern = [C.white, 0.1], gap = 190, bg2 } = {}) =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
  `<defs>` +
  `<g id="pawU">${paw('inherit')}</g>` +
  `<filter id="hs" x="-30%" y="-30%" width="170%" height="170%"><feOffset in="SourceAlpha" dx="5" dy="6" result="o"/><feFlood flood-color="${C.plum}"/><feComposite in2="o" operator="in" result="s"/><feMerge><feMergeNode in="s"/><feMergeNode in="SourceGraphic"/></feMerge></filter>` +
  `<filter id="hs2" x="-20%" y="-20%" width="150%" height="150%"><feOffset in="SourceAlpha" dx="14" dy="16" result="o"/><feFlood flood-color="${C.plum}"/><feComposite in2="o" operator="in" result="s"/><feMerge><feMergeNode in="s"/><feMergeNode in="SourceGraphic"/></feMerge></filter>` +
  `</defs>` +
  `<rect width="${w}" height="${h}" fill="${bg}"/>` +
  (bg2 ? bg2 : '') +
  (pattern ? pawField(w, h, pattern[0], pattern[1], gap) : '') +
  `<g stroke="${C.plum}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">${body}</g></svg>`;

/** Scatter of small sparkles / hearts / paws around a scene: [[name, x, y, scale, rot, fill]] */
const confetti = (items) => items.map(([n, x, y, s, r, f]) => m(n, [f], x, y, s, r, false)).join('');

/* ───────────────────────────── scenes ───────────────────────────── */

const HERO = { w: 1000, h: 1250 };
const TILE = { w: 800, h: 800 };
const BANNER = { w: 1000, h: 625 };
const MENU = { w: 900, h: 320 };

export const SCENES = {
  /* ── hero (4:5) ── */
  'hero-dog-collar': {
    ...HERO,
    svg: () =>
      svg(HERO.w, HERO.h, C.purple,
        disc(500, 600, 400, C.lavender) +
        confetti([['sparkle', 150, 240, 2.2, 0, C.gold], ['heart', 840, 300, 1.9, 14, C.goldLight], ['sparkle', 860, 900, 1.6, 0, C.gold], ['heart', 140, 880, 1.5, -14, C.gold]]) +
        m('dogFace', [C.goldLight, C.goldDark, C.purple], 500, 560, 6.2) +
        m('bone', [C.cream], 200, 1090, 2.1, -18) + m('paw', [C.gold], 800, 1070, 2.3, 16)),
  },
  'hero-cat-corner': {
    ...HERO,
    svg: () =>
      svg(HERO.w, HERO.h, C.gold,
        disc(500, 610, 400, C.cream) +
        confetti([['sparkle', 160, 250, 2.2, 0, C.purple], ['heart', 850, 330, 1.8, 14, C.lavenderDeep], ['sparkle', 830, 930, 1.7, 0, C.purple]]) +
        m('catFace', [C.lavenderDeep, C.purple], 500, 570, 6.2) +
        m('yarn', [C.purple], 190, 1060, 2.4, -12) + m('paw', [C.purple], 810, 1080, 2.2, 14),
        { pattern: [C.plum, 0.07] }),
  },
  'hero-gift-hamper': {
    ...HERO,
    svg: () =>
      svg(HERO.w, HERO.h, C.lavenderDeep,
        disc(500, 600, 400, C.gold) +
        confetti([['sparkle', 170, 230, 2.2, 0, C.purple], ['heart', 830, 260, 2, 12, C.purple], ['sparkle', 850, 960, 1.8, 0, C.plum], ['heart', 150, 960, 1.6, -12, C.purple]]) +
        m('gift', [C.purple, C.cream], 500, 620, 7.2) +
        m('bone', [C.cream], 230, 1100, 2.1, -16) + m('ball', [C.purple], 780, 1090, 1.9, 0) + m('paw', [C.purple], 500, 1130, 1.6, 0),
        { pattern: [C.purple, 0.09] }),
  },
  'hero-night-walk': {
    ...HERO,
    svg: () =>
      svg(HERO.w, HERO.h, C.plum,
        disc(500, 600, 400, C.purple) +
        confetti([['sparkle', 160, 200, 2.4, 0, C.goldLight], ['sparkle', 860, 330, 1.8, 0, C.goldLight], ['sparkle', 800, 900, 2, 0, C.gold], ['sparkle', 170, 860, 1.5, 0, C.goldLight]]) +
        m('moon', [C.goldLight], 640, 420, 4.6, 14) +
        m('collar', [C.lavender, C.gold], 410, 700, 5.6, -6) +
        m('leash', [C.gold], 215, 1120, 2.4, 0) + m('paw', [C.gold], 790, 1070, 2.2, 14),
        { pattern: [C.white, 0.06] }),
  },

  /* ── category tiles (square, circle-cropped: keep the subject inside the central circle) ── */
  'tile-collars': {
    ...TILE,
    svg: () => svg(TILE.w, TILE.h, C.lavenderDeep, m('collar', [C.purple, C.gold], 400, 330, 5.4, -4) + confetti([['sparkle', 160, 190, 1.5, 0, C.gold], ['sparkle', 650, 600, 1.3, 0, C.purple]]), { pattern: [C.purple, 0.08], gap: 160 }),
  },
  'tile-beds': {
    ...TILE,
    svg: () => svg(TILE.w, TILE.h, C.gold, m('bed', [C.purple], 400, 450, 6.2) + confetti([['sparkle', 520, 190, 1.7, 0, C.cream], ['sparkle', 610, 270, 1.1, 0, C.cream], ['heart', 190, 250, 1.3, -12, C.lavenderDeep]]), { pattern: [C.plum, 0.07], gap: 160 }),
  },
  'tile-cats': {
    ...TILE,
    svg: () => svg(TILE.w, TILE.h, C.purple, m('catFace', [C.lavenderDeep, C.gold], 400, 360, 5.2) + confetti([['heart', 180, 560, 1.4, -14, C.gold], ['sparkle', 640, 190, 1.4, 0, C.goldLight]]), { gap: 160 }),
  },
  'tile-dogs': {
    ...TILE,
    svg: () => svg(TILE.w, TILE.h, C.lavender, m('dogFace', [C.goldLight, C.goldDark, C.purple], 400, 360, 5.2) + confetti([['heart', 190, 560, 1.4, -14, C.purple], ['sparkle', 640, 200, 1.4, 0, C.gold]]), { pattern: [C.purple, 0.08], gap: 160 }),
  },
  'tile-travel': {
    ...TILE,
    svg: () => svg(TILE.w, TILE.h, C.goldLight, m('carrier', [C.purple], 400, 420, 5.2) + confetti([['paw', 165, 190, 0.9, -14, C.purple], ['sparkle', 640, 600, 1.2, 0, C.purple]]), { pattern: [C.plum, 0.07], gap: 160 }),
  },
  'tile-feeding': {
    ...TILE,
    svg: () => svg(TILE.w, TILE.h, C.purple, m('bowl', [C.gold], 400, 400, 6) + confetti([['bone', 190, 220, 1.2, -18, C.cream], ['sparkle', 620, 200, 1.4, 0, C.goldLight]]), { gap: 160 }),
  },

  /* ── home banner strips (16:10) ── */
  'banner-night-walk': {
    ...BANNER,
    svg: () => svg(BANNER.w, BANNER.h, C.plum, m('moon', [C.goldLight], 640, 300, 4.4, 14) + m('collar', [C.lavender, C.gold], 340, 300, 3.8, -6) + confetti([['sparkle', 120, 110, 1.6, 0, C.goldLight], ['sparkle', 880, 120, 1.2, 0, C.goldLight], ['sparkle', 860, 520, 1.5, 0, C.gold]]), { pattern: [C.white, 0.06] }),
  },
  'banner-gift-sets': {
    ...BANNER,
    svg: () => svg(BANNER.w, BANNER.h, C.lavenderDeep, m('gift', [C.purple, C.gold], 500, 300, 5.4) + m('paw', [C.purple], 190, 470, 1.8, -14) + m('bone', [C.cream], 820, 480, 1.7, 16) + confetti([['heart', 160, 130, 1.6, -12, C.purple], ['sparkle', 860, 140, 1.5, 0, C.gold]]), { pattern: [C.purple, 0.09] }),
  },
  'banner-sale': {
    ...BANNER,
    svg: () => svg(BANNER.w, BANNER.h, C.gold, m('burst', [C.cream], 500, 310, 5.3, 8) + m('paw', [C.purple], 500, 310, 2.7, 0, false) + confetti([['sparkle', 150, 130, 1.8, 0, C.purple], ['heart', 860, 130, 1.5, 12, C.lavenderDeep], ['sparkle', 870, 520, 1.4, 0, C.purple]]), { pattern: [C.plum, 0.07] }),
  },
  'banner-botanical': {
    ...BANNER,
    svg: () => svg(BANNER.w, BANNER.h, C.lavender, m('bottle', [C.lavenderDeep], 440, 310, 5.2) + m('leaf', [C.gold], 690, 250, 3.4, 22) + m('leaf', [C.goldLight], 770, 400, 2.5, -18) + m('bubble', [C.white], 250, 160, 2.2) + m('bubble', [C.white], 190, 300, 1.4), { pattern: [C.purple, 0.08] }),
  },

  /* ── mega-menu strip (wide, centre-weighted) ── */
  'menu-new-arrivals': {
    ...MENU,
    svg: () => svg(MENU.w, MENU.h, C.purple, m('collar', [C.lavender, C.gold], 450, 100, 2.3, -6) + m('sparkle', [C.gold], 190, 90, 1.6, 0, false) + m('heart', [C.gold], 740, 90, 1.2, 12, false) + m('paw', [C.goldLight], 770, 230, 1, 14, false), { gap: 120 }),
  },
  'menu-gift-sets': {
    ...MENU,
    svg: () => svg(MENU.w, MENU.h, C.gold, m('gift', [C.purple, C.cream], 450, 165, 2.6) + m('heart', [C.purple], 230, 120, 1.3, -12, false) + m('sparkle', [C.cream], 700, 90, 1.5, 0, false), { pattern: [C.plum, 0.07], gap: 120 }),
  },
  'menu-comfort': {
    ...MENU,
    svg: () => svg(MENU.w, MENU.h, C.lavenderDeep, m('bed', [C.purple], 450, 150, 3.2) + m('sparkle', [C.gold], 610, 70, 1.3, 0, false) + m('sparkle', [C.gold], 680, 110, 0.8, 0, false) + m('paw', [C.purple], 200, 200, 1, -14, false), { pattern: [C.purple, 0.09], gap: 120 }),
  },
  'menu-sale': {
    ...MENU,
    svg: () => svg(MENU.w, MENU.h, C.plum, m('burst', [C.gold], 450, 150, 2.6, 8) + m('paw', [C.plum], 450, 150, 1.4, 0, false) + m('sparkle', [C.goldLight], 200, 90, 1.5, 0, false) + m('sparkle', [C.goldLight], 720, 220, 1.2, 0, false), { pattern: [C.white, 0.06], gap: 120 }),
  },

  /* ── promo carousel (16:10) ── */
  'promo-first-order': {
    ...BANNER,
    svg: () => svg(BANNER.w, BANNER.h, C.gold, m('burst', [C.cream], 500, 310, 5.3, 8) + m('heart', [C.purple], 500, 310, 2.6, 0, false) + confetti([['sparkle', 150, 130, 1.8, 0, C.purple], ['sparkle', 870, 500, 1.4, 0, C.purple]]), { pattern: [C.plum, 0.07] }),
  },
  'promo-free-shipping': {
    ...BANNER,
    svg: () => svg(BANNER.w, BANNER.h, C.lavenderDeep, m('carrier', [C.purple], 500, 330, 5) + m('paw', [C.purple], 190, 460, 1.7, -14) + confetti([['sparkle', 160, 130, 1.6, 0, C.gold], ['sparkle', 860, 140, 1.3, 0, C.gold]]), { pattern: [C.purple, 0.09] }),
  },
  'promo-new-in': {
    ...BANNER,
    svg: () => svg(BANNER.w, BANNER.h, C.purple, m('collar', [C.lavender, C.gold], 420, 270, 4.4, -6) + m('sparkle', [C.gold], 760, 190, 2.4, 0, false) + m('sparkle', [C.goldLight], 860, 330, 1.4, 0, false) + m('sparkle', [C.goldLight], 130, 120, 1.5, 0, false)),
  },
  'promo-gifts': {
    ...BANNER,
    svg: () => svg(BANNER.w, BANNER.h, C.lavender, m('gift', [C.purple, C.gold], 500, 300, 5.4) + confetti([['heart', 170, 150, 1.8, -12, C.purple], ['heart', 840, 460, 1.5, 12, C.gold], ['sparkle', 860, 140, 1.4, 0, C.gold]]), { pattern: [C.purple, 0.08] }),
  },
  'promo-bestsellers': {
    ...BANNER,
    svg: () => svg(BANNER.w, BANNER.h, C.plum, m('heart', [C.gold], 500, 300, 5.6, 0) + m('paw', [C.plum], 500, 300, 2.4, 0, false) + confetti([['sparkle', 170, 130, 1.8, 0, C.goldLight], ['sparkle', 860, 150, 1.4, 0, C.goldLight], ['sparkle', 840, 520, 1.6, 0, C.gold]]), { pattern: [C.white, 0.06] }),
  },
  'promo-engraved-tags': {
    ...BANNER,
    svg: () => svg(BANNER.w, BANNER.h, C.goldLight, m('tag', [C.purple], 430, 330, 7, -10) + m('tag', [C.cream], 700, 260, 4.2, 14) + confetti([['sparkle', 160, 140, 1.6, 0, C.purple], ['heart', 860, 500, 1.3, 12, C.purple]]), { pattern: [C.plum, 0.07] }),
  },
};

/** SVG string for a scene key, e.g. sceneSvg('hero-dog-collar'). */
export const sceneSvg = (key) => {
  const s = SCENES[key];
  if (!s) throw new Error(`Unknown banner artwork: ${key}`);
  return s.svg();
};
