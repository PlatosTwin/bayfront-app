import type { Instrumentation } from "next";

// Extract only a fixed category and browser family. Do not forward the error,
// request path, headers, stack, or any user-entered content.
export const onRequestError: Instrumentation.onRequestError = async (_, request) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const path = request.path.split("?")[0];
  if (path === "/api/diagnostics") return;
  const { writeDiagnostic } = await import("./lib/monitor");
  const agent = request.headers["user-agent"];
  const code = path === "/api/entries" ? "report_error"
    : path === "/api/feedback" ? "feedback_error" : "server_error";
  await writeDiagnostic(code, typeof agent === "string" ? agent : undefined);
};
