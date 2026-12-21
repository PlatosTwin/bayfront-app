import { initBotId } from "botid/client/core";

if (process.env.NEXT_PUBLIC_BOT_CHECKS === "1") {
  initBotId({
    protect: ["/api/entries", "/api/feedback", "/api/visits", "/api/admin"].map(path => ({
      path, method: "POST", advancedOptions: { checkLevel: "basic" as const },
    })),
  });
}
