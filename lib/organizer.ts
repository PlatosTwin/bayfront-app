import "server-only";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { db, type Query } from "@/lib/db";
import { reserve } from "@/lib/limits";
import { LIMITS } from "@/lib/park";
import { ipHashFor } from "@/lib/submission";

const COOKIE = process.env.VERCEL ? "__Host-bayfront" : "bayfront-session";
const LIFETIME = 8 * 60 * 60;

export function privateJson(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

function digest(value: string) {
  // A password rotation invalidates every previously issued session.
  return createHash("sha256").update(process.env.ORGANIZER_PASSWORD_HASH ?? "").update(value).digest("hex");
}

export function sameSecret(actual: string, expected: string) {
  const a = Buffer.from(actual);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function credentials() {
  const value = process.env.ORGANIZER_PASSWORD_HASH;
  if (!value || !/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(value)) return null;
  const [salt, hash] = value.split(":");
  return { salt, hash };
}

export function passwordHash(password: string, salt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (err, key) => {
      if (err) reject(err);
      else resolve(key.toString("hex"));
    });
  });
}

export function sameOrigin(req: NextRequest) {
  const origin = req.headers.get("origin");
  const scheme = process.env.VERCEL ? "https:" : req.nextUrl.protocol;
  return origin === `${scheme}//${req.headers.get("host")}`;
}

function sessionDigest(req: NextRequest) {
  const token = req.cookies.get(COOKIE)?.value;
  return token && /^[a-f0-9]{64}$/.test(token) ? digest(token) : null;
}

export async function sessionSeconds(req: NextRequest) {
  const hash = sessionDigest(req);
  if (!hash || !credentials()) return 0;
  const q = await db();
  const [row] = await q(
    `select ceil(extract(epoch from expires_at - now()))::int as seconds
     from organizer_sessions where digest = $1 and expires_at > now()`, [hash]);
  return Number(row?.seconds ?? 0);
}

function sessionCookie(token: string) {
  const response = privateJson({ ok: true });
  response.cookies.set(COOKIE, token, {
    httpOnly: true, secure: !!process.env.VERCEL, sameSite: "strict",
    path: "/", maxAge: token ? LIFETIME : 0,
  });
  return response;
}

export async function startSession(q: Query, req: NextRequest) {
  const token = randomBytes(32).toString("hex");
  await q(`delete from organizer_sessions where expires_at <= now() or digest = $1`, [sessionDigest(req)]);
  await q(`insert into organizer_sessions (digest, expires_at) values ($1, now() + $2 * interval '1 second')`,
    [digest(token), LIFETIME]);
  await q("delete from organizer_attempts where ip_hash = $1", [ipHashFor(req) ?? "local"]);
  return sessionCookie(token);
}

export async function endSession(req: NextRequest) {
  const hash = sessionDigest(req);
  if (hash) {
    const q = await db();
    await q("delete from organizer_sessions where digest = $1", [hash]);
  }
  return sessionCookie("");
}

// Reserve each attempt atomically, even when several server instances receive requests.
export async function allowAttempt(q: Query, req: NextRequest) {
  const ip = ipHashFor(req) ?? "local";
  const rows = await q(
    `with expired as (
       delete from organizer_attempts where started_at < now() - interval '1 day' and ip_hash <> $1
     )
     insert into organizer_attempts as a (ip_hash, started_at, attempts) values ($1, now(), 1)
     on conflict (ip_hash) do update set
       attempts = case when a.started_at <= now() - interval '15 minutes' then 1 else a.attempts + 1 end,
       started_at = case when a.started_at <= now() - interval '15 minutes' then now() else a.started_at end
     where a.attempts < 8 or a.started_at <= now() - interval '15 minutes'
     returning attempts`, [ip]);
  // Someone using many addresses shares one more limit. Organizers already signed in stay in.
  return rows.length > 0 && reserve(q, "signin", { max: LIMITS.signInsPer15Minutes, seconds: 900 });
}
