// Coordinates are in the stored photo's pixels. Use the same renderer for the
// organizer preview and for the server's public copy, always from the original.
type Circle = [number, number, number];
const feather = 0.55;

// A separable sliding box filter. The fourth channel contains sample weights,
// so the color outside a circle never contributes to the blur inside it.
function pass(input: Float32Array, output: Float32Array, rows: number, cols: number,
  rowStep: number, step: number, radius: number) {
  for (let row = 0; row < rows; row++) for (let channel = 0; channel < 4; channel++) {
    const start = row * rowStep + channel;
    let sum = 0;
    for (let x = 0; x < Math.min(radius, cols); x++) sum += input[start + x * step];
    for (let x = 0; x < cols; x++) {
      if (x + radius < cols) sum += input[start + (x + radius) * step];
      if (x > radius) sum -= input[start + (x - radius - 1) * step];
      output[start + x * step] = sum / (2 * radius + 1);
    }
  }
}

function filtered(pixels: Uint8ClampedArray, width: number, height: number, [cx, cy, r]: Circle, core: boolean) {
  // Pool samples for very large circles. Keep the filter grid bounded even if
  // the organizer draws across an entire photo. Every source pixel still counts.
  const scale = Math.ceil(r / 64);
  const extent = core ? r : 2 * r;
  const left = Math.max(0, Math.floor(cx - extent)), top = Math.max(0, Math.floor(cy - extent));
  const right = Math.min(width, Math.ceil(cx + extent)), bottom = Math.min(height, Math.ceil(cy + extent));
  const w = Math.ceil((right - left) / scale), h = Math.ceil((bottom - top) / scale);
  const data = new Float32Array(w * h * 4), temp = new Float32Array(data.length);
  function index(x: number, y: number) {
    return (Math.floor((y - top) / scale) * w + Math.floor((x - left) / scale)) * 4;
  }
  for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
    if (core && (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 > r * r) continue;
    const i = index(x, y), j = (y * width + x) * 4;
    for (let c = 0; c < 3; c++) data[i + c] += pixels[j + c];
    data[i + 3]++;
  }
  const radius = Math.max(1, core ? Math.ceil(Math.round(0.48 * r) / scale) : Math.round(0.11 * r / scale - 0.5));
  for (let n = 0; n < 3; n++) {
    pass(data, temp, h, w, w * 4, 4, radius);
    pass(temp, data, w, h, 4, w * 4, radius);
  }
  // Interpolate pooled samples back onto the original grid so that even a
  // very large blur stays smooth. Interpolate the weights along with the RGB.
  return (x: number, y: number, rgb: number[]) => {
    if (scale === 1) {
      const i = index(x, y);
      for (let c = 0; c < 3; c++) rgb[c] = data[i + c] / data[i + 3];
      return;
    }
    const gx = Math.max(0, (x - left + 0.5) / scale - 0.5);
    const gy = Math.max(0, (y - top + 0.5) / scale - 0.5);
    const x0 = Math.floor(gx), y0 = Math.floor(gy);
    const fx = gx - x0, fy = gy - y0;
    const i = (y0 * w + x0) * 4, j = x0 + 1 < w ? i + 4 : i;
    const step = y0 + 1 < h ? w * 4 : 0;
    const pixel = (c: number) => (1 - fy) * ((1 - fx) * data[i + c] + fx * data[j + c])
      + fy * ((1 - fx) * data[i + step + c] + fx * data[j + step + c]);
    const weight = pixel(3);
    for (let c = 0; c < 3; c++) rgb[c] = pixel(c) / weight;
  };
}

// The original editor uses a Gaussian in the transition band. For large marks
// approximate it with three box passes instead of a growing kernel per pixel.
function surroundings(masked: Uint8ClampedArray, width: number, height: number, circle: Circle) {
  const r = circle[2];
  if (r > 32) return filtered(masked, width, height, circle, false);
  const sigma = Math.max(0.85, 0.11 * r), range = Math.ceil(sigma * 3);
  const kernel = Array.from({ length: 2 * range * range + 1 }, (_, d) => Math.exp(-d / (2 * sigma * sigma)));
  return (x: number, y: number, rgb: number[]) => {
    rgb.fill(0);
    let total = 0;
    for (let yy = Math.max(0, y - range); yy <= Math.min(height - 1, y + range); yy++) {
      for (let xx = Math.max(0, x - range); xx <= Math.min(width - 1, x + range); xx++) {
        const weight = kernel[(xx - x) ** 2 + (yy - y) ** 2];
        const i = (yy * width + xx) * 4;
        for (let c = 0; c < 3; c++) rgb[c] += weight * masked[i + c];
        total += weight;
      }
    }
    for (let c = 0; c < 3; c++) rgb[c] /= total;
  };
}

export function blurPhoto(src: Uint8ClampedArray, width: number, height: number,
  circles: Circle[]): Uint8ClampedArray<ArrayBuffer> {
  const masked = new Uint8ClampedArray(src);
  if (!circles.length) return masked;
  if (circles.length > 255) throw new RangeError("Too many circles for the photo mask.");
  const marks = circles.slice().sort((a, b) => a[2] - b[2]);
  // Choose one owner per pixel before rendering. A larger core wins a tie.
  // Outside all cores, use the band closest to its inner edge, proportionally.
  const owner = new Uint8Array(width * height);
  const distance = new Float32Array(width * height).fill(Infinity);
  const regions = marks.map(([cx, cy, r], n) => {
    const reach = r + r * feather;
    const left = Math.max(0, Math.floor(cx - reach)), top = Math.max(0, Math.floor(cy - reach));
    const right = Math.min(width, Math.ceil(cx + reach)), bottom = Math.min(height, Math.ceil(cy + reach));
    for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
      const d = (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2;
      if (d >= reach * reach) continue;
      const i = y * width + x, score = d <= r * r ? 0 : d / (r * r);
      if (score <= distance[i]) {
        distance[i] = score;
        owner[i] = n + 1;
      }
    }
    return { left, top, right, bottom };
  });

  const cores = new Set<number>(), bands = new Set<number>();
  for (let i = 0; i < owner.length; i++) {
    if (owner[i]) (distance[i] === 0 ? cores : bands).add(owner[i] - 1);
  }
  for (const n of cores) {
    const { left, top, right, bottom } = regions[n];
    const sample = filtered(src, width, height, marks[n], true);
    const rgb = [0, 0, 0];
    for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
      const p = y * width + x;
      if (owner[p] !== n + 1 || distance[p] !== 0) continue;
      sample(x, y, rgb);
      for (let c = 0; c < 3; c++) masked[p * 4 + c] = rgb[c];
    }
  }

  // Extend the blurred inner edge through a smooth 55% fade. All samples
  // come from the fully masked image, even where neighboring circles overlap.
  const out = new Uint8ClampedArray(masked);
  const edge = [0, 0, 0], local = [0, 0, 0];
  for (const n of bands) {
    const [cx, cy, r] = marks[n];
    const { left, top, right, bottom } = regions[n];
    const sample = surroundings(masked, width, height, marks[n]);
    for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
      const p = y * width + x;
      if (owner[p] !== n + 1 || distance[p] === 0) continue;
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy, dist = Math.hypot(dx, dy);
      const t = (dist - r) / (r * feather), s = t * t * (3 - 2 * t);
      const ex = cx + dx * r / dist - 0.5, ey = cy + dy * r / dist - 0.5;
      edge.fill(0);
      let total = 0;
      for (let yy = Math.max(0, Math.floor(ey) - 2); yy <= Math.min(height - 1, Math.ceil(ey) + 2); yy++) {
        for (let xx = Math.max(0, Math.floor(ex) - 2); xx <= Math.min(width - 1, Math.ceil(ex) + 2); xx++) {
          if ((xx + 0.5 - cx) ** 2 + (yy + 0.5 - cy) ** 2 > r * r) continue;
          const weight = Math.exp(-((xx - ex) ** 2 + (yy - ey) ** 2) / 1.28);
          const j = (yy * width + xx) * 4;
          for (let c = 0; c < 3; c++) edge[c] += weight * masked[j + c];
          total += weight;
        }
      }
      sample(x, y, local);
      for (let c = 0; c < 3; c++) {
        const i = p * 4 + c;
        out[i] = (1 - s) * edge[c] / total + s * ((1 - s) * local[c] + s * masked[i]);
      }
    }
  }
  return out;
}
