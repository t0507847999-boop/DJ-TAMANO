const token=location.hash.slice(1), form=document.querySelector('form'), status=document.querySelector('[role=status]');
if(!token) status.textContent='יש לפתוח את הקישור האישי שקיבלתם';
form.onsubmit=async e=>{
 e.preventDefault();
 const body=form.querySelector('textarea').value.trim();
 if(!body || !token){status.textContent=token?'כתבו כמה מילים לפני השליחה':'יש לפתוח את הקישור שקיבלתם';return}
 form.querySelector('button').disabled=true;
 try{
  const res=await fetch('/admin/feedback',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({body,token,notice:form.querySelector('#notice').textContent})});
  if(res.ok){history.replaceState(null,'',location.pathname);form.hidden=true;status.textContent='תודה מכל הלב, המילים שלכם הגיעו אליי ♡'}
  else if(res.status===422) status.textContent='נא להסיר מספרי זיהוי ופרטי קשר מההמלצה ולשלוח שוב.';
  else if(res.status===409) status.textContent='הקישור אינו תקף או שכבר התקבלה המלצה.';
  else throw Error();
 }catch{status.textContent='השליחה לא הצליחה. נסו שוב בעוד רגע.'}
 finally{form.querySelector('button').disabled=false}
};