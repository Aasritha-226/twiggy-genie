const base = process.env.PUBLIC_BASE_URL;
if (!base) throw new Error("Set PUBLIC_BASE_URL in the current shell");
for (const path of ["/", "/api/health", "/app/"]) {
  const response = await fetch(new URL(path, base), { signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error(`${path} returned HTTP ${response.status}`);
  if (path === "/api/health") {
    const body = await response.json() as { status?: string; database?: string };
    if (body.status !== "healthy" || body.database !== "connected") throw new Error("Public health endpoint did not report healthy database connectivity");
  }
  if (path === "/app/" && !(await response.text()).toLowerCase().includes("shared group order")) throw new Error("Public frontend does not contain the current app build");
  console.log(`${path}: HTTP ${response.status}`);
}
