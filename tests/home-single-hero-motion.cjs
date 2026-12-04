const assert=require('node:assert/strict'),fs=require('node:fs');
const {fixture}=require('./cms-browser-fixture.cjs'),{mockCampaignPhotos}=require('./campaign-photos.cjs');
const base='http://127.0.0.1:8765',name='vh-single-hero-reveal';
const revision={shared:{cmsPageDraft:{existing:{'existing-0':{animation:'fade-right',design:{photoPreset:'gradient-hero'},images:{image0:base+'/assets/test-upload.png'},mapped:{'static:#heroTitle:0':'VINTAZHKA — МИСТЕЦТВО БУТИ СОБОЮ'}}}}}};
const probe=()=>{window.__photoEntries=[];document.addEventListener('animationstart',e=>{if(e.animationName==='vh-single-hero-reveal')window.__photoEntries.push({intro:document.body.classList.contains('vh-intro-active'),ready:window.VHCMSBoot?.state,decoded:!!e.target.querySelector('img')?.naturalWidth})},true)};
(async()=>{const f=await fixture({reducedMotion:'no-preference'});try{
 f.user(null);f.session(null);f.set('home','published',revision);await mockCampaignPhotos(f.context,f.png,{current:true});await f.context.addInitScript(probe);
 const p=await f.context.newPage();
 for(const width of [390,1366]){
  await p.setViewportSize({width,height:900});await p.goto(base+'/index.html');
  const layer=p.locator('.vh-hero-background');await p.waitForFunction(()=>document.querySelector('.vh-hero-background')?.dataset.vhEnter==='running');
  const before=await p.locator('.hero').boundingBox();
  const sample=await layer.evaluate(el=>{const a=el.getAnimations().find(a=>a.animationName==='vh-single-hero-reveal');a.pause();a.currentTime=450;const s=getComputedStyle(el);return {opacity:Number(s.opacity),scale:new DOMMatrix(s.transform).a,duration:a.effect.getTiming().duration}});
  assert.ok(sample.opacity>0&&sample.opacity<.99,'no visible photo fade');assert.ok(sample.scale>1&&sample.scale<1.035,'no subtle scale transition');assert.equal(sample.duration,1450);
  assert.deepEqual(await p.locator('.hero').boundingBox(),before,'animation moved the layout');
  await p.evaluate(()=>{for(let i=0;i<3;i++)VHHomeCampaign.refresh()});assert.equal(await layer.evaluate(el=>el.getAnimations().filter(a=>a.animationName==='vh-single-hero-reveal').length),1,'refresh restarted/duplicated entry');
  fs.mkdirSync('test-results/single-hero-motion',{recursive:true});await p.screenshot({path:'test-results/single-hero-motion/mid-'+width+'.png',clip:before,animations:'allow'});
  await layer.evaluate(el=>el.getAnimations().forEach(a=>a.play()));await p.waitForFunction(()=>document.querySelector('.vh-hero-background')?.dataset.vhEnter==='complete');
  assert.equal(await layer.evaluate(el=>getComputedStyle(el).opacity),'1');assert.equal(await layer.evaluate(el=>getComputedStyle(el).transform),'none');
  assert.deepEqual(await p.evaluate(()=>__photoEntries),[{intro:false,ready:'ready',decoded:true}],'entry ran behind intro or repeated');
  await p.evaluate(()=>{VHHomeCampaign.refresh();window.dispatchEvent(new Event('pageshow'))});assert.equal(await layer.evaluate(el=>el.getAnimations().length),0,'finished photo reanimated');
  await p.reload();await p.waitForFunction(()=>document.querySelector('.vh-hero-background')?.dataset.vhEnter==='running');
  await p.emulateMedia({reducedMotion:'reduce'});await p.waitForFunction(()=>document.querySelector('.vh-hero-background')?.dataset.vhEnter==='complete');assert.equal(await layer.evaluate(el=>el.getAnimations().length),0,'reduced motion did not stop entry');
  await p.emulateMedia({reducedMotion:'no-preference'});assert.equal(await layer.evaluate(el=>el.getAnimations().length),0,'changing preference restarted entry');
 }
 // An image arriving after the logo must still fade in, from its first decoded frame.
 let release;const gate=new Promise(r=>release=r);await p.route('**/assets/campaigns/black-friday-desktop.png',async r=>{await gate;await r.fallback()});
 await p.goto(base+'/index.html',{waitUntil:'domcontentloaded'});await p.waitForFunction(()=>window.VHCMSBoot?.state==='ready'&&!document.body.classList.contains('vh-intro-active'));
 assert.equal(await p.locator('.vh-hero-background').getAttribute('data-vh-enter'),'pending');assert.equal(await p.locator('.vh-hero-background').evaluate(el=>getComputedStyle(el).opacity),'0');assert.deepEqual(await p.evaluate(()=>__photoEntries),[]);
 release();await p.waitForFunction(()=>document.querySelector('.vh-hero-background')?.dataset.vhEnter==='running');
 const detached=await p.locator('.vh-hero-background').elementHandle();await p.evaluate(()=>{VH_HOME_CAMPAIGN={...VH_HOME_CAMPAIGN,enabled:false};VHHomeCampaign.refresh()});assert.equal(await detached.evaluate(el=>el.getAnimations().length),0,'teardown retained animation');
 await p.emulateMedia({reducedMotion:'reduce'});await p.reload();await p.locator('.vh-hero-background img').evaluate(el=>el.decode());assert.equal(await p.locator('.vh-hero-background').evaluate(el=>getComputedStyle(el).opacity),'1');assert.deepEqual(await p.evaluate(()=>__photoEntries),[],'reduced-motion load animated');
 assert.deepEqual(f.errors,[]);assert.equal(f.calls.some(c=>c.op!=='select'),false);
 console.log('PASS: decoded photo fades/scales after intro on phone/desktop, stable layout, no replay on refresh, reload entry, late-image entry, reduced-motion changes and cleanup. No content writes.');
}finally{await f.browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
