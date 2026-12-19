import {execFile} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {pdfGroups,publicView,esc,songText,preferences} from './admin/music-model.mjs';

const asset=async name=>(await readFile(new URL('./admin/quote-assets/'+name,import.meta.url))).toString('base64');
export function filename(e,internal){
  return [e.kind,e.names,e.date,internal?'DJ':'לקוח'].map(t=>t.replace(/[^\p{L}\p{N} ._-]/gu,'').slice(0,40)).join(' - ')+'.pdf';
}
export async function markup(event,plan,opts={}){
  const {stages}=publicView(event,plan);
  const items=stages.filter(s=>!opts.ids||opts.ids.includes(s.id));
  if(!items.length)throw Error('NO_STAGES');
  const [paper,he,latin]=await Promise.all(['music-letterhead.png','heebo-hebrew-wght-normal.woff2','heebo-latin-wght-normal.woff2'].map(asset));
  const internal=opts.internal===true,phone=opts.phone===true;
  const wedding=event.kind==='חתונה';
  const couple=wedding?event.names.replace(/\s+(?:&|\+|ו(?=[א-ת]))\s*/,'💞'):event.names;
  const text=v=>String(v??'').trim();
  const join=values=>values.map(text).filter(Boolean).map(v=>`<bdi>${esc(v)}</bdi>`).join(' · ');
  const row=(name,time,details)=>text(name)||time||details?
    `<section><h3>${time?`<bdi dir="ltr">${esc(time)}</bdi> – `:''}${esc(text(name))}</h3>${details}</section>`:'';
  const line=value=>value?`<div class="line">${value}</div>`:'';
  const details=s=>join([
    ...(opts.songs===false?[]:s.songs.map(songText)),
    ...(opts.styles===false?[]:[...s.styles,s.custom]),
    opts.notes===false?'':s.notes
  ]);
  const groups=pdfGroups(items,event.kind);
  const readTime=(key,fallback)=>{
    const value=opts.printTimes?.[key];
    return typeof value==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$|^$/.test(value)?value:fallback;
  };
  const rows=groups.map(group=>{
    const {head,children,timed,synthetic,label}=group;
    const start=readTime(head.id,head.start);
    const end=readTime(head.id+'-end',head.end);
    const time=opts.times!==false&&timed&&start?[start,end].filter(Boolean).join('–'):'';
    const body=synthetic?'':line(details(head));
    return row(label||head.name,time,body+children.map(s=>line([esc(text(s.name)),details(s)].filter(Boolean).join(' · '))).join(''));
  }).join('');
  const extra=internal?Object.entries(preferences).map(([key,label])=>{
    const value=text(plan.prefs[key]);
    return value&&(key!=='private'||opts.notes!==false)?row(label,'',line(join([value]))):'';
  }).join(''):'';
  return `<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><style>
    @font-face{font-family:Heebo;src:url(data:font/woff2;base64,${he});font-weight:100 900}
    @font-face{font-family:Latin;src:url(data:font/woff2;base64,${latin});font-weight:100 900}
    @page{size:A4;margin:0}
    body{margin:0;font:14pt/1.32 Heebo,Latin,sans-serif;color:#1d1a1e;text-align:right;overflow-wrap:anywhere}
    table{width:182mm;margin:auto;border-collapse:collapse;table-layout:fixed}
    td{padding:0}thead td{height:31mm}tfoot td{height:45mm}
    header{text-align:center;break-inside:avoid;break-after:avoid}
    section{break-inside:avoid;orphans:2;widows:2}
    h3{break-after:avoid}
    .compact section{margin-top:1.75mm}
    .compact .line{line-height:1.32}
    bdi{white-space:pre-wrap}
    .paper{position:fixed;left:0;width:100%;overflow:hidden;z-index:-1}
    .paper img{display:block;position:absolute;left:0;width:100%;height:auto}
    .top{top:0;height:30mm}.top img{top:-7mm}
    .bottom{bottom:0;height:45mm}.bottom img{bottom:0}
    ${phone?`
    @page{size:360px 850px}
    body{width:360px;font-size:16px;line-height:1.45}
    table{width:326px}thead td{height:70px}tfoot td{height:90px}
    .top{height:66px}.top img{width:470px;left:-55px;top:-20px}
    .bottom{height:84px}
    `:''}
   table{width:${phone?'320px':'164mm'}}
   header{padding-bottom:${phone?'21px':'6mm'}}
   h1,h2,h3{margin:0;text-decoration:none;line-height:1.25}
   h1{font-size:${phone?'26px':'22pt'};font-weight:850;letter-spacing:-.025em}
   header div{font-size:${phone?'14px':'11.5pt'};color:#514b50;margin-top:5px}
   header small{display:block;color:#a0354d;font-size:${phone?'13px':'10.5pt'};font-weight:700;margin-bottom:4px}
   section{padding:0;margin-top:${phone?'17px':'3.8mm'}}
   h3{font-size:${phone?'18px':'14.5pt'};font-weight:800;color:#201d21;margin-bottom:3px}
   h3 bdi{display:inline-block;margin-left:0;font:800 .93em Latin,sans-serif;color:#96344b}
   h3 bdi{white-space:nowrap}
   h3,.line,header div{text-wrap:pretty}
   .line{font-size:${phone?'15px':'11.5pt'};color:#373337;font-weight:450;line-height:1.53}
   ${phone?`h3{line-height:1.4;text-wrap:balance}
   h3 bdi{flex:none;margin:0}
   .line{line-height:1.6;margin-top:2px}
   header div{text-wrap:balance}
   .line bdi{unicode-bidi:isolate}`:''}
  </style><div class="paper top"><img alt="" src="data:image/png;base64,${paper}"></div>
  <div class="paper bottom"><img alt="" src="data:image/png;base64,${paper}"></div>
  <table><thead><tr><td></td></tr></thead><tfoot><tr><td></td></tr></tfoot><tbody><tr><td>
  <header>${rows.includes('<bdi dir="ltr">')?'<small>זמנים משוערים</small>':''}
  <h1>${internal?'לו״ז מוזיקלי · מסמך פנימי ל־DJ':'לו״ז מוזיקלי לאירוע'}</h1>
  <div>${join([event.kind,couple,event.date?.split('-').reverse().join('.'),event.venue])}</div></header>
  ${rows}${extra}</td></tr></tbody></table></html>`;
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
    if(options?.phone!==true){
      await page.evaluate(()=>{
        if(document.querySelector('table').getBoundingClientRect().height>1120)document.body.classList.add('compact');
      });
    }
    if(options?.phone===true){
      // Fit ordinary schedules to a single scrollable page, paginate very long ones.
      const height=await page.evaluate(()=>Math.ceil(document.querySelector('table').getBoundingClientRect().height)+4);
      const pageHeight=Math.min(1500,Math.max(420,height));
      await page.evaluate(h=>document.styleSheets[0].insertRule(`@page{size:360px ${h}px;margin:0}`,document.styleSheets[0].cssRules.length),pageHeight);
    }
    return await page.pdf({format:'A4',preferCSSPageSize:true,printBackground:true});
  }finally{busy=false;await browser?.close()}
}
// Render only PDFs just generated by the server. No temporary files or external viewer.
export function previewPages(pdf){
  const script=`
import sys,base64,json,pymupdf
doc=pymupdf.open(stream=sys.stdin.buffer.read(),filetype="pdf")
if len(doc)>30: raise ValueError("preview too large")
pages=[]
for page in doc:
    scale=min(1050/page.rect.width,3200/page.rect.height)
    pix=page.get_pixmap(matrix=pymupdf.Matrix(scale,scale),alpha=False)
    pages.append(base64.b64encode(pix.tobytes("jpeg",jpg_quality=88)).decode("ascii"))
print(json.dumps(pages))
`;
  return new Promise((resolve,reject)=>{
    const child=execFile(process.env.TAMANO_PYTHON||'python',['-c',script],
      {windowsHide:true,timeout:20000,maxBuffer:12*1024*1024},(err,out)=>{
        if(err)return reject(Error('preview failed'));
        try{resolve(JSON.parse(out))}catch{reject(Error('preview failed'))}
      });
    child.stdin.on('error',reject);
    child.stdin.end(pdf);
  });
}
