/* Fade-and-rise for the Home "about" sections as each part scrolls into view.
   It plays again on every visit to Home. */
(function () {
  const root = document.querySelector('.ha');
  if (!root || !('IntersectionObserver' in window)) return;
  const page = document.getElementById('page-dashboard');
  const items = root.querySelectorAll('[data-reveal]');

  const io = new IntersectionObserver((entries) => {
    entries.filter((e) => e.isIntersecting).forEach((e, i) => {
      e.target.style.setProperty('--ha-delay', i * 90 + 'ms');
      e.target.classList.add('is-in');
      io.unobserve(e.target);
    });
  }, { threshold: 0.15 });

  function replay() {
    io.disconnect();
    items.forEach((el) => { el.classList.remove('is-in'); io.observe(el); });
  }

  root.classList.add('ha-animate');
  replay();

  // navigate() shows and hides pages with the "active" class.
  if (page && 'MutationObserver' in window) {
    let shown = page.classList.contains('active');
    new MutationObserver(() => {
      const now = page.classList.contains('active');
      if (now && !shown) replay();
      shown = now;
    }).observe(page, { attributes: true, attributeFilter: ['class'] });
  }

  // Coming back to a minimised Mini App counts as a visit too.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) replay(); });
})();
