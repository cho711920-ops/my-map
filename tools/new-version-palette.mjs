// Repaints the blue family of an existing stylesheet in the greens of /new.
// Luminance is kept, so text contrast stays what it was. Reds, yellows,
// purples and plain greys keep their meaning and are left alone.
const channel = value => (value /= 255) <= .03928 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
const luminance = ([r, g, b]) => .2126 * channel(r) + .7152 * channel(g) + .0722 * channel(b);

function toHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), range = max - min, light = (max + min) / 2;
  if (!range) return [0, 0, light];
  const hue = max === r ? (g - b) / range % 6 : max === g ? (b - r) / range + 2 : (r - g) / range + 4;
  return [(hue * 60 + 360) % 360, range / (1 - Math.abs(2 * light - 1)), light];
}
function toRgb([hue, saturation, light]) {
  const reach = saturation * Math.min(light, 1 - light);
  return [0, 8, 4].map(offset => { const k = (offset + hue / 30) % 12; return Math.round(255 * (light - reach * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); });
}

export function repaint(rgb) {
  const [hue, saturation] = toHsl(rgb), spread = Math.max(...rgb) - Math.min(...rgb);
  if (hue < 190 || hue > 246 || spread < 5) return rgb;
  const target = luminance(rgb);
  // One action green and one frame green instead of a dozen near-equal blues.
  if (saturation > .5 && target > .075 && target < .26) return [12, 103, 82];
  if (target < .075) return saturation > .3 ? [20, 61, 52] : [27, 42, 37];
  if (target < .26) return [83, 99, 92];
  const tone = Math.min(.42, saturation * .4);
  let low = 0, high = 1;
  for (let step = 0; step < 18; step++) {
    const middle = (low + high) / 2;
    if (luminance(toRgb([150, tone, middle])) < target) low = middle; else high = middle;
  }
  return toRgb([150, tone, high]);
}

const hex = value => value.toString(16).padStart(2, '0');
export function newVersionPalette(css) {
  // Leave url(...) and selectors such as #dade untouched: only look at values.
  return css.replace(/url\([^)]*\)|(?<=[:\s,(])#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?=[\s;,)}!]|$)(?![^{}]*\{)|\brgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?=[\s,/)])/gi, (whole, code, r, g, b) => {
    if (r !== undefined) {
      const before = [Number(r), Number(g), Number(b)], after = repaint(before);
      return after === before ? whole : whole.replace(/\d+([\s,]+)\d+([\s,]+)\d+$/, (_, one, two) => after[0] + one + after[1] + two + after[2]);
    }
    if (!code) return whole;
    const full = code.length < 6 ? [...code].map(digit => digit + digit).join('') : code;
    const before = [0, 2, 4].map(at => parseInt(full.slice(at, at + 2), 16)), after = repaint(before);
    return after === before ? whole : '#' + after.map(hex).join('') + full.slice(6);
  });
}