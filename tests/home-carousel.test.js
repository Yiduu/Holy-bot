'use strict';
// Home carousel: six slides in order, language switch, stats, swipe, share text, mark-read button state.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const html = '<!doctype html><body><div id="page-dashboard" class="page active"><section id="homeCarousel" class="hc is-verse"><div class="hc-stage"></div><div class="hc-top"><span class="hc-pill"></span><button class="hc-share"></button></div><div class="hc-dots"></div><button id="markReadBtn">x</button></section></div></body>';
const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'http://localhost/' });
const w = dom.window;
w.eval('var currentLanguage = "en";');
w.eval(fs.readFileSync(path.join(__dirname, '../frontend/home-carousel.js'), 'utf8'));
const H = w.HomeCarousel;
const $ = s => w.document.querySelector(s);
const $$ = s => [...w.document.querySelectorAll(s)];
const on = () => $('.hc-slide.is-on').dataset.key;

H.setStats({ total_users: 1248, active_mentors: 36, live_now: 2, sessions_week: 14 });
H.render();
assert.strictEqual($$('.hc-slide').length, 5, 'five slides: verse, members, mentors, live, sessions');
assert.strictEqual($$('.hc-dot').length, 5);
assert.strictEqual(on(), 'verse', 'starts on the verse');
assert.ok($('#homeCarousel').classList.contains('is-verse'), 'verse state shows the button');
assert.strictEqual($('.hc-pill').textContent, 'Verse of the day');

// Until the server answers, the verse says it is loading and cannot be shared.
assert.ok(H.currentVerse().pending, 'loading placeholder');
H.setVerse({ text: 'Be still, and know that I am God.', reference: 'Psalm 46:10' });
assert.strictEqual($('.hc-slide[data-key="verse"] .hc-verse').textContent, 'Be still, and know that I am God.');
assert.strictEqual($('.hc-slide[data-key="verse"] .hc-ref').textContent, 'Psalm 46:10');
assert.strictEqual(H.currentVerse().ref, 'Psalm 46:10');
assert.ok(!H.currentVerse().pending);

// Community slides use the real numbers; the button hides.
H.show(1);
assert.strictEqual(on(), 'members');
assert.ok(!$('#homeCarousel').classList.contains('is-verse'), 'button hidden on a number slide');
assert.strictEqual($('.hc-pill').textContent, 'Community');
assert.strictEqual($('[data-stat="members"]').textContent, '1,248');
assert.strictEqual($('[data-stat="live"]').textContent, '2');
assert.strictEqual($('[data-stat="mentors"]').textContent, '36');
assert.strictEqual($('[data-stat="sessions"]').textContent, '14');
assert.strictEqual($('#markReadBtn').getAttribute('aria-hidden'), 'true');

H.setStats({ total_users: 1300, live_now: 0, sessions_week: 15 });
assert.strictEqual($('[data-stat="members"]').textContent, '1,300');
assert.strictEqual($('[data-stat="live"]').textContent, '0');

// Order and wrap-around.
const seen = [];
for (let i = 0; i < 5; i++) { H.show(i); seen.push(on()); }
assert.deepStrictEqual(seen, ['verse', 'members', 'mentors', 'live', 'sessions']);

// Amharic labels; a verse already loaded survives a language switch.
w.eval('currentLanguage = "am";');
H.render();
H.show(0);
assert.strictEqual($('.hc-pill').textContent, 'የዕለቱ ጥቅስ');
assert.strictEqual($('.hc-slide[data-key="verse"] .hc-ref').textContent, 'Psalm 46:10');
H.show(1);
assert.strictEqual($('.hc-slide[data-key="members"] .hc-kicker').textContent, 'አባላት');
assert.strictEqual($('[data-stat="members"]').textContent, '1,300');

// Dots jump; sideways swipe moves one slide; vertical scroll does not.
$$('.hc-dot')[3].dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
assert.strictEqual(on(), 'live');
const touch = (type, x, y) => { const e = new w.Event(type, { bubbles: true }); const pt = { clientX: x, clientY: y }; e.touches = [pt]; e.changedTouches = [pt]; $('#homeCarousel').dispatchEvent(e); };
touch('touchstart', 200, 100); touch('touchend', 80, 105);
assert.strictEqual(on(), 'sessions', 'swipe left goes forward');
touch('touchstart', 80, 100); touch('touchend', 200, 100);
assert.strictEqual(on(), 'live', 'swipe right goes back');
touch('touchstart', 200, 100); touch('touchend', 190, 260);
assert.strictEqual(on(), 'live', 'a mostly vertical drag does not swap');

console.log('home-carousel: OK');
process.exit(0);
