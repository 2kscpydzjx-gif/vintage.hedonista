const assert=require('node:assert/strict');
const {fixture}=require('./cms-browser-fixture.cjs');
(async()=>{const f=await fixture({reducedMotion:'reduce'});try{
 const p=await f.context.newPage();const writes=[];p.on('request',r=>{if(r.url().includes('.supabase.co/')&&!['GET','HEAD'].includes(r.method()))writes.push(r.url())});
 await p.goto('http://127.0.0.1:8765/admin/admin.html?page=orders&orders-demo=1');await p.locator('#ordersTable .order-card-v135').first().waitFor();assert.equal(await p.locator('#ordersTable .order-card-v135').count(),2);assert.match(await p.locator('#vh-cloudflare-preview-notice').textContent(),/вигадані дані/);
 await p.locator('#newOrderBtn').click();await p.locator('#newOrderCustomer').fill('Демо продаж Shafa');await p.locator('#newOrderContact').fill('@demo');await p.locator('#newOrderSearch').fill('спідниця');await p.locator('[data-pick]').click();await p.locator('#newOrderSearch').fill('сукня');await p.locator('[data-pick]').click();await p.locator('#newOrderSubmit').click();await p.locator('#newOrderModal').waitFor({state:'hidden'});await p.locator('#orderModal').waitFor({state:'visible'});assert.equal(await p.locator('#orderModalProduct .order-detail-item').count(),2);
 await p.evaluate(()=>closeOrderModal());await p.reload();await p.locator('#ordersTable .order-card-v135').first().waitFor();assert.equal(await p.locator('#ordersTable .order-card-v135').count(),3);assert.equal(f.calls.length,0,'demo used real-data SDK');assert.equal(f.rpcCalls.length,0);assert.deepEqual(writes,[]);assert.deepEqual(f.errors,[]);
 await p.getByRole('button',{name:'Скинути демо'}).click();await p.locator('#ordersTable .order-card-v135').first().waitFor();assert.equal(await p.locator('#ordersTable .order-card-v135').count(),2);
 console.log('PASS isolated preview demo: create two-item order, reload, reset, zero production SDK calls or Supabase writes');
}finally{await f.browser.close()}})().catch(e=>{console.error(e);process.exit(1)});
