import {request} from './runtime.mjs';
import {escape,displayDate} from './ui.mjs';
const api=async body=>(await request('reviews',body)).json();
export async function mountReviews(root,page,data){
 const nodes=[...root.querySelectorAll('[data-invite]')],panel=root.querySelector('#reviews'),form=root.querySelector('#quote-form');
 let rows;
 try{ rows=await api() }catch{
   if(panel)panel.textContent='לא ניתן לטעון את ההמלצות';
   for(const n of nodes)n.textContent='סטטוס המלצה לא זמין';
   return;
 }
 const event=id=>data.events.find(e=>e.id===id);
 const customer=e=>data.customers.find(c=>c.id===e.customerId);
 for(const n of nodes){
  const id=n.dataset.invite,e=event(id),r=rows.find(x=>x.id===id);
  if(!e||e.status==='בוטל')continue;
  n.innerHTML=r?.received?'<a href="#reviews">התקבלה המלצה</a>':
   '<small>'+(r?.sent?'נשלח':'טרם נשלח')+'</small><button type="button" class="quiet">שליחת בקשת המלצה</button>';
  if(r?.received)continue;
  n.querySelector('button').onclick=async()=>{
   try{
    const {url}=await api({op:'invite',id,customer:e.customerId});
    const phone=customer(e).phone.replace(/\D/g,'').replace(/^0/,'972');
    n.innerHTML='<a target="_blank" rel="noopener noreferrer">פתיחת וואטסאפ</a><button type="button" class="quiet">העתקת קישור</button><button type="button" class="primary">שלחתי</button>';
    n.querySelector('a').href='https://wa.me/'+phone+'?text='+encodeURIComponent('תודה על ערב בלתי נשכח! אם בא לכם להשאיר לי כמה מילים ♡\n'+url);
    n.children[1].onclick=async()=>{try{await navigator.clipboard.writeText(url);n.children[1].textContent='הועתק'}catch{prompt('קישור אישי',url)}};
    n.children[2].onclick=async()=>{try{await api({op:'sent',id});await mountReviews(root,page,data)}catch(err){alert(err.message)}};
   }catch(err){alert(err.message)}
  };
 }
 if(page==='quotes'&&form){
  const field=form.querySelector('[name=quote]'),select=document.createElement('select');
  select.add(new Option('ללא המלצה · משפט אישי',''));
  const initial=field.value;
  for(const r of rows.filter(x=>x.consent&&x.approved)){
   const body=r.body.replace(/\s+/g,' ');
   const excerpt=body.length>226?body.slice(0,225).replace(/\s+\S*$/,'')+'…':body;
   select.add(new Option(excerpt,'״'+excerpt+'״'));
  }
  select.onchange=()=>{field.value=select.value||initial;field.closest('details').open=true;field.focus()};
  const label=document.createElement('label');label.className='wide';label.textContent='המלצה במקום המשפט האישי (לבחירה)';label.append(select);form.prepend(label);
 }
 if(!panel)return;
 panel.innerHTML='<p>רק המלצות עם הסכמת הלקוח, אישור שלך וסימון הצגה באתר יפורסמו. בדקו שאין בטקסט פרטים מזהים.</p>';
 const received=rows.filter(r=>r.received&&event(r.id));
 if(!received.length)panel.textContent='עדיין לא התקבלו המלצות';
 for(const r of received){
  const e=event(r.id),card=document.createElement('article');
  card.className='review';
  card.innerHTML=`<header><strong>${escape(customer(e)?.names)} · ${escape(e.kind)} · ${displayDate(e.date)}</strong>
  <small>התקבלה ב־${new Date(r.received).toLocaleDateString('he-IL',{timeZone:'Asia/Jerusalem'})}</small></header>
  <blockquote>${escape(r.body)}</blockquote>
  <small>${r.consent?'אישור לקוח ניתן':'אין אישור לקוח'} · ${r.visible?'מוצגת באתר':r.approved?'מאושרת':'ממתינה לאישור'}</small>`;
  panel.append(card);
  if(!r.consent)continue;
  card.innerHTML+=`<div class="controls">
    <label><input type="checkbox" ${r.approved?'checked':''}>אישור שלי</label>
    <label><input type="checkbox" ${r.visible?"checked":""}>הצגה באתר</label>
    <button class="quiet">שמירה</button>
    ${r.approved?'<button class="primary">יצירת תמונה</button>':''}</div>`;
  const [a,v]=card.querySelectorAll('input');
  a.onchange=()=>{v.disabled=!a.checked;if(!a.checked)v.checked=false};a.onchange();
  card.querySelector('button').onclick=async()=>{

   try{await api({op:'manage',id:r.id,approved:a.checked,visible:v.checked,position:r.position||1});await mountReviews(root,page,data)}
   catch(err){alert(err.message)}
  };
  if(r.approved)card.querySelector('.primary').onclick=()=>studio(card,r.body);
 }
}
async function studio(card,text){
 const dialog=document.createElement('dialog');
 dialog.className='overlay-studio';
 const range=(label,key,min,max,value)=>`<label>${label}<input type="range" name="${key}" min="${min}" max="${max}" value="${value}"></label>`;
 const layer=(label,key,size,min,max,y)=>`<fieldset><legend>${label}</legend>
 ${key==='text'?'<label>צבע<select name="textColor"><option value="#ffffff">לבן</option><option value="#000000">שחור</option><option value="#d8b56a">זהב</option></select></label>':''}
 ${range('גודל',key+'Size',min,max,size)}${range('אופקי',key+'X',0,100,50)}${range('אנכי',key+'Y',0,100,y)}</fieldset>`;
 dialog.innerHTML=`<div class="overlay-grid"><div><canvas width="1080"></canvas>
 <p>הרקע המשובץ לתצוגה בלבד</p></div>
 <form>
 ${layer('טקסט','text',64,16,130,50)}
 <label><input type="checkbox" name="shadow">צל עדין לטקסט</label>
 ${layer('לוגו','logo',510,100,950,84)}
 <label>פורמט<select name="format"><option value="1920">סטורי · 1080×1920</option><option value="1080">מרובע · 1080×1080</option><option value="1350">אנכי · 1080×1350</option></select></label>
 <input type="reset" value="איפוס"></form></div>
 <div class="controls"><button class="primary">הורדת PNG</button><button class="quiet">שיתוף</button><button class="quiet">סגירה</button></div>`;
 card.append(dialog);
 const form=dialog.querySelector('form'),canvas=dialog.querySelector('canvas');
 const logo=new Image();logo.src='/admin/tamano-2026.png';
 try{await logo.decode()}catch{dialog.remove();alert('טעינת הלוגו נכשלה');return}
 const draw=()=>paint(canvas,text,logo,Object.fromEntries(new FormData(form)));
 form.oninput=draw;form.onreset=()=>requestAnimationFrame(draw);draw();

 const [download,share,close]=dialog.querySelectorAll('button');
 download.onclick=()=>{const a=document.createElement('a');a.href=canvas.toDataURL();a.download='DJ-TAMANO.png';a.click()};
 share.onclick=()=>canvas.toBlob(async blob=>{
  const files=[new File([blob],'DJ-TAMANO.png',{type:'image/png'})];
  try{if(!navigator.canShare?.({files}))return alert('השיתוף אינו זמין בדפדפן זה. אפשר להוריד PNG.');await navigator.share({files})}
  catch(e){if(e.name!=='AbortError')alert('השיתוף נכשל. אפשר להוריד PNG.')}
 });
 close.onclick=()=>dialog.close();dialog.onclose=()=>dialog.remove();dialog.showModal();
}
export function paint(canvas,text,logo,options){
 const h=canvas.height=Number(options.format);
 const c=canvas.getContext('2d',{alpha:true});
 // Keep the preview pattern in CSS only.
 const w=Number(options.logoSize),lh=w*logo.naturalHeight/logo.naturalWidth;
 const center=(percent,span,bound)=>Math.max(span/2+8,Math.min(bound-span/2-8,bound*percent/100));
 c.imageSmoothingQuality="high";
 c.drawImage(logo,center(options.logoX,w,1080)-w/2,center(options.logoY,lh,h)-lh/2,w,lh);

 c.direction='rtl';c.textAlign='center';c.textBaseline='middle';
 c.fillStyle=options.textColor;
 let size=Number(options.textSize),lines;
 for(;size>=8;size--){
  c.font=size+'px Arial';lines=[];
  for(const paragraph of text.trim().split(/\n+/).length>24?[text]:text.trim().split(/\n+/)){
   let line='';
   for(const word of paragraph.trim().split(/\s+/)){
    if(line&&c.measureText(line+' '+word).width>900){lines.push(line);line=''}
    if(line)line+=' ';
    for(const ch of word){
     if(c.measureText(line+ch).width>900){lines.push(line);line=''}
     line+=ch;
    }
   }
   if(line)lines.push(line);
  }
  if(lines.length*size*1.38<=h*.6)break;
 }
 const step=size*1.38;
 const width=Math.max(...lines.map(l=>c.measureText(l).width));
 const x=center(options.textX,width+36,1080),y=center(options.textY,lines.length*step+26,h);
 if(options.shadow){c.shadowColor='rgba(0,0,0,.56)';c.shadowBlur=10;c.shadowOffsetY=4}
 lines.forEach((line,i)=>c.fillText(line,x,y+(i-(lines.length-1)/2)*step));
}