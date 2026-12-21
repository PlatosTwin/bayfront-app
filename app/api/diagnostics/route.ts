import type { NextRequest } from "next/server";
import { checkBrowser } from "@/lib/bots";
import { isClientCode } from "@/lib/diagnostics";
import { writeDiagnostic } from "@/lib/monitor";
import { sameOrigin } from "@/lib/organizer";
import { boundedPayload } from "@/lib/submission";

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return new Response(null, { status: 403 });
  if (req.headers.get("content-type")?.split(";")[0] !== "application/json")
    return new Response(null, { status: 415 });
  const blocked = await checkBrowser(req);
  if (blocked) return blocked;
  let body;
  try {
    body = await boundedPayload(req, 96).json();
  } catch (error) {
    return new Response(null, { status: error instanceof RangeError ? 413 : 400 });
  }
  if (!isClientCode(body?.code) || Object.keys(body).length !== 1)
    return new Response(null, { status: 400 });
  const status = await writeDiagnostic(body.code, req.headers.get("user-agent") ?? undefined);
  return new Response(null, { status });
}
