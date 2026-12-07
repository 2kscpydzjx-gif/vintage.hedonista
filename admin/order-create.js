/* Manual sales use the same server-side price/stock rules as public checkout. */
(()=>{'use strict';
 let chosen=[],capsule=null,busy=false,lastPayload='',requestId='',returnFocus=null;
 const modal=document.createElement('div');modal.id='newOrderModal';modal.className='order-modal hidden';modal.setAttribute('role','dialog');modal.setAttribute('aria-modal','true');modal.setAttribute('aria-labelledby','newOrderTitle');
 modal.innerHTML=`<form class="order-modal-card order-create-card" id="newOrderForm">
 <div class="order-modal-head"><h3 id="newOrderTitle">Нове замовлення</h3><button class="close" type="button" id="newOrderClose" aria-label="Закрити">×</button></div>
 <div class="order-create-body"><div class="form-grid">
 <div class="field"><label for="newOrderSource">Джерело продажу</label><select class="input" id="newOrderSource"><option value="shafa">Shafa</option><option value="instagram">Instagram</option><option value="website">Сайт</option></select></div>
 <div class="field"><label for="newOrderCustomer">Ім’я та прізвище покупця *</label><input class="input" id="newOrderCustomer" required minlength="2" maxlength="200" autocomplete="name"></div>
 <div class="field"><label for="newOrderContact">Телефон або @контакт *</label><input class="input" id="newOrderContact" required minlength="3" maxlength="200" autocomplete="tel"></div>
 <div class="field"><label for="newOrderEmail">Email (необов’язково)</label><input class="input" id="newOrderEmail" type="email" autocomplete="email"></div>
 <div class="field"><label for="newOrderCity">Місто</label><input class="input" id="newOrderCity" maxlength="300"></div>
 <div class="field"><label for="newOrderAddress">Нова пошта / відділення</label><input class="input" id="newOrderAddress" maxlength="500"></div>
 <div class="field full"><label for="newOrderComment">Примітка до замовлення</label><textarea class="input" id="newOrderComment" rows="2" maxlength="10000" placeholder="Наприклад: номер продажу Shafa"></textarea></div>
 </div>
 <fieldset class="order-picker"><legend>Склад замовлення</legend>
 <div class="order-picker-tools"><select class="input" id="newOrderKind" aria-label="Тип замовлення"><option value="products">Окремі товари</option><option value="capsule">Капсула</option></select><input class="input" id="newOrderSearch" type="search" placeholder="Назва або бренд" aria-label="Пошук товарів або капсули"></div>
 <div id="newOrderResults" class="order-picker-results"></div><div id="newOrderItems" class="order-picked-items"></div>
 </fieldset>
 <div class="order-create-total"><span>Загальна сума</span><strong id="newOrderTotal">0 грн</strong></div>
 <p class="order-create-hint">Ціни та наявність повторно перевіряються під час збереження. Усі речі резервуються одним замовленням.</p>
 <label class="order-notify"><input type="checkbox" id="newOrderNotify"> Надіслати підтвердження покупцеві та листи про статус (потрібен email)</label>
 <p id="newOrderFeedback" role="status" aria-live="polite"></p>
 </div><div class="order-modal-footer"><button class="btn" type="button" id="newOrderCancel">СКАСУВАТИ</button><button class="btn primary" type="submit" id="newOrderSubmit">СТВОРИТИ ЗАМОВЛЕННЯ</button></div></form>`;
 document.body.append(modal);
 const el=id=>document.getElementById(id),available=p=>p&&p.status==='published'&&Number(p.stock)>0;
 const capItems=c=>{const look=CAPSULE_LOOKS.find(l=>l.capsule_id===c.id&&l.is_main);const ids=[...new Set(CAPSULE_LOOK_PRODUCT_LINKS.filter(l=>l.capsule_id===c.id&&l.look_id===look?.id).map(l=>l.product_id))];return {look,items:ids.map(id=>products.find(p=>p.id===id))}};
 function total(){const regular=chosen.reduce((s,p)=>s+Number(p.price),0);return capsule&&Number(capsule.price)>0?Math.min(regular,Number(capsule.price)):regular}
 function render(){
  const q=el('newOrderSearch').value.trim().toLocaleLowerCase('uk-UA'),isCapsule=el('newOrderKind').value==='capsule';
  const list=isCapsule?CAPSULES.filter(c=>c.is_active&&(!q||String(c.title).toLocaleLowerCase('uk-UA').includes(q))):products.filter(p=>available(p)&&!chosen.some(x=>x.id===p.id)&&(!q||[p.name,p.brand].join(' ').toLocaleLowerCase('uk-UA').includes(q)));
  el('newOrderResults').innerHTML=list.slice(0,30).map(p=>{const info=isCapsule?capItems(p):null,ok=!info||(info.look&&info.items.length&&info.items.every(available));return `<button class="order-pick" type="button" data-pick="${esc(p.id)}" ${ok?'':'disabled'}><span>${esc(isCapsule?'Капсула «'+p.title+'»':p.name)}<small>${esc(isCapsule?info.items.length+' товарів':p.brand||'')}</small></span><b>${ok?money(isCapsule?(Number(p.price)>0?Math.min(Number(p.price),info.items.reduce((s,x)=>s+Number(x.price),0)):info.items.reduce((s,x)=>s+Number(x.price),0)):p.price):'Немає в наявності'}</b></button>`}).join('')||'<p>Нічого не знайдено</p>';
  el('newOrderItems').innerHTML=(capsule?`<b>Капсула «${esc(capsule.title)}»</b>`:'')+chosen.map(p=>`<div class="order-picked"><span>${esc(p.name)}</span><b>${money(p.price)}</b>${capsule?'':`<button class="btn" type="button" data-remove="${esc(p.id)}" aria-label="Прибрати ${esc(p.name)}">×</button>`}</div>`).join('');
  el('newOrderTotal').textContent=money(total());
 }
 function close(){if(busy)return;modal.classList.add('hidden');window.VHAdminOverlay?.sync();returnFocus?.focus()}
 async function open(){returnFocus=document.activeElement;el('newOrderForm').reset();el('newOrderEmail').required=false;chosen=[];capsule=null;lastPayload='';requestId='';el('newOrderFeedback').textContent='';render();modal.classList.remove('hidden');window.VHAdminOverlay?.sync()}
 el('newOrderBtn').addEventListener('click',open);el('newOrderClose').onclick=close;el('newOrderCancel').onclick=close;
 window.closeNewOrder=close;
 el('newOrderSearch').oninput=render;el('newOrderKind').onchange=()=>{chosen=[];capsule=null;render()};
 el('newOrderResults').onclick=e=>{const b=e.target.closest('[data-pick]');if(!b||busy)return;if(el('newOrderKind').value==='capsule'){capsule=CAPSULES.find(c=>c.id===b.dataset.pick);chosen=capItems(capsule).items}else{if(chosen.length>=30)return toast('Не більше 30 речей');const p=products.find(p=>p.id===b.dataset.pick);if(p&&!chosen.some(x=>x.id===p.id))chosen.push(p)}render()};
 el('newOrderItems').onclick=e=>{const b=e.target.closest('[data-remove]');if(b&&!busy){chosen=chosen.filter(p=>p.id!==b.dataset.remove);render()}};
 el('newOrderNotify').onchange=()=>{el('newOrderEmail').required=el('newOrderNotify').checked};
 el('newOrderForm').onsubmit=async e=>{
  e.preventDefault();if(busy)return;const feedback=el('newOrderFeedback');feedback.textContent='';if(!chosen.length){feedback.textContent='Додайте хоча б один товар';return}
  const value=id=>el(id).value.trim(),args={p_product_ids:chosen.map(p=>p.id),p_customer_name:value('newOrderCustomer'),p_contact:value('newOrderContact'),p_source:value('newOrderSource'),p_email:value('newOrderEmail')||null,p_city:value('newOrderCity'),p_address:value('newOrderAddress'),p_comment:value('newOrderComment'),p_notify:el('newOrderNotify').checked,p_capsule_id:capsule?.id||null,p_look_id:capsule?capItems(capsule).look?.id:null};
  const signature=JSON.stringify(args);if(signature!==lastPayload){lastPayload=signature;requestId=crypto.randomUUID()}
  busy=true;el('newOrderSubmit').disabled=true;el('newOrderSubmit').textContent='ЗБЕРЕЖЕННЯ…';
  // Freeze the form while the request is pending; retries keep the request ID.
  const controls=[...el('newOrderForm').querySelectorAll('input,select,textarea')];controls.forEach(x=>x.disabled=true);
  let created=null;
  try{const {data,error}=await sb.rpc('vh_admin_create_order',{...args,p_request_id:requestId});if(error)throw error;if(!data?.success||!data.order_id)throw Error('Некоректна відповідь сервера');created=data;}
  catch(error){const message=String(error.message||error);feedback.textContent=/PRODUCT_NOT_AVAILABLE/.test(message)?'Одна з речей уже недоступна. Оновіть список товарів перед повторною спробою.':/VH_PREVIEW_READ_ONLY/.test(message)?'Цей перегляд працює без запису в робочу базу. Для перевірки створення відкрийте демонстрацію замовлень.':/ADMIN_REQUIRED/.test(message)?'Потрібен вхід адміністратора':/INVALID_CUSTOMER_DATA/.test(message)?'Перевірте ім’я, контакт та email покупця':/REQUEST_CONFLICT/.test(message)?'Цей запит уже обробляється. Відкрийте список замовлень.':'Не вдалося підтвердити збереження. Повторіть спробу з тими самими даними — дубль не створиться.';}
  finally{busy=false;controls.forEach(x=>x.disabled=false);el('newOrderSubmit').disabled=false;el('newOrderSubmit').textContent='СТВОРИТИ ЗАМОВЛЕННЯ'}
  if(created){close();toast('Замовлення #'+created.order_number+' створено');try{await Promise.all([loadOrders(),loadProducts()]);await openOrderModal(created.order_id)}catch{toast('Замовлення збережено. Оновіть список, щоб побачити його.')}}
 };
})();
