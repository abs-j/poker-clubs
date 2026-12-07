// The Poker Clubs mark: a casino chip (brass rim with ivory inserts, green felt face) carrying a brass spade.
// render-icons.mjs turns these SVGs into every PNG the site and the Android wrapper need.

const SPADE =
  "M256 96C200 170 120 215 120 290c0 50 40 82 85 82 23 0 39-10 47-22-2 45-14 70-47 90h102c-33-20-45-45-47-90 8 12 24 22 47 22 45 0 85-32 85-82 0-75-80-120-136-194z";

const defs = `
  <defs>
    <radialGradient id="felt" cx="50%" cy="34%" r="75%">
      <stop offset="0" stop-color="#235f42"/>
      <stop offset="0.55" stop-color="#103a28"/>
      <stop offset="1" stop-color="#08170f"/>
    </radialGradient>
    <radialGradient id="face" cx="50%" cy="30%" r="70%">
      <stop offset="0" stop-color="#1d5a3d"/>
      <stop offset="1" stop-color="#0b2a1c"/>
    </radialGradient>
    <linearGradient id="brass" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#f3cf72"/>
      <stop offset="1" stop-color="#c38a26"/>
    </linearGradient>
    <linearGradient id="rim" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#e9bd55"/>
      <stop offset="1" stop-color="#a8721c"/>
    </linearGradient>
  </defs>`;

/** The chip alone, centred on 256,256 in a 512 box, with radius 208 * scale. */
export function chip(scale = 1) {
  return `
  <g transform="translate(256 256) scale(${scale}) translate(-256 -256)">
    <circle cx="256" cy="262" r="208" fill="#000" opacity="0.28"/>
    <circle cx="256" cy="256" r="208" fill="url(#rim)"/>
    <circle cx="256" cy="256" r="194" fill="none" stroke="#f6efdf" stroke-width="28" stroke-dasharray="52 100.4" transform="rotate(-11 256 256)"/>
    <circle cx="256" cy="256" r="178" fill="url(#face)"/>
    <circle cx="256" cy="256" r="160" fill="none" stroke="#e2b350" stroke-width="4" stroke-dasharray="7 9" opacity="0.75"/>
    <path d="${SPADE}" fill="url(#brass)" transform="translate(256 262) scale(0.56) translate(-256 -279)"/>
  </g>`;
}

const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">${defs}${body}\n</svg>\n`;

/** Square icon on felt (PWA "any", Apple touch, Play Store, Android launcher and splash). */
export const anyIcon = () => svg(`<rect width="512" height="512" fill="url(#felt)"/>${chip(0.94)}`);
/** Maskable: the chip stays inside the 80% safe circle. */
export const maskableIcon = () => svg(`<rect width="512" height="512" fill="url(#felt)"/>${chip(0.72)}`);
/** Browser tab: a simpler chip (fewer details, bigger spade) that still reads at 16px. */
export const faviconIcon = () =>
  svg(`
  <circle cx="256" cy="256" r="250" fill="url(#rim)"/>
  <circle cx="256" cy="256" r="228" fill="none" stroke="#f6efdf" stroke-width="44" stroke-dasharray="70 109" transform="rotate(-13 256 256)"/>
  <circle cx="256" cy="256" r="200" fill="url(#face)"/>
  <path d="${SPADE}" fill="url(#brass)" transform="translate(256 262) scale(0.78) translate(-256 -279)"/>`);
