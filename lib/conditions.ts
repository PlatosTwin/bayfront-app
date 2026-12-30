// The weather and sky for one report, as the public API, Past Days and Admin show them.
// A null means there was no usable reading.
export type Conditions = {
  weather: {
    temperatureF: number | null; cloudCoverPercent: number | null;
    windMph: number | null; windGustMph: number | null; windFrom: string | null;
    rain1hIn: number | null; rain12hIn: number | null; rain24hIn: number | null;
    hour: string | null;
  };
  sunrise: string | null; sunset: string | null; marsLightSeconds: number | null;
};

// The same columns, in the same order, end the public and the organizer CSV.
const columns: [string, (c: Conditions) => string | number | null][] = [
  ["temperature_f", c => c.weather.temperatureF],
  ["cloud_cover_percent", c => c.weather.cloudCoverPercent],
  ["wind_mph", c => c.weather.windMph],
  ["wind_gust_mph", c => c.weather.windGustMph],
  ["wind_from", c => c.weather.windFrom],
  ["rain_12h_in", c => c.weather.rain12hIn],
  ["rain_24h_in", c => c.weather.rain24hIn],
  ["weather_hour", c => c.weather.hour],
  ["sunrise", c => c.sunrise],
  ["sunset", c => c.sunset],
  ["mars_light_seconds", c => c.marsLightSeconds],
  // Added after the others, so the older columns keep their places.
  ["rain_1h_in", c => c.weather.rain1hIn],
];
export const CONDITION_COLUMNS = columns.map(([name]) => name);
export const conditionCells = (conditions: Conditions) => columns.map(([, value]) => value(conditions));
