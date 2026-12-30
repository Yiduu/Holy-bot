/* Fade-and-rise for mentor cards as they scroll into view. The list is redrawn
   by app.js (search, filters, updates), so cards already on screen are not replayed. */
(function () {
  const scroller = document.querySelector('.mentors-page-content');
  if (!scroller || !('IntersectionObserver' in window) || !('MutationObserver' in window)) return;

  const tracked = new Set();   // card elements being watched
  const seen = new Set();      // ids of cards currently revealed
  const keyOf = (el) => el.dataset.mentorId || 'mine';

  const show = new IntersectionObserver((entries) => {
    entries
      .filter((e) => e.target.isConnected && e.intersectionRatio >= 0.15 && !e.target.classList.contains('is-in'))
      .forEach((e, i) => {
        e.target.style.setProperty('--reveal-delay', i * 90 + 'ms');
        e.target.classList.add('is-in');
        seen.add(keyOf(e.target));
      });
  }, { root: scroller, threshold: 0.15 });

  // Reset once a card is well off screen (or the page is hidden), so it plays again.
  const reset = new IntersectionObserver((entries) => {
    entries.filter((e) => e.target.isConnected && !e.isIntersecting).forEach((e) => {
      e.target.classList.remove('is-in', 'no-anim');
      seen.delete(keyOf(e.target));
    });
  }, { root: scroller, rootMargin: '60px 0px' });

  function scan() {
    tracked.forEach((el) => {
      if (el.isConnected) return;
      show.unobserve(el); reset.unobserve(el); tracked.delete(el);
    });
    scroller.querySelectorAll('.mc-card, .mc-mine').forEach((el) => {
      if (tracked.has(el)) return;
      tracked.add(el);
      el.classList.add('reveal');
      if (seen.has(keyOf(el))) el.classList.add('is-in', 'no-anim');
      show.observe(el); reset.observe(el);
    });
  }

  new MutationObserver(scan).observe(scroller, { childList: true, subtree: true });
  scan();
})();
