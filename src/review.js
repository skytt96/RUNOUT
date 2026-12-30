/* RUNOUT — Album review: a structured short review for X, with the score card.
   Own overlay root (#arv-root), so closeModal() elsewhere can never wipe it:
   clicking outside does nothing, Esc/Close ask before discarding changes, and
   every keystroke is kept as a local draft in case RUNOUT closes unexpectedly.
   Loaded before the inline script: no page globals at load time. */

const ARV = window.ReviewCore;
const ARV_FIELDS = ['overall', 'detail', 'verdict', 'tags'];
const ARV_GUIDE = {
  overall: { label: 'Overall & sound', hint: '1–3 sentences · what it is, the genres, how it holds together, the vocals', max: 3, rows: 4,
    ph: 'Solid debut mini-album overall. Interesting mix of genres ranging from UK Garage to Soultronic. The vocals aren\'t the strongest, but fit the mood of each song.' },
  detail: { label: 'The detail', hint: '1–3 sentences · a standout track and why, or the one thing that does or doesn\'t work', max: 3, rows: 4, optional: true,
    ph: 'The title track is the sole standout to me. Really great dynamic progression from verse to pre-chorus to chorus.' },
  verdict: { label: 'Verdict', hint: 'One line · who it\'s for, or will you return to it', max: 1, rows: 2,
    ph: 'Works well as easy listening and a good mood booster.' },
  tags: { label: 'Hashtags', hint: 'Remembered per artist', max: 0, rows: 1, optional: true, ph: '#ARTIST #Album #Producer' }
};
const _arv = { albumId: null, base: null, card: null, cardBusy: false, draftT: null, keyH: null };

function arvKey(id) { return 'runout.reviewDraft.' + id; }
function arvReadDraft(id) { try { return JSON.parse(localStorage.getItem(arvKey(id)) || 'null'); } catch { return null; } }
function arvWriteDraft(id, fields) { try { localStorage.setItem(arvKey(id), JSON.stringify({ fields, at: Date.now() })); } catch {} }
function arvClearDraft(id) { try { localStorage.removeItem(arvKey(id)); } catch {} }
function arvAlbum() { return db.albums.find(a => a.id === _arv.albumId); }
function arvFields() {
  const o = {}; for (const k of ARV_FIELDS) o[k] = document.getElementById('arv-' + k)?.value ?? ''; return o;
}
function arvSame(a, b) { return ARV_FIELDS.every(k => String(a?.[k] || '').trim() === String(b?.[k] || '').trim()); }
function arvDirty() { return !!_arv.albumId && !arvSame(arvFields(), _arv.base); }
function arvMeta(al) { const a = getArtist(al.artistId); return { artist: a?.name || '', title: al.title, score: al.score }; }

// ─── Open / close ────────────────────────────────────────────────────────────
function openReview(albumId) {
  const al = db.albums.find(a => a.id === albumId); if (!al) return;
  const ar = getArtist(al.artistId);
  _arv.albumId = albumId; _arv.card = null;
  const saved = al.review || null;
  _arv.base = saved ? { ...saved } : { overall: '', detail: '', verdict: '', tags: ar?.reviewTags || ARV.defaultTags(ar?.name) };
  const draft = arvReadDraft(albumId);
  const offerDraft = draft && !arvSame(draft.fields, _arv.base);
  if (draft && !offerDraft) arvClearDraft(albumId);

  let root = document.getElementById('arv-root');
  if (!root) { root = document.createElement('div'); root.id = 'arv-root'; document.body.appendChild(root); }
  const tracks = db.tracks.filter(t => t.albumId === al.id).sort((x, y) => x.num - y.num);
  const top = [...tracks].filter(t => t.score != null).sort((x, y) => parseFloat(y.score) - parseFloat(x.score)).slice(0, 4);
  const field = k => {
    const g = ARV_GUIDE[k];
    const input = k === 'tags'
      ? `<input type="text" id="arv-tags" class="arv-input" placeholder="${esc(g.ph)}" value="${esc(_arv.base.tags || '')}" oninput="arvChanged()" autocomplete="off">`
      : `<textarea id="arv-${k}" class="arv-input" rows="${g.rows}" placeholder="${esc(g.ph)}" oninput="arvChanged()">${esc(_arv.base[k] || '')}</textarea>`;
    const picker = k === 'detail' && tracks.length ? `<div class="arv-picker"><span>Insert track</span>${top.map(t => `<button type="button" class="arv-chip" onclick="arvInsertTrack('${t.id}')">${esc(t.title)} <b data-band="${scoreBand(parseFloat(t.score))}">${fmtScore1(t.score)}</b></button>`).join('')}
        <select onchange="if(this.value){arvInsertTrack(this.value);this.value=''}"><option value="">All tracks…</option>${tracks.map(t => `<option value="${t.id}">${t.num}. ${esc(t.title)}</option>`).join('')}</select></div>` : '';
    return `<div class="arv-field"><div class="arv-label">${g.label}${g.optional ? ' <span>optional</span>' : ''}<em id="arv-n-${k}"></em></div>
      <div class="arv-hint">${g.hint}</div>${input}${picker}</div>`;
  };
  const avg = trackAvg(al.id);
  root.innerHTML = `<div class="modal-backdrop arv-backdrop"><div class="modal arv-modal" role="dialog" aria-label="Review">
    <div class="arv-head">
      <div><div class="arv-eyebrow">Review${saved?.savedAt ? ` · saved ${esc(new Date(saved.savedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }))}` : ''}</div>
        <div class="arv-title">${esc(ar?.name || '')} – ${esc(al.title)}</div></div>
      <button class="icon-btn" title="Close (Esc)" onclick="arvClose()"><i class="ti ti-x"></i></button>
    </div>
    ${offerDraft ? `<div class="arv-draft" id="arv-draft"><i class="ti ti-history"></i> Unsaved draft from ${esc(new Date(draft.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}.
      <button class="btn btn-sm" onclick="arvRestoreDraft()">Restore</button><button class="btn btn-sm btn-ghost" onclick="arvDropDraft()">Discard draft</button></div>` : ''}
    <div class="arv-body">
      <div class="arv-form">
        ${al.score == null ? `<div class="arv-noscore">No release score yet.${avg != null ? ` <button class="btn btn-sm" onclick="arvUseAvg()">Use track average ${avg.toFixed(2)}</button>` : ' Score the release first.'}</div>` : ''}
        ${field('overall')}${field('detail')}${field('verdict')}${field('tags')}
      </div>
      <div class="arv-side">
        <div class="arv-post">
          <div class="arv-post-hd"><span class="arv-avatar"><i class="ti ti-user"></i></span><b>you</b><span class="arv-post-meta">· preview</span></div>
          <div class="arv-post-text" id="arv-text"></div>
          <div class="arv-post-card" id="arv-card"><div class="search-loading">Building card…</div></div>
        </div>
        <div class="arv-count" id="arv-count"></div>
      </div>
    </div>
    <div class="arv-foot">
      <button class="btn" onclick="arvClose()">Close</button>
      <div class="arv-actions">
        <button class="btn btn-sm btn-ghost" onclick="arvCopyText()"><i class="ti ti-copy"></i> Copy text</button>
        <button class="btn btn-sm btn-ghost" onclick="arvCopyCard()"><i class="ti ti-photo"></i> Copy card</button>
        <button class="btn btn-sm btn-ghost" onclick="arvSaveCard()"><i class="ti ti-download"></i> Save card</button>
        <button class="btn btn-sm arv-x" onclick="arvOpenX()"><i class="ti ti-brand-x"></i> Open X</button>
        <button class="btn btn-sm btn-accent" onclick="arvSave()"><i class="ti ti-device-floppy"></i> Save</button>
      </div>
    </div>
  </div></div>`;
  // Esc: capture phase, before the app's global Esc → closeModal()
  if (!_arv.keyH) {
    _arv.keyH = e => {
      if (!_arv.albumId) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); arvClose(); }
      else if (e.key === 's' && e.ctrlKey && !e.shiftKey && !e.altKey) { e.preventDefault(); e.stopImmediatePropagation(); arvSave(); }
    };
    document.addEventListener('keydown', _arv.keyH, true);
  }
  arvRefresh();
  arvBuildCard();
  setTimeout(() => document.getElementById(saved ? 'arv-overall' : 'arv-overall')?.focus(), 30);
}
function arvTeardown() {
  const root = document.getElementById('arv-root'); if (root) root.innerHTML = '';
  _arv.albumId = null; _arv.base = null; _arv.card = null; clearTimeout(_arv.draftT);
}
function arvClose() {
  if (!_arv.albumId) return;
  if (arvDirty() && !confirm('Discard unsaved changes to this review?')) return;
  arvClearDraft(_arv.albumId);
  arvTeardown();
}
function arvRestoreDraft() {
  const d = arvReadDraft(_arv.albumId); if (!d) return;
  for (const k of ARV_FIELDS) { const el = document.getElementById('arv-' + k); if (el) el.value = d.fields[k] || ''; }
  document.getElementById('arv-draft')?.remove(); arvRefresh();
}
function arvDropDraft() { arvClearDraft(_arv.albumId); document.getElementById('arv-draft')?.remove(); }

// ─── Live preview ────────────────────────────────────────────────────────────
function arvChanged() {
  arvRefresh();
  clearTimeout(_arv.draftT);
  const id = _arv.albumId, f = arvFields();
  _arv.draftT = setTimeout(() => { if (id && !arvSame(f, _arv.base)) arvWriteDraft(id, f); else if (id) arvClearDraft(id); }, 300);
}
function arvText() { const al = arvAlbum(); return al ? ARV.compose(arvMeta(al), arvFields()) : ''; }
function arvRefresh() {
  const al = arvAlbum(); if (!al) return;
  const f = arvFields();
  for (const k of ['overall', 'detail', 'verdict']) {
    const n = ARV.sentences(f[k]), el = document.getElementById('arv-n-' + k);
    if (el) { el.textContent = n ? `${n} sentence${n !== 1 ? 's' : ''}` : ''; el.className = n > ARV_GUIDE[k].max ? 'over' : ''; }
  }
  const text = arvText(), fold = ARV.foldIndex(text), n = ARV.weighted(text);
  const fmt = s => esc(s).replace(/(^|\s)(#[\p{L}\p{N}_]+)/gu, '$1<span class="arv-tag">$2</span>');
  const el = document.getElementById('arv-text');
  if (el) el.innerHTML = fold < 0 ? fmt(text) : `${fmt(text.slice(0, fold))}<span class="arv-fold" title="X cuts the post here in the timeline">Show more</span><span class="arv-after">${fmt(text.slice(fold))}</span>`;
  const c = document.getElementById('arv-count');
  if (c) c.innerHTML = `${n} characters · ${fold < 0 ? 'shown in full in the timeline' : `<span class="arv-warn">"Show more" after ${ARV.FOLD}</span>`}`;
}
async function arvBuildCard() {
  const al = arvAlbum(); if (!al || _arv.cardBusy) return;
  _arv.cardBusy = true;
  const el = () => document.getElementById('arv-card');
  try {
    _arv.card = await buildShareCard(al, getArtist(al.artistId));
    if (el()) el().innerHTML = `<img src="${_arv.card}" alt="Score card">`;
  } catch (e) { if (el()) el().innerHTML = `<div class="search-loading">Could not build card: ${esc(e.message || 'unknown error')}</div>`; }
  _arv.cardBusy = false;
}
function arvInsertTrack(trackId) {
  const t = db.tracks.find(x => x.id === trackId), ta = document.getElementById('arv-detail'); if (!t || !ta) return;
  const s = ta.selectionStart ?? ta.value.length, e = ta.selectionEnd ?? s;
  ta.value = ta.value.slice(0, s) + t.title + ta.value.slice(e);
  ta.focus(); ta.selectionStart = ta.selectionEnd = s + t.title.length;
  arvChanged();
}
async function arvUseAvg() {
  const al = arvAlbum(); const avg = al && trackAvg(al.id); if (avg == null) return;
  al.score = parseFloat(avg.toFixed(2)); await saveDb();
  document.querySelector('.arv-noscore')?.remove();
  arvRefresh(); _arv.card = null; arvBuildCard();
  try { if (state.albumId === al.id) refreshView(); } catch {}
}

// ─── Actions ─────────────────────────────────────────────────────────────────
function arvMissing() {
  const f = arvFields(), miss = [];
  if (!f.overall.trim()) miss.push('Overall & sound'); if (!f.verdict.trim()) miss.push('Verdict');
  return miss;
}
async function arvSave() {
  const al = arvAlbum(); if (!al) return;
  const miss = arvMissing();
  if (miss.length) { toast(`Add ${miss.join(' and ')} first`); document.getElementById(miss[0] === 'Verdict' ? 'arv-verdict' : 'arv-overall')?.focus(); return; }
  const f = arvFields();
  al.review = { overall: f.overall.trim(), detail: f.detail.trim(), verdict: f.verdict.trim(), tags: ARV.normTags(f.tags), savedAt: new Date().toISOString(), createdAt: al.review?.createdAt || new Date().toISOString() };
  const ar = getArtist(al.artistId); if (ar && al.review.tags) ar.reviewTags = al.review.tags;
  await saveDb();
  _arv.base = { ...al.review };
  document.getElementById('arv-tags').value = al.review.tags;
  arvClearDraft(al.id); arvRefresh();
  const eb = document.querySelector('.arv-eyebrow'); if (eb) eb.textContent = 'Review · saved just now';
  toast('Review saved');
  try { if (state.albumId === al.id && !document.activeElement?.closest?.('#arv-root')) refreshView(); } catch {}
}
async function arvCopyText() { await window.api.copyText(arvText()); toast('Review text copied'); }
async function arvCopyCard() {
  if (!_arv.card) { await arvBuildCard(); if (!_arv.card) return; }
  const r = await window.api.copyImageToClipboard(_arv.card); toast(r.ok ? 'Score card copied' : (r.error || 'Copy failed'));
}
async function arvSaveCard() {
  const al = arvAlbum(); if (!al) return;
  if (!_arv.card) { await arvBuildCard(); if (!_arv.card) return; }
  const a = getArtist(al.artistId), safe = s => String(s || '').replace(/[^\w\- ]/g, '').trim().replace(/\s+/g, '-');
  const r = await window.api.saveImage(_arv.card, `runout-${safe(a?.name)}-${safe(al.title)}.png`.toLowerCase());
  if (r.ok) toast('Saved');
}
async function arvOpenX() {
  const miss = arvMissing();
  if (miss.length && !confirm(`${miss.join(' and ')} ${miss.length > 1 ? 'are' : 'is'} empty. Open X anyway?`)) return;
  if (!_arv.card) await arvBuildCard();
  if (_arv.card) await window.api.copyImageToClipboard(_arv.card);
  window.api.openExternal('https://x.com/intent/post?text=' + encodeURIComponent(arvText()));
  toast(_arv.card ? 'Opening X — the score card is on your clipboard, paste it with Ctrl+V' : 'Opening X', 5000);
}

// Album page bits
function arvButtonHtml(al) { return `<button class="btn btn-sm btn-ghost" onclick="openReview('${al.id}')" title="Write a short review for X"><i class="ti ti-writing"></i> ${al.review ? 'Review' : 'Write review'}</button>`; }
function arvMarkHtml(al) { return al.review?.savedAt ? `<span class="arv-mark" onclick="openReview('${al.id}')" title="Open your review"><i class="ti ti-writing"></i> reviewed</span>` : ''; }
