import assert from 'node:assert/strict';
import {database,asUser,rpc,ids,admin} from './unified-orders-db-fixture.mjs';
import {dummySecret} from './order-mail-db-fixture.mjs';
import {createOrderEmailHandler} from '../supabase/functions/_shared/order-email-handler.mjs';
const db=await database(),sent=[];
const handler=createOrderEmailHandler({
 createClient:()=>({from:table=>{assert.equal(table,'orders');const filters=[];const q={select:()=>q,eq:(k,v)=>{filters.push([k,v]);return q},maybeSingle:async()=>{const rows=(await db.query('SELECT * FROM orders')).rows;const o=rows.find(o=>filters.every(([k,v])=>o[k]===v));if(o)o.order_items=(await db.query('SELECT product_id,product_name,unit_price FROM order_items WHERE order_id=$1',[o.id])).rows;return {data:o,error:null}}};return q}}),
 env:name=>({SUPABASE_URL:'https://example.test',SUPABASE_SERVICE_ROLE_KEY:'test-only',ORDER_EMAIL_WEBHOOK_SECRET:dummySecret,TEST_MODE:'true',TEST_EMAIL:'sink@example.test',ORDER_EMAIL_FROM:'Vintazhka <onboarding@resend.dev>',ORDER_EMAIL_REPLY_TO:'support@example.test',RESEND_API_KEY:'test-only'})[name],
 fetch:async(url,request)=>{assert.equal(url,'https://api.resend.com/emails');sent.push({body:JSON.parse(request.body),key:request.headers['Idempotency-Key']});return new Response(JSON.stringify({id:'test-delivery'}),{status:200})},log:{info(){},warn(){}}
});
const send=async event=>handler(new Request('https://example.test',{method:'POST',headers:{'content-type':'application/json','x-vh-webhook-secret':dummySecret},body:JSON.stringify(event)}));
try{
 const order=await asUser(db,'authenticated',admin,()=>rpc(db,'vh_admin_create_order',{p_request_id:crypto.randomUUID(),p_product_ids:ids.slice(0,2),p_customer_name:'Тест Email',p_contact:'@test',p_source:'instagram',p_email:'buyer@example.test',p_notify:true}));
 const event=(await db.query('SELECT body FROM test_mail_requests ORDER BY id DESC LIMIT 1')).rows[0].body;
 assert.equal((await send(event)).status,200);assert.equal(sent.length,1);assert.match(sent[0].body.html,/Оксамитовий жакет/);assert.match(sent[0].body.html,/Піджак у смужку/);assert.match(sent[0].body.html,/2.?900/);assert.deepEqual(sent[0].body.to,['sink@example.test']);
 await asUser(db,'authenticated',admin,()=>db.query("UPDATE orders SET status='confirmed' WHERE id=$1",[order.order_id]));
 const updated=(await db.query('SELECT body FROM test_mail_requests ORDER BY id DESC LIMIT 1')).rows[0].body;
 await send(updated);assert.equal(sent.length,2);assert.notEqual(sent[0].key,sent[1].key);
 await asUser(db,'authenticated',admin,()=>db.query('UPDATE orders SET customer_notifications=false WHERE id=$1',[order.order_id]));
 await send(updated);assert.equal(sent.length,2,'handler must enforce opt-out even for an already queued event');
 console.log('PASS grouped order SQL → one queued email → both item names/prices/total; one status event, test sink only, opt-out enforced by handler');
}finally{await db.close()}
