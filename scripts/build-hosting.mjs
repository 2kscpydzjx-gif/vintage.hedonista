/* Build only tracked public assets. Source files and CMS records are never rewritten. */
import {readFile,mkdir,writeFile,rm,readdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {transform} from 'esbuild';
import {createHash} from 'node:crypto';
import {configuredSite,launchSite,siteBase,rebaseSiteReferences,snapshotBase,localNavigation,robots,prettySiteReferences} from './seo-deployment.mjs';
import {publishedNavigation,renderPublishedNavigation} from './published-navigation.mjs';
import brand from '../brand.js';
import {renderBrandLogos} from './brand-logos.mjs';
import {renderAppIcons} from './app-icons.mjs';
import {renderStorefrontFooter} from './storefront-footer.mjs';
import {renderArticleLayout} from './article-layout.mjs';
import {cleanReferences,cleanAssetFile,cleanRedirects} from './clean-urls.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),out=path.join(root,'dist');
const publicDirs=['assets','admin','seo-product','seo-category','seo-subcategory','seo-article'];
const publicFile=file=>file.includes('/')?/\.(?:html|css|js|json|webmanifest|png|jpe?g|webp|avif|gif|svg|ico|woff2?|ttf|otf|mp4|webm|pdf)$/i.test(file)||/\/(?:OFL|LICENSE|NOTICE)\.txt$/i.test(file):/\.(?:html|css|js)$/.test(file)||['robots.txt','sitemap.xml','google-merchant.xml','catalog-seo-content.json','.nojekyll','site.webmanifest','favicon.ico','apple-touch-icon.png'].includes(file);
async function files(dir=''){
 const result=[];for(const entry of await readdir(path.join(root,dir),{withFileTypes:true})){
  const file=path.posix.join(dir,entry.name);
  if(entry.isDirectory()&&(dir||publicDirs.includes(entry.name)))result.push(...await files(file));
  else if(entry.isFile()&&publicFile(file))result.push(file);
 }return result;
}
// The Vercel test project remains non-indexable even if its default deployment is production.
const cloudflare=process.env.CF_PAGES==='1'||process.argv.includes('--cloudflare-test');
const cloudflarePreview=cloudflare&&(process.argv.includes('--cloudflare-test')||process.env.CF_PAGES_BRANCH!==(process.env.VH_PRODUCTION_BRANCH||'main'));
const preview=cloudflarePreview||process.env.VERCEL_ENV==='preview'||process.env.VERCEL_PROJECT_ID==='prj_npe9JPYcE2zOAPUENtqSWZAy9kHA';
const sourceSite=configuredSite(new URL('../',import.meta.url));
// Explicit opt-in for the real domain; normal production builds keep the current site.
const domainBuild=process.argv.includes('--launch-domain');
const targetSite=siteBase(process.env.SITE_BASE_URL||((preview||domainBuild)?launchSite(new URL('../',import.meta.url)):sourceSite));
const analyticsEnabled=!preview&&targetSite===launchSite(new URL('../',import.meta.url));
const publicConfig=await readFile(path.join(root,'config.js'),'utf8');
// Refresh both template and existing product snapshots when shared measurements change.
const measurementVersions=new Map(await Promise.all(['measurements.js','measurements.css'].map(async file=>[file,createHash('sha256').update(await readFile(path.join(root,file))).digest('hex').slice(0,12)])));
// Keep the notice on existing SEO snapshots in sync with the product template.
const productPhotoNote=(await readFile(path.join(root,'product.html'),'utf8')).match(/<aside\b[^>]*data-vh-photo-note\b[^>]*>[\s\S]*?<\/aside>/)?.[0];
if(!productPhotoNote)throw Error('Product photo notice is missing from the template');
const navigation=await publishedNavigation(publicConfig,{cloudflare});
const supabaseOrigin=new URL(publicConfig.match(/supabaseUrl\s*:\s*['"]([^'"]+)/)[1]).origin;
const previewGuard=cloudflarePreview?await readFile(path.join(root,'preview-readonly.js'),'utf8'):'';
const orderDemo=cloudflarePreview?await readFile(path.join(root,'tests/order-preview-sdk.js'),'utf8'):'';
await rm(out,{recursive:true,force:true});await mkdir(out,{recursive:true});let before=0,after=0,count=0;
const publicFiles=await files();
for(const file of publicFiles){
 let content=await readFile(path.join(root,file));
 if(/\.(?:html|js|json|xml|txt)$/.test(file)){
  let text=content.toString();if(file.endsWith('.html')&&!file.startsWith('admin/'))text=renderPublishedNavigation(text,navigation);
  if(file.endsWith('.html')){
   text=text.replace(/((?:src|href)="(?:\.\.\/)?)(measurements\.(?:js|css))(?:\?[^"\s]*)?"/g,(_,prefix,file)=>prefix+file+'?v='+measurementVersions.get(file)+'"');
   text=brand.text(text);
   text=renderBrandLogos(text,file);
   text=renderAppIcons(text,file);
   text=renderStorefrontFooter(text,file);
   if(!file.startsWith('admin/')&&/\bsrc="site\.js(?:\?|"|$)/.test(text)&&!/\bsrc="price-display\.js/.test(text))text=text.replace(/<\/head>/i,'<link rel="stylesheet" href="price-display.css?v=2"><script defer src="price-display.js?v=2"></script></head>');
   if(file==='article.html'||file.startsWith('seo-article/'))text=renderArticleLayout(text);
   if((file==='catalog.html'||/^seo-(?:category|subcategory)\//.test(file))&&!/href="campaign\.css/.test(text))text=text.replace(/<\/head>/i,'<link rel="stylesheet" href="campaign.css?v=17"></head>');
   if(file==='product.html'||file.startsWith('seo-product/')){
    const prior=/<aside\b[^>]*data-vh-photo-note\b[^>]*>[\s\S]*?<\/aside>/;
    text=prior.test(text)?text.replace(prior,()=>productPhotoNote):text.replace(/(\s*<\/div>\s*<aside\b[^>]*class="product-info-panel)/,match=>'\n'+productPhotoNote+match);
    if(!/\bsrc="product-photo-request\.js(?:\?|"|$)/.test(text))text=text.replace(/<\/head>/i,'<script defer src="product-photo-request.js?v=1"></script></head>');
   }
   text=text.replaceAll('Пошук за назвою, брендом або категорією...','Назва, бренд або категорія');
   const tag='<script src="'+(file.startsWith('admin/')?'../':'')+'brand.js?v=1"></script>';
   text=/\bsrc="cms-shell\.js(?:\?|"|$)/.test(text)?text.replace(/<script\b[^>]*src="cms-shell\.js[^>]*>/i,match=>tag+match):text.replace(/<\/head>/i,tag+'</head>');
  }
  text=rebaseSiteReferences(text,sourceSite,targetSite);
  if(cloudflare&&/\.(?:html|json|xml)$/.test(file))text=cleanReferences(text,targetSite);
  if(cloudflare)text=prettySiteReferences(text,targetSite);
  if(file.endsWith('.html'))text=localNavigation(snapshotBase(text,file),[targetSite,sourceSite]);
  if(analyticsEnabled&&file.endsWith('.html')&&!file.startsWith('admin/')&&!['account.html','404.html'].includes(file))text=text.replace(/<\/head>/i,'<script defer src="analytics.js?v=4"></script></head>');
  if(file==='config.js'&&cloudflare)text+='\nwindow.VH_CONFIG.prettyUrls=true;window.VH_CONFIG.cleanUrls=true;\n';
  if(cloudflare&&file.endsWith('.html')){
   if(/^seo-/.test(file))text=text.replace(/(<base\b[^>]*\bhref=")[^"]*(")/i,'$1/$2');
   else if(['product.html','article.html','catalog.html'].includes(file))text=text.replace(/<head\b[^>]*>/i,'$&<base href="/">');
  }
  if(file==='robots.txt')text=robots(targetSite);
  content=Buffer.from(text);
 }
 if(file.endsWith('.css')||file.endsWith('.js')){
  const result=await transform(content.toString(),{loader:file.endsWith('.css')?'css':'js',minifyWhitespace:true,minifySyntax:false,minifyIdentifiers:false,legalComments:'inline',target:'esnext',charset:'utf8'});
  before+=content.length;content=Buffer.from(result.code);after+=content.length;
 }
 if(preview&&file.endsWith('.html')){
  let html=content.toString().replace(/<meta\b[^>]*name=["']robots["'][^>]*>/gi,'');
  html=html.replace(/<head\b[^>]*>/i,'$&<meta name="robots" content="noindex,nofollow,noarchive">');content=Buffer.from(html);
 }
 if(preview&&file==='robots.txt')content=Buffer.from('User-agent: *\nDisallow: /\n');
 if(cloudflarePreview&&file.endsWith('.html')){
  const html=content.toString(),guard='<script>window.VH_DEPLOYMENT='+JSON.stringify({readOnlyData:true,supabaseOrigin})+';'+previewGuard+'</script>';
  content=Buffer.from(html.replace(/<meta\b[^>]*charset=[^>]*>/i,match=>match+guard));
 }
 if(cloudflarePreview&&file==='admin/admin.html')content=Buffer.from(content.toString().replace(/<script src="admin\.js[^>]*><\/script>/,match=>'<script>'+orderDemo+'</script>'+match));
 const dest=path.join(out,cloudflare?cleanAssetFile(file):file);await mkdir(path.dirname(dest),{recursive:true});await writeFile(dest,content);count++;
}
if(cloudflare){
 // Route parsers must not share cache keys with the pre-migration scripts.
 // Keep aliases at the root so document.currentScript-relative imports work.
 const routingFiles=['site.js','config.js','product-routes.js','vh-seo-runtime.js','vh-page-seo.js','cms-published.js','product-photo-request.js','home-campaign.js','home-campaign-config.js'];
 const routingNames=new Map();
 for(const file of routingFiles){
  const bytes=await readFile(path.join(out,file));
  const name=file.slice(0,-3)+'.'+createHash('sha256').update(bytes).digest('hex').slice(0,12)+'.js';
  routingNames.set(file,name);await writeFile(path.join(out,name),bytes);
 }
 for(const file of publicFiles.filter(file=>file.endsWith('.html')&&!file.startsWith('admin/'))){
  const dest=path.join(out,cleanAssetFile(file)),html=await readFile(dest,'utf8');
  const fresh=html.replace(/(<script\b[^>]*\bsrc=")([^"]+)(")/gi,(all,start,src,end)=>{
   if(/^(?:https?:)?\/\//i.test(src))return all;
   const url=new URL(src,'https://local.invalid/'),name=routingNames.get(url.pathname.slice(1));
   return name?start+name+end:all;
  });
  await writeFile(dest,fresh);
 }
 await writeFile(path.join(out,'_redirects'),cleanRedirects(publicFiles));
 const headers='/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n'+(cloudflarePreview?'  X-Robots-Tag: noindex, nofollow, noarchive\n':'')+'\n/google-merchant.xml\n  Content-Type: application/xml; charset=utf-8\n  Cache-Control: public, max-age=0, must-revalidate\n\n/site.webmanifest\n  Content-Type: application/manifest+json\n\n/admin/site.webmanifest\n  Content-Type: application/manifest+json\n\nhttps://:project.pages.dev/*\n  X-Robots-Tag: noindex, nofollow, noarchive\n\nhttps://:version.:project.pages.dev/*\n  X-Robots-Tag: noindex, nofollow, noarchive\n';
 await writeFile(path.join(out,'_headers'),headers);
}
console.log(JSON.stringify({files:count,scriptAndStyleBytes:{before,after,saved:before-after},preview,cloudflare,readOnlyData:cloudflarePreview,siteUrl:targetSite}));
