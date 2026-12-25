import bayfront from "./bayfront-park.json" with { type: "json" };

// MarinMap's polygon has one ring and no holes. GeoJSON lists (longitude, latitude).
export const PARK_BOUNDARY = bayfront.geometry.coordinates[0] as [number, number][];

/** Meters from a point to the nearest part of the park's edge. */
export function metersToBoundary(lat: number, lng: number) {
  // The park is small enough to treat as flat around the point.
  const y = 111_320, x = y * Math.cos(lat * Math.PI / 180);
  const edge = PARK_BOUNDARY.map(([a, b]) => [(a - lng) * x, (b - lat) * y]);
  return Math.min(...edge.slice(1).map(([bx, by], i) => {
    const [ax, ay] = edge[i];
    const dx = bx - ax, dy = by - ay;
    const along = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(ax + along * dx, ay + along * dy);
  }));
}
