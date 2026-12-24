BEGIN;

CREATE TABLE IF NOT EXISTS public.conversation_restrictions (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL,
  allergens text[] NOT NULL DEFAULT '{}',
  diet text CHECK (diet IS NULL OR diet IN ('veg', 'jain', 'eggetarian', 'nonveg')),
  expires_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (user_id, conversation_id)
);

ALTER TABLE public.conversation_restrictions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.conversation_restrictions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.conversation_restrictions TO service_role;

COMMIT;
