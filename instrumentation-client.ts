import { initBotId } from "botid/client/core";
import { reportClientIssue } from "@/lib/client-errors";
import { trackDialogScroll } from "@/lib/dialog-scroll";
import { trackFocusRing } from "@/lib/focus-ring";

if (process.env.NEXT_PUBLIC_BOT_CHECKS === "1") {
  initBotId({
    protect: ["/api/entries", "/api/feedback", "/api/visits", "/api/admin", "/api/diagnostics"].map(path => ({
      path, method: "POST", advancedOptions: { checkLevel: "basic" as const },
    })),
  });
}

trackFocusRing();
trackDialogScroll();
window.addEventListener("error", () => reportClientIssue("javascript"));
window.addEventListener("unhandledrejection", () => reportClientIssue("unhandled_rejection"));
