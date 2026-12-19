// The public CRM feed includes only visible reviews with publication consent.
(async () => {
  const section = document.getElementById('testimonials');
  const grid = section.querySelector('.testimonials__grid');
  try {
    const response = await fetch('https://dj-tamano-crm.onrender.com/admin/feed', {
      cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer'
    });
    if (!response.ok) return;
    const rows = await response.json();
    if (!Array.isArray(rows)) return;
    const fragment = document.createDocumentFragment();
    for (const body of new Set(rows)) {
      if (typeof body !== 'string' || !body.trim()) continue;
      const card = document.createElement('figure');
      card.className = 'tcard';
      card.setAttribute('role', 'listitem');
      const mark = document.createElement('span');
      mark.className = 'tcard__mark';
      mark.setAttribute('aria-hidden', 'true');
      mark.textContent = '“';
      const quote = document.createElement('blockquote');
      quote.className = 'tcard__quote';
      quote.textContent = body.trim();
      card.append(mark, quote);
      fragment.append(card);
    }
    if (!fragment.childElementCount) return;
    grid.replaceChildren(fragment);
    section.hidden = false;
    window.ScrollTrigger?.refresh(true);
  } catch { /* Keep the section hidden when consent cannot be confirmed. */ }
})();
