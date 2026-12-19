// Render the approved layout with sample times and no customer data.
import {writeFile} from 'node:fs/promises';
import {musicPDF} from '../music-pdf.mjs';
import {fresh,stage} from '../admin/music-model.mjs';
const groups=[
 ['19:00','קבלת פנים','מוזיקת רקע'],
 ['21:00','חופה – כניסות','כניסת חתן והורים','מפזרי פרחים וטבעות','כניסת כלה והורים','קידושין','שבירת כוס'],
 ['21:45–22:05','כניסה ראשונה לאולם','שיר סלואו','שיר לפני הריקודים','ריקודים'],
 ['','מנה ראשונה'],
 ['22:25–23:00','כניסה שנייה','שיר קבה','ריקודים'],
 ['','מנה שנייה'],
 ['23:30','כניסה שלישית','ריקודים'],
 ['00:00','אפטר פרטי','סגנונות מוזיקליים'],
 ['','שיר סיום']
];
if(process.platform==='win32')process.env.TAMANO_QUOTE_CHROMIUM='C:/Program Files/Google/Chrome/Application/chrome.exe';
const plan=fresh(groups.map(([time,name,...details])=>{
 const [start,end='']=time.split('–');
 return {...stage(name),start,end,block:!!end,notes:details.join('\n')};
}));
const event={kind:'חתונה',names:'שמות',date:'תאריך',venue:'אולם'};
for(const phone of [false,true]){
 const pdf=await musicPDF(event,plan,{phone,printTimes:{[plan.stages[1].id]:'21:00',[plan.stages[6].id]:''}});
 await writeFile(new URL('../../music-preview/blank-'+(phone?'mobile':'a4')+'.pdf',import.meta.url),pdf);
}
