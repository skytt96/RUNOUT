/* RUNOUT — catalogue search, linking and discography sync. Classic script: shares globals with the other files. */
// ─── Spotify ──────────────────────────────────────────────────────────────────
let _selectedSpotifyAlbum=null;

async function searchSpotify(){
  const q=document.getElementById('f-spotify-q').value.trim(); if(!q) return;
  const el=document.getElementById('spotify-results');
  el.innerHTML=`<div class="search-loading">Searching...</div>`; _selectedSpotifyAlbum=null;
  const r=await window.api.spotifySearchAlbum(q);
  if(!r.ok){ el.innerHTML=`<div class="search-loading">${esc(r.error||'Search failed')}</div>`; return; }
  const res=r.data;
  if(!res.length){ el.innerHTML=`<div class="search-loading">No results.</div>`; return; }
  el.innerHTML=`<div class="spotify-results">`+res.map(x=>`
    <div class="spotify-result" onclick="selectSpotifyAlbum('${x.spotifyId}',this)">
      <div class="sr-thumb">${x.coverMd?`<img src="${esc(x.coverMd)}" alt="">`:'<i class="ti ti-vinyl"></i>'}</div>
      <div class="sr-info"><div class="sr-title">${esc(x.title)}</div>
      <div class="sr-meta">${esc(x.artist)} · ${esc(x.year)} · <span class="type-pill tp-${esc(typeLabel(x.type))}">${esc(typeLabel(x.type))}</span>${x.totalTracks?` · ${x.totalTracks} tracks`:''}</div></div>
    </div>`).join('')+`</div>`;
}

async function selectSpotifyAlbum(sid,el){
  document.querySelectorAll('.spotify-result').forEach(r=>{ r.classList.remove('selected'); r.querySelector('.sr-check')?.remove(); });
  el.classList.add('selected'); el.insertAdjacentHTML('beforeend','<i class="ti ti-check sr-check"></i>');
  const r=await window.api.spotifyGetAlbum(sid);
  if(!r.ok){ toast(r.error||'Could not fetch release details'); return; }
  const d=r.data;
  _selectedSpotifyAlbum=d;
  const t=document.getElementById('f-title'); if(t) t.value=d.title;
  const y=document.getElementById('f-year'); if(y) y.value=d.year||'';
  const c=document.getElementById('f-cover'); if(c) c.value=d.cover||'';
  const ty=document.getElementById('f-type'); if(ty) ty.value=d.type;
  toast(`Pulled: ${d.title} — ${d.tracks.length} tracks ready`);
}

async function applySpotifyLink(albumId){
  if(!_selectedSpotifyAlbum){ toast('Pick a result first'); return; }
  const al=db.albums.find(x=>x.id===albumId); if(!al) return;
  al.spotifyUri=_selectedSpotifyAlbum.spotifyUri;
  al.spotifyUrl=_selectedSpotifyAlbum.spotifyUrl;
  al.spotifyId=_selectedSpotifyAlbum.spotifyId;
  if(!al.cover) al.cover=_selectedSpotifyAlbum.cover||'';
  if(!al.releaseDate) al.releaseDate=_selectedSpotifyAlbum.releaseDate||null;
  let linked=0;
  _selectedSpotifyAlbum.tracks.forEach(st=>{
    const ex=db.tracks.find(t=>t.albumId===albumId&&t.num===st.num);
    if(ex){ ex.spotifyUri=st.spotifyUri; ex.spotifyUrl=st.spotifyUrl; ex.spotifyId=st.spotifyId; if(!ex.durationMs) ex.durationMs=st.durationMs; linked++; }
  });
  _selectedSpotifyAlbum=null;
  await saveDb(); closeModal(); render();
  toast(`Linked${linked?` · ${linked} track${linked!==1?'s':''} updated`:''}`);
}

let _artistSearchSeq=0;
async function searchArtist(){
  const q=document.getElementById('f-artist-q').value.trim(); if(!q) return;
  const el=document.getElementById('artist-results');
  const seq=++_artistSearchSeq;
  el.innerHTML=`<div class="search-loading">Searching...</div>`;
  const r=await window.api.spotifySearchArtist(q);
  if(seq!==_artistSearchSeq||!document.getElementById('artist-results')) return; // a newer search is on its way
  if(!r.ok){ el.innerHTML=`<div class="search-loading">${esc(r.error||'Search failed')}</div>`; return; }
  const res=r.data;
  if(!res.length){ el.innerHTML=`<div class="search-loading">No results.</div>`; return; }
  window._artistResults=res;
  el.innerHTML=`<div class="spotify-results">`+res.map(x=>`
    <div class="spotify-result" data-sid="${x.spotifyId}" onclick="selectArtistImage('${esc(x.imageMd||x.image||'')}','${esc((x.genres||[]).slice(0,3).join('|'))}','${x.spotifyId}','${esc(x.spotifyUri)}',this)">
      <div class="sr-thumb round">${x.imageMd?`<img src="${esc(x.imageMd)}" alt="">`:'<i class="ti ti-user"></i>'}</div>
      <div class="sr-info"><div class="sr-title">${esc(x.name)}</div>
      <div class="sr-meta">${x.followers?x.followers.toLocaleString()+' followers':''}${(x.genres||[]).length?' · '+esc(x.genres.slice(0,2).join(', ')):''}</div></div>
    </div>`).join('')+`</div>`;
}

let _selectedArtistSpotify=null;

function selectArtistImage(url,genresStr,spotifyId,spotifyUri,el){
  document.querySelectorAll('.spotify-result').forEach(r=>{ r.classList.remove('selected'); r.querySelector('.sr-check')?.remove(); });
  el.classList.add('selected'); el.insertAdjacentHTML('beforeend','<i class="ti ti-check sr-check"></i>');
  _selectedArtistSpotify={ spotifyId, spotifyUri };
  const inp=document.getElementById('f-image');
  if(inp&&url){ inp.value=url; }
  const genres=(genresStr||'').split('|').filter(Boolean);
  let added=0;
  genres.map(snapTag).forEach(g=>{ if(!_pickedTags.some(x=>NpCore.normName(x)===NpCore.normName(g))){ _pickedTags.push(g); added++; } });
  renderTagPicks();
  // Add artist dialog: fill the name, and suggest debut = earliest release year
  const x=(window._artistResults||[]).find(r=>r.spotifyId===spotifyId);
  const nameEl=document.getElementById('f-name');
  if(nameEl&&x&&(!nameEl.value.trim()||nameEl.dataset.auto==='1')){ nameEl.value=x.name; nameEl.dataset.auto='1'; }
  const debutEl=document.getElementById('f-debut');
  if(debutEl&&!debutEl.value){
    window.api.spotifyArtistAlbums(spotifyId).then(r=>{
      const ys=r?.ok?(r.data.main||[]).map(a=>parseInt(a.year)).filter(Boolean):[];
      if(ys.length&&!debutEl.value&&_selectedArtistSpotify?.spotifyId===spotifyId){ debutEl.value=Math.min(...ys); debutEl.title='Year of their earliest release'; }
    }).catch(()=>{});
  }
  toast(`Linked${added?` · ${added} genre tag${added!==1?'s':''} added`:''}`);
}
// Add artist dialog: search Spotify while typing (in the search box, or the name box while the search box is untouched)
let _artistSearchT=null;
function artistSearchAsYouType(fromName){
  const q=document.getElementById('f-artist-q'); if(!q) return;
  if(fromName){
    const nameEl=document.getElementById('f-name'); nameEl.dataset.auto='0';
    if(q.dataset.touched==='1') return;
    q.value=nameEl.value;
  } else q.dataset.touched=q.value.trim()?'1':'0';
  clearTimeout(_artistSearchT);
  if(q.value.trim().length<2){ const r=document.getElementById('artist-results'); if(r) r.innerHTML=''; return; }
  _artistSearchT=setTimeout(searchArtist,450);
}

// ─── Artist linking + discography sync ────────────────────────────────────────
async function applyArtistLink(artistId){
  if(!_selectedArtistSpotify){ toast('Pick a result first'); return; }
  const a=getArtist(artistId); if(!a) return;
  a.spotifyId=_selectedArtistSpotify.spotifyId;
  a.spotifyUri=_selectedArtistSpotify.spotifyUri;
  const img=document.getElementById('f-image')?.value.trim();
  if(img&&!a.image) a.image=img;
  _selectedArtistSpotify=null;
  await saveDb(); closeModal();
  document.getElementById('artist-tab-content')?.remove();
  render();
  toast('Artist linked — sync available');
}

let _syncData={ main:[], appearsOn:[], picked:new Set(), artistId:null };

function normTitle(s){ return String(s||'').toLowerCase().replace(/[\s\-–—_'"`.,!?()\[\]]/g,''); }

function existingAlbumFor(artistId, rel){
  return db.albums.find(x=>
    x.artistId===artistId && (
      (x.spotifyId && x.spotifyId===rel.spotifyId) ||
      (normTitle(x.title)===normTitle(rel.title) && String(x.year)===String(rel.year))
    ));
}

async function openSyncModal(artistId){
  const a=getArtist(artistId);
  if(!a?.spotifyId){ openModal('linkArtist',artistId); return; }

  _syncData={ main:[], appearsOn:[], picked:new Set(), artistId };
  const mr=document.getElementById('modal-root');
  mr.innerHTML=`<div class="modal-backdrop" onclick="if(event.target===this)closeModal()">
    <div class="modal" style="max-width:640px;">
      <div class="modal-title">Sync discography — ${esc(a.name)}</div>
      <div class="search-loading" id="sync-status">Fetching releases from ${srcName(a.spotifyId)}...</div>
    </div></div>`;

  try{
    const r=await window.api.spotifyArtistAlbums(a.spotifyId);
    if(!r.ok) throw new Error(r.error||'Unknown error');
    const d=r.data;

    _syncData.main=d.main||[];
    _syncData.appearsOn=d.appearsOn||[];
    _syncData.warnings=d.warnings||[];

    if(!_syncData.main.length&&!_syncData.appearsOn.length){
      const s=document.getElementById('sync-status');
      if(s) s.innerHTML=`${srcName(a.spotifyId)} returned no releases for this artist.<br><br>
        <span style="color:var(--text3);">Stored artist ID: <code>${esc(a.spotifyId)}</code></span><br>
        <button class="btn btn-sm" style="margin-top:12px;" onclick="openModal('linkArtist','${artistId}')">Re-link artist</button>`;
      return;
    }

    _syncData.main.forEach(rel=>{ if(!existingAlbumFor(artistId,rel)) _syncData.picked.add(rel.spotifyId); });
    renderSyncModal();
  }catch(e){
    const s=document.getElementById('sync-status');
    if(s) s.innerHTML=`<span style="color:var(--accent);">Sync failed.</span><br><br>
      <span style="color:var(--text2);font-family:var(--mono);font-size:11px;word-break:break-word;">${esc(e.message)}</span><br><br>
      <span style="color:var(--text3);font-size:11px;">Stored artist ID: <code>${esc(a.spotifyId)}</code></span><br>
      <button class="btn btn-sm" style="margin-top:12px;" onclick="openModal('linkArtist','${artistId}')">Re-link artist</button>`;
  }
}

function renderSyncModal(){
  const a=getArtist(_syncData.artistId);
  const mr=document.getElementById('modal-root');

  const section=(list,label,key)=>{
    if(!list.length) return '';
    return `<div style="margin-bottom:6px;display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
        <span class="section-label" style="margin:0;">${label} · ${list.length}</span>
        <span style="font-size:11px;font-family:var(--mono);color:var(--text3);" id="sync-count-${key}"></span>
        <button class="btn btn-sm btn-ghost" style="margin-left:auto;" onclick="syncSelectAll('${key}',true)">All</button>
        <button class="btn btn-sm btn-ghost" onclick="syncSelectAll('${key}',false)">None</button>
      </div>
      <div class="sync-list">`+list.map(r=>{
        const ex=existingAlbumFor(_syncData.artistId,r);
        const on=_syncData.picked.has(r.spotifyId);
        return `<label class="sync-row ${ex?'sync-existing':''} ${on?'on':''}" data-sid="${r.spotifyId}">
          <input type="checkbox" ${on?'checked':''} ${ex?'disabled':''} onchange="syncToggle('${r.spotifyId}')">
          <div class="sr-thumb">${r.coverMd?`<img src="${esc(r.coverMd)}" alt="" loading="lazy">`:'<i class="ti ti-vinyl"></i>'}</div>
          <div class="sr-info">
            <div class="sr-title">${esc(r.title)}</div>
            <div class="sr-meta"><span class="type-pill tp-${esc(typeLabel(r.type))}">${esc(typeLabel(r.type))}</span> ${esc(r.year)}${r.totalTracks?` · ${r.totalTracks} track${r.totalTracks!==1?'s':''}`:''}${r.albumGroup==='appears_on'?' · '+esc(r.artist):''}</div>
          </div>
          ${ex?'<span class="sync-badge">in library</span>':''}
        </label>`;
      }).join('')+`</div>`;
  };

  mr.innerHTML=`<div class="modal-backdrop" onclick="if(event.target===this)closeModal()">
    <div class="modal" style="max-width:640px;">
      <div class="modal-title">Sync discography — ${esc(a.name)}</div>
      <div style="font-size:12px;color:var(--text2);margin-bottom:14px;">Untick anything you don't want. Releases already in your library are locked and skipped.</div>
      ${(_syncData.warnings||[]).length?`<div style="font-size:11px;font-family:var(--mono);color:var(--gold);margin-bottom:12px;">${_syncData.warnings.map(w=>esc(w)).join('<br>')}</div>`:''}
      <div style="max-height:52vh;overflow-y:auto;padding-right:4px;" id="sync-scroll">
        ${section(_syncData.main,'Discography','main')}
        ${_syncData.appearsOn.length?`<div style="margin-top:18px;padding-top:14px;border-top:1px solid var(--border);">${section(_syncData.appearsOn,'Appears on','appearsOn')}</div>`:''}
      </div>
      <div class="form-actions">
        <button class="btn" onclick="closeModal()">Cancel</button>
        <button class="btn btn-accent" id="sync-import-btn" onclick="runSync()">Import</button>
      </div>
    </div></div>`;

  updateSyncCounts();
}

// Updates counters and the import button without touching the list DOM,
// so scroll position and image loads are preserved.
function updateSyncCounts(){
  ['main','appearsOn'].forEach(key=>{
    const el=document.getElementById(`sync-count-${key}`);
    if(!el) return;
    const n=(_syncData[key]||[]).filter(r=>_syncData.picked.has(r.spotifyId)).length;
    el.textContent=`${n} selected`;
  });
  const total=_syncData.picked.size;
  const btn=document.getElementById('sync-import-btn');
  if(btn){
    btn.textContent=total?`Import ${total}`:'Import';
    btn.disabled=!total;
    btn.style.opacity=total?'':'0.5';
  }
}

function syncToggle(sid){
  if(_syncData.picked.has(sid)) _syncData.picked.delete(sid); else _syncData.picked.add(sid);
  const row=document.querySelector(`.sync-row[data-sid="${sid}"]`);
  if(row) row.classList.toggle('on',_syncData.picked.has(sid));
  updateSyncCounts();
}

function syncSelectAll(key,on){
  _syncData[key].forEach(r=>{
    if(existingAlbumFor(_syncData.artistId,r)) return;
    if(on) _syncData.picked.add(r.spotifyId); else _syncData.picked.delete(r.spotifyId);
    const row=document.querySelector(`.sync-row[data-sid="${r.spotifyId}"]`);
    if(row){
      row.classList.toggle('on',on);
      const cb=row.querySelector('input[type=checkbox]');
      if(cb&&!cb.disabled) cb.checked=on;
    }
  });
  updateSyncCounts();
}

async function runSync(){
  const artistId=_syncData.artistId;
  const all=[..._syncData.main,..._syncData.appearsOn];
  const chosen=all.filter(r=>_syncData.picked.has(r.spotifyId)&&!existingAlbumFor(artistId,r));
  if(!chosen.length){ closeModal(); return; }

  const mr=document.getElementById('modal-root');
  mr.innerHTML=`<div class="modal-backdrop"><div class="modal" style="max-width:420px;">
    <div class="modal-title">Importing…</div>
    <div class="search-loading" id="sync-prog">0 / ${chosen.length}</div>
  </div></div>`;

  let added=0; const newAlbums=[];
  for(const rel of chosen){
    newAlbums.push({
      id:uid(), artistId,
      title:rel.title, year:parseInt(rel.year)||new Date().getFullYear(),
      type:rel.type, score:null, note:'', cover:rel.cover||'',
      listened:false, standoutMembers:[],
      spotifyUri:rel.spotifyUri, spotifyUrl:rel.spotifyUrl, spotifyId:rel.spotifyId, releaseDate:rel.releaseDate||null
    });
  }
  // Albums and their tracks: one Spotify request per release
  let tracks=0, failed=0;
  for(const al of newAlbums){
    db.albums.push(al); added++;
    try{ tracks+=await fillAlbumTracks(al,true); }catch{ failed++; }
    const p=document.getElementById('sync-prog');
    if(p) p.textContent=`${added} / ${chosen.length} releases · ${tracks} tracks`;
  }

  await saveDb(); closeModal();
  document.getElementById('artist-tab-content')?.remove();
  render(); npRefreshUI();
  toast(`Imported ${added} release${added!==1?'s':''} with ${tracks} track${tracks!==1?'s':''}${failed?` · ${failed} without tracks (${catName()} didn't answer) — use Pull tracks on the artist page`:''}`,6000);
}

// Fill an album's track list from where it's linked. Existing tracks keep their scores;
// they only get missing Spotify links/durations. Returns the number added.
async function fillAlbumTracks(al,isNew){
  if(!al?.spotifyId) throw new Error('No '+catName()+' link on this release');
  const r=await window.api.spotifyGetAlbum(al.spotifyId);
  if(!r.ok) throw new Error(r.error||'Could not fetch tracks');
  if(!al.releaseDate&&r.data.releaseDate) al.releaseDate=r.data.releaseDate;
  if(isNew&&isDz(al.spotifyId)) al.type=r.data.type;   // Deezer's lists don't say how many tracks there are
  const existing=db.tracks.filter(t=>t.albumId===al.id);
  let added=0;
  r.data.tracks.forEach(st=>{
    const ex=existing.find(t=>t.spotifyId&&t.spotifyId===st.spotifyId)||existing.find(t=>!t.spotifyId&&t.num===st.num);
    if(ex){
      if(!ex.spotifyId){ ex.spotifyUri=st.spotifyUri; ex.spotifyUrl=st.spotifyUrl; ex.spotifyId=st.spotifyId; }
      if(!ex.durationMs) ex.durationMs=st.durationMs;
    } else {
      db.tracks.push({ id:uid(), albumId:al.id, title:st.title, num:st.num, score:null,
        standout:false, standoutMembers:[], spotifyUri:st.spotifyUri,
        spotifyUrl:st.spotifyUrl, spotifyId:st.spotifyId, durationMs:st.durationMs });
      added++;
    }
  });
  return added;
}
async function pullTracks(albumId){
  const al=db.albums.find(x=>x.id===albumId);
  toast('Fetching tracks…');
  try{
    const added=await fillAlbumTracks(al);
    await saveDb(); render(); npRefreshUI();
    toast(added?`Added ${added} track${added!==1?'s':''}`:'Tracks already up to date');
  }catch(e){ toast(e.message,5000); }
}
// Releases of an artist that are linked to Spotify but have no tracks yet.
function albumsMissingTracks(artistId){
  return db.albums.filter(al=>al.artistId===artistId&&al.spotifyId&&!db.tracks.some(t=>t.albumId===al.id));
}
async function pullTracksForArtist(artistId){
  const list=albumsMissingTracks(artistId); if(!list.length) return;
  let done=0, added=0, failed=0;
  toast(`Fetching tracks… 0 / ${list.length}`,60000);
  for(const al of list){
    try{ added+=await fillAlbumTracks(al); }catch{ failed++; }
    done++; toast(`Fetching tracks… ${done} / ${list.length}`,60000);
  }
  await saveDb(); render(); npRefreshUI();
  toast(`Added ${added} track${added!==1?'s':''} to ${list.length-failed} release${list.length-failed!==1?'s':''}${failed?` · ${failed} failed, try again later`:''}`,5000);
}
