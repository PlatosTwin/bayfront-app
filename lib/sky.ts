import "server-only";
import { Body, HelioVector, KM_PER_AU, Observer, SearchRiseSet } from "astronomy-engine";
import { PARK, parkClock, parkTimestamp } from "./park";

const LIGHT_KM_PER_SECOND = 299_792.458;
const park = new Observer(PARK.lat, PARK.lng, 0);

// Rounded to the nearest minute, with a flat horizon.
function sunAt(date: string, direction: 1 | -1) {
  const event = SearchRiseSet(Body.Sun, park, direction, new Date(parkTimestamp(date, "00:00")), 1);
  return event && parkClock.format(new Date(Math.round(event.date.getTime() / 60_000) * 60_000));
}

export const sunTimes = (date: string) => ({ sunrise: sunAt(date, 1), sunset: sunAt(date, -1) });

/** The distance between the centers of Earth and Mars, in whole light seconds. */
export function marsLightSeconds(at: Date) {
  const earth = HelioVector(Body.Earth, at), mars = HelioVector(Body.Mars, at);
  const distance = Math.hypot(mars.x - earth.x, mars.y - earth.y, mars.z - earth.z);
  return Math.round(distance * KM_PER_AU / LIGHT_KM_PER_SECOND);
}
