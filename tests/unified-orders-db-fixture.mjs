import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {prepareMailDatabase} from './order-mail-db-fixture.mjs';
export const ids=Array.from({length:8},(_,i)=>'10000000-0000-4000-8000-'+String(i+1).padStart(12,'0'));
export const admin='20000000-0000-4000-8000-000000000001',customer='20000000-0000-4000-8000-000000000002';
export const cap='30000000-0000-4000-8000-000000000001',look='40000000-0000-4000-8000-000000000001';
export async function database(){
 const db=new PGlite();await prepareMailDatabase(db);
 await db.exec(`CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);
 INSERT INTO auth.users VALUES('${admin}'),('${customer}');
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 GRANT USAGE ON SCHEMA auth TO anon,authenticated; GRANT EXECUTE ON FUNCTION auth.uid() TO anon,authenticated;
 CREATE TABLE public.admin_users(user_id uuid PRIMARY KEY); INSERT INTO admin_users VALUES('${admin}');
 CREATE FUNCTION public.is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS(SELECT 1 FROM public.admin_users WHERE user_id=auth.uid()) $$;
 CREATE TABLE public.products(id uuid PRIMARY KEY,name text,price numeric,stock int DEFAULT 1,status text DEFAULT 'published',slug text,brand text,cover_image text);
 CREATE TABLE public.capsules(id uuid PRIMARY KEY,title text,price numeric,is_active boolean);
 CREATE TABLE public.capsule_looks(id uuid PRIMARY KEY,capsule_id uuid REFERENCES capsules,is_main boolean);
 CREATE TABLE public.capsule_look_products(capsule_id uuid REFERENCES capsules,look_id uuid REFERENCES capsule_looks,product_id uuid REFERENCES products);
 CREATE TABLE public.orders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),order_number bigint GENERATED ALWAYS AS IDENTITY,
 product_id uuid REFERENCES products,product_name text,customer_name text NOT NULL,phone text,telegram text,instagram text,email text,comment text,amount numeric,
 status text NOT NULL DEFAULT 'new' CHECK(status IN ('new','confirmed','shipped','received','cancelled')),created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now(),user_id uuid REFERENCES auth.users,
 first_name text,last_name text,city text,delivery_address text,ttn text,admin_note text,capsule_id uuid REFERENCES capsules,capsule_look_id uuid REFERENCES capsule_looks);
 CREATE TABLE public.order_items(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),order_id uuid NOT NULL REFERENCES orders ON DELETE CASCADE,product_id uuid NOT NULL REFERENCES products,product_name text NOT NULL,unit_price numeric NOT NULL CHECK(unit_price>=0),created_at timestamptz DEFAULT now(),UNIQUE(order_id,product_id));
 CREATE POLICY "Admins manage orders" ON public.orders FOR ALL USING(public.is_admin()) WITH CHECK(public.is_admin());
 CREATE POLICY "Public create order" ON public.orders FOR INSERT WITH CHECK(true);
 CREATE POLICY "vh_orders_guest_return_id" ON public.orders FOR SELECT TO anon USING(user_id IS NULL);
 CREATE POLICY "customer read own orders" ON public.orders FOR SELECT TO authenticated USING(user_id=auth.uid());
 CREATE POLICY "Admin can read order items" ON public.order_items FOR SELECT TO authenticated USING(public.is_admin());
 GRANT SELECT,INSERT,UPDATE,DELETE ON orders,order_items TO anon,authenticated;
 CREATE TABLE public.test_telegram_events(order_id uuid);
 CREATE FUNCTION public.test_telegram() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN INSERT INTO public.test_telegram_events VALUES(NEW.id); RETURN NEW; END $$;
 CREATE TRIGGER telegram_new_order AFTER INSERT ON orders FOR EACH ROW EXECUTE FUNCTION public.test_telegram();
 CREATE TABLE public.order_status_history(order_id uuid REFERENCES orders ON DELETE CASCADE,from_status text,to_status text,created_at timestamptz DEFAULT now());
 CREATE FUNCTION public.test_history() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN IF TG_OP='INSERT' OR OLD.status IS DISTINCT FROM NEW.status THEN INSERT INTO public.order_status_history(order_id,from_status,to_status) VALUES(NEW.id,CASE WHEN TG_OP='UPDATE' THEN OLD.status END,NEW.status); END IF; RETURN NEW; END $$;
 CREATE TRIGGER vh_order_status_history_db_trigger AFTER INSERT OR UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION public.test_history();`);
 await db.exec(await readFile(new URL('../supabase/migrations/202610280001_order_email_version.sql',import.meta.url),'utf8'));
 await db.exec('ALTER TABLE orders ENABLE TRIGGER zz_vh_order_email_webhook');
 await db.exec(await readFile(new URL('../supabase/migrations/20261205134124_unified_orders_and_manual_sales.sql',import.meta.url),'utf8'));
 for(let i=0;i<ids.length;i++)await db.query('INSERT INTO products(id,name,price,slug,brand,cover_image) VALUES($1,$2,$3,$4,$5,$6)',[ids[i],['Оксамитовий жакет','Піджак у смужку','Вінтажна сорочка','Шовкова блуза','Лляна сукня','Вовняна спідниця','Ретро сумка','Шкіряні туфлі'][i],i===0?1400:i===1?1500:1000+i*100,'piece-'+i,'Vintazhka','/assets/test-upload.png']);
 await db.query('INSERT INTO capsules VALUES($1,$2,$3,true)',[cap,'Міська прогулянка',2400]);
 await db.query('INSERT INTO capsule_looks VALUES($1,$2,true)',[look,cap]);
 for(const id of ids.slice(2,4))await db.query('INSERT INTO capsule_look_products VALUES($1,$2,$3)',[cap,look,id]);
 return db;
}
// PGlite exposes one connection. Keep a whole simulated request's role/JWT
// together when browser bootstrap performs several independent reads in parallel.
const requestQueues=new WeakMap();
export function asUser(db,role,user,fn){
 const previous=requestQueues.get(db)||Promise.resolve();
 const operation=previous.then(async()=>{
  const old=(await db.query("SELECT current_setting('request.jwt.claim.sub',true) AS value")).rows[0].value||'';
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[user||'']);await db.exec('SET ROLE '+role);
  try{return await fn()}finally{await db.exec('RESET ROLE');await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[old])}
 });
 requestQueues.set(db,operation.catch(()=>{}));return operation;
}
export async function rpc(db,name,args){
 const names=Object.keys(args),values=names.map(k=>args[k]);
 return (await db.query(`SELECT public.${name}(${names.map((k,i)=>k+'=> $'+(i+1)).join(',')}) AS result`,values)).rows[0].result;
}
