BEGIN;

ALTER TABLE public.conversation_restrictions
  ADD COLUMN IF NOT EXISTS max_dish_price numeric(10,2),
  ADD COLUMN IF NOT EXISTS max_order_total numeric(10,2);

ALTER TABLE public.conversation_restrictions
  ADD CONSTRAINT conversation_restrictions_max_dish_price_check
    CHECK (max_dish_price IS NULL OR max_dish_price BETWEEN 1 AND 100000),
  ADD CONSTRAINT conversation_restrictions_max_order_total_check
    CHECK (max_order_total IS NULL OR max_order_total BETWEEN 1 AND 100000);

COMMIT;
