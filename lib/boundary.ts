import bayfront from "./bayfront-park.json" with { type: "json" };

// Marin County maps the park in two pieces that share an edge: "Bayfront Park" and the
// off-leash "Dog Park". Each has one ring and no holes. GeoJSON lists (longitude, latitude).
export const PARK_AREAS = bayfront.features.map(area => area.geometry.coordinates[0] as [number, number][]);

/** Meters from a point outside the park to the nearest part of its edge. */
export function metersToBoundary(lat: number, lng: number) {
  // The park is small enough to treat as flat around the point.
  const y = 111_320, x = y * Math.cos(lat * Math.PI / 180);
  return Math.min(...PARK_AREAS.flatMap(area => {
    const edge = area.map(([a, b]) => [(a - lng) * x, (b - lat) * y]);
    return edge.slice(1).map(([bx, by], i) => {
      const [ax, ay] = edge[i];
      const dx = bx - ax, dy = by - ay;
      const along = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(ax + along * dx, ay + along * dy);
    });
  }));
}
