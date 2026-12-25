import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { rateLimit } from "express-rate-limit";
import { requireAuth } from "../middleware/auth.middleware.js";
import { addGroupOrderItem, checkoutGroupOrder, createGroupOrder, getGroupOrder, GroupOrderError, joinGroupOrder, recoverGroupOrderCheckout, setGroupOrderItem } from "../services/group-order.service.js";
import { getConversationRestrictions } from "../services/conversation-restrictions.service.js";

const router = Router();
const groupIdSchema = z.string().uuid();
const dishIdSchema = z.string().regex(/^D\d{4}$/);
const inviteSchema = z.string().trim().regex(/^[A-Z0-9]{8}$/i);
const joinLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 12, standardHeaders: true, legacyHeaders: false });
router.use(requireAuth);
router.use((_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
function fail(error: unknown, res: Response) {
  if (error instanceof GroupOrderError) { res.status(error.statusCode).json({ error: error.message, code: error.code }); return; }
  console.error("Group order request failed", error instanceof Error ? error.message : "unknown error");
  res.status(503).json({ error: "Group order service is temporarily unavailable", code: "GROUP_ORDER_UNAVAILABLE" });
}
function userId(req: Request): string { if (!req.userId) throw new GroupOrderError("Authentication required", 401, "AUTHENTICATION_REQUIRED"); return req.userId; }

router.post("/", async (req, res) => {
  try { z.object({}).strict().parse(req.body ?? {}); res.status(201).json(await createGroupOrder(userId(req))); }
  catch (error) { if (error instanceof z.ZodError) res.status(400).json({ error: "Invalid group input" }); else fail(error, res); }
});

router.post("/join", joinLimiter, async (req, res) => {
  try { const id = userId(req); const body = z.object({ invite_code: inviteSchema }).strict().parse(req.body); const restrictions = await getConversationRestrictions(id, req.header("x-genie-conversation-id")); const group = await joinGroupOrder(id, body.invite_code, restrictions); res.status(200).json(await getGroupOrder(id, group.group_id)); }
  catch (error) { if (error instanceof z.ZodError) res.status(400).json({ error: "Provide a valid 8-character invitation code" }); else fail(error, res); }
});

router.get("/:groupId", async (req, res) => {
  try { const id = groupIdSchema.parse(req.params.groupId); res.status(200).json(await getGroupOrder(userId(req), id)); }
  catch (error) { if (error instanceof z.ZodError) res.status(400).json({ error: "Invalid group ID" }); else fail(error, res); }
});

router.post("/:groupId/items", async (req, res) => {
  try { const id = groupIdSchema.parse(req.params.groupId); const customerId = userId(req); const body = z.object({ dish_id: dishIdSchema, quantity: z.number().int().min(1).max(99) }).strict().parse(req.body); const restrictions = await getConversationRestrictions(customerId, req.header("x-genie-conversation-id")); res.status(200).json(await addGroupOrderItem(customerId, id, body.dish_id, body.quantity, restrictions)); }
  catch (error) { if (error instanceof z.ZodError) res.status(400).json({ error: "Invalid group cart item" }); else fail(error, res); }
});

router.patch("/:groupId/items/:dishId", async (req, res) => {
  try { const id = groupIdSchema.parse(req.params.groupId); const dish = dishIdSchema.parse(req.params.dishId); const body = z.object({ quantity: z.number().int().min(0).max(99) }).strict().parse(req.body); res.status(200).json(await setGroupOrderItem(userId(req), id, dish, body.quantity)); }
  catch (error) { if (error instanceof z.ZodError) res.status(400).json({ error: "Invalid group cart change" }); else fail(error, res); }
});

router.post("/:groupId/checkout", async (req, res) => {
  try { const id = groupIdSchema.parse(req.params.groupId); z.object({}).strict().parse(req.body ?? {}); const conversationId = z.string().uuid().parse(req.header("x-genie-conversation-id")); const result = await checkoutGroupOrder(userId(req), id, conversationId); res.status(200).json(result); }
  catch (error) { if (error instanceof z.ZodError) res.status(400).json({ error: "Invalid group checkout input" }); else fail(error, res); }
});

router.post("/:groupId/recover", async (req, res) => {
  try { const id = groupIdSchema.parse(req.params.groupId); z.object({}).strict().parse(req.body ?? {}); res.status(200).json(await recoverGroupOrderCheckout(userId(req), id)); }
  catch (error) { if (error instanceof z.ZodError) res.status(400).json({ error: "Invalid group recovery input" }); else fail(error, res); }
});

export default router;
