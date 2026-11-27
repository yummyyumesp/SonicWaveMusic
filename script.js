'use strict';
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const FREQ = [60, 150, 400, 1000, 2400, 6000, 15000], LBL = ['60 Hz', '150 Hz', '400 Hz', '1 kHz', '2.4 kHz', '6 kHz', '15 kHz'];
const PRE = {
  Flat: [0, 0, 0, 0, 0, 0, 0], 'Bass Boost': [7, 5, 2, 0, 0, 0, 0], 'Treble Boost': [0, 0, 0, 0, 2, 5, 7],
  Rock: [5, 3, -2, -3, 1, 4, 5], Pop: [-1, 2, 4, 4, 2, -1, -2], Classical: [4, 3, 0, 0, 0, 2, 4],
  Electronic: [5, 4, 0, -2, 2, 4, 5], Vocal: [-2, -1, 2, 5, 4, 1, -1]
};
let saved = {}; try { saved = JSON.parse(localStorage.ss || '{}'); } catch {}
const cfg = { eq: [0, 0, 0, 0, 0, 0, 0], pre: 0, accent: '#3b82f6', sens: 1.2, mode: 'bars', ...saved };
const persist = () => { try { localStorage.ss = JSON.stringify(cfg); } catch {} };
const audio = new Audio(); audio.preload = 'auto';
let tracks = [], cur = null, view = 'home', shuffle = false, repeat = false, url = null, seeking = false;
let ctx, an, pre, filters = [], fd, td;

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = s => isFinite(s) ? Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0') : '0:00';
const hue = id => [...id].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
const art = t => t ? `linear-gradient(135deg,hsl(${hue(t.id)} 70% 45%),hsl(${(hue(t.id) + 60) % 360} 60% 25%))` : 'linear-gradient(135deg,#1e293b,#0f172a)';
let toastT; const toast = m => { const e = $('#toast'); e.textContent = m; e.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('show'), 2600); };

/* ---------- IndexedDB (imported audio blobs survive reloads) ---------- */
const dbp = new Promise((res, rej) => {
  const q = indexedDB.open('sonicspace', 1);
  q.onupgradeneeded = () => q.result.createObjectStore('t', { keyPath: 'id' });
  q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
});
const tx = async (mode, fn) => { const d = await dbp; return new Promise((res, rej) => { const r = fn(d.transaction('t', mode).objectStore('t')); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); };
const put = t => tx('readwrite', s => s.put(t)).catch(() => toast('Could not save to local storage'));

/* ---------- Library ---------- */
async function add(files) {
  let n = 0;
  for (const f of files) {
    if (!f.type.startsWith('audio/') && !/\.(mp3|wav|ogg|m4a)$/i.test(f.name)) continue;
    const base = f.name.replace(/\.[^.]+$/, ''), p = base.split(' - ');
    const t = { id: crypto.randomUUID(), title: p.length > 1 ? p.slice(1).join(' - ') : base, artist: p.length > 1 ? p[0] : 'Unknown artist', album: 'Local import', fav: false, played: 0, blob: f };
    tracks.push(t); await put(t); n++;
  }
  toast(n ? `Imported ${n} track${n > 1 ? 's' : ''}` : 'No supported audio files found');
  render();
}
const byId = id => tracks.find(t => t.id === id);

/* ---------- Audio graph ---------- */
function initAudio() {
  if (ctx) return;
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  const src = ctx.createMediaElementSource(audio);
  pre = ctx.createGain(); pre.gain.value = 10 ** (cfg.pre / 20);
  filters = FREQ.map((f, i) => { const b = ctx.createBiquadFilter(); b.type = i === 0 ? 'lowshelf' : i === 6 ? 'highshelf' : 'peaking'; b.frequency.value = f; b.Q.value = 1; b.gain.value = cfg.eq[i]; return b; });
  an = ctx.createAnalyser(); an.fftSize = 2048; an.smoothingTimeConstant = .8;
  fd = new Uint8Array(an.frequencyBinCount); td = new Uint8Array(an.fftSize);
  [src, pre, ...filters, an].reduce((a, b) => (a.connect(b), b));
  an.connect(ctx.destination);
}

/* ---------- Playback ---------- */
function play(id) {
  const t = byId(id); if (!t) return;
  cur = id;
  if (url) URL.revokeObjectURL(url);
  url = URL.createObjectURL(t.blob); audio.src = url;
  initAudio(); ctx.resume();
  audio.play().catch(() => toast('This file could not be played in your browser'));
  t.played = Date.now(); put(t); ui();
}
function step(dir, auto) {
  if (!tracks.length) return;
  if (auto && repeat) { audio.currentTime = 0; return audio.play(); }
  const i = tracks.findIndex(t => t.id === cur);
  let n;
  if (shuffle && tracks.length > 1) { do { n = Math.floor(Math.random() * tracks.length); } while (n === i); }
  else n = (i + dir + tracks.length) % tracks.length;
  play(tracks[n].id);
}
const toggle = () => { if (cur === null) return tracks[0] ? play(tracks[0].id) : toast('Import some music first'); audio.paused ? (ctx.resume(), audio.play()) : audio.pause(); };
audio.onended = () => step(1, true);
audio.onerror = () => { if (cur) toast('Unsupported or missing audio file'); };
audio.onplay = audio.onpause = () => { $('#pp').textContent = audio.paused ? '▶' : '⏸'; $('#pp').setAttribute('aria-label', audio.paused ? 'Play' : 'Pause'); };
audio.ontimeupdate = () => { if (seeking) return; $('#cur').textContent = fmt(audio.currentTime); $('#seek').value = audio.duration ? audio.currentTime / audio.duration * 1000 : 0; };
audio.onloadedmetadata = () => $('#dur').textContent = fmt(audio.duration);
audio.onvolumechange = () => $('#mute').textContent = audio.muted || !audio.volume ? '🔇' : '🔊';

function ui() {
  const t = byId(cur);
  $('#pTitle').textContent = t ? t.title : 'Nothing playing';
  $('#pArtist').textContent = t ? t.artist : 'Import music to start';
  $('#pArt').style.background = art(t);
  $('#pFav').textContent = t && t.fav ? '♥' : '♡';
  $$('.row').forEach(r => r.classList.toggle('cur', r.dataset.id === cur));
  if ('mediaSession' in navigator && t) navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist, album: t.album });
}
function fav(id) { const t = byId(id); if (!t) return; t.fav = !t.fav; put(t); ui(); if (view === 'favs') render(); else $$(`[data-f="${id}"]`).forEach(b => b.textContent = t.fav ? '♥' : '♡'); }

/* ---------- Views ---------- */
const row = t => `<div class="row" data-id="${t.id}" tabindex="0"><div class="art" style="background:${art(t)}"></div><div class="meta"><b>${esc(t.title)}</b><small>${esc(t.artist)} · ${esc(t.album)}</small></div><button data-f="${t.id}" aria-label="Favorite">${t.fav ? '♥' : '♡'}</button><button data-d="${t.id}" aria-label="Remove track">✕</button></div>`;
const emptyBox = m => `<div class="empty"><p>${m}</p><p><small>Drag and drop audio files here, or use Import. MP3, WAV, OGG and M4A (where your browser supports it).</small></p></div>`;
function render() {
  const q = $('#q').value.trim().toLowerCase(); let h = '';
  const recent = () => tracks.filter(t => t.played).sort((a, b) => b.played - a.played);
  if (q) {
    const r = tracks.filter(t => [t.title, t.artist, t.album].some(x => x.toLowerCase().includes(q)));
    h = `<h2>Results for “${esc(q)}”</h2>` + (r.length ? r.map(row).join('') : emptyBox('No tracks match your search.'));
  } else if (view === 'favs') { const r = tracks.filter(t => t.fav); h = '<h2>Favorites</h2>' + (r.length ? r.map(row).join('') : emptyBox('No favorites yet. Tap ♡ on a track.')); }
  else if (view === 'recent') { const r = recent(); h = '<h2>Recently Played</h2>' + (r.length ? r.map(row).join('') : emptyBox('Nothing played yet.')); }
  else if (view === 'library') h = `<h2>My Library</h2><small>${tracks.length} track${tracks.length === 1 ? '' : 's'}</small>` + (tracks.length ? tracks.map(row).join('') : emptyBox('Your library is empty.'));
  else {
    const hr = new Date().getHours(), g = hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
    h = `<h2>${g}</h2>`;
    if (!tracks.length) h += emptyBox('Welcome to SonicSpace. Import your own music to begin.');
    else { const r = recent().slice(0, 5); if (r.length) h += '<h3>Recently played</h3>' + r.map(row).join(''); h += `<h3>Library (${tracks.length})</h3>` + tracks.map(row).join(''); }
  }
  $('#list').innerHTML = h; ui();
}
function show(v) {
  view = v; $('#q').value = '';
  $$('nav button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  const key = ['viz', 'eq', 'set'].includes(v) ? v : 'list';
  $$('.view').forEach(s => s.hidden = s.id !== key);
  $('#side').classList.remove('open');
  if (key === 'list') render();
}

/* ---------- Equalizer ---------- */
function buildEq() {
  $('#eq').innerHTML = '<h2>Equalizer</h2><div class="pre">' + Object.keys(PRE).map(k => `<button data-p="${k}">${k}</button>`).join('') + '<button id="rst">Reset</button></div>' +
    `<div class="band"><span>Preamp</span><input type="range" min="-12" max="12" step="0.5" value="${cfg.pre}" data-pre><output>${cfg.pre} dB</output></div>` +
    FREQ.map((f, i) => `<div class="band"><span>${LBL[i]}</span><input type="range" min="-12" max="12" step="0.5" value="${cfg.eq[i]}" data-b="${i}" aria-label="${LBL[i]}"><output>${cfg.eq[i]} dB</output></div>`).join('') +
    '<p><small>Bass and treble are the 60 Hz and 15 kHz shelf bands. Changes apply to live playback.</small></p>';
}
function setBand(i, v) { cfg.eq[i] = v; if (filters[i]) filters[i].gain.value = v; persist(); }
$('#eq').addEventListener('input', e => {
  const t = e.target, o = t.nextElementSibling;
  if (t.dataset.b !== undefined) setBand(+t.dataset.b, +t.value);
  else if (t.dataset.pre !== undefined) { cfg.pre = +t.value; if (pre) pre.gain.value = 10 ** (cfg.pre / 20); persist(); }
  if (o) o.textContent = t.value + ' dB';
});
$('#eq').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.p) PRE[b.dataset.p].forEach((v, i) => setBand(i, v));
  else if (b.id === 'rst') { PRE.Flat.forEach((v, i) => setBand(i, v)); cfg.pre = 0; if (pre) pre.gain.value = 1; persist(); }
  else return;
  buildEq();
});

/* ---------- Visualizer (real analyser data only) ---------- */
function draw() {
  const c = $('#cv'), g = c.getContext('2d'), d = devicePixelRatio || 1;
  const w = c.width = c.clientWidth * d, h = c.height = c.clientHeight * d, k = cfg.sens;
  an.getByteFrequencyData(fd); an.getByteTimeDomainData(td);
  const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, cfg.accent); gr.addColorStop(1, '#8b5cf6');
  g.fillStyle = g.strokeStyle = gr; g.lineWidth = 2 * d; g.shadowColor = cfg.accent; g.shadowBlur = 8 * d;
  if (cfg.mode === 'bars') {
    const n = 64, bw = w / n;
    for (let i = 0; i < n; i++) { const v = Math.min(1, fd[Math.floor((i / n) ** 1.6 * 400)] / 255 * k), bh = v * h * .92; g.fillRect(i * bw + bw * .15, h - bh, bw * .7, bh); }
  } else if (cfg.mode === 'circle') {
    const n = 120, cx = w / 2, cy = h / 2, r = Math.min(w, h) * .22, t = byId(cur);
    g.lineWidth = 3 * d;
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2 - Math.PI / 2, v = Math.min(1, fd[Math.floor(i / n * 300)] / 255 * k), l = v * r * 1.1 + 2 * d;
      g.beginPath(); g.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); g.lineTo(cx + Math.cos(a) * (r + l), cy + Math.sin(a) * (r + l)); g.stroke();
    }
    g.shadowBlur = 0; g.fillStyle = t ? `hsl(${hue(t.id)} 60% 40%)` : '#1e293b'; g.beginPath(); g.arc(cx, cy, r * .9, 0, 7); g.fill();
  } else {
    g.beginPath();
    for (let i = 0; i < td.length; i++) { const x = i / td.length * w, y = h / 2 + (td[i] - 128) / 128 * h * .4 * k; i ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke();
  }
}
(function loop() { requestAnimationFrame(loop); if (view === 'viz' && an && !audio.paused && !document.hidden) draw(); })();

/* ---------- Events ---------- */
$('#list').addEventListener('click', e => {
  const f = e.target.closest('[data-f]'), d = e.target.closest('[data-d]'), r = e.target.closest('.row');
  if (f) return fav(f.dataset.f);
  if (d) { const id = d.dataset.d; if (id === cur) { audio.pause(); audio.removeAttribute('src'); cur = null; } tracks = tracks.filter(t => t.id !== id); tx('readwrite', s => s.delete(id)); return render(); }
  if (r) play(r.dataset.id);
});
$('#list').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.classList.contains('row')) play(e.target.dataset.id); });
$$('nav button').forEach(b => b.onclick = () => show(b.dataset.v));
$('#menu').onclick = () => $('#side').classList.toggle('open');
$('#imp').onclick = () => $('#file').click();
$('#file').onchange = e => { add(e.target.files); e.target.value = ''; };
$('#q').oninput = () => { if (view === 'viz' || view === 'eq' || view === 'set') { const v = $('#q').value; show('library'); $('#q').value = v; } render(); };
$('#pp').onclick = toggle; $('#next').onclick = () => step(1); $('#prev').onclick = () => audio.currentTime > 3 ? audio.currentTime = 0 : step(-1);
$('#shuf').onclick = e => { shuffle = !shuffle; e.currentTarget.setAttribute('aria-pressed', shuffle); };
$('#rep').onclick = e => { repeat = !repeat; e.currentTarget.setAttribute('aria-pressed', repeat); };
$('#pFav').onclick = () => fav(cur);
$('#seek').oninput = e => { seeking = true; $('#cur').textContent = fmt(e.target.value / 1000 * audio.duration); };
$('#seek').onchange = e => { if (audio.duration) audio.currentTime = e.target.value / 1000 * audio.duration; seeking = false; };
$('#vol').oninput = e => { audio.volume = +e.target.value; audio.muted = false; };
$('#mute').onclick = () => audio.muted = !audio.muted;
$('#mode').onchange = e => { cfg.mode = e.target.value; persist(); };
$('#sens').oninput = e => { cfg.sens = +e.target.value; persist(); };
$('#fs').onclick = () => document.fullscreenElement ? document.exitFullscreen() : $('#viz').requestFullscreen?.().catch(() => toast('Fullscreen not available'));
$('#accent').oninput = e => { cfg.accent = e.target.value; document.documentElement.style.setProperty('--a', cfg.accent); persist(); };
$('#clear').onclick = async () => { if (!confirm('Remove all imported tracks from this browser?')) return; audio.pause(); audio.removeAttribute('src'); cur = null; tracks = []; await tx('readwrite', s => s.clear()); toast('Library cleared'); show('home'); };
['dragenter', 'dragover'].forEach(n => addEventListener(n, e => { e.preventDefault(); document.body.classList.add('drag'); }));
['dragleave', 'drop'].forEach(n => addEventListener(n, e => { e.preventDefault(); document.body.classList.remove('drag'); }));
addEventListener('drop', e => add(e.dataTransfer.files));
addEventListener('keydown', e => { if (e.code === 'Space' && !/INPUT|SELECT|BUTTON/.test(e.target.tagName)) { e.preventDefault(); toggle(); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden && ctx && !audio.paused) ctx.resume(); });

/* ---------- Init ---------- */
document.documentElement.style.setProperty('--a', cfg.accent);
$('#accent').value = cfg.accent; $('#sens').value = cfg.sens; $('#mode').value = cfg.mode;
buildEq();
tx('readonly', s => s.getAll()).then(r => { tracks = r; render(); }).catch(() => { toast('Local storage unavailable: imports will not persist'); render(); });
