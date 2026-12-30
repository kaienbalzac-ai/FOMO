// Small helpers for auctions. No React, so they can be tested alone.
export function clock(ms) {
  const all = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(all / 3600), m = Math.floor(all / 60) % 60, s = String(all % 60).padStart(2, '0');
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}:${s}`;
}
export const timeName = (minutes) => (minutes < 60 ? `${minutes} min` : minutes < 1440 ? `${minutes / 60} ${minutes === 60 ? 'hour' : 'hours'}` : `${minutes / 1440} day`);
// Prices around what he is worth, rounded so they are easy to read
export const priceIdeas = (fairCr) => [['Quick sale', 0.6], ['Fair price', 1], ['Ask for more', 1.5]].map(([label, share]) => [Math.max(100, Math.round(fairCr * share / 100) * 100), label]);
export const readPrice = (text) => { const digits = String(text).replace(/\D/g, ''); return digits ? Number(digits) : 0; };
