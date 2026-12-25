export const sendAdmin = (method: "POST" | "PATCH", body: object) => fetch("/api/admin", {
  method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});
