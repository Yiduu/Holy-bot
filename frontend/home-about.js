/* Fade-and-rise for the Home "about" sections. It plays each time a part scrolls
   into view, and again on every visit to Home. */
(function () {
  const root = document.querySelector('.ha');
  if (!root || !('IntersectionObserver' in window)) return;
  const scroller = root.closest('.page-content');
  const items = root.querySelectorAll('[data-reveal]');

  const show = new IntersectionObserver((entries) => {
    entries
      .filter((e) => e.intersectionRatio >= 0.15 && !e.target.classList.contains('is-in'))
      .forEach((e, i) => {
        e.target.style.setProperty('--ha-delay', i * 90 + 'ms');
        e.target.classList.add('is-in');
      });
  }, { root: scroller, threshold: 0.15 });

  // Reset only once a part is well off screen (or Home is hidden). The margin is
  // larger than the 36px rise, so resetting can never pull it back into view and flicker.
  const reset = new IntersectionObserver((entries) => {
    entries.filter((e) => !e.isIntersecting).forEach((e) => e.target.classList.remove('is-in'));
  }, { root: scroller, rootMargin: '60px 0px' });

  root.classList.add('ha-animate');
  items.forEach((el) => { show.observe(el); reset.observe(el); });

  // Coming back to a minimised Mini App counts as a visit too.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    items.forEach((el) => { el.classList.remove('is-in'); show.unobserve(el); show.observe(el); });
  });
})();
