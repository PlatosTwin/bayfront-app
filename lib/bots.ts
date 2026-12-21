import "server-only";
import { checkBotId } from "botid/server";

// Only Vercel deployments have the challenge service.
export async function checkBrowser() {
  if (!process.env.VERCEL) return null;
  try {
    const result = await checkBotId({ advancedOptions: { checkLevel: "basic" } });
    if (result.isBot === false && !result.isVerifiedBot) return null;
    return Response.json({ error: "We couldn’t verify your browser. Please try again in Safari or Chrome." },
      { status: 403 });
  } catch {
    return Response.json({ error: "Browser verification is unavailable. Please try again in a moment." },
      { status: 503 });
  }
}
