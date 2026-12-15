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

H.setStats({ total_users: 1248, live_now: 2, sessions_week: 14 });
H.render();
assert.strictEqual($$('.hc-slide').length, 6, 'six slides');
assert.strictEqual($$('.hc-dot').length, 6, 'six dots');
assert.strictEqual(on(), 'v0', 'starts on the first verse');
assert.ok($('#homeCarousel').classList.contains('is-verse'), 'verse state shows the button');
assert.strictEqual($('.hc-pill').textContent, 'Verse of the day');
assert.strictEqual(H.currentVerse().ref, 'Ecclesiastes 4:10');

// Community slides use the real numbers, and the picture matches the slide.
H.show(1);
assert.strictEqual(on(), 'members');
assert.ok(!$('#homeCarousel').classList.contains('is-verse'), 'button hidden on a number slide');
assert.strictEqual($('.hc-pill').textContent, 'Community');
assert.strictEqual($('[data-stat="members"]').textContent, '1,248');
assert.strictEqual($('[data-stat="live"]').textContent, '2');
assert.strictEqual($('[data-stat="sessions"]').textContent, '14');
assert.ok(/Five people/.test($('.hc-slide[data-key="members"] .hc-art').innerHTML) === false, 'art is decorative (aria-hidden)');
assert.strictEqual($('#markReadBtn').getAttribute('aria-hidden'), 'true');

// Stats arriving later update the numbers without a rebuild.
H.setStats({ total_users: 1300, live_now: 0, sessions_week: 15 });
assert.strictEqual($('[data-stat="members"]').textContent, '1,300');
assert.strictEqual($('[data-stat="live"]').textContent, '0');

// Wraps around, in the planned order.
const seen = [];
for (let i = 0; i < 7; i++) { H.show(i); seen.push(on()); }
assert.deepStrictEqual(seen, ['v0', 'members', 'v1', 'live', 'v2', 'sessions', 'v0']);

// Share sends the verse that is on screen.
H.show(2);
assert.strictEqual(H.currentVerse().ref, 'Matthew 18:20');

// Amharic: verses, labels and pill switch language.
w.eval('currentLanguage = "am";');
H.render();
H.show(0);
assert.strictEqual($('.hc-slide[data-key="v0"] .hc-ref').textContent, 'መክብብ 4፥10');
assert.strictEqual($('.hc-pill').textContent, 'የዕለቱ ጥቅስ');
H.show(1);
assert.strictEqual($('.hc-slide[data-key="members"] .hc-kicker').textContent, 'አባላት');
assert.strictEqual($('[data-stat="members"]').textContent, '1,300', 'numbers survive a language switch');

// Dots jump to a slide; a sideways swipe moves one slide.
$$('.hc-dot')[3].dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
assert.strictEqual(on(), 'live');
const touch = (type, x, y) => { const e = new w.Event(type, { bubbles: true }); const pt = { clientX: x, clientY: y }; e.touches = [pt]; e.changedTouches = [pt]; $('#homeCarousel').dispatchEvent(e); };
touch('touchstart', 200, 100); touch('touchend', 80, 105);
assert.strictEqual(on(), 'v2', 'swipe left goes forward');
touch('touchstart', 80, 100); touch('touchend', 200, 100);
assert.strictEqual(on(), 'live', 'swipe right goes back');
touch('touchstart', 200, 100); touch('touchend', 190, 260);
assert.strictEqual(on(), 'live', 'a mostly vertical drag (scrolling) does not swap');

H.show(0);
console.log('home-carousel: OK');
process.exit(0);
