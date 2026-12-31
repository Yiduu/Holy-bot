// Run: node tests/call-switch.client.test.js — two phones (mentor + mentee) switching call type.
const { JSDOM } = require('jsdom'); const fs = require('fs'); const assert = require('assert');
const src = fs.readFileSync(require('path').join(__dirname, '..', 'frontend', 'session-room.js'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ok = n => console.log('  ✓', n);
let serverMode = 'video', failSwitch = false;
const phones = {};

function boot(isHost) {
  const ids = ['ctlMic', 'ctlCam', 'ctlFlip', 'ctlChat', 'ctlMore', 'ctlShare', 'ctlLeave'];
  const dom = new JSDOM(`<body><h2 id="callTitle"></h2><b id="callName"></b><button id="shareScreenBtn"></button><div id="sessionLobby" class="hidden"></div>
    <div id="callStage" class="hidden"><span id="callDot"></span><span id="callState"></span><span id="callPeers"></span><span id="callTimer"></span><div id="callBanner" class="hidden"></div><div id="jitsiContainer"></div>
    ${ids.map(i => `<button id="${i}"><span class="ctl-lbl"></span></button>`).join('')}</div></body>`, { runScripts: 'outside-only', url: 'https://app.test/' });
  const w = dom.window, log = { jitsi: [], audio: [], toasts: [] };
  Object.assign(w, {
    $: id => w.document.getElementById(id), haptic() {}, showToast: m => log.toasts.push(m), navigate() {},
    escapeHtml: x => x, formatDateTime: () => 'DT', t: k => k, currentUser: {}, loadSessions() {}, RTCPeerConnection: function () {},
  });
  w.apiFetch = async (path, o = {}) => {
    if (path.includes('/call-mode')) {
      if (failSwitch) throw new Error('offline');
      serverMode = o.body.mode;
      setTimeout(() => phones[isHost ? 'mentee' : 'mentor'].w.SRsocket.modeChanged('s1', serverMode), 0);
      return { mode: serverMode };
    }
    if (path.includes('/join')) return {
      session_id: 's1', room_name: 'r', jitsi_domain: 'meet.test', title: 'Check in', is_group: false, is_moderator: isHost,
      host_name: 'Shepherd_1', peer_name: isHost ? 'Warrior_2' : 'Shepherd_1', host_present: true, call_mode: serverMode, scheduled_at: new Date().toISOString(),
    };
    return { ended: false, host_present: true, present_count: 2, call_mode: serverMode };
  };
  w.HolyAudioCall = { create: () => { const c = { muted: false, stopped: false, start: async () => true, stop() { c.stopped = true; }, setMuted(m) { c.muted = m; }, handleSignal() {}, retry() {} }; log.audio.push(c); return c; } };
  w.JitsiMeetExternalAPI = function (domain, opts) { log.jitsi.push(opts.configOverwrite); const h = {}; this.addEventListener = (e, f) => (h[e] = f); this.executeCommand = () => {}; this.dispose = () => {}; this.getNumberOfParticipants = () => 2; };
  w.eval(src);
  return { w, log };
}
const menu = (p, label) => {
  p.w.SR.more();
  const b = [...p.w.document.getElementById('srSheet').querySelectorAll('button')].find(x => x.textContent.includes(label));
  assert.ok(b, 'menu item: ' + label); b.click();
};
const isAudio = p => p.w.$('callStage').classList.contains('is-audio');

(async () => {
  for (const [starter, other] of [['mentor', 'mentee'], ['mentee', 'mentor']]) {
    serverMode = 'video';
    phones.mentor = boot(true); phones.mentee = boot(false);
    for (const p of [phones.mentor, phones.mentee]) { await p.w.joinSession('s1'); await sleep(20); p.w.SR.start(); await sleep(30); }
    const A = phones[starter], B = phones[other];
    menu(A, 'Switch to audio call'); await sleep(50);
    assert.ok(isAudio(A) && isAudio(B)); ok(`${starter}: video → audio moves both phones`);
    assert.ok(phones.mentor.w.$('jitsiContainer').textContent.includes('Warrior_2'));
    assert.ok(phones.mentee.w.$('jitsiContainer').textContent.includes('Shepherd_1')); ok('audio screen shows the other person\'s name');
    A.w.SR.mic(); assert.equal(A.log.audio.at(-1).muted, true);
    const bCalls = B.log.jitsi.length;
    menu(A, 'Use the video call instead'); await sleep(50);
    assert.ok(!isAudio(A) && !isAudio(B)); assert.ok(B.log.jitsi.length === bCalls + 1); ok(`${starter}: audio → video moves both phones`);
    assert.equal(A.log.jitsi.at(-1).startWithAudioMuted, true); ok('mute stays on after switching');
    assert.equal(B.log.jitsi.at(-1).startWithVideoMuted, true); ok('the other person\'s camera is not switched on for them');
    failSwitch = true; menu(A, 'Switch to audio call'); await sleep(30); failSwitch = false;
    assert.ok(!isAudio(A) && !isAudio(B) && A.log.toasts.at(-1).includes('Could not switch')); ok('failed switch leaves both on video with a message');
  }
  console.log('\nALL CALL SWITCH CHECKS PASSED'); process.exit(0);
})().catch(e => { console.error('FAIL:', e); process.exit(1); });
