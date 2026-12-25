export function isAuthProviderRateLimit(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { status?: unknown; message?: unknown; code?: unknown };
  return candidate.status === 429
    || candidate.code === "over_request_rate_limit"
    || (typeof candidate.message === "string" && /rate\s*limit|too many requests/i.test(candidate.message));
}

export const AUTH_RATE_LIMITED_RESPONSE = {
  error: "Account access is temporarily rate-limited. Wait before trying again.",
  code: "AUTH_RATE_LIMITED",
} as const;
