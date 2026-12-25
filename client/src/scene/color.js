const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Mixes two #rrggbb colours; k = 0 gives a, k = 1 gives b. */
export function mix(a, b, k) {
  const [ca, cb] = [channels(a), channels(b)];
  return `#${ca.map((v, i) => Math.round(v + (cb[i] - v) * k).toString(16).padStart(2, '0')).join('')}`;
}

/** #rrggbb plus alpha as an rgba() string. */
export const alpha = (hex, a) => `rgba(${channels(hex).join(',')},${a})`;
