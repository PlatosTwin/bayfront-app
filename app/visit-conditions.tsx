import type { Conditions } from "@/lib/conditions";
import { fmtTime } from "@/lib/visit-time";
import { Icon } from "./icons";
import { ReportHint } from "./report-hint";

type Weather = Conditions["weather"];

// The National Weather Service's words: https://www.weather.gov/bgm/forecast_terms
const sky = (percent: number) => ["Clear", "Mostly clear", "Partly cloudy", "Mostly cloudy"][
  [12.5, 37.5, 62.5, 87.5].findIndex(most => percent <= most)] ?? "Cloudy";

function air({ temperatureF, cloudCoverPercent, windMph, windGustMph, windFrom }: Weather) {
  const wind = windMph === null ? "Wind not available" : !windMph ? "No wind"
    : `Wind ${windMph} mph${windFrom ? ` from ${windFrom}` : ""}${windGustMph && windGustMph > windMph ? `, gusts ${windGustMph}` : ""}`;
  return [temperatureF === null ? "Temperature not available" : `${temperatureF}°F`,
    cloudCoverPercent === null ? "Clouds not available" : sky(cloudCoverPercent), wind].join(" · ");
}

function rain({ rain12hIn, rain24hIn }: Weather) {
  const total = (inches: number | null, hours: number) => inches !== null && `${inches ? inches.toFixed(2) : 0} in (${hours} hr)`;
  return `Rain ${[total(rain12hIn, 12), total(rain24hIn, 24)].filter(Boolean).join(" · ") || "not available"}`;
}

// The weather and sky halfway through a visit. A missing reading says so, and never shows as zero.
export function VisitConditions({ entry, tipId }: { entry: Partial<Conditions>; tipId: string }) {
  const { weather, sunrise, sunset, marsLightSeconds } = entry;
  if (!weather) return null;
  const values = [weather.temperatureF, weather.cloudCoverPercent, weather.windMph, weather.rain12hIn, weather.rain24hIn];
  return (
    <div className="conditions">
      {values.some(value => value !== null)
        ? <><span>{air(weather)}</span><span>{rain(weather)}</span></>
        : <span>Weather not available</span>}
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
        from radar and rain gauges. Rain is the total for the 12 and 24 hours before that hour.
        Sunrise and sunset are calculated for the park.</span>
    </p>
  );
}
