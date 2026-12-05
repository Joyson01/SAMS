// Video overlays and paper colors are fixed across themes.
type FixedColor = 'overlay-success' | 'overlay-warning' | 'overlay-danger' | 'camera-canvas';
const colors = new Map<FixedColor, string>();

export function designColor(name: FixedColor) {
  const resolved = colors.get(name);
  if (resolved) return resolved;
  const channels = getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
  const color = `rgb(${channels})`;
  colors.set(name, color);
  return color;
}
