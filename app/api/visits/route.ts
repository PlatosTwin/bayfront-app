import type { NextRequest } from "next/server";
import { checkBrowser } from "@/lib/bots";
import { db } from "@/lib/db";
import { sameOrigin } from "@/lib/organizer";
import { boundedPayload } from "@/lib/submission";
import { recordActions, recordVisit, visitActions, visitDetails, visitInfo } from "@/lib/traffic";

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return new Response(null, { status: 403 });
  if (req.headers.get("content-type")?.split(";")[0] !== "application/json")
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
  if (visit && data.stage === "actions") {
    const taps = visitActions(data.actions);
    if (!taps.length) return new Response(null, { status: 400 });
    await recordActions(await db(), visit, taps, req);
    return new Response(null, { status: 204 });
  }
  if (!visit || (data.stage !== "open" && data.stage !== "start"))
    return new Response(null, { status: 400 });
  await recordVisit(await db(), visit, data.stage, req, visitDetails(data.details));
  return new Response(null, { status: 204 });
}
