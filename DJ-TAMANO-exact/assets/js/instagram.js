(async () => {
  const section = document.getElementById('instagram');
  const grid = section.querySelector('.ig-grid');
  const mobile = matchMedia('(max-width: 720px)');
  const links = [];
  let columns = [];
  let frame;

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
      window.ScrollTrigger?.refresh();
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
      const link = document.createElement('a');
      link.href = post.link;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      const image = new Image();
      image.alt = post.alt;
      image.loading = 'lazy';
      image.decoding = 'async';
      image.referrerPolicy = 'no-referrer';
      image.width = 4;
      image.height = 5;
      image.onload = balance;
      image.onerror = () => {
        links.splice(links.indexOf(link), 1);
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
    if (window.gsap && window.ScrollTrigger && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      gsap.registerPlugin(ScrollTrigger);
      for (const link of links) {
        gsap.from(link, {opacity:0, y:28, duration:0.85, ease:'power2.out',
          clearProps:'opacity,transform', scrollTrigger:{trigger:link, start:'top 98%', once:true}});
      }
    }
  } catch { /* Keep the local gallery available offline. */ }
})();