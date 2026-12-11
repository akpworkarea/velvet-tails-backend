// backend/scripts/lib/demoProductArt.js
//
// Sticker-style PRODUCT artwork for the demo catalog, drawn in code (no text, no fonts, no external files),
// in the same "Tag Shop" look as the banners: Velvet palette, thick plum outlines, hard offset shadow.
// Every image is 800 x 800 (square product card). One motif can be drawn in any colour of COLOURS, and in
// 5 different "views" (background, zoom, tilt) so a product can show several different gallery images.

import { C } from './demoBannerArt.js';

const OUT = C.plum;

/** Colour names usable on variants. `hex` is what goes on the variant; the rest is used to draw it. */
export const COLOURS = {
  'Royal Purple': { hex: '#5C3975', main: C.purple, accent: C.gold, soft: C.lavenderDeep },
  'Golden Hour': { hex: '#CBB26A', main: C.gold, accent: C.purple, soft: C.goldLight },
  'Midnight': { hex: '#2B1536', main: C.plumSoft, accent: C.gold, soft: C.lavenderDeep },
  'Blush': { hex: '#E8A0B4', main: '#E8A0B4', accent: C.purple, soft: '#F8DDE5' },
  'Sage': { hex: '#8FAF8A', main: '#8FAF8A', accent: C.plum, soft: '#DDEBD9' },
  'Sky': { hex: '#7FB3D5', main: '#7FB3D5', accent: C.plum, soft: '#D8E9F4' },
  'Terracotta': { hex: '#C9714F', main: '#C9714F', accent: C.cream, soft: '#F3D9CD' },
  'Cream': { hex: '#E9DFC9', main: '#E9DFC9', accent: C.purple, soft: C.cream }
};

const BGS = [C.lavender, C.lavenderDeep, C.goldLight, C.cream, C.page];
const VIEWS = [
  'translate(400 400) scale(1.3)',
  'translate(400 400) rotate(-8) scale(1.2)',
  'translate(400 395) scale(1.45)',
  'translate(400 410) scale(1)',
  'translate(400 400) rotate(7) scale(1.25)'
];

const paw = (f) =>
  `<g fill="${f}" stroke="none"><path d="M0 4 C-15 4 -24 16 -20 27 C-16 36 -7 31 0 31 C7 31 16 36 20 27 C24 16 15 4 0 4Z"/>` +
  `<ellipse cx="-23" cy="-6" rx="8" ry="11" transform="rotate(-22 -23 -6)"/><ellipse cx="-8" cy="-21" rx="8.5" ry="12"/>` +
  `<ellipse cx="8" cy="-21" rx="8.5" ry="12"/><ellipse cx="23" cy="-6" rx="8" ry="11" transform="rotate(22 23 -6)"/></g>`;

const sparkle = (x, y, s = 1, f = C.gold) =>
  `<path transform="translate(${x} ${y}) scale(${s})" d="M0 -24 Q2 -2 24 0 Q2 2 0 24 Q-2 2 -24 0 Q-2 -2 0 -24Z" fill="${f}" stroke="${OUT}" stroke-width="3.5"/>`;

const ring = (cx, cy, r, f = 'none') => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${f}"/>`;

/* motifs are drawn around (0,0) inside roughly +-260 units. Shapes inherit the plum outline from the parent <g>. */
const M = {
  collar: (p) =>
    `<ellipse cy="-30" rx="210" ry="118" fill="none" stroke-width="66"/><ellipse cy="-30" rx="210" ry="118" fill="none" stroke="${p.main}" stroke-width="48"/>` +
    `<ellipse cy="-30" rx="210" ry="118" fill="none" stroke="${p.accent}" stroke-width="5" stroke-dasharray="16 13"/>` +
    `<rect x="-255" y="-62" width="62" height="50" rx="10" fill="${C.gold}"/>${ring(0, 100, 15)}` +
    `<circle cy="170" r="66" fill="${p.accent}"/><g transform="translate(0 168) scale(1.05)">${paw(p.main)}</g>`,

  leash: (p) =>
    `<path d="M-190 -120 C-60 -230 70 -20 200 -120" fill="none" stroke-width="48"/><path d="M-190 -120 C-60 -230 70 -20 200 -120" fill="none" stroke="${p.main}" stroke-width="30"/>` +
    `<ellipse cx="-215" cy="-60" rx="58" ry="76" fill="none" stroke-width="48"/><ellipse cx="-215" cy="-60" rx="58" ry="76" fill="none" stroke="${p.main}" stroke-width="30"/>` +
    `<rect x="170" y="-165" width="70" height="56" rx="16" fill="${C.gold}"/>${ring(262, -137, 24)}<path d="M-190 40 C-60 150 70 20 200 120" fill="none" stroke="${p.accent}" stroke-width="6" stroke-dasharray="14 12"/>`,

  harness: (p) =>
    `<ellipse cy="-120" rx="92" ry="62" fill="none" stroke-width="64"/><ellipse cy="70" rx="150" ry="112" fill="none" stroke-width="64"/><rect x="-26" y="-70" width="52" height="70" fill="${p.main}"/>` +
    `<ellipse cy="-120" rx="92" ry="62" fill="none" stroke="${p.main}" stroke-width="46"/><ellipse cy="70" rx="150" ry="112" fill="none" stroke="${p.main}" stroke-width="46"/>` +
    `<rect x="-26" y="-72" width="52" height="60" fill="${p.main}" stroke="none"/><rect x="-60" y="150" width="120" height="50" rx="12" fill="${C.gold}"/>${ring(0, -215, 24, C.gold)}`,

  bed: (p) =>
    `<path d="M-235 -10 H235 C235 120 140 205 0 205 C-140 205 -235 120 -235 -10Z" fill="${p.main}"/><ellipse cy="-10" rx="235" ry="66" fill="${p.soft}"/>` +
    `<ellipse cy="-6" rx="160" ry="38" fill="${p.accent}" opacity=".35" stroke="none"/><g transform="translate(0 -10) scale(.55)">${paw(p.main)}</g>`,

  bowl: (p) =>
    `<path d="M-200 0 H200 C200 120 120 200 0 200 C-120 200 -200 120 -200 0Z" fill="${p.main}"/><ellipse cy="0" rx="200" ry="52" fill="${p.soft}"/>` +
    `<g stroke-width="6"><circle cx="-80" cy="-4" r="22" fill="${p.accent}"/><circle cx="-20" cy="-16" r="22" fill="${C.goldDark}"/><circle cx="50" cy="-2" r="22" fill="${p.accent}"/><circle cx="105" cy="-12" r="20" fill="${C.goldDark}"/></g>` +
    `<g transform="translate(0 112) scale(.9)">${paw(p.accent)}</g>`,

  bone: (p) =>
    `<g transform="rotate(-28)"><rect x="-150" y="-42" width="300" height="84" fill="${p.main}" stroke="none"/><path d="M-150 -42 H150 M-150 42 H150" fill="none"/>` +
    `<circle cx="-165" cy="-48" r="52" fill="${p.main}"/><circle cx="-165" cy="48" r="52" fill="${p.main}"/><circle cx="165" cy="-48" r="52" fill="${p.main}"/><circle cx="165" cy="48" r="52" fill="${p.main}"/>` +
    `<rect x="-150" y="-36" width="300" height="72" fill="${p.main}" stroke="none"/><path d="M-110 -4 H110" stroke="${p.accent}" stroke-width="8" stroke-dasharray="14 12"/></g>`,

  ball: (p) =>
    `<circle r="165" fill="${p.main}"/><path d="M-140 -78 Q0 -10 -140 78 M140 -78 Q0 -10 140 78" fill="none" stroke="${C.white}" stroke-width="12"/>` +
    sparkle(150, -150, 1.4, p.accent),

  mouse: (p) =>
    `<path d="M140 60 C230 70 250 -20 215 -70" fill="none" stroke-width="30"/><path d="M140 60 C230 70 250 -20 215 -70" fill="none" stroke="${p.accent}" stroke-width="14"/>` +
    `<circle cx="-100" cy="-70" r="62" fill="${p.accent}"/><circle cx="40" cy="-86" r="62" fill="${p.accent}"/>` +
    `<ellipse cy="50" rx="175" ry="118" fill="${p.main}"/><circle cx="-92" cy="38" r="14" fill="${OUT}"/><circle cx="-30" cy="30" r="14" fill="${OUT}"/><circle cx="-160" cy="64" r="16" fill="${C.cream}"/>`,

  treats: (p) =>
    `<rect x="-150" y="-210" width="300" height="420" rx="34" fill="${p.main}"/><rect x="-150" y="-210" width="300" height="62" rx="30" fill="${p.accent}"/>` +
    `<circle cy="20" r="98" fill="${C.cream}"/><g transform="translate(0 22) scale(1.55)">${paw(p.main)}</g><path d="M-110 150 H110" stroke="${p.accent}" stroke-width="8" stroke-dasharray="16 12"/>`,

  bottle: (p) =>
    `<rect x="-95" y="-90" width="190" height="290" rx="44" fill="${p.soft}"/><rect x="-48" y="-150" width="96" height="70" rx="14" fill="${p.soft}"/><rect x="-60" y="-215" width="120" height="66" rx="16" fill="${p.accent}"/>` +
    `<g transform="translate(0 70) scale(1.5)">${paw(p.main)}</g>` +
    `<path d="M150 -20 C240 -80 300 -10 270 70 C200 90 150 40 150 -20Z" fill="${p.accent}" transform="translate(10 20)"/><path d="M165 -5 C210 20 245 45 275 85" fill="none" stroke-width="6" transform="translate(10 20)"/>`,

  tag: (p) =>
    `<circle r="150" fill="${p.main}"/>${ring(0, -178, 34)}<g transform="scale(1.9)">${paw(p.accent)}</g>` +
    `<circle cx="190" cy="100" r="76" fill="${C.cream}"/>${ring(238, 38, 18)}<g transform="translate(190 102) scale(1)">${paw(p.main)}</g>`,

  carrier: (p) =>
    `<path d="M-90 -110 C-90 -230 90 -230 90 -110" fill="none" stroke-width="44"/><path d="M-90 -110 C-90 -230 90 -230 90 -110" fill="none" stroke="${p.accent}" stroke-width="26"/>` +
    `<rect x="-215" y="-110" width="430" height="290" rx="56" fill="${p.main}"/><rect x="-120" y="-50" width="240" height="120" rx="32" fill="${p.soft}"/>` +
    `<g fill="${p.main}" stroke="none"><circle cx="-60" cy="-12" r="9"/><circle cx="0" cy="-12" r="9"/><circle cx="60" cy="-12" r="9"/><circle cx="-60" cy="30" r="9"/><circle cx="0" cy="30" r="9"/><circle cx="60" cy="30" r="9"/></g>`,

  scratcher: (p) =>
    `<rect x="-185" y="150" width="370" height="56" rx="16" fill="${p.accent}"/><rect x="-62" y="-150" width="124" height="304" fill="${p.soft}"/>` +
    `<path d="M-62 -100 H62 M-62 -40 H62 M-62 20 H62 M-62 80 H62" fill="none" stroke-width="7"/><rect x="-150" y="-200" width="300" height="56" rx="18" fill="${p.main}"/>` +
    `<path d="M120 -144 V-60" fill="none" stroke-width="8"/><circle cx="120" cy="-36" r="30" fill="${p.accent}"/>`,

  mat: (p) =>
    `<rect x="-240" y="-150" width="480" height="300" rx="56" fill="${p.main}"/><g transform="translate(-120 -20) scale(.9) rotate(-12)">${paw(p.accent)}</g>` +
    `<g transform="translate(20 40) scale(.9) rotate(8)">${paw(p.accent)}</g><g transform="translate(150 -60) scale(.9) rotate(-6)">${paw(p.accent)}</g>`,

  brush: (p) =>
    `<rect x="40" y="-62" width="210" height="76" rx="38" fill="${p.accent}"/><rect x="-190" y="-120" width="270" height="150" rx="44" fill="${p.main}"/>` +
    `<g fill="none" stroke="${p.soft}" stroke-width="10"><path d="M-150 -58 V-10 M-100 -58 V-10 M-50 -58 V-10 M0 -58 V-10 M50 -58 V-10"/></g>`,

  gift: (p) =>
    `<rect x="-175" y="-50" width="350" height="250" rx="28" fill="${p.main}"/><rect x="-200" y="-110" width="400" height="76" rx="22" fill="${p.main}"/>` +
    `<rect x="-28" y="-110" width="56" height="310" fill="${p.accent}"/><ellipse cx="-62" cy="-150" rx="62" ry="40" fill="${p.accent}" transform="rotate(-20 -62 -150)"/><ellipse cx="62" cy="-150" rx="62" ry="40" fill="${p.accent}" transform="rotate(20 62 -150)"/>`,

  blanket: (p) =>
    `<rect x="-230" y="-140" width="460" height="280" rx="28" fill="${p.main}"/><path d="M-230 -50 H230 M-230 20 H230" fill="none" stroke="${p.accent}" stroke-width="14"/>` +
    `<path d="M120 140 L230 30 V140 Z" fill="${p.soft}"/><g transform="translate(-110 -92) scale(.6)">${paw(p.accent)}</g>`,

  fountain: (p) =>
    `<ellipse cy="150" rx="220" ry="62" fill="${p.main}"/><path d="M-220 150 V80 H220 V150" fill="${p.main}"/><ellipse cy="80" rx="220" ry="62" fill="${p.soft}"/>` +
    `<rect x="-34" y="-130" width="68" height="210" rx="22" fill="${p.accent}"/><path d="M0 -130 C-110 -190 -150 -60 -120 70 M0 -130 C110 -190 150 -60 120 70" fill="none" stroke="${p.soft}" stroke-width="14"/>`,

  rope: (p) =>
    `<path d="M-200 80 L200 -80" stroke-width="84" fill="none"/><path d="M-200 80 L200 -80" stroke="${p.main}" stroke-width="64" fill="none"/>` +
    `<path d="M-150 70 L-130 -10 M-70 40 L-50 -40 M10 10 L30 -70 M90 -20 L110 -100" stroke="${p.accent}" stroke-width="10" fill="none" transform="translate(0 20)"/>` +
    `<circle cx="-215" cy="88" r="58" fill="${p.accent}"/><circle cx="215" cy="-88" r="58" fill="${p.accent}"/>`,

  wand: (p) =>
    `<path d="M-215 200 L110 -110" stroke-width="44" fill="none"/><path d="M-215 200 L110 -110" stroke="${p.accent}" stroke-width="26" fill="none"/>` +
    `<path d="M110 -110 C170 -110 200 -40 190 30" fill="none" stroke-width="7"/><path d="M180 20 C120 40 130 130 200 160 C270 130 290 40 180 20Z" fill="${p.main}"/><path d="M200 40 V150" fill="none" stroke-width="6"/>`
};

export const MOTIFS = Object.keys(M);
export const paletteSlug = (name) => String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-');
export const imageKey = ({ motif, palette = 'Royal Purple', view = 0 }) => `${motif}-${paletteSlug(palette)}-v${view}`;

export const productSvg = ({ motif, palette = 'Royal Purple', view = 0 }) => {
  if (!M[motif]) throw new Error(`Unknown motif: ${motif}`);
  const p = COLOURS[palette];
  if (!p) throw new Error(`Unknown colour: ${palette}`);
  const bg = BGS[view % BGS.length];
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800" width="800" height="800">` +
    `<defs><filter id="hs" x="-25%" y="-25%" width="160%" height="160%"><feOffset in="SourceAlpha" dx="14" dy="16" result="o"/><feFlood flood-color="${OUT}" result="f"/><feComposite in="f" in2="o" operator="in" result="s"/><feMerge><feMergeNode in="s"/><feMergeNode in="SourceGraphic"/></feMerge></filter>` +
    `<pattern id="pw" width="170" height="170" patternUnits="userSpaceOnUse"><g transform="translate(45 55) scale(.3)" fill="${OUT}" opacity=".07">${paw(OUT)}</g><g transform="translate(125 135) scale(.22) rotate(20)" fill="${OUT}" opacity=".07">${paw(OUT)}</g></pattern></defs>` +
    `<rect width="800" height="800" fill="${bg}"/><rect width="800" height="800" fill="url(#pw)"/>` +
    sparkle(90, 100, 1, C.gold) + sparkle(715, 700, 0.8, C.purple) + (view % 2 ? sparkle(700, 110, 0.7, C.purple) : sparkle(100, 700, 0.7, C.gold)) +
    `<g transform="${VIEWS[view % VIEWS.length]}" filter="url(#hs)" stroke="${OUT}" stroke-width="8" stroke-linejoin="round" stroke-linecap="round">${M[motif](p)}</g></svg>`
  );
};
