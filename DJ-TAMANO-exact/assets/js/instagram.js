(async () => {
  const section = document.getElementById('instagram');
  const grid = section.querySelector('.ig-grid');
  try {
    const response = await fetch('/api/instagram/feed', {credentials:'omit'});
    if (!response.ok) return;
    for (const post of await response.json()) {
      const link = document.createElement('a');
      link.href = post.link;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      const image = new Image();
      image.alt = post.alt;
      image.loading = 'lazy';
      image.decoding = 'async';
      image.referrerPolicy = 'no-referrer';
      image.onerror = () => {
        link.remove();
        section.hidden = !grid.childElementCount;
        window.ScrollTrigger?.refresh();
      };
      image.src = post.image;
      link.append(image);
      grid.append(link);
    }
    if (grid.childElementCount) {
      section.hidden = false;
      window.ScrollTrigger?.refresh();
    }
  } catch { /* Keep the local gallery available offline. */ }
})();