import { Fragment } from "react";
import type { Conditions } from "@/lib/conditions";
import { visitMidpoint } from "@/lib/park";
import { fmtTime } from "@/lib/visit-time";
import { Icon } from "./icons";
import { ReportHint } from "./report-hint";

type Weather = Conditions["weather"];

// The National Weather Service's words: https://www.weather.gov/bgm/forecast_terms
const sky = (percent: number) => ["Clear", "Mostly clear", "Partly cloudy", "Mostly cloudy"][
  [12.5, 37.5, 62.5, 87.5].findIndex(most => percent <= most)] ?? "Cloudy";

const POINTS: Record<string, string> = { N: "north", E: "east", S: "south", W: "west" };
// "SSE" becomes "south-southeast".
const spokenPoint = (point: string) => [...point].map((letter, i) => POINTS[letter] + (point.length === 3 && !i ? "-" : "")).join("");

// Each line has short pieces for the eye, and the same facts in words for a screen reader.
type Line = { pieces: string[]; spoken: string };

function air({ temperatureF, cloudCoverPercent, windMph, windGustMph, windFrom }: Weather, missing: string): Line {
  const clouds = cloudCoverPercent === null ? `Clouds ${missing}` : sky(cloudCoverPercent);
  const gusts = windGustMph === null ? `gusts ${missing}` : `gusts ${windGustMph} mph`;
  // The unit follows the last number, so that the line fits on a phone.
  const unit = windGustMph === null ? " mph" : "";
  const wind = windMph === null ? [`Wind ${missing}`]
    : [!windMph ? "No wind," : `${windFrom ? `${windFrom} wind` : "Wind"} ${windMph}${unit},`, gusts];
  const spokenWind = windMph === null ? `Wind ${missing}`
    : `${!windMph ? "No steady wind" : `Wind ${windMph} miles per hour${windFrom ? ` from the ${spokenPoint(windFrom)}` : ""}`}, ${gusts.replace("mph", "miles per hour")}`;
  return {
    pieces: [`${temperatureF === null ? `Temperature ${missing}` : `${temperatureF}°F`} ·`, `${clouds} ·`, ...wind],
    spoken: `${temperatureF === null ? `Temperature ${missing}` : `${temperatureF} degrees Fahrenheit`}. ${clouds}. ${spokenWind}.`,
  };
}

function rain({ rain1hIn, rain12hIn, rain24hIn }: Weather, missing: string): Line {
  const totals = [[rain1hIn, 1], [rain12hIn, 12], [rain24hIn, 24]].flatMap(([inches, hours]) =>
    inches === null ? [] : [{ inches: inches ? inches.toFixed(2) : "0", hours }]);
  if (!totals.length) return { pieces: [`Rain ${missing}`], spoken: `Rain ${missing}.` };
  return {
    pieces: totals.map(({ inches, hours }, i) => `${i ? "" : "Rain "}${inches} in (${hours} hr)${i < totals.length - 1 ? " ·" : ""}`),
    spoken: `Rain: ${totals.map(({ inches, hours }) => `${inches} inches in the last ${hours === 1 ? "hour" : `${hours} hours`}`).join(", ")}.`,
  };
}

// A line that is too long breaks between pieces. The largest text can make one piece too wide for a phone:
// it still keeps "12 hr", "7:25 AM" and the dot after a word together.
const joined = (text: string) => text.replace(/ (?=·|hr\)|[AP]M)/g, "\u00a0");
function WeatherLine({ line: { pieces, spoken } }: { line: Line }) {
  return (
    <span>
      <span aria-hidden="true">{pieces.map((piece, i) => <Fragment key={i}>{!!i && " "}<span className="piece">{joined(piece)}</span></Fragment>)}</span>
      <span className="sr-only">{spoken}</span>
    </span>
  );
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
        ? <><WeatherLine line={air(weather, missing)} /><WeatherLine line={rain(weather, missing)} /></>
        : <span>{`Weather ${missing}`}</span>}
      <span>
        {sunrise && sunset && <><span className="piece">{joined(`Sunrise ${fmtTime(sunrise)} ·`)}</span> <span className="piece">{joined(`Sunset ${fmtTime(sunset)}`)}</span></>}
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
