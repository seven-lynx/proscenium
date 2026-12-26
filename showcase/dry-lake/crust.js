// Dry Lake crust: the crackle cell network. A jittered grid of sites, clipped
// into true Voronoi plates, each with its own area and tone; the raster turns
// the network into the one texture the canvas samples. Per-cell variation is
// the point: a repeated tile is a pattern, a network is a surface.

const clamp01 = (value) => Math.min(1, Math.max(0, value));

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Keep the half-plane of points at least as close to a as to b. */
function clipHalfPlane(polygon, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const mx = (ax + bx) / 2;
  const my = (ay + by) / 2;
  const side = (x, y) => (x - mx) * dx + (y - my) * dy;
  const out = [];
  for (let index = 0; index < polygon.length; index += 1) {
    const current = polygon[index];
    const next = polygon[(index + 1) % polygon.length];
    const a = side(current[0], current[1]);
    const b = side(next[0], next[1]);
    if (a <= 0) out.push(current);
    if ((a <= 0 && b > 0) || (a > 0 && b <= 0)) {
      const t = a / (a - b);
      out.push([current[0] + (next[0] - current[0]) * t, current[1] + (next[1] - current[1]) * t]);
    }
  }
  return out;
}

function polygonArea(polygon) {
  let sum = 0;
  for (let index = 0; index < polygon.length; index += 1) {
    const [x0, y0] = polygon[index];
    const [x1, y1] = polygon[(index + 1) % polygon.length];
    sum += x0 * y1 - x1 * y0;
  }
  return Math.abs(sum) / 2;
}

/**
 * A crackle network: sites on a jittered grid, every plate the set of points
 * closer to its site than to any other. `tone` is per-cell, so two plates of
 * the same size never read alike.
 */
export function createCrust(seed = 41, options = {}) {
  const cols = Math.max(2, Math.floor(options.cols ?? 6));
  const rows = Math.max(2, Math.floor(options.rows ?? 4));
  const jitter = clamp01(options.jitter ?? 0.72);
  const random = mulberry32(seed);
  const sites = [];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const x = (col + 0.5 + (random() - 0.5) * jitter) / cols;
      const y = (row + 0.5 + (random() - 0.5) * jitter) / rows;
      sites.push({
        id: row * cols + col,
        row,
        col,
        x: clamp01(x),
        y: clamp01(y),
        tone: 0.62 + random() * 0.33,
        lift: 0.5 + random() * 0.5,
      });
    }
  }

  const cells = sites.map((site, index) => {
    let polygon = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (let other = 0; other < sites.length; other += 1) {
      if (other === index) continue;
      const rival = sites[other];
      polygon = clipHalfPlane(polygon, site.x, site.y, rival.x, rival.y);
      if (polygon.length < 3) break;
    }
    return {
      ...site,
      polygon,
      sides: polygon.length,
      area: polygonArea(polygon),
      center: [site.x, site.y],
    };
  });

  const total = cells.reduce((sum, cell) => sum + cell.area, 0);
  const sorted = [...cells].sort((a, b) => a.area - b.area);
  return {
    seed,
    cols,
    rows,
    cells,
    coverage: Number(total.toFixed(6)),
    smallest: Number(sorted[0].area.toFixed(6)),
    largest: Number(sorted[sorted.length - 1].area.toFixed(6)),
    meanSides: Number((cells.reduce((sum, cell) => sum + cell.sides, 0) / cells.length).toFixed(2)),
  };
}

/**
 * Rasterize the network: nearest site wins the pixel, and a pixel within a rim
 * width of a second site is a raised, darker edge. Values are 0..255, so the
 * texture is a single channel.
 */
export function rasterize(crust, size = 256, options = {}) {
  const n = Math.max(16, Math.floor(size));
  const edge = options.edge === undefined ? 0.012 : Number(options.edge);
  const out = new Uint8Array(n * n);
  const cells = crust.cells;
  for (let py = 0; py < n; py += 1) {
    const y = (py + 0.5) / n;
    for (let px = 0; px < n; px += 1) {
      const x = (px + 0.5) / n;
      let first = Infinity;
      let second = Infinity;
      let winner = null;
      for (const cell of cells) {
        const dx = x - cell.x;
        const dy = y - cell.y;
        const distance = Math.sqrt(dx * dx + dy * dy);
        if (distance < first) {
          second = first;
          first = distance;
          winner = cell;
        } else if (distance < second) {
          second = distance;
        }
      }
      const rim = second - first < edge * 0.45;
      const base = Math.round((winner ? winner.tone : 0.7) * 255);
      out[py * n + px] = rim ? Math.round(base * 0.42) : base;
    }
  }
  return { size: n, data: out, edge };
}

/** A short line of text for the scale bar, shared by the page and its test. */
export function scaleBar() {
  return { ticks: [0, 5, 10], unit: 'cm', label: '0 to 10 cm' };
}
