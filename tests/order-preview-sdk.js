/* Included by the build ONLY in Cloudflare test previews, only on explicit demo URL.
 * Synthetic data in this browser. No real Supabase client, user session or messages.
 * Business correctness is tested separately against the actual SQL migration. */
(()=>{'use strict';
 if(window.VH_DEPLOYMENT?.readOnlyData!==true||new URLSearchParams(location.search).get('orders-demo')!=='1')return;
 const key='vh-isolated-order-demo-v1',user={id:'20000000-0000-4000-8000-000000000001'};
 const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),capsuleId='30000000-0000-4000-8000-000000000001',lookId='40000000-0000-4000-8000-000000000001';
 const image=(name,color)=>'data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="400"><rect width="320" height="400" fill="#34251b"/><path d="m115 65-60 50 30 75 25-18-10 160h120l-10-160 25 18 30-75-60-50-45 25Z" fill="${color}" stroke="#bea078" stroke-width="2"/><text x="160" y="370" text-anchor="middle" font-size="16" fill="#ead5b2" font-family="Georgia">${name}</text></svg>`);
 const seed=()=>{
  const names=['Оксамитовий жакет','Піджак у смужку','Шовкова блуза','Вовняна спідниця','Лляна сукня','Ретро сорочка','Вінтажна сумка','Шкіряна куртка'];
  const products=names.map((name,i)=>({id:id(i+1),name,slug:'demo-'+(i+1),brand:'VINTAZHKA DEMO',price:[1400,1500,1200,1300,1800,900,1600,2400][i],stock:1,status:i<3?'reserved':i===7?'sold':'published',size:['S','M',null,'','One Size','L','—','M'][i],season:i%2?'Зима':'Демісезон',measurement_length:i%2?null:'72 см',subcategory_id:[0,1,7].includes(i)?'demo-jackets':i===4?'demo-dresses':null,category_id:'demo-clothing',categories:{name:'Вінтажний одяг'},cover_image:image(name,['#164033','#303949','#9c775c'][i%3])}));
  const orders=[{id:crypto.randomUUID(),order_number:101,customer_name:'Приклад покупця · сайт',phone:'+380000000001',amount:2900,product_name:'Замовлення · 2 товари',sales_source:'website',customer_notifications:false,product_id:null,status:'new',city:'Одеса',delivery_address:'Відділення 12',created_at:new Date().toISOString()},{id:crypto.randomUUID(),order_number:102,customer_name:'Приклад покупця · Instagram',telegram:'@demo_buyer',amount:1200,product_name:names[2],sales_source:'instagram',customer_notifications:false,product_id:null,status:'confirmed',created_at:new Date(Date.now()-86400000).toISOString()}];
  return {categories:[{id:'demo-clothing',name:'Вінтажний одяг',slug:'vintage',is_active:true,sort_order:0}],subcategories:[{id:'demo-jackets',category_id:'demo-clothing',name:'Жакети',slug:'jackets',sort_order:0},{id:'demo-dresses',category_id:'demo-clothing',name:'Сукні',slug:'dresses',sort_order:1}],products,orders,order_items:[...products.slice(0,2).map(p=>({order_id:orders[0].id,product_id:p.id,product_name:p.name,unit_price:p.price})),{order_id:orders[1].id,product_id:products[2].id,product_name:products[2].name,unit_price:products[2].price}],capsules:[{id:capsuleId,title:'Міська прогулянка',price:2800,is_active:true}],capsule_looks:[{id:lookId,capsule_id:capsuleId,is_main:true}],capsule_look_products:products.slice(3,5).map(p=>({capsule_id:capsuleId,look_id:lookId,product_id:p.id})),order_status_history:[],requests:{}};
 };
 let data;try{data=JSON.parse(localStorage.getItem(key))}catch{}if(!data?.orders||!data?.products)data=seed();
 const save=()=>localStorage.setItem(key,JSON.stringify(data));
 const error=message=>({data:null,error:{message}}),ok=data=>({data:structuredClone(data),error:null});
 function query(table){let op='select',values,filters=[],single=false;const q={};q.select=()=>q;q.eq=q.is=(k,v)=>{filters.push(row=>row[k]===v);return q};q.in=(k,ids)=>{filters.push(row=>ids.includes(row[k]));return q};q.order=q.limit=q.range=q.gte=q.lte=q.or=q.neq=q.ilike=()=>q;q.single=q.maybeSingle=()=>{single=true;return q};for(const name of ['insert','update','delete','upsert'])q[name]=v=>{op=name;values=v;return q};q.then=resolve=>Promise.resolve().then(()=>{
  if(table==='site_settings')return ok({id:1});
  const rows=(data[table]||[]).filter(row=>filters.every(fn=>fn(row)));
  if(op!=='select'){
   if(table!=='orders'||!['update','delete'].includes(op))return error('У демонстрації доступна лише робота із замовленнями');
   for(const row of rows){
    if(op==='update'&&values.status&&values.status!==row.status){data.order_status_history.push({order_id:row.id,from_status:row.status,to_status:values.status,created_at:new Date().toISOString()});for(const item of data.order_items.filter(i=>i.order_id===row.id)){const p=data.products.find(p=>p.id===item.product_id);p.status=values.status==='received'?'sold':values.status==='cancelled'?'published':'reserved'}}
    if(op==='update')Object.assign(row,values);else{for(const item of data.order_items.filter(i=>i.order_id===row.id)){const p=data.products.find(p=>p.id===item.product_id);if(p.status==='reserved')p.status='published'}data.orders=data.orders.filter(o=>o.id!==row.id);data.order_items=data.order_items.filter(i=>i.order_id!==row.id)}
   }save();
  }
  const result=rows.map(row=>({...row,products:data.products.find(p=>p.id===row.product_id)||null}));return ok(single?result[0]||null:result);
 }).then(resolve);return q}
 async function rpc(name,args){
  if(name==='is_admin')return ok(true);if(name!=='vh_admin_create_order')return ok([]);
  if(data.requests[args.p_request_id])return ok(data.requests[args.p_request_id]);
  const items=args.p_product_ids.map(id=>data.products.find(p=>p.id===id));if(items.some(p=>!p||p.status!=='published'||p.stock<1))return error('PRODUCT_NOT_AVAILABLE');
  const regular=items.reduce((s,p)=>s+p.price,0),cap=data.capsules.find(c=>c.id===args.p_capsule_id),total=cap?Math.min(regular,cap.price):regular;
  const o={id:crypto.randomUUID(),order_number:Math.max(100,...data.orders.map(o=>o.order_number))+1,customer_name:args.p_customer_name,phone:args.p_contact,email:args.p_email,city:args.p_city,delivery_address:args.p_address,comment:args.p_comment,sales_source:args.p_source,customer_notifications:args.p_notify,capsule_id:cap?.id||null,amount:total,status:'new',product_id:null,product_name:cap?'Капсула «'+cap.title+'»':items.length===1?items[0].name:'Замовлення · '+items.length+' товари',created_at:new Date().toISOString()};
  data.orders.unshift(o);items.forEach(p=>{data.order_items.push({order_id:o.id,product_id:p.id,product_name:p.name,unit_price:p.price});p.status='reserved'});data.order_status_history.push({order_id:o.id,to_status:'new',created_at:o.created_at});
  const result={success:true,order_id:o.id,order_ids:[o.id],order_number:o.order_number,total,items_count:items.length};data.requests[args.p_request_id]=result;save();return ok(result);
 }
 window.supabase={createClient:()=>({from:query,rpc,functions:{invoke:async()=>error('Демонстрація не надсилає повідомлень')},auth:{getSession:async()=>({data:{session:{user}}}),getUser:async()=>({data:{user}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),signOut:async()=>ok(null)},storage:{from:()=>({list:async()=>ok([]),getPublicUrl:()=>({data:{publicUrl:''}})})}})};
 document.addEventListener('DOMContentLoaded',()=>{
  const notice=document.getElementById('vh-cloudflare-preview-notice');if(notice){notice.textContent='ДЕМО адмінки · вигадані дані лише в цьому браузері · листи та робоча база не використовуються';notice.style.pointerEvents='none';const reset=document.createElement('button');reset.type='button';reset.textContent='Скинути демо';reset.style.cssText='pointer-events:auto;margin-left:12px;padding:5px 8px;border:1px solid #bd9e73;color:#fff3df;background:transparent;cursor:pointer';reset.onclick=()=>{localStorage.removeItem(key);location.reload()};notice.append(reset)}
 });
})();
