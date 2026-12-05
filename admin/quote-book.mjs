export function initQuoteBook(book = document.querySelector('[data-quote-book]')) {
  if (!book || book.classList.contains('book-ready')) return;
  const viewport = book.querySelector('.book-viewport');
  const spread = book.querySelector('.book-spread');
  const sheets = [...spread.querySelectorAll(':scope > .sheet')];

  if (sheets.length === 2) {
    const singleQuery = matchMedia('(max-width: 760px), (hover: none) and (max-width: 960px)');
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const previous = book.querySelector('[data-book-previous]');
    const next = book.querySelector('[data-book-next]');
    const pages = book.querySelector('[data-book-pages]');
    const zoomOut = book.querySelector('[data-book-zoom-out]');
    const zoomIn = book.querySelector('[data-book-zoom-in]');
    const zoomLabel = book.querySelector('[data-book-zoom-value]');
    const fullscreen = book.querySelector('[data-book-fullscreen]');
    const zoomLevels = [1, 1.25, 1.5, 2];
    let current = 0;
    let zoom = 0;
    let turning = false;
    let swipe;

    book.classList.add('book-ready');
    for (const section of book.querySelectorAll('[data-book-controls]')) section.hidden = false;
    const leaves = sheets.map(sheet => {
      const leaf = document.createElement('div');
      leaf.className = 'book-leaf';
      sheet.replaceWith(leaf);
      leaf.append(sheet);
      return leaf;
    });

    function showPages() {
      for (const [index, leaf] of leaves.entries()) {
        leaf.hidden = singleQuery.matches && index !== current;
        leaf.inert = leaf.hidden;
      }
      previous.disabled = current === 0 || turning;
      next.disabled = current === sheets.length - 1 || turning;
      pages.textContent = 'עמוד ' + (current + 1) + ' מתוך ' + sheets.length;
      zoomOut.disabled = zoom === 0;
      zoomIn.disabled = zoom === zoomLevels.length - 1;
      zoomLabel.textContent = Math.round(100 * zoomLevels[zoom]) + '%';
    }

    function layout() {
      if (turning) return;
      const ratio = 210 / 297;
      const { paddingTop, paddingBottom } = getComputedStyle(viewport);
      const height = viewport.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom);
      const width = Math.min((viewport.clientWidth - 22) / (singleQuery.matches ? 1 : 2),
        height * ratio, 570) * zoomLevels[zoom];
      const paperWidth = Math.max(1, width);
      // CSS absolute units use a fixed 96 px per inch.
      spread.style.setProperty('--book-scale', String(paperWidth / (210 * 96 / 25.4)));
      spread.style.setProperty('--book-width', paperWidth + 'px');
      spread.style.setProperty('--book-height', paperWidth / ratio + 'px');
      spread.classList.toggle('book-single', singleQuery.matches);
      spread.classList.toggle('book-zoomed', zoom > 0);
      showPages();
    }

    function face(sheet, back = false) {
      const panel = document.createElement('div');
      panel.className = 'book-face' + (back ? ' back' : '');
      const copy = sheet.cloneNode(true);
      copy.removeAttribute('aria-labelledby');
      copy.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
      const shadow = document.createElement('div');
      shadow.className = 'book-shade';
      panel.append(copy, shadow);
      return { panel, shadow };
    }

    async function turn(direction) {
      const target = current + direction;
      if (turning || target < 0 || target >= sheets.length) return;
      if (reducedMotion.matches || !spread.animate) {
        current = target;
        showPages();
        return;
      }

      turning = true;
      showPages();
      const single = singleQuery.matches;
      const source = leaves[current];
      const sheet = document.createElement('div');
      sheet.className = 'book-turn';
      sheet.setAttribute('aria-hidden', 'true');
      sheet.inert = true;
      sheet.style.left = source.offsetLeft + 'px';
      const leftHinge = single ? direction < 0 : direction > 0;
      sheet.style.transformOrigin = leftHinge ? 'left center' : 'right center';
      const fold = leftHinge ? -1 : 1;
      const front = face(sheets[current]);
      const back = face(sheets[target], true);
      sheet.append(front.panel, back.panel);
      const cast = document.createElement('div');
      cast.className = 'book-cast';
      cast.setAttribute('aria-hidden', 'true');
      spread.append(cast, sheet);
      source.classList.add('book-blank');
      if (single) {
        source.hidden = true;
        leaves[target].hidden = false;
      }

      const timings = { duration: 680, easing: 'cubic-bezier(.24,.65,.31,1)', fill: 'both' };
      const flip = sheet.animate([
        { transform: 'rotateY(0deg)' },
        { transform: 'rotateY(' + (fold * 87) + 'deg) scaleY(1.014)', offset: .48 },
        { transform: 'rotateY(' + (fold * 180) + 'deg)' },
      ], timings);
      for (const shade of [front.shadow, back.shadow, cast]) shade.animate([
        { opacity: 0 }, { opacity: shade === cast ? .32 : .63, offset: .44 }, { opacity: 0 },
      ], timings);
      try { await flip.finished; }
      finally {
        sheet.remove();
        cast.remove();
        source.classList.remove('book-blank');
        current = target;
        turning = false;
        layout();
      }
    }

    previous.onclick = () => void turn(-1);
    next.onclick = () => void turn(1);
    zoomOut.onclick = () => { if (!turning && zoom > 0) { zoom--; layout(); } };
    zoomIn.onclick = () => { if (!turning && zoom < zoomLevels.length - 1) { zoom++; layout(); } };

    const updateFullscreen = () => {
      const active = document.fullscreenElement === book || book.classList.contains('book-expanded');
      fullscreen.textContent = active ? 'יציאה ממסך מלא' : 'מסך מלא';
      fullscreen.setAttribute('aria-pressed', String(active));
      layout();
    };
    fullscreen.onclick = async () => {
      if (document.fullscreenElement === book) await document.exitFullscreen();
      else if (book.classList.contains('book-expanded')) book.classList.remove('book-expanded');
      else {
        try {
          if (!book.requestFullscreen) throw new Error();
          await book.requestFullscreen();
        } catch { book.classList.add('book-expanded'); }
      }
      updateFullscreen();
    };
    document.addEventListener('fullscreenchange', updateFullscreen);
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && book.classList.contains('book-expanded')) {
        book.classList.remove('book-expanded');
        updateFullscreen();
        return;
      }
      if (event.target.closest?.('input, textarea, select, button, a, [contenteditable]') ||
          (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') || zoom > 0) return;
      event.preventDefault();
      void turn(event.key === 'ArrowLeft' ? 1 : -1);
    });
    function startSwipe(point, id, target) {
      if (!singleQuery.matches || zoom || turning || target.closest?.('a')) return;
      swipe = { id, x: point.clientX, y: point.clientY };
    }
    function finishSwipe(point, id) {
      if (!swipe || swipe.id !== id) return;
      const dx = point.clientX - swipe.x;
      const dy = point.clientY - swipe.y;
      swipe = undefined;
      if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.25) void turn(dx > 0 ? 1 : -1);
    }

    // Touch events also work in iOS in-app web views, without relying on
    // pointer capture or on the browser granting native fullscreen.
    spread.addEventListener('touchstart', event => {
      if (event.touches.length !== 1) { swipe = undefined; return; }
      const point = event.touches[0];
      startSwipe(point, point.identifier, event.target);
    }, { passive: true });
    spread.addEventListener('touchend', event => {
      for (const point of event.changedTouches) finishSwipe(point, point.identifier);
    }, { passive: true });
    spread.addEventListener('touchcancel', () => { swipe = undefined; });

    if (typeof ResizeObserver === 'function') new ResizeObserver(layout).observe(viewport);
    else window.addEventListener('resize', layout);
    if (singleQuery.addEventListener) singleQuery.addEventListener('change', layout);
    else singleQuery.addListener(layout);
    layout();
  }
}

initQuoteBook();
