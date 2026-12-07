-- Unified orders: rehearse transactionally before production rollout.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
CREATE SCHEMA IF NOT EXISTS vh_private;
REVOKE ALL ON SCHEMA vh_private FROM PUBLIC,anon,authenticated;
-- Keep rollback material inside PostgreSQL. Webhook definitions can contain
-- credentials: they are never returned to clients or exported to logs/files.
CREATE TABLE vh_private.unified_orders_rollout_backup(key text PRIMARY KEY,payload jsonb NOT NULL,captured_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE vh_private.unified_orders_rollout_backup ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON vh_private.unified_orders_rollout_backup FROM PUBLIC,anon,authenticated;
INSERT INTO vh_private.unified_orders_rollout_backup(key,payload) VALUES
 ('orders',coalesce((SELECT jsonb_agg(to_jsonb(o)) FROM public.orders o),'[]'::jsonb)),
 ('order_items',coalesce((SELECT jsonb_agg(to_jsonb(i)) FROM public.order_items i),'[]'::jsonb)),
 ('order_status_history',coalesce((SELECT jsonb_agg(to_jsonb(h)) FROM public.order_status_history h),'[]'::jsonb)),
 ('products',coalesce((SELECT jsonb_agg(to_jsonb(p)) FROM public.products p),'[]'::jsonb)),
 ('triggers',coalesce((SELECT jsonb_agg(jsonb_build_object('name',t.tgname,'enabled',t.tgenabled,'definition',pg_get_triggerdef(t.oid))) FROM pg_trigger t WHERE t.tgrelid='public.orders'::regclass AND NOT t.tgisinternal),'[]'::jsonb)),
 ('functions',coalesce((SELECT jsonb_agg(jsonb_build_object('name',p.proname,'definition',pg_get_functiondef(p.oid),'acl',p.proacl,'owner',pg_get_userbyid(p.proowner))) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('vh_create_checkout_order','vh_reserve_product_before_order','vh_sync_inventory_after_order_status','vh_sync_capsule_order_inventory','vh_release_deleted_order_reservations','vh_release_product_before_order_delete')),'[]'::jsonb)),
 ('policies',coalesce((SELECT jsonb_agg(to_jsonb(p)) FROM pg_policies p WHERE p.schemaname='public' AND p.tablename IN ('orders','order_items')),'[]'::jsonb)),
 ('grants',coalesce((SELECT jsonb_agg(to_jsonb(g)) FROM information_schema.role_table_grants g WHERE g.table_schema='public' AND g.table_name IN ('orders','order_items')),'[]'::jsonb));

ALTER TABLE public.orders
 ADD COLUMN sales_source text NOT NULL DEFAULT 'website' CHECK(sales_source IN ('website','shafa','instagram')),
 ADD COLUMN customer_notifications boolean NOT NULL DEFAULT true,
 ADD COLUMN admin_created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;
CREATE INDEX orders_source_created_idx ON public.orders(sales_source,created_at DESC);
CREATE TABLE vh_private.order_requests(
 request_id uuid PRIMARY KEY, admin_id uuid NOT NULL, payload jsonb NOT NULL,
 order_id uuid NOT NULL -- retained after deletion so a retry cannot recreate a deleted order
);
REVOKE ALL ON vh_private.order_requests FROM PUBLIC,anon,authenticated;
ALTER TABLE vh_private.order_requests ENABLE ROW LEVEL SECURITY;

-- Public checkout writes only through its validated RPC. No guest can read
-- other guests' orders, including manually entered buyer details.
DROP POLICY IF EXISTS "Public create order" ON public.orders;
DROP POLICY IF EXISTS "public create orders" ON public.orders;
DROP POLICY IF EXISTS vh_orders_insert_anon_authenticated ON public.orders;
DROP POLICY IF EXISTS vh_orders_guest_return_id ON public.orders;
REVOKE INSERT ON public.orders FROM anon,authenticated;
REVOKE INSERT,UPDATE,DELETE ON public.order_items FROM anon,authenticated;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY order_items_owner_read ON public.order_items FOR SELECT TO authenticated
 USING(EXISTS(SELECT 1 FROM public.orders o WHERE o.id=order_id AND o.user_id=(SELECT auth.uid())));
GRANT SELECT ON public.order_items TO authenticated;

CREATE OR REPLACE FUNCTION vh_private.create_order(p_ids uuid[],p_name text,p_contact text,p_email text,p_comment text,
 p_capsule uuid,p_look uuid,p_source text,p_notify boolean,p_owner uuid,p_admin uuid,p_city text,p_address text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ids uuid[]; regular numeric; total numeric; n integer; cap record; main_ids uuid[]; oid uuid; num bigint; order_title text;
BEGIN
 IF length(btrim(coalesce(p_name,'')))<2 OR length(btrim(coalesce(p_contact,'')))<3
 OR length(p_name)>200 OR length(p_contact)>200 OR length(coalesce(p_comment,''))>10000
 OR length(coalesce(p_city,''))>300 OR length(coalesce(p_address,''))>500
 OR (p_email IS NOT NULL AND p_email !~ '^[^[:space:]<>@]+@[^[:space:]<>@]+\.[^[:space:]<>@]+$')
 OR (p_notify AND p_email IS NULL) THEN RAISE EXCEPTION 'INVALID_CUSTOMER_DATA'; END IF;
 IF p_ids IS NULL OR cardinality(p_ids) NOT BETWEEN 1 AND 30 OR array_position(p_ids,NULL) IS NOT NULL THEN RAISE EXCEPTION 'INVALID_CART'; END IF;
 SELECT array_agg(DISTINCT x ORDER BY x) INTO ids FROM unnest(p_ids) x;
 IF cardinality(ids)<>cardinality(p_ids) THEN RAISE EXCEPTION 'DUPLICATE_PRODUCTS'; END IF;
 -- Stable lock order serializes competing checkouts for unique vintage stock.
 PERFORM 1 FROM public.products WHERE id=ANY(ids) ORDER BY id FOR UPDATE;
 SELECT count(*),sum(price) INTO n,regular FROM public.products WHERE id=ANY(ids) AND status='published' AND stock>0 AND price>=0;
 IF n<>cardinality(ids) THEN RAISE EXCEPTION 'PRODUCT_NOT_AVAILABLE'; END IF;
 IF EXISTS(SELECT 1 FROM public.orders o WHERE o.status IN ('new','confirmed','shipped','received') AND
  (o.product_id=ANY(ids) OR EXISTS(SELECT 1 FROM public.order_items i WHERE i.order_id=o.id AND i.product_id=ANY(ids)))) THEN RAISE EXCEPTION 'PRODUCT_NOT_AVAILABLE'; END IF;
 total:=regular;
 IF p_capsule IS NOT NULL OR p_look IS NOT NULL THEN
  IF p_capsule IS NULL OR p_look IS NULL THEN RAISE EXCEPTION 'INVALID_CAPSULE'; END IF;
  SELECT id,title,price INTO cap FROM public.capsules WHERE id=p_capsule AND is_active=true FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'CAPSULE_NOT_AVAILABLE'; END IF;
  PERFORM 1 FROM public.capsule_looks WHERE id=p_look AND capsule_id=p_capsule AND is_main=true FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_MAIN_LOOK'; END IF;
  SELECT array_agg(DISTINCT product_id ORDER BY product_id) INTO main_ids FROM public.capsule_look_products WHERE capsule_id=p_capsule AND look_id=p_look;
  IF main_ids IS NULL OR main_ids<>ids THEN RAISE EXCEPTION 'INCOMPLETE_CAPSULE'; END IF;
  IF cap.price>0 AND cap.price<regular THEN total:=cap.price; END IF;
  order_title:='Капсула «'||cap.title||'»';
 ELSE
  SELECT CASE WHEN cardinality(ids)=1 THEN min(name) ELSE 'Замовлення · '||cardinality(ids)||' товари' END INTO order_title FROM public.products WHERE id=ANY(ids);
 END IF;
 INSERT INTO public.orders(product_id,product_name,customer_name,phone,telegram,email,comment,amount,status,user_id,
  capsule_id,capsule_look_id,sales_source,customer_notifications,admin_created_by,city,delivery_address)
 VALUES(NULL,order_title,btrim(p_name),CASE WHEN position('@' IN p_contact)=0 THEN btrim(p_contact) END,
  CASE WHEN position('@' IN p_contact)>0 THEN btrim(p_contact) END,p_email,nullif(btrim(p_comment),''),total,'new',p_owner,
  p_capsule,p_look,p_source,p_notify,p_admin,nullif(btrim(p_city),''),nullif(btrim(p_address),'')) RETURNING id,order_number INTO oid,num;
 INSERT INTO public.order_items(order_id,product_id,product_name,unit_price)
 SELECT oid,id,name,price FROM public.products WHERE id=ANY(ids) ORDER BY id;
 UPDATE public.products SET status='reserved' WHERE id=ANY(ids);
 RETURN jsonb_build_object('success',true,'order_id',oid,'order_ids',jsonb_build_array(oid),'order_number',num,
  'total',total,'regular_total',regular,'bundle_discount',regular-total,'items_count',cardinality(ids));
END; $$;
REVOKE ALL ON FUNCTION vh_private.create_order(uuid[],text,text,text,text,uuid,uuid,text,boolean,uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.vh_create_checkout_order(p_product_ids uuid[],p_customer_name text,p_contact text,p_email text,
 p_comment text DEFAULT '',p_capsule_id uuid DEFAULT NULL,p_look_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF nullif(btrim(p_email),'') IS NULL THEN RAISE EXCEPTION 'INVALID_CUSTOMER_DATA'; END IF;
 RETURN vh_private.create_order(p_product_ids,p_customer_name,p_contact,btrim(p_email),p_comment,p_capsule_id,p_look_id,'website',true,auth.uid(),NULL,NULL,NULL);
END; $$;
REVOKE ALL ON FUNCTION public.vh_create_checkout_order(uuid[],text,text,text,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.vh_create_checkout_order(uuid[],text,text,text,text,uuid,uuid) TO anon,authenticated;

CREATE OR REPLACE FUNCTION public.vh_admin_create_order(p_request_id uuid,p_product_ids uuid[],p_customer_name text,p_contact text,
 p_source text,p_email text DEFAULT NULL,p_city text DEFAULT '',p_address text DEFAULT '',p_comment text DEFAULT '',
 p_notify boolean DEFAULT false,p_capsule_id uuid DEFAULT NULL,p_look_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid(); payload jsonb; previous vh_private.order_requests; result jsonb; saved public.orders;
BEGIN
 IF actor IS NULL OR NOT coalesce(public.is_admin(),false) THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_request_id IS NULL OR p_source IS NULL OR p_source NOT IN ('website','shafa','instagram') OR p_notify IS NULL THEN RAISE EXCEPTION 'INVALID_SOURCE'; END IF;
 payload:=jsonb_build_object('ids',p_product_ids,'name',p_customer_name,'contact',p_contact,'source',p_source,'email',p_email,
 'city',p_city,'address',p_address,'comment',p_comment,'notify',p_notify,'capsule',p_capsule_id,'look',p_look_id);
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request_id::text,0));
 SELECT * INTO previous FROM vh_private.order_requests WHERE request_id=p_request_id;
 IF FOUND THEN
  IF previous.admin_id<>actor OR previous.payload<>payload THEN RAISE EXCEPTION 'REQUEST_CONFLICT'; END IF;
  SELECT * INTO saved FROM public.orders WHERE id=previous.order_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'ORDER_ALREADY_DELETED'; END IF;
  RETURN jsonb_build_object('success',true,'order_id',saved.id,'order_ids',jsonb_build_array(saved.id),'order_number',saved.order_number,'total',saved.amount,'replayed',true);
 END IF;
 result:=vh_private.create_order(p_product_ids,p_customer_name,p_contact,nullif(btrim(p_email),''),p_comment,p_capsule_id,p_look_id,
 p_source,p_notify,NULL,actor,p_city,p_address);
 INSERT INTO vh_private.order_requests VALUES(p_request_id,actor,payload,(result->>'order_id')::uuid);
 RETURN result;
END; $$;
REVOKE ALL ON FUNCTION public.vh_admin_create_order(uuid,uuid[],text,text,text,text,text,text,text,boolean,uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.vh_admin_create_order(uuid,uuid[],text,text,text,text,text,text,text,boolean,uuid,uuid) TO authenticated;

-- Admin-only metadata changes. A customer cannot opt out of notifications or
-- relabel the sales source through a table update.
CREATE OR REPLACE FUNCTION vh_private.guard_order_metadata() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF current_user NOT IN ('postgres','service_role','supabase_auth_admin') AND NOT coalesce(public.is_admin(),false) AND
  (NEW.sales_source IS DISTINCT FROM OLD.sales_source OR NEW.customer_notifications IS DISTINCT FROM OLD.customer_notifications
   OR NEW.admin_created_by IS DISTINCT FROM OLD.admin_created_by) THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER vh_guard_order_metadata BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION vh_private.guard_order_metadata();

-- Replace overlapping single/capsule handlers with one path. Legacy rows without
-- order_items remain supported. Delete only releases reservations, never sold stock.
DROP TRIGGER IF EXISTS vh_release_order_on_delete ON public.orders;
DROP TRIGGER IF EXISTS vh_release_product_before_order_delete_trigger ON public.orders;
DROP TRIGGER IF EXISTS vh_sync_capsule_order_inventory_trigger ON public.orders;
DROP TRIGGER IF EXISTS vh_sync_inventory_after_order_status_trigger ON public.orders;
CREATE OR REPLACE FUNCTION vh_private.sync_order_inventory() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ids uuid[]; p record; oid uuid:=OLD.id; target text;
BEGIN
 IF TG_OP='UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
 SELECT array_agg(DISTINCT x) INTO ids FROM (
  SELECT OLD.product_id x WHERE OLD.product_id IS NOT NULL UNION SELECT product_id FROM public.order_items WHERE order_id=oid) s;
 FOR p IN SELECT * FROM public.products WHERE id=ANY(ids) ORDER BY id FOR UPDATE LOOP
  IF EXISTS(SELECT 1 FROM public.orders o WHERE o.id<>oid AND o.status IN ('new','confirmed','shipped','received') AND
   (o.product_id=p.id OR EXISTS(SELECT 1 FROM public.order_items i WHERE i.order_id=o.id AND i.product_id=p.id))) THEN
   IF TG_OP='UPDATE' AND NEW.status IN ('new','confirmed','shipped','received') THEN RAISE EXCEPTION 'PRODUCT_NOT_AVAILABLE'; END IF;
   CONTINUE;
  END IF;
  IF TG_OP='DELETE' THEN
   IF p.status='reserved' THEN UPDATE public.products SET status='published' WHERE id=p.id; END IF;
  ELSIF NEW.status='cancelled' THEN
   IF p.status IN ('reserved','sold') THEN UPDATE public.products SET status='published' WHERE id=p.id; END IF;
  ELSIF NEW.status='received' THEN
   UPDATE public.products SET status='sold' WHERE id=p.id;
  ELSIF NEW.status IN ('new','confirmed','shipped') THEN
   IF p.status NOT IN ('published','reserved') OR p.stock<=0 THEN RAISE EXCEPTION 'PRODUCT_NOT_AVAILABLE'; END IF;
   UPDATE public.products SET status='reserved' WHERE id=p.id;
  END IF;
 END LOOP;
 IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END; $$;
REVOKE ALL ON FUNCTION vh_private.sync_order_inventory() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER vh_order_inventory_status BEFORE UPDATE OF status ON public.orders FOR EACH ROW EXECUTE FUNCTION vh_private.sync_order_inventory();
CREATE TRIGGER vh_order_inventory_delete BEFORE DELETE ON public.orders FOR EACH ROW EXECUTE FUNCTION vh_private.sync_order_inventory();

-- Preserve existing webhook credentials and activation state entirely inside
-- Postgres. Never export trigger arguments. Internal Telegram alerts are for
-- storefront checkouts; manual orders follow the buyer-email opt-in.
DO $$ DECLARE t record; definition text; BEGIN
 FOR t IN SELECT oid,tgname,tgenabled FROM pg_trigger WHERE tgrelid='public.orders'::regclass AND tgname IN ('telegram_new_order','zz_vh_order_email_webhook') LOOP
  definition:=pg_get_triggerdef(t.oid);
  IF position(' WHEN ' IN definition)>0 THEN RAISE EXCEPTION 'Review existing notification trigger condition'; END IF;
  definition:=replace(definition,'FOR EACH ROW EXECUTE',CASE WHEN t.tgname='telegram_new_order'
   THEN 'FOR EACH ROW WHEN (NEW.admin_created_by IS NULL) EXECUTE'
   ELSE 'FOR EACH ROW WHEN (NEW.customer_notifications AND NEW.email IS NOT NULL) EXECUTE' END);
  EXECUTE format('DROP TRIGGER %I ON public.orders',t.tgname);
  EXECUTE definition;
  IF t.tgenabled='D' THEN EXECUTE format('ALTER TABLE public.orders DISABLE TRIGGER %I',t.tgname); END IF;
 END LOOP;
END; $$;
NOTIFY pgrst, 'reload schema';
COMMIT;
