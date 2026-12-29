(() => {
  const root = document.documentElement;
  const menu = document.querySelector('#sidebar-trigger');
  const mask = document.querySelector('#mask');
  const finder = document.querySelector('#finder');
  const input = finder.querySelector('input');
  const results = finder.querySelector('#search-results');
  const hints = finder.querySelector('#search-hints');
  const searchButton = document.querySelector('#search-trigger');

  function setMenu(open) {
    menu.setAttribute('aria-expanded', String(open));
    document.querySelector('.masthead').classList.toggle('expanded', open);
    mask.hidden = !open;
  }

  // Chirpy also binds the old sidebar and search controls on article pages.
  function handle(element, event, callback) {
    element.addEventListener(event, e => {
      e.stopImmediatePropagation();
      callback();
    });
  }

  handle(menu, 'click', () => {
    setMenu(mask.hidden);
    if (!mask.hidden) document.querySelector('#navigation a').focus();
  });
  document.addEventListener('focusin', e => {
    if (!mask.hidden && !e.target.closest('.masthead')) setMenu(false);
  });
  handle(mask, 'click', () => setMenu(false));
  matchMedia('(min-width: 861px)').addEventListener('change', () => setMenu(false));

  let posts;
  function showResults() {
    if (!posts) return;
    const terms = input.value.toLowerCase().trim().split(/\s+/);
    const matches = posts.filter(post => terms.every(term => post.text.includes(term)));
    hints.textContent = input.value.trim() ? `${matches.length} result${matches.length === 1 ? '' : 's'}` : 'Recent posts';
    results.replaceChildren();
    for (const post of matches.slice(0, input.value.trim() ? matches.length : 5)) {
      const link = document.createElement('a');
      link.href = post.url;
      link.textContent = post.title;
      results.append(link);
    }
    if (!matches.length) results.textContent = 'No posts found. Try a different title or tag.';
  }

  async function openSearch() {
    setMenu(false);
    input.value = '';
    finder.showModal();
    input.focus();
    if (!posts) {
      hints.textContent = 'Loading posts…';
      try {
        const response = await fetch(finder.dataset.index);
        if (!response.ok) throw new Error('Missing index');
        posts = (await response.json()).map(post => ({
          ...post,
          text: [post.title, post.categories, post.tags, post.content].join(' ').toLowerCase()
        }));
      } catch {
        hints.textContent = 'Search unavailable. Close and reopen to retry.';
        return;
      }
    }
    showResults();
  }

  handle(searchButton, 'click', openSearch);
  handle(finder.querySelector('#search-cancel'), 'click', () => finder.close());
  handle(input, 'input', showResults);
  finder.addEventListener('click', e => {
    if (e.target === finder) finder.close();
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') results.querySelector('a')?.click();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !mask.hidden) {
      setMenu(false);
      menu.focus();
    }
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
    if (e.target.matches('input, textarea, [contenteditable]')) return;
    e.preventDefault();
    openSearch();
  });

  const rail = document.querySelector('#writeups');
  if (rail) {
    const controls = document.querySelector('.carousel-actions');
    const [previous, next] = controls.children;
    function updateControls() {
      const end = rail.scrollWidth - rail.clientWidth;
      controls.hidden = end <= 1;
      previous.disabled = rail.scrollLeft < 1;
      next.disabled = rail.scrollLeft >= end - 1;
    }
    function move(direction) {
      const [first, second] = rail.children;
      rail.scrollBy({ left: direction * (second.offsetLeft - first.offsetLeft) });
    }
    previous.onclick = () => move(-1);
    next.onclick = () => move(1);
    rail.addEventListener('scroll', updateControls);
    new ResizeObserver(updateControls).observe(rail);
  }

  const top = document.querySelector('#back-to-top');
  window.addEventListener('scroll', () => top.classList.toggle('show', window.scrollY > 450), { passive: true });
  top.addEventListener('click', () => window.scrollTo({ top: 0 }));
})();
