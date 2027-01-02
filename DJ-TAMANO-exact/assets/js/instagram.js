(async () => {
  const section = document.getElementById('instagram');
  const grid = section.querySelector('.ig-grid');
  const mobile = matchMedia('(max-width: 720px)');
  const links = [];
  let columns = [];
  let frame;
  let refreshTimer;
  const seen = new Set();
  const sample = document.createElement('canvas');
  sample.width = sample.height = 32;
  const context = sample.getContext('2d', {willReadFrequently: true});

  function hasColor(image) {
    context.drawImage(image, 0, 0, 32, 32);
    const pixels = context.getImageData(0, 0, 32, 32).data;
    let colored = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const r = pixels[i], g = pixels[i+1], b = pixels[i+2];
      if (Math.max(r,g,b) - Math.min(r,g,b) > 20) colored++;
    }
    return colored > 20;
  }

  // Balance the stacks using the original image proportions, including the gaps.
  function balance() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (!columns.length) return;
      const gap = parseFloat(getComputedStyle(grid).columnGap);
      const available = grid.clientWidth - gap * (columns.length - 1);
      const stacks = columns.map(column => {
        const images = [...column.querySelectorAll('img')];
        const ratio = images.reduce((sum, image) => sum +
          (image.naturalWidth ? image.naturalHeight / image.naturalWidth : 5 / 4), 0);
        return {column, ratio, space: gap * (images.length - 1)};
      });
      const height = (available + stacks.reduce((n,s) => n + s.space / s.ratio, 0)) /
        stacks.reduce((n,s) => n + 1 / s.ratio, 0);
      for (const {column, ratio, space} of stacks) {
        column.style.flex = '0 0 ' + (height - space) / ratio + 'px';
      }
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => window.ScrollTrigger?.refresh(true), 150);
    });
  }

  function arrange() {
    section.hidden = !links.length;
    const count = Math.min(links.length, mobile.matches ? 2 : links.length >= 5 ? 4 : 3);
    columns = Array.from({length:count}, () => {
      const column = document.createElement('div');
      column.className = 'ig-column';
      return column;
    });
    links.forEach((link, i) => {
      const index = count === 4 && i >= 4 ? (i - 4) * 2 + 1 : i % count;
      columns[index].append(link);
    });
    grid.replaceChildren(...columns);
    balance();
  }

  try {
    const response = await fetch('/api/instagram/feed?photos=1', {credentials:'omit'});
    if (!response.ok) return;
    for (const post of (await response.json()).slice(0, 6)) {
      if (post.type !== 'IMAGE') continue;
      const key = new URL(post.link).pathname.split('/')[2];
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const link = document.createElement('a');
      link.href = post.link;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.alt = post.alt || 'תמונה מאירוע של DJ TAMANO';
      image.loading = 'lazy';
      image.decoding = 'async';
      image.referrerPolicy = 'no-referrer';
      image.width = 4;
      image.height = 5;
      image.style.visibility = 'hidden';
      image.onload = () => {
        try {
          if (!context || !hasColor(image)) return image.onerror();
        } catch { return image.onerror(); }
        if (window.gsap && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
          gsap.fromTo(link, {opacity: 0, y: 28}, {
            opacity: 1, y: 0, duration: .85, ease: 'power2.out', clearProps: 'opacity,transform'
          });
        }
        image.style.visibility = '';
        balance();
      };
      image.onerror = () => {
        const index = links.indexOf(link);
        if (index < 0) return;
        links.splice(index, 1);
        arrange();
      };
      link.append(image, section.querySelector('.ig-profile svg').cloneNode(true));
      links.push(link);
      image.src = post.image;
    }
    if (!links.length) return;
    arrange();
    mobile.addEventListener('change', arrange);
    window.addEventListener('resize', balance);
  } catch { /* Keep the local gallery available offline. */ }
})();


// Reels use covers from the connected Instagram account and the official embed
// only after a visitor chooses a Reel. No video/audio download or autoplay.
(async () => {
  const section = document.getElementById('instagram-reels');
  if (!section) return;
  const grid = section.querySelector('.ig-reels-grid');
  const dialog = section.querySelector('.ig-reel-dialog');
  const frame = section.querySelector('.ig-reel-frame');
  const external = section.querySelector('.ig-reel-external');
  const playIcon = '<span class="reel-play" aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l12-7z"/></svg></span>';
  const seen = new Set();
  let opener;
  const close = () => dialog.close();
  dialog.querySelector('.reel-dialog__close').addEventListener('click', close);
  dialog.addEventListener('click', event => { if (event.target === dialog) close(); });
  dialog.addEventListener('close', () => {
    frame.replaceChildren();
    external.removeAttribute('href');
    opener?.focus({preventScroll:true});
    opener = undefined;
  });

  try {
    const response = await fetch('/api/instagram/feed?reels=1', {credentials:'omit'});
    if (!response.ok) return;
    const posts = await response.json();
    if (!Array.isArray(posts)) return;
    for (const post of posts.slice(0,6)) {
      if (post?.type !== 'REEL') continue;
      const match = /^https:\/\/www\.instagram\.com\/reel\/([\w-]+)\/$/i.exec(post.link || '');
      if (!match || seen.has(match[1])) continue;
      seen.add(match[1]);
      const link = document.createElement('a');
      link.className = 'ig-reels-card reel-trigger';
      link.href = post.link;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.setAttribute('aria-label', 'צפייה ברילס: '+(post.alt || 'DJ TAMANO'));
      if (typeof post.image === 'string' && /^https:\/\/[\w.-]+\.(?:cdninstagram\.com|fbcdn\.net)\//i.test(post.image)) {
        const img = new Image();
        img.alt = post.alt || 'רילס של DJ TAMANO';
        img.loading = 'lazy';
        img.decoding = 'async';
        img.referrerPolicy = 'no-referrer';
        img.width = 360;
        img.height = 640;
        img.onerror = () => img.remove();
        img.src = post.image;
        link.append(img);
      }
      link.insertAdjacentHTML('beforeend', playIcon);
      const icon = section.querySelector('.ig-profile svg').cloneNode(true);
      icon.classList.add('ig-reels-icon');
      link.append(icon);
      link.addEventListener('click', event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey ||
            typeof dialog.showModal !== 'function') return;
        event.preventDefault();
        opener = link;
        external.href = link.href;
        const embed = document.createElement('iframe');
        embed.title = 'רילס של DJ TAMANO באינסטגרם';
        embed.src = link.href+'embed/';
        embed.allow = 'encrypted-media; picture-in-picture; fullscreen';
        embed.allowFullscreen = true;
        embed.referrerPolicy = 'strict-origin-when-cross-origin';
        frame.replaceChildren(embed);
        dialog.showModal();
      });
      grid.append(link);
    }
    if (!grid.childElementCount) return;
    section.hidden = false;
    requestAnimationFrame(() => window.ScrollTrigger?.refresh(true));
  } catch { /* The existing gallery remains usable if Instagram is unavailable. */ }
})();
