import "server-only";
import { createHash } from "node:crypto";

export function ipHashFor(req: Request) {
  const h = req.headers;
  const ip = (process.env.VERCEL ? h.get("x-vercel-forwarded-for") : h.get("fly-client-ip"))
    ?? h.get("x-forwarded-for") ?? h.get("x-real-ip");
  if (!ip) return null;
  const salt = process.env.IP_SALT;
  // The fallback is public, so addresses hashed with it could be worked out.
  if (!salt && process.env.VERCEL) throw new Error("Configure IP_SALT for Vercel.");
  return createHash("sha256").update((salt || "bayfront-dev-salt") + ip.split(",")[0].trim()).digest("hex").slice(0, 32);
}

export function isJson(req: Request) {
  return req.headers.get("content-type")?.split(";")[0] === "application/json";
}

// Bound chunked requests as well as requests with a declared length.
export function boundedPayload(req: Request, limit: number) {
  let received = 0;
  if (Number(req.headers.get("content-length")) > limit) throw new RangeError("Request too large");
  const stream = req.body?.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      received += chunk.byteLength;
      if (received > limit) throw new RangeError("Request too large");
      controller.enqueue(chunk);
    },
  }));
  return new Response(stream, { headers: { "content-type": req.headers.get("content-type") ?? "" } });
}
