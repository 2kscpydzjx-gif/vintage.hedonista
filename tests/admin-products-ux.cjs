const assert=require('node:assert/strict');
const {fixture}=require('./cms-browser-fixture.cjs');
const {seedAdmin,base}=require('./admin-fixture.cjs');
const {mkdirSync}=require('node:fs');
const products=Array.from({length:100},(_,i)=>({id:'piece-'+String(i).padStart(3,'0'),name:'Вінтажний жакет '+i,brand:i%2?'Marc Cain':'Gina Tricot',slug:'jacket-'+i,price:1000+i*10,stock:1,status:['published','reserved','sold','draft'][i%4],size:[null,'M','   ','—','One Size','S'][i%6],season:i%2?'Зима':'Демісезон',subcategory_id:i%3===0?'admin-subcategory':null,measurement_length:i%3===0?(i===0?0:'72 см'):null,measurements_v2:i%3===1?{version:1,layout:'list',showLegacy:false,groups:[{id:'g',title:'Заміри',fields:[{id:'f',label:'Довжина',value:i===7?'':'61 см'}]}]}:null,measurement_height:i===7?99:null,category_id:'admin-category',categories:{id:'admin-category',name:'Жакети'},product_images:[],cover_image:base+'/assets/test-upload.png',created_at:'2026-12-07'}));
const extra=async p=>{if(!await p.locator('#productExtraFilters').evaluate(el=>el.open))await p.locator('#productExtraFilters summary').click()};
const closeExtra=async p=>{if(await p.locator('#productExtraFilters').evaluate(el=>el.open))await p.locator('#productExtraFilters summary').click()};
const reset=async p=>{await extra(p);await p.locator('#productFiltersReset').click();await closeExtra(p)};
const rows=p=>p.locator('#productsTable tbody tr').evaluateAll(els=>els.map(el=>el.dataset.productId));
(async()=>{
 let release;const gate=new Promise(r=>release=r);
 const f=await fixture({reducedMotion:'reduce',queryHandler:async input=>{if(input.table==='products'&&input.op==='select')await gate}});
 try{
 await seedAdmin(f);f.data('products',products);
 await f.context.addInitScript(()=>{window.__startup=[];function frame(){const app=document.getElementById('app');if(app&&getComputedStyle(app).display!=='none')window.__startup.push({rows:document.querySelectorAll('#productsTable tbody tr').length,initial:document.documentElement.hasAttribute('data-initial-admin-page')});if(!window.__stopStartup)requestAnimationFrame(frame)}requestAnimationFrame(frame)});
 const p=await f.context.newPage();await p.goto(base+'/admin/admin.html?page=products');await p.waitForFunction(()=>document.querySelector('#productsTable'));
 assert.equal(await p.locator('#app').isVisible(),false,'partially loaded template was shown');assert.equal(await p.locator('#loading').isVisible(),true);
 release();await p.locator('#app:not(.hidden)').waitFor({state:'visible'});await p.waitForFunction(()=>window.__startup.length>1);const frames=await p.evaluate(()=>{window.__stopStartup=true;return window.__startup});assert.ok(frames.every(x=>x.rows===100&&!x.initial),'first visible frames had empty products or unsettled page');
 assert.equal(await p.locator('#productsTable a.product-edit-link').count(),100);
 assert.equal(await p.locator('#products').getByText('«Редагувати» можна відкрити в новій вкладці через праву кнопку миші.').count(),0);
 assert.equal(await p.locator('#productResultsCount').textContent(),'Показано 100 із 100');
 assert.ok(await p.locator('#productResultsCount').evaluate(el=>parseFloat(getComputedStyle(el).fontSize)>=14));
 await p.evaluate(()=>window.__navigationSentinel='same-document');await p.locator('#sidebar [data-page=categories]').click();await p.locator('#categories.active').waitFor();await p.locator('#sidebar [data-page=products]').click();await p.locator('#products.active').waitFor();assert.equal(await p.evaluate(()=>window.__navigationSentinel),'same-document','menu navigation reloaded the document');
 for(const status of ['published','reserved','sold']){await p.locator('#productStatus').selectOption(status);assert.deepEqual(await rows(p),products.filter(x=>x.status===status).map(x=>x.id))}
 await reset(p);await extra(p);await p.locator('#productBrandFilter').selectOption('marc cain');await closeExtra(p);
 assert.deepEqual(await rows(p),products.filter(x=>x.brand==='Marc Cain').map(x=>x.id));
 assert.equal(await p.locator('#productResultsCount').textContent(),'Показано 50 із 100');
 await reset(p);await extra(p);await p.locator('#productSizeFilter').selectOption('missing');await closeExtra(p);const missing=x=>!x.size||!String(x.size).trim()||x.size==='—';assert.deepEqual(await rows(p),products.filter(missing).map(x=>x.id));
 await p.locator('#productStatus').selectOption('published');assert.deepEqual(await rows(p),products.filter(x=>x.status==='published'&&missing(x)).map(x=>x.id));
 // One category menu covers both the parent and its child categories.
 await reset(p);await p.locator('#productCategoryFilter').selectOption('sub:admin-subcategory');assert.deepEqual(await rows(p),products.filter(x=>x.subcategory_id==='admin-subcategory').map(x=>x.id));
 await reset(p);await extra(p);await p.locator('#productSizeFilter').selectOption('value:m');assert.deepEqual(await rows(p),products.filter(x=>x.size==='M').map(x=>x.id));
 await p.locator('#productSizeFilter').selectOption('');await p.locator('#productMeasurementsFilter').selectOption('filled');assert.deepEqual(await rows(p),products.filter((x,i)=>i%3===0||(i%3===1&&i!==7)).map(x=>x.id),'legacy zero/structured values and hidden legacy measurements');
 await p.locator('#productMeasurementsFilter').selectOption('missing');assert.deepEqual(await rows(p),products.filter((x,i)=>i%3===2||i===7).map(x=>x.id));
 await p.locator('#productMeasurementsFilter').selectOption('filled');await p.locator('#productSizeFilter').selectOption('missing');await p.locator('#productSeasonFilter').selectOption('Демісезон');await closeExtra(p);
 const combined=products.filter((x,i)=>(!x.size||!String(x.size).trim()||x.size==='—')&&x.season==='Демісезон'&&(i%3===0||(i%3===1&&i!==7))).map(x=>x.id);assert.deepEqual(await rows(p),combined);assert.equal(await p.locator('#productExtraFilterCount').textContent(),'3');
 await p.reload();await p.locator('#app:not(.hidden)').waitFor();assert.deepEqual(await rows(p),combined);assert.equal(await p.locator('#productExtraFilterCount').textContent(),'3');
 await extra(p);await p.locator('#productBrandFilter').selectOption('gina tricot');await closeExtra(p);await p.reload();await p.locator('#app:not(.hidden)').waitFor();assert.deepEqual(await rows(p),combined);assert.equal(await p.locator('#productBrandFilter').inputValue(),'gina tricot');assert.equal(await p.locator('#productExtraFilterCount').textContent(),'4');
 await extra(p);await p.keyboard.press('Escape');assert.equal(await p.locator('#productExtraFilters').evaluate(el=>el.open),false);await extra(p);await p.locator('#productSearch').click();assert.equal(await p.locator('#productExtraFilters').evaluate(el=>el.open),false);
 assert.equal(await p.locator('.product-quick-filters,[data-product-status]').count(),0);assert.equal(await p.locator('#products').evaluate(el=>el.classList.contains('has-local-changes')),false);
 await reset(p);await p.locator('#productSearch').fill('CAIN ЖАКЕТ');assert.deepEqual(await rows(p),products.filter(x=>x.brand==='Marc Cain').map(x=>x.id));await p.locator('#productSearch').fill('piece-027');assert.deepEqual(await rows(p),['piece-027']);
 await reset(p);assert.equal(await p.locator('#productBrandFilter').inputValue(),'');await p.locator('#productStatus').selectOption('published');await p.locator('#productSearch').fill('жакет');await p.locator('#productCategoryFilter').selectOption('admin-category');await extra(p);await p.locator('#productBrandFilter').selectOption('gina tricot');await closeExtra(p);
 await p.evaluate(()=>scrollTo(0,1050));await p.waitForFunction(()=>scrollY>900);
 const edit=p.locator('#productsTable a.product-edit-link').nth(14);await edit.scrollIntoViewIfNeeded();const before=await p.evaluate(()=>({scroll:scrollY,href:location.href})),productId=await edit.getAttribute('data-product-id');
 const href=await edit.getAttribute('href');assert.equal(new URL(href,base).searchParams.get('productId'),productId);
 // Delay measurement-render frames until after navigation, reproducing a busy
 // browser where an old list scroll could otherwise overwrite the editor's top.
 await p.evaluate(()=>{
  const editor=window.VHMeasurementEditor,originals={},pending=[];
  for(const method of ['load','suggest']){originals[method]=editor[method];editor[method]=function(...args){const raf=window.requestAnimationFrame;window.requestAnimationFrame=callback=>{pending.push(callback);return 0};try{return originals[method].apply(this,args)}finally{window.requestAnimationFrame=raf}}}
  window.__flushMeasurementFrames=()=>{Object.assign(editor,originals);for(const callback of pending)callback(performance.now())};
  document.addEventListener('click',()=>window.__productClickScroll=scrollY,{capture:true,once:true});
 });
 await edit.click();before.scroll=await p.evaluate(()=>window.__productClickScroll);await p.locator('#productForm.active').waitFor();
 await p.evaluate(async()=>{window.__flushMeasurementFrames();await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))});
 assert.equal(await p.locator('#pName').inputValue(),products.find(x=>x.id===productId).name);assert.equal(new URL(p.url()).searchParams.get('productId'),productId);assert.equal(await p.evaluate(()=>scrollY),0);
 await p.goBack();await p.locator('#products.active').waitFor();await p.waitForFunction(y=>Math.abs(scrollY-y)<3,before.scroll);assert.equal(p.url(),before.href);assert.equal(await p.locator('#productSearch').inputValue(),'жакет');assert.equal(await p.locator('#productStatus').inputValue(),'published');assert.equal(await p.locator('#productCategoryFilter').inputValue(),'admin-category');
 // Refetching after a save must use current filters, not render all products.
 await p.evaluate(()=>loadProducts());assert.deepEqual(await rows(p),products.filter(x=>x.status==='published').map(x=>x.id));
 await p.reload();await p.locator('#app:not(.hidden)').waitFor({state:'visible'});await p.waitForFunction(y=>Math.abs(scrollY-y)<3,before.scroll);assert.equal(await p.locator('#productSearch').inputValue(),'жакет');assert.equal(await p.locator('#productStatus').inputValue(),'published');
 assert.equal(await p.locator('#productBrandFilter').inputValue(),'gina tricot');
 const link=p.locator('#productsTable a.product-edit-link').nth(5);await link.scrollIntoViewIfNeeded();const listScroll=await p.evaluate(()=>scrollY),newId=await link.getAttribute('data-product-id');
 // A real link exposes browser context-menu/new-tab actions. Verify modifier
 // clicks are not hijacked, then open its exact URL in an instrumented tab.
 const target=await link.getAttribute('href');
 assert.equal(await link.evaluate(el=>{
  let prevented;window.addEventListener('click',e=>{prevented=e.defaultPrevented;e.preventDefault()},{once:true});
  el.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,ctrlKey:true,button:0}));return prevented;
 }),false,'Ctrl-click was intercepted by the app');
 const tab=await f.context.newPage();await tab.goto(new URL(target,base).href);await tab.locator('#app:not(.hidden)').waitFor({state:'visible'});assert.equal(await tab.locator('#pName').inputValue(),products.find(x=>x.id===newId).name);assert.equal(await p.evaluate(()=>scrollY),listScroll,'new tab moved original list');
 await tab.reload();await tab.locator('#app:not(.hidden)').waitFor({state:'visible'});assert.equal(new URL(tab.url()).searchParams.get('productId'),newId);assert.equal(await tab.locator('#pName').inputValue(),products.find(x=>x.id===newId).name);
 // A second editor URL must never fall back to another tab's cached product.
 const other=await f.context.newPage();await other.goto(base+'/admin/admin.html?page=productForm&productId=piece-011');await other.locator('#app:not(.hidden)').waitFor({state:'visible'});assert.equal(await other.locator('#pName').inputValue(),products[11].name);await tab.reload();await tab.locator('#app:not(.hidden)').waitFor({state:'visible'});assert.equal(await tab.locator('#pName').inputValue(),products.find(x=>x.id===newId).name);
 await tab.locator('.product-back-btn').first().click();await tab.locator('#products.active').waitFor();assert.equal(await p.locator('#productStatus').inputValue(),'published');assert.equal(await p.evaluate(()=>scrollY),listScroll,'another tab changed the original list context');
 await other.goto(base+'/admin/admin.html?page=productForm&productId=does-not-exist');await other.locator('#app:not(.hidden)').waitFor({state:'visible'});assert.equal(await other.locator('#products.active').count(),1,'missing deep link silently opened another product');
 await p.setViewportSize({width:390,height:844});await reset(p);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);for(const control of await p.locator('#products .products-controlbar>select,#productExtraFilters summary').all()){const box=await control.boundingBox();assert.ok(box.x>=0&&box.x+box.width<=390.5)}
 mkdirSync('test-results/admin-products-ux',{recursive:true});await p.evaluate(()=>scrollTo(0,0));await p.screenshot({path:'test-results/admin-products-ux/mobile.png'});await p.setViewportSize({width:1560,height:1000});await p.screenshot({path:'test-results/admin-products-ux/desktop.png'});const bar=await p.locator('#products .products-controlbar').evaluate(el=>[...el.children].map(c=>c.getBoundingClientRect().top));assert.ok(bar.every(y=>Math.abs(y-bar[0])<2),'desktop toolbar wraps');await extra(p);await p.screenshot({path:'test-results/admin-products-ux/desktop-filters.png'});await closeExtra(p);
 for(const width of [1366,390]){
  await p.setViewportSize({width,height:768});await p.evaluate(()=>scrollTo(0,0));await extra(p);
  await p.waitForFunction(()=>document.querySelector('.product-extra-panel').style.maxHeight);
  const controls=await p.locator('#productCategoryFilter,#productStatus,#productExtraFilters summary,#productBrandFilter').evaluateAll(els=>els.map(el=>{const s=getComputedStyle(el);return {height:el.getBoundingClientRect().height,border:s.border,background:s.backgroundColor,arrow:s.backgroundImage}}));
  assert.ok(controls.every(x=>x.height===48&&x.border===controls[0].border&&x.background===controls[0].background&&x.arrow===controls[0].arrow),'filter styles differ');
  const panel=await p.locator('.product-extra-panel').boundingBox();assert.ok(panel.x>=0&&panel.x+panel.width<=width+1&&panel.y>=0&&panel.y+panel.height<=768,'filter panel leaves viewport');
  await p.screenshot({path:'test-results/admin-products-ux/polish-'+width+'.png'});await closeExtra(p);
 }
 await p.evaluate(()=>goPage('orders'));assert.equal(await p.locator('#orders .orders-caption-v135').count(),0);assert.ok(await p.locator('#ordersCount').evaluate(el=>parseFloat(getComputedStyle(el).fontSize)>=14));
 assert.deepEqual(f.errors,[]);assert.equal(f.calls.filter(c=>!['select'].includes(c.op)).length,0);console.log('PASS admin UX: no empty first paint/reload; unified filter styling and readable counts; combined brand/size/measurement/season filters, tokens/IDs; refetch/reload/back preserve context; native links and separate editor tabs; delayed measurement frames cannot override navigation scroll; mobile panel bounds; no real writes');
 }finally{release();await f.browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
