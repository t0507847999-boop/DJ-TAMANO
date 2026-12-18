fetch('https://dj-tamano-crm.onrender.com/admin/feed',{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'})
.then(r=>r.ok?r.json():[]).then(rows=>{
 const section=document.getElementById('testimonials');
 for(const body of rows){
  const quote=document.createElement('blockquote');
  quote.textContent=body;
  section.querySelector('div').append(quote);
 }
 section.hidden=!rows.length;
 window.ScrollTrigger?.refresh();
}).catch(()=>{});