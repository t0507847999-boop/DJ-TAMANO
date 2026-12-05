const form = document.querySelector('#quote-approval');
const feedback = document.querySelector('#quote-feedback');
if (form) {
  form.onsubmit = async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      const response = await fetch(location.pathname + '/accept', {
        method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approved: true }),
      });
      if (!response.ok) throw new Error();
      form.replaceChildren(feedback);
      feedback.textContent = 'ההצעה אושרה. תודה!';
    } catch {
      feedback.textContent = 'לא ניתן לאשר את ההצעה כרגע. בדקו שהקישור בתוקף ונסו שוב.';
      button.disabled = false;
    }
  };
}
