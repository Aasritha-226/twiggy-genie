export interface ApprovalRouteFailure {
  statusCode: number;
  code: string;
  message: string;
}

const knownFailures: Record<string, Omit<ApprovalRouteFailure, "code">> = {
  CONFIRMATION_NOT_FOUND: { statusCode: 404, message: "Order confirmation not found" },
  CONFIRMATION_ALREADY_USED: { statusCode: 409, message: "This confirmation has already been used" },
  CONFIRMATION_INVALIDATED: { statusCode: 409, message: "Confirmation is no longer valid. Request a new preview" },
  CONFIRMATION_EXPIRED: { statusCode: 410, message: "Confirmation expired. Request a new order preview" },
  INITIAL_APPROVAL_REQUIRED: { statusCode: 409, message: "Explicit customer approval is required" },
  EXTRA_CONFIRMATION_NOT_REQUIRED: { statusCode: 409, message: "This order does not require additional confirmation" },
};

export function mapApprovalRouteFailure(error: unknown): ApprovalRouteFailure {
  const source = error && typeof error === "object" ? error as Record<string, unknown> : {};
  const details = [
    error instanceof Error ? error.message : undefined,
    source.message,
    source.details,
    source.hint,
  ].filter((value): value is string => typeof value === "string").join(" ");
  const code = Object.keys(knownFailures).find((candidate) => details.includes(candidate));
  if (code) return { code, ...knownFailures[code]! };
  return {
    statusCode: 500,
    code: "APPROVAL_OPERATION_FAILED",
    message: "Approval operation failed",
  };
}
