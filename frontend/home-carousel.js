/* Home carousel: verse and community numbers share one card that swaps by itself.
   Slides: today's verse (from the server), members, live now, sessions this week.
   The pictures use the dusk-over-the-highlands palette of the original verse card. */
(function () {
  'use strict';

  // Scene pictures, drawn full-bleed (358x360). The palette changes with the theme:
  // a golden dusk in dark mode, a pale golden morning in light mode.
  const PAL = {"light": {"b1": "#FBE3A0", "hMid": "#C48A28", "b2": "#EDBB55", "hill": "#B07A1E", "v1": "#FBE8B0", "pine": "#5A3A0C", "v0": "#FFF7E0", "b3": "#C48A28", "v2": "#F6D577", "v4": "#FFE9A8", "hNear": "#8F5F14", "arc": "#8F5F14", "b0": "#FFF7E0", "v3": "#F2C25A", "g1": "#FFFDF6", "hFar": "#E2B04C", "starOp": "0", "liveText": "#B8321A"}, "dark": {"b1": "#4A3410", "hMid": "#664512", "b2": "#8A5E16", "hill": "#3A2808", "v1": "#2E2008", "pine": "#20180A", "v0": "#120C04", "b3": "#3A2808", "v2": "#7A5416", "v4": "#F5DFA0", "hNear": "#3A2808", "arc": "#E8C96B", "b0": "#140D04", "v3": "#E2B04A", "g1": "#E8C96B", "hFar": "#9A6D20", "starOp": "0.8", "liveText": "#FFB8A8"}};
  const SCENES = {
    verse: c => `<svg viewBox="0 0 358 360" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false"><defs><linearGradient id="vsSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.v0}"/><stop offset="0.32" stop-color="${c.v1}"/><stop offset="0.5" stop-color="${c.v2}"/><stop offset="0.58" stop-color="${c.v3}"/><stop offset="0.62" stop-color="${c.v4}"/></linearGradient><radialGradient id="vsSun"><stop offset="0" stop-color="#FFF6D6" stop-opacity="0.95"/><stop offset="1" stop-color="#FFF6D6" stop-opacity="0"/></radialGradient><symbol id="vsPine" viewBox="0 0 60 120"><path d="M30 0L36 16H33L43 34L37 32L49 53L41 51L54 74L45 70L58 95L34 89V120H26V89L2 95L15 70L6 74L19 51L11 53L23 32L17 34L27 16H24Z"/></symbol></defs><rect width="358" height="360" fill="url(#vsSky)"/><g fill="#F5DFA0" fill-opacity="${c.starOp}"><circle cx="48" cy="34" r="1.6"/><circle cx="104" cy="22" r="1.2"/><circle cx="168" cy="48" r="1.4"/><circle cx="286" cy="30" r="1.6"/><circle cx="326" cy="62" r="1.2"/><circle cx="210" cy="76" r="1"/></g><circle cx="232" cy="206" r="46" fill="url(#vsSun)"/><circle cx="232" cy="206" r="13" fill="#FFF3C9"/><g transform="translate(0 125) scale(1 0.95)"><path d="M0 112L38 86L62 98L104 66L140 96L172 84L214 112L262 80L296 98L322 82L358 100V190H0Z" fill="${c.hFar}"/><path d="M0 138C40 118 74 124 112 134C160 147 196 112 246 124C290 134 322 118 358 122V190H0Z" fill="${c.hMid}"/><path d="M0 164C60 146 112 168 180 160C250 150 300 138 358 154V190H0Z" fill="${c.hNear}"/></g><rect y="300" width="358" height="60" fill="${c.hNear}"/><g fill="${c.pine}"><use href="#vsPine" x="-6" y="214" width="38" height="76"/><use href="#vsPine" x="26" y="246" width="22" height="44"/><use href="#vsPine" x="298" y="242" width="22" height="44"/><use href="#vsPine" x="322" y="210" width="38" height="76"/></g></svg>`,
    members: c => `<svg viewBox="0 0 358 360" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false"><defs><linearGradient id="gMbg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.b0}"/><stop offset="0.45" stop-color="${c.b1}"/><stop offset="0.72" stop-color="${c.b2}"/><stop offset="1" stop-color="${c.b3}"/></linearGradient><radialGradient id="gMg" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#F5DFA0" stop-opacity="0.55"/><stop offset="1" stop-color="#F5DFA0" stop-opacity="0"/></radialGradient></defs><rect width="358" height="360" fill="url(#gMbg)"/><circle cx="179" cy="170" r="150" fill="url(#gMg)"/><g transform="translate(0 52)"><path d="M44 78 Q179 20 314 78" fill="none" stroke="${c.arc}" stroke-opacity="0.6" stroke-dasharray="4 5"/><g fill="#F5DFA0" fill-opacity="${c.starOp}"><circle cx="60" cy="40" r="2.2"/><circle cx="300" cy="34" r="2.6"/><circle cx="116" cy="22" r="1.6"/><circle cx="246" cy="20" r="1.8"/></g><path d="M26 196 Q28 148 70 142 Q112 148 114 196Z" fill="#7A5818"/><circle cx="70" cy="118" r="12" fill="#B9825A"/><path d="M58 116 Q58 102 70 102 Q82 102 82 116 Q76 110 58 116Z" fill="#1A1200"/><circle cx="66" cy="119" r="1.3" fill="#1A1200"/><circle cx="74" cy="119" r="1.3" fill="#1A1200"/><path d="M65 125 Q70 129 75 125" stroke="#1A1200" stroke-width="1.4" fill="none" stroke-linecap="round"/><path d="M244 196 Q246 148 288 142 Q330 148 332 196Z" fill="#A87C2A"/><circle cx="288" cy="98" r="6" fill="#5A3A1E"/><circle cx="288" cy="118" r="12" fill="#E7BE97"/><path d="M276 116 Q276 102 288 102 Q300 102 300 116 Q294 110 276 116Z" fill="#5A3A1E"/><circle cx="284" cy="119" r="1.3" fill="#1A1200"/><circle cx="292" cy="119" r="1.3" fill="#1A1200"/><path d="M283 125 Q288 129 293 125" stroke="#7A3B2A" stroke-width="1.4" fill="none" stroke-linecap="round"/><path d="M92 196 Q96 140 125 134 Q154 140 158 196Z" fill="${c.g1}"/><ellipse cx="125" cy="112" rx="16" ry="18" fill="#1A1200"/><circle cx="125" cy="112" r="12" fill="#E7BE97"/><path d="M113 108 Q116 96 127 97 Q138 99 137 110 Q130 104 113 108Z" fill="#1A1200"/><circle cx="121" cy="113" r="1.3" fill="#1A1200"/><circle cx="129" cy="113" r="1.3" fill="#1A1200"/><path d="M120 119 Q125 123 130 119" stroke="#7A3B2A" stroke-width="1.4" fill="none" stroke-linecap="round"/><path d="M200 196 Q204 144 233 138 Q262 144 266 196Z" fill="#B58A2F"/><circle cx="233" cy="108" r="17" fill="#1A1200"/><circle cx="233" cy="114" r="12" fill="#8A5A3C"/><circle cx="229" cy="115" r="1.3" fill="#1A1200"/><circle cx="237" cy="115" r="1.3" fill="#1A1200"/><path d="M228 121 Q233 125 238 121" stroke="#1A1200" stroke-width="1.4" fill="none" stroke-linecap="round"/><path d="M140 196 Q144 130 179 124 Q214 130 218 196Z" fill="#3A2808"/><path d="M167 126 L179 150 L191 126Z" fill="#FFFDF6"/><circle cx="179" cy="102" r="14" fill="#D9A877"/><path d="M164 100 Q165 84 180 84 Q195 84 194 100 Q187 93 164 100Z" fill="#1A1200"/><circle cx="174" cy="104" r="1.5" fill="#1A1200"/><circle cx="184" cy="104" r="1.5" fill="#1A1200"/><path d="M173 110 Q179 115 185 110" stroke="#7A3B2A" stroke-width="1.6" fill="none" stroke-linecap="round"/></g><path d="M0 252C60 240 130 262 200 252C260 244 310 236 358 248V360H0Z" fill="${c.hill}"/></svg>`,
    mentors: c => `<svg viewBox="0 0 358 360" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false"><defs><linearGradient id="gTbg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.b0}"/><stop offset="0.45" stop-color="${c.b1}"/><stop offset="0.72" stop-color="${c.b2}"/><stop offset="1" stop-color="${c.b3}"/></linearGradient><radialGradient id="gTg" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#FFE9A8" stop-opacity="0.8"/><stop offset="1" stop-color="#FFE9A8" stop-opacity="0"/></radialGradient></defs><rect width="358" height="360" fill="url(#gTbg)"/><circle cx="179" cy="150" r="140" fill="url(#gTg)"/><g fill="#F5DFA0" fill-opacity="${c.starOp}"><circle cx="50" cy="44" r="2"/><circle cx="310" cy="38" r="2.4"/><circle cx="120" cy="26" r="1.5"/><circle cx="250" cy="24" r="1.7"/></g><g transform="translate(0 40)"><path d="M232 30h74a14 14 0 0 1 14 14v26a14 14 0 0 1-14 14h-40l-18 16v-16h-16a14 14 0 0 1-14-14V44a14 14 0 0 1 14-14z" fill="#FFF3CF" fill-opacity="0.92"/><path d="M269 44v34M258 55h22" stroke="#B07A1E" stroke-width="4" stroke-linecap="round"/><path d="M42 58h62a12 12 0 0 1 12 12v20a12 12 0 0 1-12 12H88v14l-16-14H42a12 12 0 0 1-12-12V70a12 12 0 0 1 12-12z" fill="#FFF3CF" fill-opacity="0.85"/><path d="M73 93c-14-9-18-14-18-20a8 8 0 0 1 18-2 8 8 0 0 1 18 2c0 6-4 11-18 20z" fill="#C4572B"/><path d="M110 100Q179 60 248 100" fill="none" stroke="${c.arc}" stroke-opacity="0.6" stroke-dasharray="4 5"/><path d="M118 220Q122 158 179 150Q236 158 240 220Z" fill="#3A2808"/><path d="M165 152L179 182L193 152Z" fill="#FFFDF6"/><circle cx="179" cy="126" r="22" fill="#D9A877"/><path d="M156 122Q156 100 180 100Q204 100 202 122Q192 112 156 122Z" fill="#1A1200"/><circle cx="171" cy="128" r="2" fill="#1A1200"/><circle cx="187" cy="128" r="2" fill="#1A1200"/><path d="M171 138Q179 145 187 138" stroke="#7A3B2A" stroke-width="2" fill="none" stroke-linecap="round"/><path d="M128 214L179 200L230 214L230 240L179 226L128 240Z" fill="#F3E3B0"/><path d="M179 200V226" stroke="#B07A1E" stroke-width="2"/><path d="M128 214L179 200V226L128 240Z" fill="#FFF7E0"/></g><path d="M0 268C70 252 130 276 200 266C260 258 310 248 358 262V360H0Z" fill="${c.hill}"/></svg>`,
    live: c => `<svg viewBox="0 0 358 360" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false"><defs><linearGradient id="gLbg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.b0}"/><stop offset="0.45" stop-color="${c.b1}"/><stop offset="0.72" stop-color="${c.b2}"/><stop offset="1" stop-color="${c.b3}"/></linearGradient><radialGradient id="gLg" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#F5DFA0" stop-opacity="0.5"/><stop offset="1" stop-color="#F5DFA0" stop-opacity="0"/></radialGradient></defs><rect width="358" height="360" fill="url(#gLbg)"/><circle cx="179" cy="150" r="150" fill="url(#gLg)"/><g transform="translate(0 58)"><path d="M84 72Q72 86 84 100M68 60Q48 86 68 112M274 72Q286 86 274 100M290 60Q310 86 290 112" stroke="${c.arc}" stroke-opacity="0.8" stroke-width="2" stroke-linecap="round" fill="none"/><rect x="96" y="30" width="166" height="108" rx="9" fill="#160F05" stroke="#C9922F" stroke-width="2"/><rect x="102" y="36" width="74" height="44" fill="#3A2808"/><circle cx="139" cy="54" r="8" fill="#E7BE97"/><path d="M121 80Q139 62 157 80Z" fill="#E8C96B"/><rect x="182" y="36" width="74" height="44" fill="#C9A84C"/><circle cx="219" cy="54" r="8" fill="#B9825A"/><path d="M201 80Q219 62 237 80Z" fill="#3A2808"/><rect x="102" y="86" width="74" height="44" fill="#7A5818"/><circle cx="139" cy="104" r="8" fill="#D9A877"/><path d="M121 130Q139 112 157 130Z" fill="#FFFDF6"/><rect x="182" y="86" width="74" height="44" fill="#B58A2F"/><circle cx="219" cy="104" r="8" fill="#8A5A3C"/><path d="M201 130Q219 112 237 130Z" fill="#3A2808"/><path d="M80 138H278L268 152H90Z" fill="#4A3410" stroke="#C9922F" stroke-width="2" stroke-linejoin="round"/><rect x="150" y="142" width="58" height="4" rx="2" fill="#C9922F" fill-opacity="0.7"/><rect x="205" y="-14" width="58" height="22" rx="11" fill="#E8715B" fill-opacity="0.22" stroke="#E8715B"/><circle cx="219" cy="-3" r="4" fill="#E8715B"/><text x="229" y="1" fill="${c.liveText}" font-family="Lato, sans-serif" font-size="11" font-weight="700" letter-spacing="1">LIVE</text><path d="M30 196Q32 168 52 162Q72 168 74 196Z" fill="${c.g1}"/><circle cx="52" cy="150" r="10" fill="#E7BE97"/><path d="M42 148Q43 138 52 138Q61 138 62 148Q56 143 42 148Z" fill="#1A1200"/><path d="M286 196Q288 168 308 162Q328 168 330 196Z" fill="#A87C2A"/><circle cx="308" cy="150" r="10" fill="#B9825A"/><path d="M298 148Q299 138 308 138Q317 138 318 148Q312 143 298 148Z" fill="#1A1200"/></g><path d="M0 262C60 250 130 270 200 262C260 254 310 246 358 258V360H0Z" fill="${c.hill}"/></svg>`,
    sessions: c => `<svg viewBox="0 0 358 360" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false"><defs><linearGradient id="gSbg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.b0}"/><stop offset="0.45" stop-color="${c.b1}"/><stop offset="0.72" stop-color="${c.b2}"/><stop offset="1" stop-color="${c.b3}"/></linearGradient><radialGradient id="gSg" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#F5DFA0" stop-opacity="0.5"/><stop offset="1" stop-color="#F5DFA0" stop-opacity="0"/></radialGradient></defs><rect width="358" height="360" fill="url(#gSbg)"/><circle cx="179" cy="150" r="150" fill="url(#gSg)"/><g transform="translate(0 22)"><rect x="92" y="26" width="174" height="146" rx="14" fill="#EFE7D2"/><path d="M92 40a14 14 0 0 1 14-14h146a14 14 0 0 1 14 14v18H92Z" fill="#B58A2F"/><circle cx="124" cy="26" r="5" fill="#160F05"/><circle cx="234" cy="26" r="5" fill="#160F05"/><g fill="#9C9378"><circle cx="112" cy="76" r="3"/><circle cx="136" cy="76" r="3"/><circle cx="160" cy="76" r="3"/><circle cx="184" cy="76" r="3"/><circle cx="208" cy="76" r="3"/><circle cx="232" cy="76" r="3"/><circle cx="256" cy="76" r="3"/><circle cx="112" cy="102" r="3"/><circle cx="160" cy="102" r="3"/><circle cx="208" cy="102" r="3"/><circle cx="232" cy="102" r="3"/><circle cx="256" cy="102" r="3"/><circle cx="112" cy="128" r="3"/><circle cx="136" cy="128" r="3"/><circle cx="184" cy="128" r="3"/><circle cx="232" cy="128" r="3"/><circle cx="256" cy="128" r="3"/><circle cx="136" cy="152" r="3"/><circle cx="160" cy="152" r="3"/><circle cx="208" cy="152" r="3"/><circle cx="256" cy="152" r="3"/></g><g fill="#B58A2F"><circle cx="136" cy="102" r="9"/><circle cx="184" cy="102" r="9"/><circle cx="160" cy="128" r="9"/><circle cx="208" cy="128" r="9"/><circle cx="112" cy="152" r="9"/><circle cx="184" cy="152" r="9"/><circle cx="232" cy="152" r="9"/></g><g fill="#FFFDF6"><circle cx="136" cy="102" r="3"/><circle cx="184" cy="102" r="3"/><circle cx="160" cy="128" r="3"/><circle cx="208" cy="128" r="3"/><circle cx="112" cy="152" r="3"/><circle cx="184" cy="152" r="3"/><circle cx="232" cy="152" r="3"/></g><circle cx="184" cy="102" r="13" fill="none" stroke="#1A1200" stroke-width="2"/><path d="M18 196Q20 160 46 154Q72 160 74 196Z" fill="${c.g1}"/><ellipse cx="46" cy="128" rx="14" ry="16" fill="#1A1200"/><circle cx="46" cy="134" r="11" fill="#E7BE97"/><path d="M36 130Q37 120 47 120Q57 120 56 130Q50 125 36 130Z" fill="#1A1200"/><circle cx="42" cy="135" r="1.3" fill="#1A1200"/><circle cx="50" cy="135" r="1.3" fill="#1A1200"/><path d="M41 140Q46 144 51 140" stroke="#7A3B2A" stroke-width="1.4" fill="none" stroke-linecap="round"/><path d="M286 196Q288 156 312 150Q336 156 338 196Z" fill="#7A5818"/><path d="M292 162L262 124" stroke="#7A5818" stroke-width="10" stroke-linecap="round" fill="none"/><circle cx="260" cy="120" r="6" fill="#B9825A"/><circle cx="312" cy="128" r="12" fill="#B9825A"/><path d="M300 126Q300 112 312 112Q324 112 324 126Q318 120 300 126Z" fill="#1A1200"/><circle cx="308" cy="129" r="1.3" fill="#1A1200"/><circle cx="316" cy="129" r="1.3" fill="#1A1200"/><path d="M307 135Q312 139 317 135" stroke="#1A1200" stroke-width="1.4" fill="none" stroke-linecap="round"/></g><path d="M0 226C60 214 130 236 200 226C260 218 310 210 358 222V360H0Z" fill="${c.hill}"/></svg>`,
  };

  const COMM = {
    en: {
      pillVerse: 'Verse of the day', pillComm: 'Community',
      members: ['Members', 'people growing in faith together'],
      mentors: ['Mentors', 'mentors ready to listen'],
      live: ['Live now', 'sessions happening right now'],
      sessions: ['This week', 'live sessions held this week'],
      share: 'Share verse', dots: 'Go to slide',
    },
    am: {
      pillVerse: 'የዕለቱ ጥቅስ', pillComm: 'አባላት',
      members: ['አባላት', 'በእምነት አብረው የሚያድጉ'],
      mentors: ['አማካሪዎች', 'ለማዳመጥ ዝግጁ የሆኑ'],
      live: ['አሁን በቀጥታ', 'አሁን እየተካሄዱ ያሉ ክፍለ-ጊዜዎች'],
      sessions: ['በዚህ ሳምንት', 'በዚህ ሳምንት የተካሄዱ ክፍለ-ጊዜዎች'],
      share: 'ጥቅስ አጋራ', dots: 'ወደ ስላይድ ሂድ',
    },
  };

  const ORDER = ['verse', 'members', 'mentors', 'live', 'sessions'];
  const INTERVAL = 5000;

  const state = { verse: null, i: 0, timer: null, held: false, stats: {}, built: false, lang: null, theme: null };
  const $ = id => document.getElementById(id);
  const theme = () => document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  const scene = key => SCENES[key](PAL[theme()]);
  const lang = () => (typeof currentLanguage !== 'undefined' && currentLanguage === 'am') ? 'am' : 'en';
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const num = n => (n == null ? '–' : Number(n).toLocaleString('en-US'));

  function slideHtml(key, L) {
    if (key === 'verse') {
      const v = currentVerse();
      return '<div class="hc-slide" data-key="verse" data-kind="verse">' +
        '<div class="hc-art">' + scene('verse') + '</div><div class="hc-scrim"></div>' +
        '<div class="hc-body"><div class="hc-verse' + (v.text.length > 100 ? ' is-long' : '') + '">' + esc(v.text) + '</div>' +
        '<div class="hc-ref">' + esc(v.ref) + '</div></div></div>';
    }
    const [kicker, caption] = L[key];
    const val = key === 'members' ? state.stats.total_users : key === 'mentors' ? state.stats.active_mentors : key === 'live' ? state.stats.live_now : state.stats.sessions_week;
    return '<div class="hc-slide" data-key="' + key + '" data-kind="stat">' +
      '<div class="hc-art">' + scene(key) + '</div><div class="hc-scrim"></div>' +
      '<div class="hc-body"><div class="hc-kicker">' + esc(kicker) + '</div>' +
      '<div class="hc-num" data-stat="' + key + '">' + num(val) + '</div>' +
      '<div class="hc-cap">' + esc(caption) + '</div></div></div>';
  }

  function build() {
    const root = $('homeCarousel');
    if (!root) return;
    const L = COMM[lang()];
    state.lang = lang();
    state.theme = theme();
    root.classList.toggle('hc-am', state.lang === 'am');
    root.querySelector('.hc-stage').innerHTML = ORDER.map(k => slideHtml(k, L)).join('');
    root.querySelector('.hc-dots').innerHTML = ORDER.map((k, i) =>
      '<button type="button" class="hc-dot" data-i="' + i + '" aria-label="' + esc(L.dots + ' ' + (i + 1)) + '"></button>').join('');
    const share = root.querySelector('.hc-share');
    if (share) share.setAttribute('aria-label', L.share);
    state.built = true;
    show(state.i, true);
  }

  function show(i, instant) {
    const root = $('homeCarousel');
    if (!root || !state.built) return;
    state.i = (i + ORDER.length) % ORDER.length;
    const key = ORDER[state.i];
    const isVerse = key === 'verse';
    const L = COMM[lang()];
    root.querySelectorAll('.hc-slide').forEach(el => {
      const on = el.dataset.key === key;
      el.classList.toggle('is-on', on);
      el.setAttribute('aria-hidden', on ? 'false' : 'true');
    });
    root.querySelectorAll('.hc-dot').forEach((d, n) => {
      const on = n === state.i;
      d.classList.toggle('is-on', on);
      d.setAttribute('aria-current', on ? 'true' : 'false');
    });
    root.classList.toggle('is-verse', isVerse);
    const pill = root.querySelector('.hc-pill');
    if (pill) pill.textContent = isVerse ? L.pillVerse : L.pillComm;
    const btn = $('markReadBtn');
    if (btn) { btn.tabIndex = isVerse ? 0 : -1; btn.setAttribute('aria-hidden', isVerse ? 'false' : 'true'); }
    if (instant) root.classList.add('hc-instant');
    else root.classList.remove('hc-instant');
    fit();
  }

  // The card grows to fit the whole verse, so a long one is never cut off.
  function fit() {
    const root = $('homeCarousel');
    if (!root || !state.built) return;
    let h = 360;
    if (ORDER[state.i] === 'verse') {
      const v = root.querySelector('.hc-slide[data-key="verse"] .hc-verse');
      const r = root.querySelector('.hc-slide[data-key="verse"] .hc-ref');
      if (v && r) h = Math.max(360, Math.ceil(196 + v.offsetHeight + r.offsetHeight + 6 + 14 + 74));
    }
    root.style.setProperty('--hc-h', h + 'px');
  }

  function schedule() {
    clearInterval(state.timer);
    state.timer = null;
    state.timer = setInterval(() => {
      if (state.held || document.hidden) return;
      const page = $('page-dashboard');
      if (page && !page.classList.contains('active')) return;
      if (!$('homeCarousel')?.isConnected) return;
      show(state.i + 1);
    }, INTERVAL);
  }

  function hold(v) { state.held = v; }

  function wire() {
    const root = $('homeCarousel');
    if (!root || root.dataset.wired) return;
    root.dataset.wired = '1';
    root.addEventListener('click', e => {
      const d = e.target.closest('.hc-dot');
      if (d) { show(Number(d.dataset.i)); schedule(); }
    });
    // Pause on hover for a mouse only. A touch tap fires a fake mouseenter with no mouseleave,
    // which would freeze the card for good.
    root.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') hold(true); });
    root.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hold(false); });
    // Swipe: a short sideways drag moves one slide and restarts the timer.
    let sx = 0, sy = 0, st = 0, tracking = false;
    root.addEventListener('touchstart', e => {
      const t0 = e.touches[0];
      sx = t0.clientX; sy = t0.clientY; st = Date.now(); tracking = true; hold(true);
    }, { passive: true });
    root.addEventListener('touchend', e => {
      hold(false);
      if (!tracking) return;
      tracking = false;
      const t1 = e.changedTouches[0];
      const dx = t1.clientX - sx, dy = t1.clientY - sy;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5 && Date.now() - st < 800) {
        show(state.i + (dx < 0 ? 1 : -1));
        schedule();
      }
    }, { passive: true });
    root.addEventListener('touchcancel', () => { tracking = false; hold(false); }, { passive: true });
    window.addEventListener('resize', fit);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) schedule(); });
    // Theme switch: redraw the pictures in the other palette.
    new MutationObserver(() => { if (state.built && state.theme !== theme()) build(); })
      .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  }

  // Today's verse comes from the server; until it arrives the card says so.
  function currentVerse() {
    return state.verse || { text: lang() === 'am' ? 'የዛሬው ጥቅስ በመጫን ላይ...' : "Loading today's verse...", ref: '...', pending: true };
  }

  function setVerse(v) {
    if (!v || !v.text) return;
    state.verse = { text: v.text, ref: v.reference || v.ref || '' };
    const el = document.querySelector('#homeCarousel .hc-slide[data-key="verse"]');
    if (el) {
      el.querySelector('.hc-verse').textContent = state.verse.text;
      el.querySelector('.hc-verse').classList.toggle('is-long', state.verse.text.length > 100);
      el.querySelector('.hc-ref').textContent = state.verse.ref;
      fit();
    }
  }

  function setStats(s) {
    state.stats = s || {};
    document.querySelectorAll('#homeCarousel [data-stat]').forEach(el => {
      const k = el.dataset.stat;
      const v = k === 'members' ? state.stats.total_users : k === 'mentors' ? state.stats.active_mentors : k === 'live' ? state.stats.live_now : state.stats.sessions_week;
      el.textContent = num(v);
    });
  }

  function render() {
    wire();
    if (!state.built || state.lang !== lang() || state.theme !== theme()) build();
    schedule();
  }

  window.HomeCarousel = { render, setStats, setVerse, currentVerse, show };
})();
