import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {publicView,esc,timing,songText,preferences} from './admin/music-model.mjs';

const asset=async name=>(await readFile(new URL('./admin/quote-assets/'+name,import.meta.url))).toString('base64');
export function filename(e,internal){
  return [e.kind,e.names,e.date,internal?'DJ':'לקוח'].map(t=>t.replace(/[^\p{L}\p{N} ._-]/gu,'').slice(0,40)).join(' - ')+'.pdf';
}
export async function markup(event,plan,opts={}){
  const {stages}=publicView(event,plan);
  const items=stages.filter(s=>!opts.ids||opts.ids.includes(s.id));
  if(!items.length)throw Error('NO_STAGES');
  const [logo,he,latin]=await Promise.all(['logo-mark.webp','heebo-hebrew-wght-normal.woff2','heebo-latin-wght-normal.woff2'].map(asset));
  const internal=opts.internal===true;
  const p=t=>t?`<p dir="auto">${esc(t)}</p>`:'';
  if(!internal){
    const paper=await asset('music-letterhead.png');
    const wedding=event.kind==='חתונה';
    const couple=wedding?event.names.replace(/\s+(?:&|\+|ו(?=[א-ת]))\s*/,'💞'):event.names;
    const blocks=new Set(plan.stages.filter(s=>s.block===true).map(s=>s.id));
    const rows=items.map(s=>{
      const lines=[
        s.pending&&'טרם נקבע',s.dance,
        opts.duration!==false&&!blocks.has(s.id)&&s.minutes!==''&&s.minutes+' דקות',
        opts.styles!==false&&[...s.styles,s.custom].filter(Boolean).join(' · '),
        opts.notes!==false&&s.notes
      ].filter(Boolean).map(x=>`<bdi>${esc(x)}</bdi>`);
      const songs=s.songs.map(t=>[
        opts.songs!==false&&esc(songText(t)),
        opts.links&&t.url&&`<a href="${esc(t.url)}">פתיחת השיר</a>`
      ].filter(Boolean).join(' ')).filter(Boolean);
      const time=opts.times!==false&&timing(s);
      const label=wedding?({
        'חופה – כניסות':'<b>חופה :</b> כניסות.',
        'כניסה ראשונה לאולם':'<b>אולם :</b> כניסה ראשונה :',
        'קידושין':'קידושין','הפסקת אוכל':'<b>הפסקת אוכל</b>',
        'סבב ריקודים ראשון':'<b>ריקודים</b>','סבב ריקודים שני':'<b>ריקודים :</b>'
      })[s.name]:null;
      const gap=time||s.name==='הפסקת אוכל'||s.name==='שיר סיום';
      return `<section class="${gap?'gap':''}">${time?`<strong dir="ltr">${esc(time)}</strong>`:''}
        ${typeof label==='string'?label:'<b>'+esc(s.name)+' :</b>'} ${[...songs.map(x=>'<bdi>'+x+'</bdi>'),...lines].join(' · ')}</section>`;
    }).join('');
    return `<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><style>
      @font-face{font-family:Heebo;src:url(data:font/woff2;base64,${he});font-weight:100 900}
      @font-face{font-family:Latin;src:url(data:font/woff2;base64,${latin});font-weight:100 900}
      @page{size:A4;margin:0}
      body{margin:0;font:11pt/1.34 Heebo,Latin,sans-serif;overflow-wrap:anywhere}
      img{position:fixed;top:-7mm;left:0;width:210mm;height:304mm;z-index:-1}
      table{width:150mm;margin:auto;border-collapse:collapse;table-layout:fixed}td{padding:0}thead td{height:34mm}tfoot td{height:46mm}header{text-align:center;break-inside:avoid;break-after:avoid;font-size:12pt}
      h1,h2{font-size:13pt;margin:0}h2{margin:8mm 0 5mm}
      h2,strong{text-decoration:underline;text-underline-offset:2px}
      section{break-inside:avoid;margin-bottom:3mm;orphans:2;widows:2}
      strong{display:block;text-align:right;break-after:avoid}
      bdi{white-space:pre-wrap}a{color:inherit}
      ${wedding?'section{margin:0;line-height:1.5}.gap{margin-top:5mm}h2{margin:10mm 0 0}header{line-height:1.5}':''}
    </style><img alt="" src="data:image/png;base64,${paper}">
    <table><thead><tr><td></td></tr></thead><tfoot><tr><td></td></tr></tfoot><tbody><tr><td><header><h1>${wedding?"החתונה":esc(event.kind)}</h1>
      <b>${esc(couple)}</b> <bdi>${esc(event.date.split('-').reverse().join('.'))}</bdi>
      <div>${esc(event.venue)}</div>
      <h2>לו״ז אירוע (זמנים משוערים)</h2></header>${rows}</td></tr></tbody></table></html>`;
  }
  return `<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><style>
  @font-face{font-family:Heebo;src:url(data:font/woff2;base64,${he});font-weight:100 900}
  @font-face{font-family:Latin;src:url(data:font/woff2;base64,${latin});font-weight:100 900}
  @page{size:A4;margin:15mm 14mm 20mm}
  body{margin:0;color:#201e21;font:11pt/1.45 Heebo,Latin,sans-serif;overflow-wrap:anywhere}
  header{background:#111114;color:white;border-bottom:4px solid #c52237;padding:18px 25px}
  img{width:175px;height:auto;float:left}h1,h2,h3,p{margin:0}h1{font-size:19pt}h2{font-size:16pt}
  .meta{padding:15px 0}section{break-inside:avoid;border-top:1px solid #d4ced0;padding:11px 0}
  h3{font-size:13pt;break-after:avoid}b,a{color:#a21c32}p{white-space:pre-wrap;orphans:2;widows:2;text-align:right}
  .no{display:inline-block;min-width:30px;font-family:Latin}aside{padding:12px 0;border-top:3px solid #bd2338}
  </style><header><img src="data:image/webp;base64,${logo}"><h1>לו״ז אירוע (זמנים משוערים)</h1>
  ${internal?'מסמך עבודה פנימי · DJ':'תוכנית מוזיקלית'} </header>
  <div class="meta"><h2>${esc(event.names)}</h2>${[event.kind,event.date.split('-').reverse().join('.'),event.venue,
    opts.times!==false&&[event.start,event.end].filter(Boolean).join(' – ')].filter(Boolean).map(x=>'<bdi>'+esc(x)+'</bdi>').join(' · ')}</div>
  ${items.map((s,i)=>`<section><h3><b class="no">${String(i+1).padStart(2,'0')}</b> ${esc(s.name)}
  ${s.pending?' · טרם נקבע':''}</h3>
  <b>${[opts.times!==false&&timing(s),opts.duration!==false&&s.minutes!==''&&s.minutes+' דקות',s.dance].filter(Boolean).map(x=>'<bdi>'+esc(x)+'</bdi>').join(' · ')}</b>
  ${s.songs.map(t=>(opts.songs!==false?p(songText(t)):'')+(opts.links&&t.url?'<a href="'+esc(t.url)+'">פתיחת השיר</a>':'')).join('')}
  ${opts.styles!==false?p([...s.styles,s.custom].filter(Boolean).join(' · ')):''}
  ${opts.notes!==false?p(s.notes):''}</section>`).join('')}
  ${internal?Object.entries(preferences).filter(([k])=>plan.prefs[k]&&(opts.notes!==false||k!=='private')).map(([k,v])=>`<section><h3>${v}</h3>${p(plan.prefs[k])}</section>`).join(''):''}
  </html>`;
}
let busy=false;
export async function musicPDF(event,plan,options){
  if(busy)throw Error('BUSY');
  busy=true;
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.TAMANO_QUOTE_CHROMIUM||chromium.executablePath(),args:['--disable-dev-shm-usage']});
    const page=await browser.newPage({offline:true,javaScriptEnabled:false});
    await page.setContent(await markup(event,plan,options));
    await page.evaluate(()=>document.fonts.ready);
    return await page.pdf({format:'A4',preferCSSPageSize:true,printBackground:true,displayHeaderFooter:options?.internal===true,
      headerTemplate:'<span></span>',footerTemplate:'<div style="width:100%;text-align:center;font:10px Arial" dir="rtl">DJ TAMANO · רזיאל 1, נתניה · 054-7619626 · WhatsApp 050-7847999 &nbsp; | &nbsp; <span class="pageNumber"></span> / <span class="totalPages"></span></div>'});
  }finally{busy=false;await browser?.close()}
}