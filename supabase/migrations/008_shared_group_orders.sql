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
ALTER TABLE public.food_order_groups DROP CONSTRAINT IF EXISTS food_order_groups_status_check;
ALTER TABLE public.food_order_groups ADD CONSTRAINT food_order_groups_status_check CHECK (status IN ('OPEN','CHECKOUT','ORDERED'));

CREATE OR REPLACE FUNCTION public.assert_food_order_group_restrictions()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_cart public.carts%ROWTYPE; v_group public.food_order_groups%ROWTYPE; v_item record; v_member record;
BEGIN
  SELECT * INTO v_cart FROM public.carts WHERE user_id=NEW.user_id;
  IF NOT FOUND THEN RETURN NEW; END IF;
  FOR v_group IN SELECT * FROM public.food_order_groups WHERE owner_user_id=NEW.user_id AND status='CHECKOUT' FOR UPDATE LOOP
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
  UPDATE public.food_order_groups SET status='ORDERED',order_id=NEW.id
  WHERE owner_user_id=NEW.user_id AND status='CHECKOUT';
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS assert_food_order_group_restrictions ON public.orders;
CREATE TRIGGER assert_food_order_group_restrictions BEFORE INSERT ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.assert_food_order_group_restrictions();
DROP TRIGGER IF EXISTS consume_food_order_group_after_order ON public.orders;
CREATE TRIGGER consume_food_order_group_after_order AFTER INSERT ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.consume_food_order_group_after_order();

ALTER TABLE public.food_order_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.food_order_group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.food_order_group_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.food_order_groups, public.food_order_group_members, public.food_order_group_items FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.food_order_groups, public.food_order_group_members, public.food_order_group_items TO service_role;

CREATE OR REPLACE FUNCTION public.assert_group_member_dish(p_user_id uuid,p_dish_id text,p_group_diet text,p_group_allergens text[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_dish public.dishes%ROWTYPE;
BEGIN
  PERFORM public.assert_dish_allowed(p_user_id,p_dish_id);
  SELECT * INTO v_dish FROM public.dishes WHERE id=p_dish_id;
  IF NOT (CASE p_group_diet WHEN 'veg' THEN v_dish.veg_type='veg' WHEN 'jain' THEN v_dish.veg_type='veg' AND v_dish.jain_friendly IS TRUE WHEN 'eggetarian' THEN v_dish.veg_type IN ('veg','egg') WHEN 'nonveg' THEN v_dish.veg_type IN ('veg','egg','nonveg') ELSE false END) THEN RAISE EXCEPTION 'GROUP_DIET_RESTRICTION'; END IF;
  IF EXISTS(SELECT 1 FROM unnest(v_dish.allergens) d(value) JOIN unnest(p_group_allergens) a(value) ON public.normalize_food_allergen(d.value)=public.normalize_food_allergen(a.value)) THEN RAISE EXCEPTION 'GROUP_ALLERGEN_RESTRICTION'; END IF;
END; $$;

CREATE OR REPLACE FUNCTION public.create_food_order_group(p_user_id uuid, p_invite_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_profile public.profiles%ROWTYPE; v_group public.food_order_groups%ROWTYPE;
BEGIN
  SELECT * INTO v_profile FROM public.profiles WHERE id=p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'PROFILE_NOT_FOUND'; END IF;
  INSERT INTO public.food_order_groups(owner_user_id,invite_code) VALUES(p_user_id,p_invite_code) RETURNING * INTO v_group;
  INSERT INTO public.food_order_group_members(group_id,user_id,diet,allergens) VALUES(v_group.id,p_user_id,v_profile.diet,v_profile.allergens);
  RETURN jsonb_build_object('group_id',v_group.id,'invite_code',v_group.invite_code,'status',v_group.status);
END; $$;

CREATE OR REPLACE FUNCTION public.join_food_order_group(p_user_id uuid,p_invite_code text,p_extra_diet text DEFAULT NULL,p_extra_allergens text[] DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_group public.food_order_groups%ROWTYPE; v_profile public.profiles%ROWTYPE; v_item record; v_diet text; v_allergens text[];
BEGIN
  SELECT * INTO v_group FROM public.food_order_groups WHERE invite_code=upper(p_invite_code) FOR UPDATE;
  IF NOT FOUND OR v_group.status<>'OPEN' THEN RAISE EXCEPTION 'GROUP_NOT_JOINABLE'; END IF;
  SELECT * INTO v_profile FROM public.profiles WHERE id=p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'PROFILE_NOT_FOUND'; END IF;
  IF p_extra_diet IS NOT NULL AND p_extra_diet NOT IN ('veg','jain','eggetarian','nonveg') THEN RAISE EXCEPTION 'INVALID_GROUP_RESTRICTION'; END IF;
  v_diet:=CASE WHEN v_profile.diet='jain' OR p_extra_diet='jain' THEN 'jain' WHEN v_profile.diet='veg' OR p_extra_diet='veg' THEN 'veg' WHEN v_profile.diet='eggetarian' OR p_extra_diet='eggetarian' THEN 'eggetarian' ELSE 'nonveg' END;
  SELECT coalesce(array_agg(DISTINCT value),'{}') INTO v_allergens FROM unnest(coalesce(v_profile.allergens,'{}') || coalesce(p_extra_allergens,'{}')) AS a(value);
  FOR v_item IN SELECT d.id FROM public.food_order_group_items gi JOIN public.dishes d ON d.id=gi.dish_id WHERE gi.group_id=v_group.id LOOP
    PERFORM public.assert_group_member_dish(p_user_id,v_item.id,v_diet,v_allergens);
  END LOOP;
  INSERT INTO public.food_order_group_members(group_id,user_id,diet,allergens) VALUES(v_group.id,p_user_id,v_diet,v_allergens)
  ON CONFLICT(group_id,user_id) DO UPDATE SET diet=CASE WHEN public.food_order_group_members.diet='jain' OR EXCLUDED.diet='jain' THEN 'jain' WHEN public.food_order_group_members.diet='veg' OR EXCLUDED.diet='veg' THEN 'veg' WHEN public.food_order_group_members.diet='eggetarian' OR EXCLUDED.diet='eggetarian' THEN 'eggetarian' ELSE 'nonveg' END, allergens=(SELECT coalesce(array_agg(DISTINCT value),'{}') FROM unnest(public.food_order_group_members.allergens || EXCLUDED.allergens) AS a(value));
  RETURN jsonb_build_object('group_id',v_group.id,'invite_code',v_group.invite_code,'status',v_group.status);
END; $$;

CREATE OR REPLACE FUNCTION public.add_food_order_group_item(p_user_id uuid,p_group_id uuid,p_dish_id text,p_quantity integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_group public.food_order_groups%ROWTYPE; v_dish public.dishes%ROWTYPE; v_member record; v_existing integer; v_restaurant text;
BEGIN
  IF p_quantity NOT BETWEEN 1 AND 99 THEN RAISE EXCEPTION 'INVALID_QUANTITY'; END IF;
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
  ON CONFLICT(group_id,dish_id) DO UPDATE SET quantity=public.food_order_group_items.quantity+EXCLUDED.quantity,added_by=EXCLUDED.added_by,updated_at=clock_timestamp();
  UPDATE public.food_order_groups SET restaurant_id=v_dish.restaurant_id WHERE id=p_group_id;
  RETURN jsonb_build_object('group_id',p_group_id,'dish_id',p_dish_id,'quantity',coalesce(v_existing,0)+p_quantity);
END; $$;

CREATE OR REPLACE FUNCTION public.tighten_food_order_group_member_restrictions(p_user_id uuid,p_group_id uuid,p_extra_diet text,p_extra_allergens text[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_group public.food_order_groups%ROWTYPE; v_member public.food_order_group_members%ROWTYPE; v_diet text; v_allergens text[]; v_item record;
BEGIN
  SELECT * INTO v_group FROM public.food_order_groups WHERE id=p_group_id FOR UPDATE;
  IF NOT FOUND OR v_group.status<>'OPEN' THEN RAISE EXCEPTION 'GROUP_NOT_OPEN'; END IF;
  SELECT * INTO v_member FROM public.food_order_group_members WHERE group_id=p_group_id AND user_id=p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'GROUP_MEMBERSHIP_REQUIRED'; END IF;
  IF p_extra_diet IS NOT NULL AND p_extra_diet NOT IN ('veg','jain','eggetarian','nonveg') THEN RAISE EXCEPTION 'INVALID_GROUP_RESTRICTION'; END IF;
  v_diet:=CASE WHEN v_member.diet='jain' OR p_extra_diet='jain' THEN 'jain' WHEN v_member.diet='veg' OR p_extra_diet='veg' THEN 'veg' WHEN v_member.diet='eggetarian' OR p_extra_diet='eggetarian' THEN 'eggetarian' ELSE 'nonveg' END;
  SELECT coalesce(array_agg(DISTINCT value),'{}') INTO v_allergens FROM unnest(v_member.allergens || coalesce(p_extra_allergens,'{}')) AS a(value);
  FOR v_item IN SELECT dish_id FROM public.food_order_group_items WHERE group_id=p_group_id LOOP
    PERFORM public.assert_group_member_dish(p_user_id,v_item.dish_id,v_diet,v_allergens);
  END LOOP;
  UPDATE public.food_order_group_members SET diet=v_diet,allergens=v_allergens WHERE group_id=p_group_id AND user_id=p_user_id;
  RETURN jsonb_build_object('group_id',p_group_id,'restriction_count',cardinality(v_allergens),'diet',v_diet);
END; $$;

CREATE OR REPLACE FUNCTION public.set_food_order_group_item(p_user_id uuid,p_group_id uuid,p_dish_id text,p_quantity integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_group public.food_order_groups%ROWTYPE;
BEGIN
  IF p_quantity NOT BETWEEN 0 AND 99 THEN RAISE EXCEPTION 'INVALID_QUANTITY'; END IF;
  SELECT * INTO v_group FROM public.food_order_groups WHERE id=p_group_id FOR UPDATE;
  IF NOT FOUND OR v_group.status<>'OPEN' THEN RAISE EXCEPTION 'GROUP_NOT_OPEN'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.food_order_group_members WHERE group_id=p_group_id AND user_id=p_user_id) THEN RAISE EXCEPTION 'GROUP_MEMBERSHIP_REQUIRED'; END IF;
  IF p_quantity=0 THEN DELETE FROM public.food_order_group_items WHERE group_id=p_group_id AND dish_id=p_dish_id;
  ELSE UPDATE public.food_order_group_items SET quantity=p_quantity,updated_at=clock_timestamp() WHERE group_id=p_group_id AND dish_id=p_dish_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'GROUP_ITEM_NOT_FOUND'; END IF;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.food_order_group_items WHERE group_id=p_group_id) THEN UPDATE public.food_order_groups SET restaurant_id=NULL WHERE id=p_group_id; END IF;
  RETURN jsonb_build_object('group_id',p_group_id,'dish_id',p_dish_id,'quantity',p_quantity);
END; $$;

DROP FUNCTION IF EXISTS public.checkout_food_order_group(uuid,uuid);
CREATE OR REPLACE FUNCTION public.checkout_food_order_group(p_user_id uuid,p_group_id uuid,p_conversation_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_group public.food_order_groups%ROWTYPE; v_item record; v_member record; v_cart jsonb; v_count integer:=0; v_group_diet text; v_group_allergens text[];
BEGIN
  SELECT * INTO v_group FROM public.food_order_groups WHERE id=p_group_id FOR UPDATE;
  IF NOT FOUND OR v_group.owner_user_id<>p_user_id THEN RAISE EXCEPTION 'GROUP_OWNER_REQUIRED'; END IF;
  IF v_group.status<>'OPEN' THEN RAISE EXCEPTION 'GROUP_ALREADY_CHECKOUT'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.food_order_group_items WHERE group_id=p_group_id) THEN RAISE EXCEPTION 'GROUP_CART_EMPTY'; END IF;
  FOR v_item IN SELECT dish_id FROM public.food_order_group_items WHERE group_id=p_group_id LOOP
    FOR v_member IN SELECT user_id,diet,allergens FROM public.food_order_group_members WHERE group_id=p_group_id LOOP
      PERFORM public.assert_group_member_dish(v_member.user_id,v_item.dish_id,v_member.diet,v_member.allergens);
    END LOOP;
  END LOOP;
  SELECT CASE WHEN bool_or(diet='jain') THEN 'jain' WHEN bool_or(diet='veg') THEN 'veg' WHEN bool_or(diet='eggetarian') THEN 'eggetarian' ELSE 'nonveg' END,
    coalesce(array_agg(DISTINCT allergen),'{}')
    INTO v_group_diet,v_group_allergens
    FROM public.food_order_group_members m LEFT JOIN LATERAL unnest(m.allergens) AS a(allergen) ON true
    WHERE m.group_id=p_group_id;
  v_cart:=public.get_cart_snapshot(p_user_id);
  IF coalesce((v_cart->>'item_count')::integer,0)<>0 THEN RAISE EXCEPTION 'OWNER_CART_MUST_BE_EMPTY'; END IF;
  FOR v_item IN SELECT dish_id,quantity FROM public.food_order_group_items WHERE group_id=p_group_id ORDER BY dish_id LOOP
    PERFORM public.mutate_cart(p_user_id,'add',v_item.dish_id,v_item.quantity);
    v_count:=v_count+1;
  END LOOP;
  INSERT INTO public.conversation_restrictions(user_id,conversation_id,allergens,diet,expires_at)
  VALUES(p_user_id,p_conversation_id,v_group_allergens,v_group_diet,clock_timestamp()+interval '4 hours')
  ON CONFLICT(user_id,conversation_id) DO UPDATE SET
    allergens=(SELECT coalesce(array_agg(DISTINCT value),'{}') FROM unnest(public.conversation_restrictions.allergens || EXCLUDED.allergens) AS a(value)),
    diet=CASE WHEN public.conversation_restrictions.diet='jain' OR EXCLUDED.diet='jain' THEN 'jain' WHEN public.conversation_restrictions.diet='veg' OR EXCLUDED.diet='veg' THEN 'veg' WHEN public.conversation_restrictions.diet='eggetarian' OR EXCLUDED.diet='eggetarian' THEN 'eggetarian' ELSE 'nonveg' END,
    expires_at=greatest(public.conversation_restrictions.expires_at,EXCLUDED.expires_at),updated_at=clock_timestamp();
  UPDATE public.food_order_groups SET status='CHECKOUT',checkout_at=clock_timestamp() WHERE id=p_group_id;
  RETURN jsonb_build_object('group_id',p_group_id,'imported_items',v_count,'next_step','Use the normal order preview and explicit approval flow');
END; $$;

REVOKE ALL ON FUNCTION public.assert_group_member_dish(uuid,text,text,text[]),public.create_food_order_group(uuid,text),public.join_food_order_group(uuid,text,text,text[]),public.add_food_order_group_item(uuid,uuid,text,integer),public.tighten_food_order_group_member_restrictions(uuid,uuid,text,text[]),public.set_food_order_group_item(uuid,uuid,text,integer),public.checkout_food_order_group(uuid,uuid,uuid),public.assert_food_order_group_restrictions(),public.consume_food_order_group_after_order() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.assert_group_member_dish(uuid,text,text,text[]),public.create_food_order_group(uuid,text),public.join_food_order_group(uuid,text,text,text[]),public.add_food_order_group_item(uuid,uuid,text,integer),public.tighten_food_order_group_member_restrictions(uuid,uuid,text,text[]),public.set_food_order_group_item(uuid,uuid,text,integer),public.checkout_food_order_group(uuid,uuid,uuid),public.assert_food_order_group_restrictions(),public.consume_food_order_group_after_order() TO service_role;

COMMIT;
