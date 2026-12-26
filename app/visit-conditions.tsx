import type { Conditions } from "@/lib/conditions";
import { fmtTime } from "@/lib/visit-time";
import { Icon } from "./icons";
import { ReportHint } from "./report-hint";

type Weather = Conditions["weather"];

function air({ temperatureF, cloudCover, windMph, windGustMph, windFrom }: Weather) {
  const wind = windMph === null ? "Wind not available" : !windMph ? "No wind"
    : `Wind ${windMph} mph${windFrom && windFrom !== "variable" ? ` from ${windFrom}` : ""}${windGustMph ? `, gusts ${windGustMph}` : ""}`;
  return [temperatureF === null ? "Temperature not available" : `${temperatureF}°F`,
    cloudCover ? cloudCover[0].toUpperCase() + cloudCover.slice(1) : "Clouds not available", wind].join(" · ");
}

function rain({ rain12hIn, rain24hIn }: Weather) {
  const total = (inches: number | null, hours: number) => inches !== null && `${inches ? inches.toFixed(2) : 0} in (${hours} hr)`;
  return `Rain ${[total(rain12hIn, 12), total(rain24hIn, 24)].filter(Boolean).join(" · ") || "not available"}`;
}

// The weather and sky halfway through a visit. A missing reading says so, and never shows as zero.
export function VisitConditions({ entry, tipId }: { entry: Partial<Conditions>; tipId: string }) {
  const { weather, sunrise, sunset, marsLightSeconds } = entry;
  if (!weather) return null;
  return (
    <div className="conditions">
      {weather.station || weather.rainStation ? <>
        <span>{weather.station ? air(weather) : "Temperature, clouds and wind not available"}</span>
        <span>{rain(weather)}</span>
      </> : <span>Weather not available</span>}
      <span>
        {sunrise && sunset && `Sunrise ${fmtTime(sunrise)} · Sunset ${fmtTime(sunset)}`}
        {marsLightSeconds != null && <ReportHint className="planet" label="Distance to Mars" tipId={tipId}
          tip={`Mars was ${marsLightSeconds.toLocaleString("en-US")} light seconds from Earth halfway through this visit. Light takes about ${Math.round(marsLightSeconds / 60)} minutes to travel that far.`}>
          <Icon name="planet" size={18} />
        </ReportHint>}
      </span>
    </div>
  );
}

export function WeatherSources() {
  return (
    <p className="count-note weather-sources">
      <Icon name="weather" size={17} />
      <span>Each report shows the weather at the middle of the visit, from{" "}
        <a href="https://aviationweather.gov/data/metar/?ids=KDVO,KOAK" target="_blank" rel="noopener noreferrer">
          National Weather Service airport reports<span className="sr-only"> (opens in a new tab)</span></a>.
        Temperature, clouds and wind are from Gnoss Field in Novato, 18 miles from the park.
        Rain is the total for the 12 and 24 hours before the middle of the visit, from Oakland airport, 20 miles from the park.
        Sunrise and sunset are calculated for the park.</span>
    </p>
  );
}
