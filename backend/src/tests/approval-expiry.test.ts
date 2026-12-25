import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Request, Response } from "express";
import { mapApprovalRouteFailure } from "../services/approval-errors.js";
import { createPlaceOrderHandler } from "../routes/place-order.handler.js";

const migration004 = readFileSync(fileURLToPath(new URL("../../../supabase/migrations/004_order_functions.sql", import.meta.url)), "utf8");
const migration006 = readFileSync(fileURLToPath(new URL("../../../supabase/migrations/006_approval_tracking.sql", import.meta.url)), "utf8");
const orderService = readFileSync(fileURLToPath(new URL("../services/order.service.js", import.meta.url)), "utf8");
const mcpOrderTools = readFileSync(fileURLToPath(new URL("../mcp/tools/order.tools.js", import.meta.url)), "utf8");

test("approval route preserves the expired-confirmation status and code", () => {
  assert.deepEqual(mapApprovalRouteFailure(new Error("CONFIRMATION_EXPIRED")), {
    statusCode: 410,
    code: "CONFIRMATION_EXPIRED",
    message: "Confirmation expired. Request a new order preview",
  });
});

test("complete REST placement handler returns 410 and never calls placement when initial approval RPC reports expiry", async () => {
  let statusCode = 0;
  let responseBody: any;
  let recordApprovalCalls = 0;
  let placeOrderCalls = 0;
  let restrictionChecks = 0;
  const handler = createPlaceOrderHandler({
    assertRestrictions: async () => { restrictionChecks += 1; },
    recordInitialApproval: async () => {
      recordApprovalCalls += 1;
      return { error: { code: "P0001", message: "Database request failed", details: "CONFIRMATION_EXPIRED" } };
    },
    placeOrder: async () => { placeOrderCalls += 1; return {} as any; },
  });
  const req = { body: { confirmation_id: "00000000-0000-4000-8000-000000000001" }, userId: "user-1", header: () => undefined } as unknown as Request;
  const res = {
    status(code: number) { statusCode = code; return this; },
    json(body: unknown) { responseBody = body; return this; },
  } as unknown as Response;

  await handler(req, res);

  assert.equal(statusCode, 410);
  assert.equal(responseBody.code, "CONFIRMATION_EXPIRED");
  assert.equal(restrictionChecks, 1);
  assert.equal(recordApprovalCalls, 1);
  assert.equal(placeOrderCalls, 0, "expired request must not reach placeOrder");
});

test("complete REST placement handler retains the successful placement path", async () => {
  let statusCode = 0;
  let responseBody: any;
  let placeOrderCalls = 0;
  const order = { order_id: "order-1", status: "PLACED" };
  const handler = createPlaceOrderHandler({
    assertRestrictions: async () => undefined,
    recordInitialApproval: async () => ({ error: null }),
    placeOrder: async () => { placeOrderCalls += 1; return order as any; },
  });
  const req = { body: { confirmation_id: "00000000-0000-4000-8000-000000000001" }, userId: "user-1", header: () => undefined } as unknown as Request;
  const res = {
    status(code: number) { statusCode = code; return this; },
    json(body: unknown) { responseBody = body; return this; },
  } as unknown as Response;

  await handler(req, res);

  assert.equal(statusCode, 201);
  assert.equal(responseBody, order);
  assert.equal(placeOrderCalls, 1);
});

test("expired confirmations remain rejected for approval, reuse, and placement", () => {
  const initialApproval = migration006.slice(migration006.indexOf("CREATE OR REPLACE FUNCTION public.record_initial_approval"));
  const highValueApproval = migration004.slice(migration004.indexOf("CREATE OR REPLACE FUNCTION public.confirm_high_value_order"), migration004.indexOf("CREATE OR REPLACE FUNCTION public.place_order"));
  const placeOrder = migration004.slice(migration004.indexOf("CREATE OR REPLACE FUNCTION public.place_order"));
  assert.match(initialApproval, /expires_at\s*<=\s*clock_timestamp\(\)/);
  assert.match(highValueApproval, /expires_at\s*<=\s*clock_timestamp\(\)/);
  assert.match(placeOrder, /expires_at\s*<=\s*clock_timestamp\(\)/);
  assert.match(placeOrder, /CONFIRMATION_ALREADY_USED/);
  assert.match(orderService, /CONFIRMATION_EXPIRED:\s*\{\s*statusCode:\s*410/);
});

test("MCP order failures preserve the structured confirmation error code", () => {
  assert.match(mcpOrderTools, /if \(error instanceof OrderError\)/);
  assert.match(mcpOrderTools, /code:\s*error\.code/);
  assert.match(orderService, /new OrderError\("Confirmation expired\. Request a new order preview", 410, "CONFIRMATION_EXPIRED"\)/);
});

test("unknown approval failures remain generic and do not expose internal details", () => {
  assert.deepEqual(mapApprovalRouteFailure(new Error("private database detail")), {
    statusCode: 500,
    code: "APPROVAL_OPERATION_FAILED",
    message: "Approval operation failed",
  });
});
