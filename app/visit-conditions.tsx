import type { Conditions } from "@/lib/conditions";
import { visitMidpoint } from "@/lib/park";
import { fmtTime } from "@/lib/visit-time";
import { Icon } from "./icons";
import { ReportHint } from "./report-hint";

type Weather = Conditions["weather"];

// The National Weather Service's words: https://www.weather.gov/bgm/forecast_terms
const sky = (percent: number) => ["Clear", "Mostly clear", "Partly cloudy", "Mostly cloudy"][
  [12.5, 37.5, 62.5, 87.5].findIndex(most => percent <= most)] ?? "Cloudy";

function air({ temperatureF, cloudCoverPercent, windMph, windGustMph, windFrom }: Weather, missing: string) {
  const steady = !windMph ? "No wind" : `${windFrom ? `${windFrom} wind` : "Wind"} ${windMph}`;
  // The unit follows the last number, so that the line fits on a phone.
  const wind = windMph === null ? `Wind ${missing}` : windGustMph !== null ? `${steady}, gusts ${windGustMph} mph`
    : `${steady}${windMph ? " mph" : ""}, gusts ${missing}`;
  return [temperatureF === null ? `Temperature ${missing}` : `${temperatureF}°F`,
    cloudCoverPercent === null ? `Clouds ${missing}` : sky(cloudCoverPercent), wind].join(" · ");
}

function rain({ rain1hIn, rain12hIn, rain24hIn }: Weather, missing: string) {
  const total = (inches: number | null, hours: number) => inches !== null && `${inches ? inches.toFixed(2) : 0} in (${hours} hr)`;
  return `Rain ${[total(rain1hIn, 1), total(rain12hIn, 12), total(rain24hIn, 24)].filter(Boolean).join(" · ") || missing}`;
}

// The server keeps asking for a missing hour of weather for this long.
const WAIT_MS = 3 * 86_400_000;

type Visit = { date: string; start: string; end: string };
function missingWords({ date, start, end }: Visit) {
  const middle = visitMidpoint(date, start, end);
  return middle && Date.now() - middle.getTime() < WAIT_MS ? "not in yet" : "not available";
}

// The weather and sky halfway through a visit. A missing reading says so, and never shows as zero.
export function VisitConditions({ entry, visit, tipId }: { entry: Partial<Conditions>; visit: Visit; tipId: string }) {
  const { weather, sunrise, sunset, marsLightSeconds } = entry;
  if (!weather) return null;
  const missing = missingWords(visit);
  const values = [weather.temperatureF, weather.cloudCoverPercent, weather.windMph, weather.rain1hIn, weather.rain12hIn, weather.rain24hIn];
  return (
    <div className="conditions">
      {values.some(value => value !== null)
        ? <><span>{air(weather, missing)}</span><span>{rain(weather, missing)}</span></>
        : <span>{`Weather ${missing}`}</span>}
      <span>
        {sunrise && sunset && `Sunrise ${fmtTime(sunrise)} · Sunset ${fmtTime(sunset)}`}
        {marsLightSeconds != null && <ReportHint className="planet" label="Distance to Mars" tipId={tipId}
          tip={`Mars was ${marsLightSeconds.toLocaleString("en-US")} light seconds from Earth halfway through this visit. Light takes about ${Math.round(marsLightSeconds / 60)} minutes to travel that far.`}>
          <Icon name="planet" size={15} />
        </ReportHint>}
      </span>
    </div>
  );
}

export function WeatherSources() {
  return (
    <p className="count-note weather-sources">
      <Icon name="weather" size={17} />
      <span>Each report shows the weather for the hour nearest the middle of the visit. The National Weather Service
        estimates the weather for points within half a mile of the park:{" "}
        <a href="https://emc.ncep.noaa.gov/emc/pages/numerical_forecast_systems/rtma.php" target="_blank" rel="noopener noreferrer">
          temperature, clouds and wind<span className="sr-only"> (opens in a new tab)</span></a>{" "}
        from weather stations and satellites, and{" "}
        <a href="https://www.nssl.noaa.gov/projects/mrms/" target="_blank" rel="noopener noreferrer">
          rain<span className="sr-only"> (opens in a new tab)</span></a>{" "}
        from radar and rain gauges. Rain is the total for the 1, 12 and 24 hours before that hour.
        Sunrise and sunset are calculated for the park.</span>
    </p>
  );
}
