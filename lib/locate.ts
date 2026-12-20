export type LocationResult =
  | { kind: "on"; loc: { lat: number; lng: number; accuracy: number } }
  | { kind: "error"; reason: "blocked" | "timeout" | "unavailable" | "unsupported" };

export function locate(
  geo: Pick<Geolocation, "getCurrentPosition"> | undefined,
  signal: AbortSignal,
  finish: (result: LocationResult) => void,
) {
  if (!geo) return finish({ kind: "error", reason: "unsupported" });

  function request(precise: boolean) {
    if (signal.aborted) return;
    const fail = (code: number) => {
      if (signal.aborted) return;
      if (code === 1) return finish({ kind: "error", reason: "blocked" });
      // A network-based position can still work when a GPS reading isn't available.
      if (precise) return request(false);
      finish({ kind: "error", reason: code === 3 ? "timeout" : "unavailable" });
    };
    try {
      geo!.getCurrentPosition(({ coords }) => {
        if (!signal.aborted) finish({
          kind: "on",
          loc: { lat: coords.latitude, lng: coords.longitude, accuracy: Math.round(coords.accuracy) },
        });
      }, error => fail(error.code), {
        enableHighAccuracy: precise, timeout: precise ? 8000 : 7000, maximumAge: 60000,
      });
    } catch (error) {
      fail(error instanceof Error && error.name === "SecurityError" ? 1 : 2);
    }
  }
  request(true);
}
