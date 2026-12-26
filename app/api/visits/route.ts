import { after, type NextRequest } from "next/server";
import { checkBrowser } from "@/lib/bots";
import { db, type Query } from "@/lib/db";
import { sameOrigin } from "@/lib/organizer";
import { forgetOldDetails, reserve } from "@/lib/limits";
import { recordAfter } from "@/lib/monitor";
import { LIMITS } from "@/lib/park";
import { boundedPayload, ipHashFor, isJson } from "@/lib/submission";
import { refreshWeather } from "@/lib/weather";
import { recordActions, recordVisit, visitActions, visitDetails, visitInfo } from "@/lib/traffic";

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return new Response(null, { status: 403 });
  if (!isJson(req))
    return new Response(null, { status: 415 });
  const blocked = await checkBrowser(req);
  if (blocked) return blocked;
  let data;
  try {
    data = await boundedPayload(req, 2048).json();
  } catch {
    return new Response(null, { status: 400 });
  }
  const visit = visitInfo(data);
  // Only a new session uses the limit, so people on one network keep the sessions they have.
  async function allowed(q: Query, id: string) {
    const hash = ipHashFor(req);
    if (!hash || (await q("select 1 from site_visits where id = $1", [id])).length) return true;
    if (await reserve(q, "session:" + hash, { max: LIMITS.sessionsPerIpPerHour, seconds: 3600 })) return true;
    recordAfter(req, "activity_limit");
    return false;
  }
  if (visit && data.stage === "actions") {
    const taps = visitActions(data.actions);
    if (!taps.length) return new Response(null, { status: 400 });
    const q = await db();
    if (!await allowed(q, visit.id)) return new Response(null, { status: 429 });
    await recordActions(q, visit, taps, req);
    return new Response(null, { status: 204 });
  }
  if (!visit || (data.stage !== "open" && data.stage !== "start"))
    return new Response(null, { status: 400 });
  const q = await db();
  if (!await allowed(q, visit.id)) return new Response(null, { status: 429 });
  await recordVisit(q, visit, data.stage, req, visitDetails(data.details));
  // Saving a report does this too. Without it, old details would stay through a quiet spell.
  if (data.stage === "open") after(() => Promise.all([forgetOldDetails(q), refreshWeather(q)]));
  return new Response(null, { status: 204 });
}
