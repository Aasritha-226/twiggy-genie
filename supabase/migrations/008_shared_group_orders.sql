BEGIN;

CREATE TABLE IF NOT EXISTS public.food_order_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  invite_code text NOT NULL UNIQUE CHECK (invite_code ~ '^[A-Z0-9]{8}$'),
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','CHECKOUT')),
  restaurant_id text REFERENCES public.restaurants(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  checkout_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.food_order_group_members (
  group_id uuid NOT NULL REFERENCES public.food_order_groups(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  diet text NOT NULL CHECK (diet IN ('veg','jain','eggetarian','nonveg')),
  allergens text[] NOT NULL DEFAULT '{}',
  joined_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (group_id,user_id)
);

CREATE TABLE IF NOT EXISTS public.food_order_group_items (
  group_id uuid NOT NULL,
  added_by uuid NOT NULL,
  dish_id text NOT NULL REFERENCES public.dishes(id),
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 99),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (group_id,dish_id),
  FOREIGN KEY (group_id,added_by) REFERENCES public.food_order_group_members(group_id,user_id) ON DELETE CASCADE
);

ALTER TABLE public.food_order_groups ADD COLUMN IF NOT EXISTS order_id uuid REFERENCES public.orders(id);
ALTER TABLE public.food_order_groups ADD COLUMN IF NOT EXISTS checkout_at timestamptz;
ALTER TABLE public.food_order_groups DROP CONSTRAINT IF EXISTS food_order_groups_status_check;
ALTER TABLE public.food_order_groups ADD CONSTRAINT food_order_groups_status_check CHECK (status IN ('OPEN','CHECKOUT','ORDERED'));

-- A transferred cart and each preview are explicitly bound to one group.
ALTER TABLE public.carts ADD COLUMN IF NOT EXISTS food_order_group_id uuid REFERENCES public.food_order_groups(id);
ALTER TABLE public.order_confirmations ADD COLUMN IF NOT EXISTS food_order_group_id uuid REFERENCES public.food_order_groups(id);
CREATE UNIQUE INDEX IF NOT EXISTS food_order_groups_one_checkout_per_owner
  ON public.food_order_groups(owner_user_id) WHERE status='CHECKOUT';

-- Preserve each participant's contribution when a dish is aggregated in the shared cart.
CREATE TABLE IF NOT EXISTS public.food_order_group_item_contributions (
  group_id uuid NOT NULL,
  dish_id text NOT NULL,
  user_id uuid NOT NULL,
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 99),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(group_id,dish_id,user_id),
  FOREIGN KEY(group_id,dish_id) REFERENCES public.food_order_group_items(group_id,dish_id) ON DELETE CASCADE,
  FOREIGN KEY(group_id,user_id) REFERENCES public.food_order_group_members(group_id,user_id) ON DELETE CASCADE
);

CREATE OR REPLACE FUNCTION public.assert_food_order_group_restrictions()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_cart public.carts%ROWTYPE; v_group public.food_order_groups%ROWTYPE; v_item record; v_member record;
BEGIN
  SELECT * INTO v_cart FROM public.carts WHERE user_id=NEW.user_id;
  IF NOT FOUND THEN RETURN NEW; END IF;
  FOR v_group IN SELECT * FROM public.food_order_groups WHERE id=v_cart.food_order_group_id AND owner_user_id=NEW.user_id AND status='CHECKOUT' LOOP
    FOR v_item IN SELECT dish_id FROM public.cart_items WHERE cart_id=v_cart.id LOOP
      FOR v_member IN SELECT user_id,diet,allergens FROM public.food_order_group_members WHERE group_id=v_group.id LOOP
        PERFORM public.assert_group_member_dish(v_member.user_id,v_item.dish_id,v_member.diet,v_member.allergens);
      END LOOP;
    END LOOP;
  END LOOP;
  RETURN NEW;
END; $$;

CREATE OR REPLACE FUNCTION public.consume_food_order_group_after_order()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.food_order_groups g SET status='ORDERED',order_id=NEW.id
  FROM public.carts c WHERE c.user_id=NEW.user_id AND c.food_order_group_id=g.id AND g.owner_user_id=NEW.user_id AND g.status='CHECKOUT';
  UPDATE public.carts SET food_order_group_id=NULL WHERE user_id=NEW.user_id;
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS assert_food_order_group_restrictions ON public.orders;
CREATE TRIGGER assert_food_order_group_restrictions BEFORE INSERT ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.assert_food_order_group_restrictions();
DROP TRIGGER IF EXISTS consume_food_order_group_after_order ON public.orders;
CREATE TRIGGER consume_food_order_group_after_order AFTER INSERT ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.consume_food_order_group_after_order();

CREATE OR REPLACE FUNCTION public.assert_group_order_confirmation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_cart public.carts%ROWTYPE;
BEGIN
  SELECT * INTO v_cart FROM public.carts WHERE user_id=NEW.user_id;
  IF v_cart.food_order_group_id IS NULL THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.food_order_groups g JOIN public.order_confirmations c ON c.food_order_group_id=g.id WHERE g.id=v_cart.food_order_group_id AND g.owner_user_id=NEW.user_id AND g.status='CHECKOUT' AND c.user_id=NEW.user_id AND c.cart_id=v_cart.id AND c.initial_approved_at IS NOT NULL AND c.consumed_at IS NULL AND c.invalidated_at IS NULL AND c.expires_at>clock_timestamp()) THEN RAISE EXCEPTION 'GROUP_CONFIRMATION_REQUIRED'; END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS assert_group_order_confirmation ON public.orders;
CREATE TRIGGER assert_group_order_confirmation BEFORE INSERT ON public.orders FOR EACH ROW EXECUTE FUNCTION public.assert_group_order_confirmation();

ALTER TABLE public.food_order_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.food_order_group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.food_order_group_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.food_order_group_item_contributions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.food_order_groups, public.food_order_group_members, public.food_order_group_items, public.food_order_group_item_contributions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.food_order_groups, public.food_order_group_members, public.food_order_group_items, public.food_order_group_item_contributions TO service_role;

CREATE OR REPLACE FUNCTION public.validate_group_allergens(p_allergens text[])
RETURNS text[] LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE v text; v_result text[] := '{}'::text[];
BEGIN
  FOREACH v IN ARRAY coalesce(p_allergens,'{}'::text[]) LOOP
    IF v IS NULL OR btrim(v)='' OR public.normalize_food_allergen(v)='' THEN RAISE EXCEPTION 'INVALID_GROUP_RESTRICTION'; END IF;
    IF length(public.normalize_food_allergen(v))>80 OR public.normalize_food_allergen(v) !~ '^[a-z0-9_]+$' THEN RAISE EXCEPTION 'INVALID_GROUP_RESTRICTION'; END IF;
    v_result:=array_append(v_result,public.normalize_food_allergen(v));
  END LOOP;
  SELECT coalesce(array_agg(DISTINCT x),'{}'::text[]) INTO v_result FROM unnest(v_result) AS a(x) WHERE x IS NOT NULL;
  RETURN v_result;
END; $$;

-- Preview confirmations inherit the association from the locked cart.
CREATE OR REPLACE FUNCTION public.bind_group_confirmation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  SELECT food_order_group_id INTO NEW.food_order_group_id FROM public.carts WHERE id=NEW.cart_id AND user_id=NEW.user_id;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS bind_group_confirmation ON public.order_confirmations;
CREATE TRIGGER bind_group_confirmation BEFORE INSERT ON public.order_confirmations FOR EACH ROW EXECUTE FUNCTION public.bind_group_confirmation();

CREATE OR REPLACE FUNCTION public.assert_group_member_dish(p_user_id uuid,p_dish_id text,p_group_diet text,p_group_allergens text[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_dish public.dishes%ROWTYPE;
BEGIN
  PERFORM public.assert_dish_allowed(p_user_id,p_dish_id);
  SELECT * INTO v_dish FROM public.dishes WHERE id=p_dish_id;
  PERFORM public.validate_group_allergens(v_dish.allergens);
  IF NOT (CASE p_group_diet WHEN 'veg' THEN v_dish.veg_type='veg' WHEN 'jain' THEN v_dish.veg_type='veg' AND v_dish.jain_friendly IS TRUE WHEN 'eggetarian' THEN v_dish.veg_type IN ('veg','egg') WHEN 'nonveg' THEN v_dish.veg_type IN ('veg','egg','nonveg') ELSE false END) THEN RAISE EXCEPTION 'GROUP_DIET_RESTRICTION'; END IF;
  IF EXISTS(SELECT 1 FROM unnest(coalesce(v_dish.allergens,'{}'::text[])) d(value) JOIN unnest(public.validate_group_allergens(p_group_allergens)) a(value) ON public.normalize_food_allergen(d.value)=a.value) THEN RAISE EXCEPTION 'GROUP_ALLERGEN_RESTRICTION'; END IF;
END; $$;

CREATE OR REPLACE FUNCTION public.create_food_order_group(p_user_id uuid, p_invite_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_profile public.profiles%ROWTYPE; v_group public.food_order_groups%ROWTYPE;
BEGIN
  SELECT * INTO v_profile FROM public.profiles WHERE id=p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'PROFILE_NOT_FOUND'; END IF;
  INSERT INTO public.food_order_groups(owner_user_id,invite_code) VALUES(p_user_id,p_invite_code) RETURNING * INTO v_group;
  INSERT INTO public.food_order_group_members(group_id,user_id,diet,allergens) VALUES(v_group.id,p_user_id,v_profile.diet,public.validate_group_allergens(v_profile.allergens));
  RETURN jsonb_build_object('group_id',v_group.id,'invite_code',v_group.invite_code,'status',v_group.status);
END; $$;

CREATE OR REPLACE FUNCTION public.join_food_order_group(p_user_id uuid,p_invite_code text,p_extra_diet text DEFAULT NULL,p_extra_allergens text[] DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_group public.food_order_groups%ROWTYPE; v_profile public.profiles%ROWTYPE; v_item record; v_diet text; v_allergens text[];
BEGIN
  SELECT * INTO v_group FROM public.food_order_groups WHERE invite_code=upper(p_invite_code);
  IF NOT FOUND OR v_group.status<>'OPEN' THEN RAISE EXCEPTION 'GROUP_NOT_JOINABLE'; END IF;
  PERFORM 1 FROM public.profiles WHERE id=v_group.owner_user_id FOR UPDATE;
  PERFORM 1 FROM public.profiles WHERE id=p_user_id FOR UPDATE;
  SELECT * INTO v_group FROM public.food_order_groups WHERE invite_code=upper(p_invite_code) FOR UPDATE;
  IF NOT FOUND OR v_group.status<>'OPEN' THEN RAISE EXCEPTION 'GROUP_NOT_JOINABLE'; END IF;
  SELECT * INTO v_profile FROM public.profiles WHERE id=p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'PROFILE_NOT_FOUND'; END IF;
  IF p_extra_diet IS NOT NULL AND p_extra_diet NOT IN ('veg','jain','eggetarian','nonveg') THEN RAISE EXCEPTION 'INVALID_GROUP_RESTRICTION'; END IF;
  v_diet:=CASE WHEN v_profile.diet='jain' OR p_extra_diet='jain' THEN 'jain' WHEN v_profile.diet='veg' OR p_extra_diet='veg' THEN 'veg' WHEN v_profile.diet='eggetarian' OR p_extra_diet='eggetarian' THEN 'eggetarian' ELSE 'nonveg' END;
  v_allergens:=public.validate_group_allergens(coalesce(v_profile.allergens,'{}'::text[]) || coalesce(p_extra_allergens,'{}'::text[]));
  FOR v_item IN SELECT d.id FROM public.food_order_group_items gi JOIN public.dishes d ON d.id=gi.dish_id WHERE gi.group_id=v_group.id LOOP
    PERFORM public.assert_group_member_dish(p_user_id,v_item.id,v_diet,v_allergens);
  END LOOP;
  INSERT INTO public.food_order_group_members(group_id,user_id,diet,allergens) VALUES(v_group.id,p_user_id,v_diet,v_allergens)
  ON CONFLICT(group_id,user_id) DO UPDATE SET diet=CASE WHEN public.food_order_group_members.diet='jain' OR EXCLUDED.diet='jain' THEN 'jain' WHEN public.food_order_group_members.diet='veg' OR EXCLUDED.diet='veg' THEN 'veg' WHEN public.food_order_group_members.diet='eggetarian' OR EXCLUDED.diet='eggetarian' THEN 'eggetarian' ELSE 'nonveg' END, allergens=(SELECT coalesce(array_agg(DISTINCT value) FILTER (WHERE value IS NOT NULL),'{}'::text[]) FROM unnest(public.food_order_group_members.allergens || EXCLUDED.allergens) AS a(value));
  RETURN jsonb_build_object('group_id',v_group.id,'invite_code',v_group.invite_code,'status',v_group.status);
END; $$;

CREATE OR REPLACE FUNCTION public.add_food_order_group_item(p_user_id uuid,p_group_id uuid,p_dish_id text,p_quantity integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_group public.food_order_groups%ROWTYPE; v_dish public.dishes%ROWTYPE; v_member record; v_existing integer; v_restaurant text; v_owner_user_id uuid;
BEGIN
  IF p_quantity NOT BETWEEN 1 AND 99 THEN RAISE EXCEPTION 'INVALID_QUANTITY'; END IF;
  -- Checkout takes the owner's profile lock before the group lock.
  SELECT owner_user_id INTO v_owner_user_id FROM public.food_order_groups WHERE id=p_group_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'GROUP_NOT_OPEN'; END IF;
  PERFORM 1 FROM public.profiles WHERE id=v_owner_user_id FOR UPDATE;
  PERFORM 1 FROM public.profiles WHERE id=p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PROFILE_NOT_FOUND'; END IF;
  SELECT * INTO v_group FROM public.food_order_groups WHERE id=p_group_id FOR UPDATE;
  IF NOT FOUND OR v_group.status<>'OPEN' THEN RAISE EXCEPTION 'GROUP_NOT_OPEN'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.food_order_group_members WHERE group_id=p_group_id AND user_id=p_user_id) THEN RAISE EXCEPTION 'GROUP_MEMBERSHIP_REQUIRED'; END IF;
  SELECT * INTO v_dish FROM public.dishes WHERE id=p_dish_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'DISH_NOT_FOUND'; END IF;
  SELECT restaurant_id INTO v_restaurant FROM public.food_order_group_items gi JOIN public.dishes d ON d.id=gi.dish_id WHERE gi.group_id=p_group_id LIMIT 1;
  IF v_restaurant IS NOT NULL AND v_restaurant<>v_dish.restaurant_id THEN RAISE EXCEPTION 'GROUP_RESTAURANT_CONFLICT'; END IF;
  FOR v_member IN SELECT m.user_id,m.diet,m.allergens FROM public.food_order_group_members m WHERE m.group_id=p_group_id LOOP
    PERFORM public.assert_group_member_dish(v_member.user_id,p_dish_id,v_member.diet,v_member.allergens);
  END LOOP;
  SELECT quantity INTO v_existing FROM public.food_order_group_items WHERE group_id=p_group_id AND dish_id=p_dish_id;
  IF coalesce(v_existing,0)+p_quantity>99 THEN RAISE EXCEPTION 'QUANTITY_LIMIT_EXCEEDED'; END IF;
  INSERT INTO public.food_order_group_items(group_id,added_by,dish_id,quantity) VALUES(p_group_id,p_user_id,p_dish_id,p_quantity)
  ON CONFLICT(group_id,dish_id) DO UPDATE SET quantity=public.food_order_group_items.quantity+EXCLUDED.quantity,updated_at=clock_timestamp();
  INSERT INTO public.food_order_group_item_contributions(group_id,dish_id,user_id,quantity) VALUES(p_group_id,p_dish_id,p_user_id,p_quantity)
  ON CONFLICT(group_id,dish_id,user_id) DO UPDATE SET quantity=public.food_order_group_item_contributions.quantity+EXCLUDED.quantity,updated_at=clock_timestamp();
  UPDATE public.food_order_groups SET restaurant_id=v_dish.restaurant_id WHERE id=p_group_id;
  RETURN jsonb_build_object('group_id',p_group_id,'dish_id',p_dish_id,'quantity',coalesce(v_existing,0)+p_quantity);
END; $$;

CREATE OR REPLACE FUNCTION public.tighten_food_order_group_member_restrictions(p_user_id uuid,p_group_id uuid,p_extra_diet text,p_extra_allergens text[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_group public.food_order_groups%ROWTYPE; v_member public.food_order_group_members%ROWTYPE; v_diet text; v_allergens text[]; v_item record; v_owner_user_id uuid;
BEGIN
  SELECT owner_user_id INTO v_owner_user_id FROM public.food_order_groups WHERE id=p_group_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'GROUP_NOT_OPEN'; END IF;
  PERFORM 1 FROM public.profiles WHERE id=v_owner_user_id FOR UPDATE;
  PERFORM 1 FROM public.profiles WHERE id=p_user_id FOR UPDATE;
  SELECT * INTO v_group FROM public.food_order_groups WHERE id=p_group_id FOR UPDATE;
  IF NOT FOUND OR v_group.status<>'OPEN' THEN RAISE EXCEPTION 'GROUP_NOT_OPEN'; END IF;
  SELECT * INTO v_member FROM public.food_order_group_members WHERE group_id=p_group_id AND user_id=p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'GROUP_MEMBERSHIP_REQUIRED'; END IF;
  IF p_extra_diet IS NOT NULL AND p_extra_diet NOT IN ('veg','jain','eggetarian','nonveg') THEN RAISE EXCEPTION 'INVALID_GROUP_RESTRICTION'; END IF;
  v_diet:=CASE WHEN v_member.diet='jain' OR p_extra_diet='jain' THEN 'jain' WHEN v_member.diet='veg' OR p_extra_diet='veg' THEN 'veg' WHEN v_member.diet='eggetarian' OR p_extra_diet='eggetarian' THEN 'eggetarian' ELSE 'nonveg' END;
  v_allergens:=public.validate_group_allergens(v_member.allergens || coalesce(p_extra_allergens,'{}'::text[]));
  FOR v_item IN SELECT dish_id FROM public.food_order_group_items WHERE group_id=p_group_id LOOP
    PERFORM public.assert_group_member_dish(p_user_id,v_item.dish_id,v_diet,v_allergens);
  END LOOP;
  UPDATE public.food_order_group_members SET diet=v_diet,allergens=v_allergens WHERE group_id=p_group_id AND user_id=p_user_id;
  RETURN jsonb_build_object('group_id',p_group_id,'restriction_count',cardinality(v_allergens),'diet',v_diet);
END; $$;

CREATE OR REPLACE FUNCTION public.set_food_order_group_item(p_user_id uuid,p_group_id uuid,p_dish_id text,p_quantity integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_group public.food_order_groups%ROWTYPE; v_old integer; v_delta integer; v_contribution record; v_reduce integer;
BEGIN
  IF p_quantity NOT BETWEEN 0 AND 99 THEN RAISE EXCEPTION 'INVALID_QUANTITY'; END IF;
  SELECT * INTO v_group FROM public.food_order_groups WHERE id=p_group_id FOR UPDATE;
  IF NOT FOUND OR v_group.status<>'OPEN' THEN RAISE EXCEPTION 'GROUP_NOT_OPEN'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.food_order_group_members WHERE group_id=p_group_id AND user_id=p_user_id) THEN RAISE EXCEPTION 'GROUP_MEMBERSHIP_REQUIRED'; END IF;
  IF p_quantity=0 THEN DELETE FROM public.food_order_group_items WHERE group_id=p_group_id AND dish_id=p_dish_id;
  ELSE
    SELECT quantity INTO v_old FROM public.food_order_group_items WHERE group_id=p_group_id AND dish_id=p_dish_id;
    UPDATE public.food_order_group_items SET quantity=p_quantity,updated_at=clock_timestamp() WHERE group_id=p_group_id AND dish_id=p_dish_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'GROUP_ITEM_NOT_FOUND'; END IF;
    v_delta:=p_quantity-v_old;
    IF v_delta>0 THEN
      INSERT INTO public.food_order_group_item_contributions(group_id,dish_id,user_id,quantity) VALUES(p_group_id,p_dish_id,p_user_id,v_delta)
      ON CONFLICT(group_id,dish_id,user_id) DO UPDATE SET quantity=public.food_order_group_item_contributions.quantity+EXCLUDED.quantity,updated_at=clock_timestamp();
    ELSIF v_delta<0 THEN
      v_reduce:=-v_delta;
      FOR v_contribution IN SELECT user_id,quantity FROM public.food_order_group_item_contributions WHERE group_id=p_group_id AND dish_id=p_dish_id ORDER BY updated_at DESC,user_id DESC LOOP
        IF v_reduce<=0 THEN EXIT; END IF;
        IF v_contribution.quantity<=v_reduce THEN
          DELETE FROM public.food_order_group_item_contributions WHERE group_id=p_group_id AND dish_id=p_dish_id AND user_id=v_contribution.user_id;
          v_reduce:=v_reduce-v_contribution.quantity;
        ELSE
          UPDATE public.food_order_group_item_contributions SET quantity=quantity-v_reduce,updated_at=clock_timestamp() WHERE group_id=p_group_id AND dish_id=p_dish_id AND user_id=v_contribution.user_id;
          v_reduce:=0;
        END IF;
      END LOOP;
    END IF;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.food_order_group_items WHERE group_id=p_group_id) THEN UPDATE public.food_order_groups SET restaurant_id=NULL WHERE id=p_group_id; END IF;
  RETURN jsonb_build_object('group_id',p_group_id,'dish_id',p_dish_id,'quantity',p_quantity);
END; $$;

DROP FUNCTION IF EXISTS public.checkout_food_order_group(uuid,uuid);
CREATE OR REPLACE FUNCTION public.checkout_food_order_group(p_user_id uuid,p_group_id uuid,p_conversation_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_group public.food_order_groups%ROWTYPE; v_item record; v_member record; v_cart jsonb; v_count integer:=0; v_group_diet text; v_group_allergens text[];
BEGIN
  PERFORM 1 FROM public.profiles WHERE id=p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PROFILE_NOT_FOUND'; END IF;
  PERFORM 1 FROM public.carts WHERE user_id=p_user_id FOR UPDATE;
  SELECT * INTO v_group FROM public.food_order_groups WHERE id=p_group_id;
  IF NOT FOUND OR v_group.owner_user_id<>p_user_id THEN RAISE EXCEPTION 'GROUP_OWNER_REQUIRED'; END IF;
  IF EXISTS(SELECT 1 FROM public.food_order_groups WHERE owner_user_id=p_user_id AND status='CHECKOUT') THEN RAISE EXCEPTION 'OWNER_GROUP_CHECKOUT_ACTIVE'; END IF;
  SELECT * INTO v_group FROM public.food_order_groups WHERE id=p_group_id FOR UPDATE;
  IF v_group.status<>'OPEN' THEN RAISE EXCEPTION 'GROUP_ALREADY_CHECKOUT'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.food_order_group_items WHERE group_id=p_group_id) THEN RAISE EXCEPTION 'GROUP_CART_EMPTY'; END IF;
  IF EXISTS(SELECT 1 FROM public.cart_items ci JOIN public.carts c ON c.id=ci.cart_id WHERE c.user_id=p_user_id) THEN RAISE EXCEPTION 'OWNER_CART_MUST_BE_EMPTY'; END IF;
  FOR v_item IN SELECT dish_id FROM public.food_order_group_items WHERE group_id=p_group_id LOOP
    FOR v_member IN SELECT user_id,diet,allergens FROM public.food_order_group_members WHERE group_id=p_group_id LOOP
      PERFORM public.assert_group_member_dish(v_member.user_id,v_item.dish_id,v_member.diet,v_member.allergens);
    END LOOP;
  END LOOP;
  SELECT CASE WHEN bool_or(diet='jain') THEN 'jain' WHEN bool_or(diet='veg') THEN 'veg' WHEN bool_or(diet='eggetarian') THEN 'eggetarian' ELSE 'nonveg' END,
    coalesce(array_agg(DISTINCT allergen) FILTER (WHERE allergen IS NOT NULL),'{}'::text[])
    INTO v_group_diet,v_group_allergens
    FROM public.food_order_group_members m LEFT JOIN LATERAL unnest(m.allergens) AS a(allergen) ON true
    WHERE m.group_id=p_group_id;
  FOR v_item IN SELECT dish_id,quantity FROM public.food_order_group_items WHERE group_id=p_group_id ORDER BY dish_id LOOP
    PERFORM public.mutate_cart(p_user_id,'add',v_item.dish_id,v_item.quantity);
    v_count:=v_count+1;
  END LOOP;
  UPDATE public.carts SET food_order_group_id=p_group_id WHERE user_id=p_user_id;
  INSERT INTO public.conversation_restrictions(user_id,conversation_id,allergens,diet,expires_at)
  VALUES(p_user_id,p_conversation_id,v_group_allergens,v_group_diet,clock_timestamp()+interval '4 hours')
  ON CONFLICT(user_id,conversation_id) DO UPDATE SET
    allergens=(SELECT coalesce(array_agg(DISTINCT value) FILTER (WHERE value IS NOT NULL),'{}'::text[]) FROM unnest(public.conversation_restrictions.allergens || EXCLUDED.allergens) AS a(value)),
    diet=CASE WHEN public.conversation_restrictions.diet='jain' OR EXCLUDED.diet='jain' THEN 'jain' WHEN public.conversation_restrictions.diet='veg' OR EXCLUDED.diet='veg' THEN 'veg' WHEN public.conversation_restrictions.diet='eggetarian' OR EXCLUDED.diet='eggetarian' THEN 'eggetarian' ELSE 'nonveg' END,
    expires_at=greatest(public.conversation_restrictions.expires_at,EXCLUDED.expires_at),updated_at=clock_timestamp();
  UPDATE public.food_order_groups SET status='CHECKOUT',checkout_at=clock_timestamp() WHERE id=p_group_id;
  RETURN jsonb_build_object('group_id',p_group_id,'imported_items',v_count,'next_step','Use the normal order preview and explicit approval flow');
END; $$;

CREATE OR REPLACE FUNCTION public.recover_food_order_group_checkout(p_user_id uuid,p_group_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_group public.food_order_groups%ROWTYPE; v_cart public.carts%ROWTYPE;
BEGIN
  PERFORM 1 FROM public.profiles WHERE id=p_user_id FOR UPDATE;
  SELECT * INTO v_cart FROM public.carts WHERE user_id=p_user_id FOR UPDATE;
  SELECT * INTO v_group FROM public.food_order_groups WHERE id=p_group_id FOR UPDATE;
  IF NOT FOUND OR v_group.owner_user_id<>p_user_id THEN RAISE EXCEPTION 'GROUP_OWNER_REQUIRED'; END IF;
  IF v_group.status<>'CHECKOUT' THEN RAISE EXCEPTION 'GROUP_NOT_CHECKOUT'; END IF;
  IF v_group.checkout_at>clock_timestamp()-interval '15 minutes' AND NOT EXISTS (SELECT 1 FROM public.order_confirmations c WHERE c.user_id=p_user_id AND c.food_order_group_id=p_group_id AND c.consumed_at IS NULL AND c.invalidated_at IS NULL AND c.expires_at<=clock_timestamp()) THEN RAISE EXCEPTION 'GROUP_CHECKOUT_NOT_ABANDONED'; END IF;
  UPDATE public.order_confirmations SET invalidated_at=clock_timestamp() WHERE user_id=p_user_id AND food_order_group_id=p_group_id AND consumed_at IS NULL AND invalidated_at IS NULL;
  IF v_cart.food_order_group_id=p_group_id THEN
    DELETE FROM public.cart_items WHERE cart_id=v_cart.id;
    UPDATE public.carts SET restaurant_id=NULL,food_order_group_id=NULL,version=version+1,updated_at=clock_timestamp() WHERE id=v_cart.id;
  END IF;
  UPDATE public.food_order_groups SET status='OPEN',checkout_at=NULL WHERE id=p_group_id;
  RETURN jsonb_build_object('group_id',p_group_id,'status','OPEN','recovered',true);
END; $$;

REVOKE ALL ON FUNCTION public.assert_group_member_dish(uuid,text,text,text[]),public.validate_group_allergens(text[]),public.create_food_order_group(uuid,text),public.join_food_order_group(uuid,text,text,text[]),public.add_food_order_group_item(uuid,uuid,text,integer),public.tighten_food_order_group_member_restrictions(uuid,uuid,text,text[]),public.set_food_order_group_item(uuid,uuid,text,integer),public.checkout_food_order_group(uuid,uuid,uuid),public.recover_food_order_group_checkout(uuid,uuid),public.assert_food_order_group_restrictions(),public.consume_food_order_group_after_order(),public.bind_group_confirmation(),public.assert_group_order_confirmation() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.assert_group_member_dish(uuid,text,text,text[]),public.validate_group_allergens(text[]),public.create_food_order_group(uuid,text),public.join_food_order_group(uuid,text,text,text[]),public.add_food_order_group_item(uuid,uuid,text,integer),public.tighten_food_order_group_member_restrictions(uuid,uuid,text,text[]),public.set_food_order_group_item(uuid,uuid,text,integer),public.checkout_food_order_group(uuid,uuid,uuid),public.recover_food_order_group_checkout(uuid,uuid),public.assert_food_order_group_restrictions(),public.consume_food_order_group_after_order(),public.bind_group_confirmation(),public.assert_group_order_confirmation() TO service_role;

COMMIT;
