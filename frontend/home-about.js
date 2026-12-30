/* Fade-and-rise for the Home "about" sections as each part scrolls into view. */
(function () {
  const root = document.querySelector('.ha');
  if (!root || !('IntersectionObserver' in window)) return;

  const io = new IntersectionObserver((entries) => {
    entries.filter((e) => e.isIntersecting).forEach((e, i) => {
      e.target.style.setProperty('--ha-delay', i * 90 + 'ms');
      e.target.classList.add('is-in');
      io.unobserve(e.target);
    });
  }, { threshold: 0.15 });

  root.classList.add('ha-animate');
  root.querySelectorAll('[data-reveal]').forEach((el) => io.observe(el));
})();
