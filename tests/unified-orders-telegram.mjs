import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {transform} from 'esbuild';
const source=await readFile(new URL('../supabase/functions/telegram-order-notify/index.ts',import.meta.url),'utf8');
const code=(await transform(source.replace(/^import[^;]+;/,'const createClient = __createClient;'),{loader:'ts',format:'iife',target:'es2022'})).code;
const id='10000000-0000-4000-8000-000000000001',pid='20000000-0000-4000-8000-000000000001',secret='test-only-webhook-secret-00000000000';
function fixture({legacy=false,capsule=false,photo=false,rejectPhoto=false}={}){
 const sends=[],statuses=[];let claimed=false,handler;
 const order={id,order_number:101,product_id:legacy?pid:null,capsule_id:capsule?'capsule':null,product_name:'Замовлення · 2 товари',amount:2900,customer_name:'Тест',status:'new'};
 const items=legacy?[]:[{product_id:pid,product_name:'Жакет <test>',unit_price:1400},{product_id:'20000000-0000-4000-8000-000000000002',product_name:'Піджак у смужку',unit_price:1500}];
 const db={rpc:async(name)=>{assert.equal(name,'vh_claim_telegram_notification');const data=!claimed;claimed=true;return {data,error:null}},from:table=>{let one=false,op='select',patch;const q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,maybeSingle:()=>{one=true;return q},update:value=>{op='update';patch=value;return q},then:resolve=>{let rows=table==='orders'?[order]:table==='order_items'?items:table==='capsules'?[{id:'capsule',title:'Капсула',cover_image:null}]:table==='product_images'&&photo?[{image_url:'https://images.example.test/photo.webp'}]:[];if(op==='update'){assert.equal(table,'telegram_order_notifications');statuses.push(patch);rows=[]}return Promise.resolve({data:one?rows[0]||null:rows,error:null}).then(resolve)}};return q}};
 const variables={SUPABASE_URL:'https://test.example',SUPABASE_SERVICE_ROLE_KEY:'test-only',TELEGRAM_BOT_TOKEN:'test-only-bot',TELEGRAM_CHAT_ID:'test-only-chat',TELEGRAM_WEBHOOK_SECRET:secret};
 vm.runInNewContext(code,{__createClient:()=>db,Deno:{env:{get:name=>variables[name]},serve:fn=>handler=fn},fetch:async(url,request)=>{assert.ok(url.startsWith('https://api.telegram.org/bottest-only-bot/'));const body=JSON.parse(request.body);assert.equal(body.chat_id,'test-only-chat');const method=url.split('/').at(-1);sends.push({method,body});const ok=!(rejectPhoto&&method==='sendPhoto');return new Response(JSON.stringify({ok,description:ok?undefined:'mock image rejected'}),{status:ok?200:400})},Response,Request,console:{error(){},warn(){}}});
 return {sends,statuses,request:(valid=true)=>handler(new Request('https://test.example',{method:'POST',headers:{'content-type':'application/json','x-webhook-secret':valid?secret:'invalid'},body:JSON.stringify({order_id:id})}))};
}
const grouped=fixture();assert.equal((await grouped.request(false)).status,401);assert.equal(grouped.sends.length,0);
const g=await grouped.request();assert.equal(g.status,200);const info=await g.json();assert.equal(info.items,2);assert.equal(info.type,'order');assert.equal(grouped.sends.length,1);assert.match(grouped.sends[0].body.text,/Жакет &lt;test&gt;/);assert.match(grouped.sends[0].body.text,/Піджак у смужку/);assert.match(grouped.sends[0].body.text,/2.?900/);assert.equal(grouped.statuses[0].status,'sent');await grouped.request();assert.equal(grouped.sends.length,1,'duplicate order webhook resent a message');
const legacy=fixture({legacy:true,photo:true});assert.equal((await legacy.request()).status,200);assert.equal(legacy.sends.length,1);assert.equal(legacy.sends[0].method,'sendPhoto');
const capsule=fixture({capsule:true});assert.equal((await capsule.request()).status,200);assert.match(capsule.sends[0].body.text,/СКЛАД КАПСУЛИ/);assert.equal(capsule.sends.length,1);
const fallback=fixture({legacy:true,photo:true,rejectPhoto:true});assert.equal((await fallback.request()).status,200);assert.deepEqual(fallback.sends.map(x=>x.method),['sendPhoto','sendMessage']);await fallback.request();assert.equal(fallback.sends.length,2);
console.log('PASS Telegram grouped/legacy/capsule orders, both item names, one successful post, duplicate claim suppression, photo fallback and secret authentication; provider fully mocked');
