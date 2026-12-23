import type { checkBotId } from "botid/server";

type Verdict = Awaited<ReturnType<typeof checkBotId>>;

export function canSubmit(verdict: Verdict) {
  // A skipped check can look human. Require a complete, unambiguous verdict.
  return verdict.isHuman === true && verdict.isBot === false &&
    verdict.isVerifiedBot === false && verdict.bypassed === false;
}
