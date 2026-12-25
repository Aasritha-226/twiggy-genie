export function groupOrderErrorStatus(code: string): number {
  if (code === "GROUP_OWNER_REQUIRED" || code === "GROUP_MEMBERSHIP_REQUIRED") return 403;
  if (code.endsWith("_NOT_FOUND")) return 404;
  return 409;
}
