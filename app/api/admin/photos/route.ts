import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { privateJson, sessionSeconds } from "@/lib/organizer";
import { reviewOriginal } from "@/lib/photo-review";
import { isUuid } from "@/lib/validate";

export async function GET(req: NextRequest) {
  if (!await sessionSeconds(req)) return privateJson({ error: "Sign in again." }, 401);
  const id = req.nextUrl.searchParams.get("id");
  const image = isUuid(id) && await reviewOriginal(await db(), id);
  if (!image) return privateJson({ error: "Photo no longer available." }, 404);
  return new Response(image, { headers: {
    "content-type": "image/jpeg", "cache-control": "private, no-store",
    "cross-origin-resource-policy": "same-origin", "x-content-type-options": "nosniff",
  } });
}
