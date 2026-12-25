import dotenv from "dotenv";
import { fileURLToPath } from "node:url";
import { fetchWithTimeout } from "../utils/fetch-timeout.js";

const backendEnvPath = fileURLToPath(new URL("../../.env", import.meta.url));

export function loadIntegrationEnvironment() {
  dotenv.config({ path: backendEnvPath, quiet: true });
  const missing = ["SUPABASE_URL", "SUPABASE_SECRET_KEY", "SUPABASE_PUBLISHABLE_KEY"]
    .filter((key) => !process.env[key]);
  if (missing.length) {
    throw new Error(`Integration environment is incomplete (${missing.join(", ")}). Set these in backend/.env or the process environment.`);
  }

  const configured = process.env.TEST_BASE_URL || "http://127.0.0.1:5000";
  let parsed: URL;
  try { parsed = new URL(configured); }
  catch { throw new Error("TEST_BASE_URL must be an absolute http:// or https:// URL."); }
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("TEST_BASE_URL must use http:// or https://.");
  }
  return parsed.origin;
}

export function progress(message: string) {
  console.log(`[integration ${new Date().toISOString()}] ${message}`);
}

export async function stage<T>(name: string, operation: () => Promise<T>): Promise<T> {
  const startedAt = Date.now();
  progress(`${name} — started`);
  try {
    const result = await operation();
    progress(`${name} — completed in ${Date.now() - startedAt} ms`);
    return result;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    progress(`${name} — FAILED after ${Date.now() - startedAt} ms: ${detail}`);
    throw new Error(`Integration stage failed: ${name}: ${detail}`, { cause: error });
  }
}

export async function requestJson(url: string, init: RequestInit = {}, timeoutMs = 15_000) {
  let response: Response;
  try {
    response = await fetchWithTimeout(url, init, timeoutMs);
  } catch (error) {
    const cause = error && typeof error === "object" && "cause" in error ? (error as { cause?: { code?: string; message?: string } }).cause : undefined;
    const code = cause?.code;
    const detail = code === "EACCES"
      ? "the runtime denied localhost socket access (run this command in a terminal with localhost access)"
      : code === "ECONNREFUSED"
        ? "no backend is listening at this address (start the backend and retry)"
        : code === "ENETUNREACH"
          ? "the backend address is unreachable from this runtime"
          : error instanceof Error ? error.message : String(error);
    throw new Error(`HTTP request to ${new URL(url).origin}${new URL(url).pathname} failed within its ${timeoutMs} ms deadline: ${detail}`);
  }
  const text = await response.text();
  let data: any;
  try { data = text ? JSON.parse(text) : {}; }
  catch { throw new Error(`HTTP ${response.status} from ${new URL(url).pathname} returned a non-JSON response.`); }
  return { status: response.status, ok: response.ok, data };
}

export async function verifyBackend(baseUrl: string) {
  const result = await requestJson(`${baseUrl}/api/health`, {}, 8_000);
  if (!result.ok || result.data?.status !== "healthy" || result.data?.database !== "connected") {
    throw new Error(`Backend preflight failed at ${baseUrl}/api/health (HTTP ${result.status}). Start the backend and verify its database connection.`);
  }
  progress(`backend preflight passed at ${baseUrl} (database connected)`);
}

export async function closeWithDeadline(label: string, close: () => Promise<unknown>, timeoutMs = 5_000) {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      close(),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`close timed out after ${timeoutMs} ms`)), timeoutMs); }),
    ]);
  } catch (error) {
    progress(`${label} cleanup warning: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
