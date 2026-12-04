const assert=require('node:assert/strict'),fs=require('node:fs');
const {fixture}=require('./cms-browser-fixture.cjs');
const {campaign,mockCampaignPhotos,verifyFrame}=require('./campaign-photos.cjs');
const base='http://127.0.0.1:8765',oldPhoto=base+'/assets/test-upload.png';
const title='VINTAZHKA — МИСТЕЦТВО БУТИ СОБОЮ';
const eyebrow='ОДЯГ З МИНУЛОГО. СТИЛЬ ПОЗА ЧАСОМ.';
const description='Виняткові вінтажні речі з Європи, де якість зустрічається з неповторним стилем. Благородні матеріали, виразні силуети та продумані капсули для вашого гардероба.';
const revision={shared:{cmsPageDraft:{existing:{'existing-0':{design:{photoPreset:'gradient-hero'},images:{image0:oldPhoto},mapped:{'static:#heroTitle:0':title,'static:#heroEyebrow:0':eyebrow,'static:#heroDescription:0':'<p>'+description+'</p>'}}}}}};
(async()=>{const f=await fixture({reducedMotion:'reduce',hasTouch:true});try{
 f.user(null);f.session(null);f.set('home','published',revision);await mockCampaignPhotos(f.context,f.png,{current:true});
 const p=await f.context.newPage();
 for(const width of [320,390,430,600,760,761,768,820,1024,1366,1920,2560]){
  await p.setViewportSize({width,height:900});await p.goto(base+'/index.html');await p.locator('.hero.vh-hero-single>.vh-hero-background img').waitFor();await p.evaluate(()=>document.fonts.ready);
  const image=p.locator('.vh-hero-background img');await image.evaluate(el=>el.decode());
  assert.equal(await image.evaluate(el=>el.currentSrc),new URL(width<=760?campaign.mobileImage:campaign.image,base).href);
  assert.equal(await image.getAttribute('fetchpriority'),'high');
  assert.equal(await p.locator('h1').count(),1);assert.equal(await p.locator('#heroTitle').innerText(),title);assert.equal(await p.locator('#heroEyebrow').innerText(),eyebrow);
  assert.equal((await p.locator('#heroDescription').innerText()).replace(/\s+/g,' ').trim(),description);
  assert.equal(await p.locator('.vh-hero-controls,.vh-hero-promo,.vh-campaign-popup,.vh-campaign-countdown').count(),0);
  assert.equal(await p.locator('.vh-cms-gradient-layer').isVisible(),false);assert.equal(await p.locator('.hero-media').isVisible(),false);
  const hero=await p.locator('.hero').boundingBox();
  for(const selector of ['#heroEyebrow','#heroTitle','#heroDescription','#heroCatalogBtn','#heroAboutBtn']){
   const box=await p.locator(selector).boundingBox();assert.ok(box&&box.x>=hero.x&&box.x+box.width<=hero.x+hero.width+1&&box.y>=hero.y&&box.y+box.height<=hero.y+hero.height+1,'native copy/CTA clipped at '+width+' '+selector);
  }
  assert.ok(await p.locator('#heroCatalogBtn').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'catalog label overflows at '+width);
  if(width>760){assert.ok(Math.abs(hero.width/hero.height-1916/821)<.01,'desktop photo is cropped/letterboxed');assert.equal(await image.evaluate(el=>getComputedStyle(el).objectFit),'contain')}
  else {await verifyFrame(image,campaign.mobileImageFrame);const text=await p.locator('#heroEyebrow').boundingBox(),cta=await p.locator('#heroAboutBtn').boundingBox();assert.ok(text.y>=hero.y+200,'mobile copy covers the face');assert.ok(hero.y+hero.height-cta.y-cta.height>=32,'mobile CTA needs bottom breathing room');if(width>=390)assert.ok(hero.height<640,'mobile Hero is still as tall as the previous version')}
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'sideways overflow at '+width);
  fs.mkdirSync('test-results/single-hero',{recursive:true});if([390,768,1366].includes(width))await p.locator('.hero').screenshot({path:'test-results/single-hero/home-'+width+'.png'});
 }
 for(const [width,height] of [[390,600],[430,640]]){await p.setViewportSize({width,height});await p.goto(base+'/index.html');await p.locator('.vh-hero-background').waitFor();const last=await p.locator('#heroAboutBtn').boundingBox();assert.ok(last.y+last.height<=height-2,'mobile browser viewport clips the CTA at '+width+'x'+height)}
 for(const width of [390,1366]){await p.setViewportSize({width,height:900});await p.locator('.vh-hero-background img').evaluate(el=>el.decode());await p.waitForTimeout(40);assert.equal(await p.locator('.vh-hero-background img').evaluate(el=>el.currentSrc),new URL(width<=760?campaign.mobileImage:campaign.image,base).href)}
 await p.evaluate(()=>{document.querySelector('.hero').classList.remove('vh-hero-single');document.querySelector('.vh-hero-background').remove();VHHomeCampaign.refresh()});assert.equal(await p.locator('.hero.vh-hero-single>.vh-hero-background').count(),1);
 await p.clock.install();await p.clock.runFor(21000);assert.equal(await p.locator('.vh-hero-controls,.vh-hero-promo,.vh-campaign-popup,.vh-campaign-countdown').count(),0,'promotion reappeared after delay');
 await p.evaluate(()=>{for(let i=0;i<3;i++)VHHomeCampaign.refresh();window.dispatchEvent(new Event('vh:published-ready'))});assert.equal(await p.locator('.vh-hero-background').count(),1,'reapply duplicated the photo');
 await p.locator('#heroCatalogBtn').click();await p.waitForURL(/catalog/);assert.equal(new URL(p.url()).searchParams.has('sale'),false,'main CTA still filters to sale items');
 await p.goBack();await p.locator('.vh-hero-background').waitFor();assert.equal(await p.locator('.vh-campaign-popup').count(),0);
 await p.locator('.vh-hero-background img').dispatchEvent('error');await p.locator('.vh-hero-background img').evaluate(el=>el.decode());assert.equal(await p.locator('.vh-hero-background img').evaluate(el=>el.currentSrc),new URL(campaign.image,base).href,'photo failure restored the old photograph');
 await p.evaluate(()=>{window.VH_HOME_CAMPAIGN={...VH_HOME_CAMPAIGN,enabled:false};VHHomeCampaign.refresh()});assert.equal(await p.locator('.vh-hero-background').count(),0);assert.equal(await p.locator('.hero').getAttribute('data-vh-slide'),null);assert.equal(await p.locator('#heroTitle').innerText(),title);
 assert.deepEqual(f.records.get('home:published').shared,revision.shared);assert.equal(f.calls.some(c=>c.op!=='select'),false);assert.deepEqual(f.errors,[]);
 console.log('PASS: one responsive photo, intact CMS copy/H1/catalog+about actions, full desktop frame, mobile image framing and clear face, twelve widths, no popup/timer/carousel after delay or navigation, idempotent refresh/cleanup and no content writes.');
}finally{await f.browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
