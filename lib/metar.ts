// Reads the parts of an airport weather report (METAR) that this site shows. A missing or
// broken sensor gives null, never zero.
// Format: https://www.weather.gov/media/wrh/mesowest/metar_decode_key.pdf

// In order, from none of the sky to all of it. "obscured" means fog or smoke hid the sky.
const COVER = [
  ["clear", /^(CLR|SKC|NSC|NCD)$/], ["mostly clear", /^FEW\d{3}/], ["partly cloudy", /^SCT\d{3}/],
  ["mostly cloudy", /^BKN\d{3}/], ["overcast", /^OVC\d{3}/], ["obscured", /^VV\d{3}/],
] as const;

const celsius = (sign: string, digits: string) => (sign ? -1 : 1) * Number(digits);

export function parseMetar(raw: string) {
  const [body, remarks = ""] = raw.split(/\sRMK\s/);
  const groups = body.trim().split(/\s+/), extra = remarks.trim().split(/\s+/);
  const find = (list: string[], pattern: RegExp) => list.map(group => group.match(pattern)).find(Boolean);

  // The remarks give tenths of a degree at some airports.
  const exact = find(extra, /^T([01])(\d{3})[01]\d{3}$/);
  const whole = find(groups, /^(M?)(\d{2})\/(M?\d{2})?$/);
  const wind = find(groups, /^(VRB|\d{3})(\d{2,3})(?:G(\d{2,3}))?KT$/);
  const cover = COVER.findLast(([, pattern]) => groups.some(group => pattern.test(group)));

  // Rain since the last hourly report, in hundredths of an inch. An airport with a working gauge
  // leaves the group out when there was no rain. AO2 says it has a gauge, and PNO that the gauge is off.
  const rain = extra.find(group => /^P(\d{4}|\/{4})$/.test(group));
  const gauge = extra.includes("AO2") && !extra.includes("PNO") && rain !== "P////";

  return {
    temperatureC: exact ? celsius(exact[1] === "1" ? "-" : "", exact[2]) / 10 : whole ? celsius(whole[1], whole[2]) : null,
    cloudCover: cover?.[0] ?? null,
    windFrom: wind && wind[1] !== "VRB" ? Number(wind[1]) : null,
    windKnots: wind ? Number(wind[2]) : null,
    gustKnots: wind?.[3] ? Number(wind[3]) : null,
    rainInches: !gauge ? null : rain ? Number(rain.slice(1)) / 100 : 0,
  };
}
