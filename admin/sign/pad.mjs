export const signatureFields = `<label>שם מלא<input name="name" autocomplete="name" required minlength="2" maxlength="120"></label>
  <canvas class="signature-pad" width="640" height="190" aria-label="משטח חתימה בכתב יד"></canvas>
  <button class="quiet" type="button" data-clear>ניקוי החתימה</button>`;

export function signaturePad(form) {
  const canvas = form.querySelector('canvas');
  const context = canvas.getContext('2d');
  context.lineWidth = 3;
  context.strokeStyle = '#152238';
  context.lineCap = 'round';
  const strokes = [];
  let pointer = null;
  let count = 0;
  function point(event) {
    const box = canvas.getBoundingClientRect();
    const fraction = n => Math.round(Math.max(0, Math.min(1, n)) * 1000) / 1000;
    return [fraction((event.clientX - box.left) / box.width), fraction((event.clientY - box.top) / box.height)];
  }
  canvas.onpointerdown = event => {
    if (pointer !== null || event.button !== 0 || strokes.length >= 48 || count >= 1798) return;
    canvas.setPointerCapture(event.pointerId);
    pointer = event.pointerId;
    strokes.push([point(event)]);
    count++;
  };
  canvas.onpointermove = event => {
    if (event.pointerId !== pointer || count >= 1800) return;
    const stroke = strokes.at(-1);
    const next = point(event);
    const last = stroke.at(-1);
    if (Math.hypot(next[0] - last[0], next[1] - last[1]) < .002) return;
    stroke.push(next);
    count++;
    context.beginPath();
    context.moveTo(last[0] * canvas.width, last[1] * canvas.height);
    context.lineTo(next[0] * canvas.width, next[1] * canvas.height);
    context.stroke();
  };
  canvas.onpointerup = event => {
    if (event.pointerId === pointer) canvas.onpointermove(event);
  };
  canvas.onlostpointercapture = () => {
    pointer = null;
    if (strokes.at(-1)?.length === 1) { strokes.pop(); count--; }
  };
  form.querySelector('[data-clear]').onclick = () => {
    strokes.length = 0;
    pointer = null;
    count = 0;
    context.clearRect(0, 0, canvas.width, canvas.height);
  };
  return () => ({ name: form.elements.name.value, consent: form.elements.consent.checked, ink: strokes });
}
