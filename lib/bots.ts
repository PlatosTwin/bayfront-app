import "server-only";
import { checkBotId } from "botid/server";
import { canSubmit } from "./bot-verdict";
import { recordAfter } from "./monitor";

function blockCode(req: Request) {
  switch (new URL(req.url).pathname) {
    case "/api/entries": return "bot_report";
    case "/api/feedback": return "bot_feedback";
    case "/api/admin": return "bot_signin";
    case "/api/visits": return "bot_activity";
    default: return "bot_diagnostics";
  }
}

// Only Vercel deployments have the challenge service.
export async function checkBrowser(req: Request) {
  if (!process.env.VERCEL) return null;
  try {
    const result = await checkBotId({ advancedOptions: { checkLevel: "basic" } });
    if (canSubmit(result)) return null;
  } catch {
    recordAfter(req, "verification");
    return Response.json({ error: "We can’t check your browser right now. Please try again in a moment." },
      { status: 503 });
  }
  recordAfter(req, blockCode(req));
  return Response.json({ error: "We couldn’t verify your browser. Please try again in Safari or Chrome." },
    { status: 403 });
}
