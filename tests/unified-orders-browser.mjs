import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {database,asUser,rpc,ids,admin,customer,cap,look} from './unified-orders-db-fixture.mjs';
const require=createRequire(import.meta.url),{fixture}=require('./cms-browser-fixture.cjs');
const db=await database();let rpcCount=0,loseResponse=false;
const query=async input=>{
 if(!['orders','order_items','products','order_status_history'].includes(input.table))return;
 try{return await asUser(db,'authenticated',admin,async()=>{
  let rows;
  if(input.op==='update'&&input.table==='orders'){
   const entries=Object.entries(input.values);assert.ok(entries.every(([key])=>['status','ttn','admin_note','sales_source','customer_notifications'].includes(key)));
   rows=(await db.query(`UPDATE public.orders SET ${entries.map(([k],i)=>k+'=$'+(i+1)).join(',')} WHERE id=$${entries.length+1} RETURNING *`,[...entries.map(([,v])=>v),input.filters.find(([k])=>k==='id')[1]])).rows;
  }else if(input.op==='select'){
   // Product reads are performed by the admin client under the existing public catalog policy.
   if(input.table==='products'){await db.exec('RESET ROLE');rows=(await db.query('SELECT * FROM public.products')).rows}
   else rows=(await db.query('SELECT * FROM public.'+input.table)).rows;
   rows=rows.filter(row=>input.filters.every(([k,v])=>row[k]===v));
  }else throw Error('unexpected write in isolated browser test');
  if(['orders','order_items'].includes(input.table))for(const row of rows){await db.exec('RESET ROLE');row.products=(await db.query('SELECT * FROM products WHERE id=$1',[row.product_id])).rows[0]||null}
  return {data:input.single?rows[0]||null:rows,error:null};
 })}catch(e){return {data:null,error:{message:e.message}}}
};
const f=await fixture({queryHandler:query,reducedMotion:'reduce'});
try{
 await asUser(db,'anon',null,()=>rpc(db,'vh_create_checkout_order',{p_product_ids:ids.slice(0,2),p_customer_name:'Покупчиня з сайту',p_contact:'+380000000000',p_email:'buyer@example.test'}));
 const seed=[['capsules',[{id:cap,title:'Міська прогулянка',price:2400,is_active:true}]],['capsule_looks',[{id:look,capsule_id:cap,is_main:true}]],['capsule_look_products',ids.slice(2,4).map(product_id=>({capsule_id:cap,look_id:look,product_id}))]];for(const [t,rows] of seed)f.data(t,rows);
 f.rpc(async({name,args})=>{if(name==='is_admin')return {data:true,error:null};if(name!=='vh_admin_create_order')return {data:[],error:null};rpcCount++;try{const data=await asUser(db,'authenticated',admin,()=>rpc(db,name,args));if(loseResponse){loseResponse=false;return {data:null,error:{message:'simulated response loss after commit'}}}return {data,error:null}}catch(e){return {data:null,error:{message:e.message}}}});
 const p=await f.context.newPage();await p.goto('http://127.0.0.1:8765/admin/admin.html?page=orders');await p.locator('#ordersTable .order-card-v135').waitFor();
 assert.equal(await p.locator('#ordersTable .order-card-v135').count(),1);assert.equal(await p.locator('#ordersTable img').count(),0);assert.match(await p.locator('#ordersTable').textContent(),/2 товари/);
 await p.locator('#ordersTable .order-card-v135').click();assert.equal(await p.locator('#orderModalProduct .order-detail-item').count(),2);await p.evaluate(()=>closeOrderModal());
 // Search includes the name of a second item, not just the parent title.
 await p.locator('#orderSearch').fill('Піджак у смужку');assert.equal(await p.locator('#ordersTable .order-card-v135').count(),1);await p.locator('#orderSearch').fill('');
 await p.locator('#newOrderBtn').click();await p.locator('#newOrderCustomer').fill('Олена Тестова');await p.locator('#newOrderContact').fill('+380000000001');await p.locator('#newOrderSource').selectOption('instagram');await p.locator('#newOrderCity').fill('Одеса');await p.locator('#newOrderAddress').fill('Відділення 12');
 await p.locator('#newOrderSearch').fill('Лляна');await p.locator('[data-pick="'+ids[4]+'"]').click();await p.locator('#newOrderSearch').fill('Вовняна');await p.locator('[data-pick="'+ids[5]+'"]').click();assert.match(await p.locator('#newOrderTotal').textContent(),/2.?900/);
 loseResponse=true;await p.locator('#newOrderSubmit').click();await p.waitForFunction(()=>document.querySelector('#newOrderFeedback').textContent.includes('дубль'));assert.equal(rpcCount,1);
 // Retry after a committed order whose response was lost. This invokes real SQL.
 await p.locator('#newOrderSubmit').click();await p.locator('#newOrderModal').waitFor({state:'hidden'});await p.locator('#orderModal').waitFor({state:'visible'});assert.equal(rpcCount,2);assert.equal(await p.locator('#orderModalProduct .order-detail-item').count(),2);assert.equal(await p.locator('#odSource').inputValue(),'instagram');assert.equal(await p.locator('#odNotify').isChecked(),false);
 assert.equal((await db.query('SELECT count(*)::int n FROM orders')).rows[0].n,2);assert.equal((await db.query('SELECT count(*)::int n FROM test_mail_requests')).rows[0].n,1,'manual no-email must not enqueue buyer email');
 await p.locator('#odTtn').fill('204500000001');await p.locator('#saveOrderMetaV145').click();await p.waitForFunction(()=>document.querySelector('#toast').textContent.includes('збережено'));
 await p.locator('#orderStatusActions button').filter({hasText:'Відправлено'}).click();await p.waitForFunction(()=>document.querySelector('#odStatus').textContent==='Відправлено');await p.evaluate(()=>closeOrderModal());
 await p.locator('#orderSourceFilter').selectOption('instagram');assert.equal(await p.locator('#ordersTable .order-card-v135').count(),1);assert.match(await p.locator('#ordersTable').textContent(),/Instagram/);
 await p.reload();await p.locator('#ordersTable .order-card-v135').first().waitFor();assert.equal(await p.locator('#ordersTable .order-card-v135').count(),2);
 // Capsule gets the same parcel, one row and a clear title.
 await p.locator('#newOrderBtn').click();await p.locator('#newOrderCustomer').fill('Тест Капсула');await p.locator('#newOrderContact').fill('@capsule_test');await p.locator('#newOrderKind').selectOption('capsule');await p.locator('[data-pick="'+cap+'"]').click();assert.equal(await p.locator('#newOrderItems .order-picked').count(),2);assert.match(await p.locator('#newOrderTotal').textContent(),/2.?400/);await p.locator('#newOrderSubmit').click();await p.locator('#newOrderModal').waitFor({state:'hidden'});await p.locator('#orderModal').waitFor({state:'visible'});assert.match(await p.locator('#odProduct').textContent(),/Капсула «Міська прогулянка»/);await p.evaluate(()=>closeOrderModal());
 // Optional buyer confirmation is separate from channel selection.
 await p.locator('#newOrderBtn').click();await p.locator('#newOrderCustomer').fill('Email тест');await p.locator('#newOrderContact').fill('@email_test');await p.locator('#newOrderEmail').fill('buyer@example.test');await p.locator('#newOrderNotify').check();await p.locator('#newOrderSearch').fill('сумка');await p.locator('[data-pick="'+ids[6]+'"]').click();await p.locator('#newOrderSubmit').click();await p.locator('#newOrderModal').waitFor({state:'hidden'});await p.locator('#orderModal').waitFor({state:'visible'});assert.equal(await p.locator('#orderModalProduct .order-detail-item').count(),1);assert.equal(await p.locator('#odNotify').isChecked(),true);await p.evaluate(()=>closeOrderModal());
 await mkdir('/workspace/reports/unified-orders' ,{recursive:true});await p.screenshot({path:'/workspace/reports/unified-orders/admin-desktop.png',fullPage:true});
 await p.setViewportSize({width:390,height:844});await p.locator('#newOrderBtn').click();await p.locator('#newOrderCustomer').fill('Мобільне замовлення');await p.locator('#newOrderContact').fill('@mobile_test');await p.locator('#newOrderSearch').fill('туфлі');await p.locator('[data-pick="'+ids[7]+'"]').click();assert.equal(await p.locator('#newOrderEmail').getAttribute('required'),null);
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await p.screenshot({path:'/workspace/reports/unified-orders/admin-mobile-create.png'});assert.equal(await p.locator('#newOrderSubmit').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true,'submit label is clipped');
 await p.keyboard.press('Escape');await p.locator('#newOrderModal').waitFor({state:'hidden'});assert.equal(await p.locator('#newOrderModal').isVisible(),false);await p.waitForFunction(()=>!document.getElementById('app').inert);
 assert.deepEqual(f.errors,[]);assert.equal(f.functionCalls.length,0);
 console.log('PASS admin with real PostgreSQL: two-item checkout → one parcel; manual sale/search/total/no email/retry after lost response; shared TTN/status, capsule, source filter, reload, mobile');
}finally{await f.browser.close();await db.close()}
