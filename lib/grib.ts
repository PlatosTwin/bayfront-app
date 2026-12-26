// Reads one point from a GRIB2 record, the format of the National Weather Service's weather maps.
// It covers the two ways the maps used here are packed. Anything else is an error, so a change of
// format can never turn into a wrong reading.
// Format: https://www.nco.ncep.noaa.gov/pmb/docs/grib2/grib2_doc/
import { inflateSync } from "node:zlib";

/** Points count along each row, then on to the next row. The first point's place is in millionths of a degree. */
export type Grid = { kind: "latitude" | "lambert"; columns: number; rows: number; first: [latitude: number, longitude: number] };
// Where section 3 describes each kind of grid. The last pair is the order of the points.
const GRIDS = { latitude: { template: 0, first: 46, order: [71, 0x00] }, lambert: { template: 30, first: 38, order: [64, 0x40] } };

// Whole numbers in GRIB2 keep their sign in the first bit.
const signed = (bytes: Buffer, at: number) => {
  const value = bytes.readUInt16BE(at);
  return value < 0x8000 ? value : 0x8000 - value;
};

function layout(record: Buffer, grid: Grid, packing: number) {
  if (record.toString("latin1", 0, 4) !== "GRIB" || record[7] !== 2) throw new Error("Not a GRIB2 record");
  const start: Record<number, number> = {};
  for (let at = 16; !start[7]; at += record.readUInt32BE(at)) start[record[at + 4]] = at;
  const map = start[3], pack = start[5], kind = GRIDS[grid.kind];
  if (record.readUInt16BE(map + 12) !== kind.template || record[map + kind.order[0]] !== kind.order[1]
    || record.readUInt32BE(map + 30) !== grid.columns || record.readUInt32BE(map + 34) !== grid.rows
    || grid.first.some((degrees, i) => record.readUInt32BE(map + kind.first + i * 4) !== degrees)) throw new Error("Different grid");
  // 255 means that every point has a value.
  if (record.readUInt16BE(pack + 9) !== packing || record[start[6] + 5] !== 255) throw new Error("Different packing");
  const reference = record.readFloatBE(pack + 11), bits = record[pack + 19];
  const scale = 2 ** signed(record, pack + 15), decimals = 10 ** signed(record, pack + 17);
  return { data: start[7] + 5, end: start[7] + record.readUInt32BE(start[7]), bits,
    value: (packed: number) => (reference + packed * scale) / decimals };
}

/** Where to find one point in a record of plain numbers, given the record's first bytes. */
export function plainPoint(header: Buffer, grid: Grid, point: number) {
  const { data, bits, value } = layout(header, grid, 0);
  const from = point * bits, first = data + Math.floor(from / 8);
  return {
    first, last: Math.max(first, data + Math.ceil((from + bits) / 8) - 1),
    decode(bytes: Buffer) {
      if (!bits) return value(0); // The same value everywhere.
      const number = bytes.reduce((sum, byte) => sum * 256 + byte, 0);
      return value(Math.floor(number / 2 ** (bytes.length * 8 - from % 8 - bits)) % 2 ** bits);
    },
  };
}

/** One point of a record whose numbers are the pixels of a gray PNG picture, one or two bytes each. */
export function picturePoint(record: Buffer, grid: Grid, point: number) {
  const { data, end, bits, value } = layout(record, grid, 41);
  const picture = record.subarray(data, end), parts: Buffer[] = [];
  for (let at = 8; at < picture.length; at += picture.readUInt32BE(at) + 12) {
    if (picture.toString("latin1", at + 4, at + 8) === "IDAT") parts.push(picture.subarray(at + 8, at + 8 + picture.readUInt32BE(at)));
  }
  // The header's last five bytes are the bits in a pixel, then zeros for gray, not interlaced.
  const size = bits / 8;
  if ((size !== 1 && size !== 2) || picture[24] !== bits || picture.readUInt32BE(25)) throw new Error("Different packing");
  const pixels = inflateSync(Buffer.concat(parts));

  // Each byte is stored as its difference from the bytes to its left and above, in one of five ways.
  // Format: https://www.w3.org/TR/png-3/#9Filters
  const stride = grid.columns * size + 1, row = Math.floor(point / grid.columns), width = (point % grid.columns + 1) * size;
  let above = new Uint8Array(width);
  for (let y = 0; y <= row; y++) {
    const line = new Uint8Array(width), filter = pixels[y * stride];
    for (let x = 0; x < width; x++) {
      const left = x < size ? 0 : line[x - size], up = above[x], corner = x < size ? 0 : above[x - size];
      const a = Math.abs(up - corner), b = Math.abs(left - corner), c = Math.abs(left + up - 2 * corner);
      line[x] = pixels[y * stride + 1 + x] + (filter === 0 ? 0 : filter === 1 ? left : filter === 2 ? up
        : filter === 3 ? left + up >> 1 : a <= b && a <= c ? left : b <= c ? up : corner);
    }
    above = line;
  }
  return value(above.subarray(-size).reduce((sum, byte) => sum * 256 + byte, 0));
}
