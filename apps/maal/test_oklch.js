function oklchToRgb(l, c, h) {
  // convert h to radians
  h = h * Math.PI / 180;
  
  // oklch to oklab
  const L = l;
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);

  // oklab to linear sRGB
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b;

  const l__ = l_ * l_ * l_;
  const m__ = m_ * m_ * m_;
  const s__ = s_ * s_ * s_;

  const r_ = + 4.0767416621 * l__ - 3.3077115913 * m__ + 0.2309699292 * s__;
  const g_ = - 1.2684380046 * l__ + 2.6097574011 * m__ - 0.3413193965 * s__;
  const b_ = - 0.0041960863 * l__ - 0.7034186147 * m__ + 1.7076147010 * s__;

  // linear sRGB to sRGB
  const toSrgb = (c) => {
    return c >= 0.0031308 ? 1.055 * Math.pow(c, 1.0 / 2.4) - 0.055 : 12.92 * c;
  };

  return {
    r: Math.max(0, Math.min(255, Math.round(toSrgb(r_) * 255))),
    g: Math.max(0, Math.min(255, Math.round(toSrgb(g_) * 255))),
    b: Math.max(0, Math.min(255, Math.round(toSrgb(b_) * 255)))
  };
}

console.log(oklchToRgb(0.9531, 0.0055, 286.29)); // Default Light background
console.log(oklchToRgb(0.145, 0, 0)); // Default Light foreground
