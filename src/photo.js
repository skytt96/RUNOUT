/* RUNOUT — photo editor for members: drag and zoom until the face sits right in the
   round thumbnail and the Bias Duel. The original is kept next to the cropped photo,
   so it can be adjusted again later. Crop maths live in members-core.js.
   Loaded before the app files: no page globals at load time. */

const PE_STAGE = 340;
let _pe = null;   // { img, w, h, crop, full, note, onSave, tok }

// Bigger versions of photos that came from the web
const peLarger = url => bigPhoto(url).replace(/(commons\.wikimedia\.org\/wiki\/Special:FilePath\/[^?]+)\?width=\d+/, '$1?width=1280');
const peFileUrl = file => file ? `${_bias.imgDir}/${file}?v=${Date.now()}` : '';

// opts: { title, src, file, crop, kept, image, note, duel, onSave(result) }; duel shows the
// square undimmed, since the stage is as large as a photo in the Bias Duel
// result: { thumb, full, crop } as JPEG data URLs; full is null when the kept original is unchanged
function photoEdit(opts) {
  if (!opts.src && !opts.file) return photoPick(f => photoEdit({ ...opts, file: f }));
  photoClose();
  _pe = { ...opts, img: null, tok: {} };
  const root = document.createElement('div'); root.id = 'photo-root';
  root.innerHTML = `<div class="modal-backdrop pe-back"><div class="modal pe" role="dialog" aria-label="Adjust photo">
    <div class="modal-title">${esc(opts.title || 'Adjust photo')}</div>
    <div class="pe-body">
      <div class="pe-stage${opts.duel ? ' as-duel' : ''}" id="pe-stage" tabindex="0" aria-label="Drag to move the photo, scroll to zoom"><div class="search-loading">Loading photo…</div></div>
      <div class="pe-side">
        <div class="pe-prev"><div class="pe-view round" data-size="92"></div><span>Thumbnail</span></div>
        <div class="pe-prev"><div class="pe-view" data-size="132"></div><span>Bias Duel</span></div>
      </div>
    </div>
    <div class="pe-zoom"><i class="ti ti-zoom-out"></i><input type="range" id="pe-zoom" min="0" max="100" value="0" aria-label="Zoom" oninput="peZoom(peFromSlider(this.value))"><i class="ti ti-zoom-in"></i>
      <button class="btn btn-sm btn-ghost" onclick="peReset()">Reset</button></div>
    <div class="pe-res" id="pe-res" aria-live="polite"></div>
    <div class="form-hint" id="pe-hint">Drag to move, scroll to zoom.</div>
    <div class="form-actions"><button class="btn" style="margin-right:auto" onclick="photoPick(peFile)"><i class="ti ti-photo"></i> Choose another photo</button>
      <button class="btn" onclick="photoClose()">Cancel</button><button class="btn btn-accent" id="pe-save" onclick="peSave()" disabled>Save</button></div>
  </div></div>`;
  document.body.appendChild(root);
  const st = document.getElementById('pe-stage');
  st.addEventListener('pointerdown', e => { if (!_pe?.img || e.button) return; st.setPointerCapture(e.pointerId); _pe.drag = [e.clientX, e.clientY]; st.classList.add('drag'); });
  st.addEventListener('pointermove', e => { if (!_pe?.drag) return; const [x, y] = _pe.drag; _pe.drag = [e.clientX, e.clientY]; peMove(e.clientX - x, e.clientY - y); });
  for (const t of ['pointerup', 'pointercancel']) st.addEventListener(t, () => { if (_pe) _pe.drag = null; st.classList.remove('drag'); });
  st.addEventListener('wheel', e => { e.preventDefault(); if (!_pe?.img) return; const r = st.getBoundingClientRect(); peZoom(_pe.crop.z * Math.exp(-e.deltaY * 0.0015), (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height); }, { passive: false });
  root.addEventListener('dragover', e => e.preventDefault());
  root.addEventListener('drop', e => { e.preventDefault(); const f = [...e.dataTransfer.files].find(x => /^image\//.test(x.type)); if (f) peFile(f); });
  st.focus({ preventScroll: true });
  if (opts.file) peFile(opts.file); else peLoadUrl(opts.src);
}
function photoClose() { _pe = null; document.getElementById('photo-root')?.remove(); }
function photoPick(cb) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
  inp.onchange = () => inp.files[0] && cb(inp.files[0]);
  inp.click();
}

// ─── Loading ─────────────────────────────────────────────────────────────────
async function peLoadUrl(url) {
  const P = _pe, tok = P.tok = {};
  let data = /^data:/.test(url) ? url : null;
  for (const u of data ? [] : new Set([peLarger(url), url])) { try { const r = await window.api.fetchImageAsDataUrl(u); if (r.ok) { data = r.dataUrl; break; } } catch {} }
  if (_pe !== P || P.tok !== tok) return;   // closed, or another photo was chosen meanwhile
  if (!data && P.image) { P.crop = null; P.kept = false; const u = P.image; P.image = null; return peLoadUrl(u); }   // the original is gone: use the cropped one
  if (!data) return peFail();
  peShow(data, P.crop, P.kept);
}
function peFile(file) {
  if (!_pe) return;
  const P = _pe, tok = P.tok = {}, fr = new FileReader();
  fr.onload = () => { if (_pe === P && P.tok === tok) { P.note = ''; peShow(fr.result, null, false); } };
  fr.onerror = () => { if (_pe === P) peFail(); };
  fr.readAsDataURL(file);
}
async function peShow(data, crop, kept) {
  const P = _pe, tok = P.tok; let img;
  try { img = await loadImage(data); } catch { if (_pe === P) peFail(); return; }
  if (_pe !== P || P.tok !== tok) return;
  P.full = null;
  if (!kept) P.full = peDraw(img, 0, 0, img.width, img.height, Math.min(1, 1600 / Math.max(img.width, img.height)));
  Object.assign(P, { img, w: img.width, h: img.height, crop: crop || MC.defaultCrop(img.width, img.height) });
  document.getElementById('pe-stage').innerHTML = `<img src="${data}" alt="" draggable="false"><div class="pe-ring"></div>`;
  document.querySelectorAll('.pe-view').forEach(v => { v.innerHTML = `<img src="${data}" alt="">`; });
  document.getElementById('pe-save').disabled = false;
  peRender();
}
function peFail() {
  if (_pe.img) return toast('That file couldn\'t be opened as an image');
  document.getElementById('pe-stage').innerHTML = '<div class="search-loading">This photo couldn\'t be loaded.<br>Choose one from your PC instead.</div>';
}
function peDraw(img, sx, sy, w, h, scale) {
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * scale)); c.height = Math.max(1, Math.round(h * scale));
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.fillStyle = '#1A1C1E'; x.fillRect(0, 0, c.width, c.height);
  x.drawImage(img, sx, sy, w, h, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.9);
}

// ─── Moving and zooming ──────────────────────────────────────────────────────
const peFromSlider = v => Math.pow(MC.MAX_ZOOM, v / 100), peToSlider = z => Math.log(z) / Math.log(MC.MAX_ZOOM) * 100;
function peSet(sx, sy, s, z) { const P = _pe; P.crop = MC.cropAt(P.w, P.h, sx, sy, s, z); peRender(); }
function peMove(dx, dy) { const P = _pe, b = MC.cropBox(P.w, P.h, P.crop), k = b.s / PE_STAGE; peSet(b.sx - dx * k, b.sy - dy * k, b.s, P.crop.z); }
// fx, fy: the point that stays still, as a fraction of the square (the middle by default)
function peZoom(z, fx = .5, fy = .5) {
  const P = _pe; if (!P?.img) return;
  z = Math.min(MC.MAX_ZOOM, Math.max(1, z));
  const b = MC.cropBox(P.w, P.h, P.crop), s = Math.min(P.w, P.h) / z;
  peSet(b.sx + (b.s - s) * fx, b.sy + (b.s - s) * fy, s, z);
}
function peReset() { if (_pe?.img) { _pe.crop = MC.defaultCrop(_pe.w, _pe.h); peRender(); } }
function peRender() {
  const P = _pe, b = MC.cropBox(P.w, P.h, P.crop);
  const place = (img, size) => { const k = size / b.s; img.style.cssText = `width:${P.w * k}px;height:${P.h * k}px;transform:translate(${-b.sx * k}px,${-b.sy * k}px)`; };
  place(document.querySelector('#pe-stage img'), PE_STAGE);
  document.querySelectorAll('.pe-view').forEach(v => place(v.firstElementChild, +v.dataset.size));
  document.getElementById('pe-zoom').value = peToSlider(P.crop.z);
  document.getElementById('pe-hint').textContent = P.note || 'Drag to move, scroll to zoom.';
  // Pixels in the square against what a duel photo needs on this screen
  const px = Math.round(b.s), need = Math.round(PE_STAGE * (window.devicePixelRatio || 1)), q = px >= need ? 'good' : px >= need * .65 ? 'ok' : 'low';
  const res = document.getElementById('pe-res'); res.className = 'pe-res ' + q;
  res.innerHTML = `<b>${px} × ${px} px</b> ${{ good: 'enough pixels for the Bias Duel', ok: 'slightly soft in the Bias Duel', low: 'blurry in the Bias Duel' }[q]}${q === 'good' ? '' : `, which needs about ${need}`}`;
}
async function peSave() {
  const P = _pe; if (!P?.img || P.saving) return;
  P.saving = true;
  const b = MC.cropBox(P.w, P.h, P.crop), size = Math.min(640, Math.max(320, Math.round(b.s)));
  const res = { thumb: peDraw(P.img, b.sx, b.sy, b.s, b.s, size / b.s), full: P.full, crop: P.crop };
  try { if (await P.onSave(res) !== false && _pe === P) photoClose(); } finally { P.saving = false; }
}
// Keys and paste belong to the editor while it is open
document.addEventListener('keydown', e => {
  if (!_pe) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); return photoClose(); }
  if (!_pe.img || e.target.id !== 'pe-stage') return;
  const d = { ArrowLeft: [6, 0], ArrowRight: [-6, 0], ArrowUp: [0, 6], ArrowDown: [0, -6] }[e.key];
  if (d) { e.preventDefault(); peMove(...d); }
  else if (e.key === '+' || e.key === '-') { e.preventDefault(); peZoom(_pe.crop.z * (e.key === '+' ? 1.08 : 1 / 1.08)); }
}, true);
document.addEventListener('paste', e => { if (!_pe) return; const f = [...(e.clipboardData?.files || [])].find(x => /^image\//.test(x.type)); if (f) { e.preventDefault(); peFile(f); } });

// ─── Members ─────────────────────────────────────────────────────────────────
// What the editor needs to reopen a member's photo. Photos added before 1.4.0 were
// cropped for good when they were picked, so there is nothing outside the square.
function photoOf(m) {
  if (!m?.image) return {};
  if (m.photoFile) return { src: peFileUrl(m.photoFile), crop: m.photoCrop, kept: true, image: m.image };
  return { src: m.image, note: m.imageFile ? 'This photo was already cropped when you added it. To get more room around the face, choose the original again.' : '' };
}
// Writes the files; a member's own files are reused, so adjusting leaves nothing behind
async function photoStore(res, m) {
  const id = f => f ? f.replace(/\.jpg$/, '') : uid(), out = { photoCrop: res.crop };
  if (res.full) { const r = await window.api.membersSaveImage(id(m?.photoFile), res.full); if (!r.ok) return null; out.photoFile = r.file; }
  const r = await window.api.membersSaveImage(id(m?.imageFile), res.thumb); if (!r.ok) return null;
  return { ...out, image: r.url, imageFile: r.file };
}
// From a photo on the artist page or in the Bias Duel list: saved straight away
function memberPhoto(artistId, memberId, file, after) {
  const m = getMember(artistId, memberId); if (!m) return;
  photoEdit({ title: m.name, duel: !!after, ...(file ? { file } : photoOf(m)), onSave: async res => {
    const p = await photoStore(res, m); if (!p) { toast('Couldn\'t save the photo'); return false; }
    Object.assign(m, p); await saveDb(); render(); after?.();
  } });
}
// In the Edit member dialog: written when the dialog is saved
let _mPhoto = null;   // { res, at }: the edited photo, and the URL field's text at that time
function memberFormPhoto(m, file) {
  const inp = document.getElementById('f-mimage'), url = inp.value.trim(), pend = _mPhoto && _mPhoto.at === url ? _mPhoto.res : null;
  const from = file ? { file } : pend ? { src: pend.full || photoOf(m).src, crop: pend.crop, kept: !pend.full } : m && url === (m.image || '') ? photoOf(m) : { src: url };
  photoEdit({ title: document.getElementById('f-mname').value.trim() || 'Photo', ...from, onSave: res => {
    _mPhoto = { res, at: url };
    const pv = document.getElementById('f-mphoto-pv'); if (pv) pv.innerHTML = `<img src="${res.thumb}" alt="">`;
  } });
}
async function memberPhotoFields(m) {
  const url = document.getElementById('f-mimage').value.trim();
  if (_mPhoto && _mPhoto.at === url) { const p = await photoStore(_mPhoto.res, m); if (!p) toast('Couldn\'t save the photo'); return p; }
  if (m && url === (m.image || '')) return {};
  return { image: url, imageFile: '', photoFile: '', photoCrop: null };
}
