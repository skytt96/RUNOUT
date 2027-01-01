/* RUNOUT — add / edit dialogs. Classic script: shares globals with the other files. */
// ─── Modals ───────────────────────────────────────────────────────────────────
let _pickedMembers=[];
let _pickedRoles=[];
let _pickedTags=[];

function openModal(type,id='',parentId=''){
  const mr=document.getElementById('modal-root');
  let inner='';

  if(type==='artist'){
    const a=id?getArtist(id):null;
    _pickedTags=[...(a?.tags||[])];
    inner=`<div class="modal-title">${a?'Edit':'Add'} artist</div>
      <div class="form-row">
        <label class="form-label">Search ${catName()} for image</label>
        <div style="display:flex;gap:8px;"><input type="search" id="f-artist-q" placeholder="${esc(a?.name||'Artist name...')}" oninput="artistSearchAsYouType(false)"><button class="btn btn-sm" onclick="searchArtist()"><i class="ti ti-search"></i></button></div>
        <div id="artist-results"></div>
      </div>
      <hr class="form-divider">
      <div class="form-row"><label class="form-label">Name *</label><input type="text" id="f-name" value="${esc(a?.name||'')}" ${a?'':'oninput="artistSearchAsYouType(true)"'}></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
        <div class="form-row"><label class="form-label">Kind</label><select id="f-kind">${ARTIST_KINDS.map(k=>`<option value="${k}" ${a?.kind===k?'selected':''}>${k}</option>`).join('')}</select></div>
        <div class="form-row"><label class="form-label">Debut / formed</label><input type="number" id="f-debut" value="${esc(a?.debut||'')}"></div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
        <div class="form-row"><label class="form-label">Label / agency</label><input type="text" id="f-label" value="${esc(a?.label||'')}"></div>
        <div class="form-row"><label class="form-label">Country</label><input type="text" id="f-country" value="${esc(a?.country||'')}" placeholder="KR, US, SE..."></div>
      </div>
      <div class="form-row"><label class="form-label">Tags</label>
        <input type="text" id="f-tag-input" placeholder="Type a tag and press Enter" onkeydown="if(event.key==='Enter'){event.preventDefault();addTagFromInput()}">
        <div class="pick-grid" id="tag-picks" style="margin-top:8px;"></div>
        <div class="form-hint">Existing: ${allTags().map(t=>`<span style="cursor:pointer;text-decoration:underline;" onclick="toggleTag(${jsArg(t)})">${esc(t)}</span>`).join(', ')||'none yet'}</div>
      </div>
      <div class="form-row"><label class="form-label">Image URL</label><input type="url" id="f-image" value="${esc(a?.image||'')}"></div>
      <div class="form-actions">
        <button class="btn" onclick="closeModal()">Cancel</button>
        <button class="btn btn-accent" onclick="saveArtist('${id}')">Save</button>
      </div>`;

  } else if(type==='linkArtist'){
    const a=getArtist(id);
    _pickedTags=[...(a.tags||[])];
    inner=`<div class="modal-title">Link artist to ${catName()}</div>
      <div style="font-size:13px;color:var(--text2);margin-bottom:12px;">Links ${esc(a.name)} so you can sync their full discography. Existing releases and scores are untouched.</div>
      <div class="form-row">
        <div style="display:flex;gap:8px;"><input type="search" id="f-artist-q" value="${esc(a.name)}"><button class="btn btn-sm" onclick="searchArtist()"><i class="ti ti-search"></i></button></div>
        <div id="artist-results"></div>
      </div>
      <input type="hidden" id="f-image" value="${esc(a.image||'')}">
      <div id="tag-picks" style="display:none;"></div>
      <div class="form-actions"><button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-accent" onclick="applyArtistLink('${id}')">Link</button></div>`;

  } else if(type==='artistNote'){
    inner=`<div class="modal-title">Artist notes</div>
      <div class="form-row"><textarea id="f-note" placeholder="General thoughts on this artist...">${esc(db.artistNotes?.[id]||'')}</textarea></div>
      <div class="form-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-accent" onclick="saveArtistNote('${id}')">Save</button></div>`;

  } else if(type==='member'){
    const artistId=parentId;
    const a=getArtist(artistId);
    const m=id?a.members.find(x=>x.id===id):null;
    _pickedRoles=[...(m?.roles||[])]; _mPhoto=null;
    inner=`<div class="modal-title">${m?'Edit':'Add'} member</div>
      <div class="form-row"><label class="form-label">Name *</label><input type="text" id="f-mname" value="${esc(m?.name||'')}" placeholder="Stage name"></div>
      <div class="form-row"><label class="form-label">Real name</label><input type="text" id="f-mreal" value="${esc(m?.realName||'')}"></div>
      <div class="form-row"><label class="form-label">Roles</label>
        <div class="pick-grid" id="role-picks">${COMMON_ROLES.map(r=>`<span class="pick-chip ${_pickedRoles.includes(r)?'on':''}" onclick="toggleRole('${r}')">${r}</span>`).join('')}</div>
        <input type="text" id="f-role-input" placeholder="Custom role, press Enter" style="margin-top:8px;" onkeydown="if(event.key==='Enter'){event.preventDefault();addRoleFromInput()}">
      </div>
      <div class="form-row"><label class="form-label">Photo</label>
        <div class="mphoto-row" ondragover="event.preventDefault()" ondrop="event.preventDefault();const f=event.dataTransfer.files[0];if(f&&/^image\//.test(f.type))memberFormPhoto(getMember('${artistId}','${id}'),f)">
          <div class="mphoto-pv ph-edit" id="f-mphoto-pv" onclick="memberFormPhoto(getMember('${artistId}','${id}'))" title="Adjust, or choose a photo">${m?.image?`<img src="${esc(m.image)}" alt="" onerror="this.remove()">`:'<i class="ti ti-user"></i>'}</div>
          <input type="url" id="f-mimage" value="${esc(m?.image||'')}" placeholder="Image URL, or choose / drop a file">
          <button class="btn btn-sm" type="button" onclick="photoPick(f=>memberFormPhoto(getMember('${artistId}','${id}'),f))"><i class="ti ti-photo"></i> Choose photo…</button>
        </div></div>
      <div class="form-row"><label class="form-label">Notes</label><textarea id="f-mnote" placeholder="Anything worth remembering...">${esc(m?.note||'')}</textarea></div>
      <div class="form-row"><label class="check-row"><input type="checkbox" id="f-mfav" ${m?.favorite?'checked':''}> Bias <span style="color:var(--accent);">★</span></label></div>
      <div class="form-row"><label class="check-row"><input type="checkbox" id="f-mactive" ${m?.active!==false?'checked':''}> Active member</label></div>
      <div class="form-actions">
        <button class="btn" onclick="closeModal()">Cancel</button>
        <button class="btn btn-accent" onclick="saveMember('${id}','${artistId}')">Save</button>
      </div>`;

  } else if(type==='album'){
    const al=id?db.albums.find(x=>x.id===id):null;
    const artistId=al?.artistId||parentId;
    const a=getArtist(artistId);
    inner=`<div class="modal-title">${al?'Edit':'Add'} release</div>
      <div class="form-row">
        <label class="form-label">Search ${catName()}</label>
        <div style="display:flex;gap:8px;"><input type="search" id="f-spotify-q" placeholder="${esc(a?.name||'Artist')} release name..."><button class="btn btn-sm" onclick="searchSpotify()"><i class="ti ti-search"></i></button></div>
        <div id="spotify-results"></div>
      </div>
      <hr class="form-divider">
      <div class="form-row"><label class="form-label">Title *</label><input type="text" id="f-title" value="${esc(al?.title||'')}"></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
        <div class="form-row"><label class="form-label">Year *</label><input type="number" id="f-year" value="${esc(al?.year||new Date().getFullYear())}"></div>
        <div class="form-row"><label class="form-label">Type</label><select id="f-type">${typeOptions(ALBUM_TYPES,al?.type,typeLabel)}</select></div>
      </div>
      <div class="form-row"><label class="form-label">Score (1–10, decimals ok)</label><input type="number" id="f-score" min="1" max="10" step="0.01" value="${esc(al?.score!=null?al.score:'')}"></div>
      <div class="form-row"><label class="form-label">Note</label><textarea id="f-note">${esc(al?.note||'')}</textarea></div>
      <div class="form-row"><label class="form-label">Cover URL</label><input type="url" id="f-cover" value="${esc(al?.cover||'')}"></div>
      <div class="form-row"><label class="check-row"><input type="checkbox" id="f-listened" ${al?.listened?'checked':''}> Listened</label></div>
      ${verField(al)}
      <div class="form-actions">
        <button class="btn" onclick="closeModal()">Cancel</button>
        ${al?`<button class="btn" onclick="deleteAlbum('${id}')">Delete</button>`:''}
        <button class="btn btn-accent" onclick="saveAlbum('${id}','${artistId}')">Save</button>
      </div>`;

  } else if(type==='albumMembers'){
    const al=db.albums.find(x=>x.id===id);
    const a=getArtist(al.artistId);
    _pickedMembers=[...(al.standoutMembers||[])];
    inner=`<div class="modal-title">Standout members</div>
      <div style="font-size:13px;color:var(--text2);margin-bottom:12px;">${esc(al.title)}</div>
      <div class="pick-grid">${a.members.map(m=>`<span class="pick-chip ${_pickedMembers.includes(m.id)?'on':''}" onclick="toggleMemberPick('${m.id}',this)">${m.favorite?'★ ':''}${esc(m.name)}</span>`).join('')}</div>
      <div class="form-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-accent" onclick="saveAlbumMembers('${id}')">Save</button></div>`;

  } else if(type==='track'){
    const t=id?db.tracks.find(x=>x.id===id):null;
    const albumId=t?.albumId||parentId;
    const al=db.albums.find(x=>x.id===albumId);
    const a=getArtist(al.artistId);
    const count=db.tracks.filter(x=>x.albumId===albumId).length;
    _pickedMembers=[...(t?.standoutMembers||[])];
    const hasMembers=kpopOn()&&(a.members||[]).length>0;
    inner=`<div class="modal-title">${t?'Edit':'Add'} track</div>
      <div class="form-row"><label class="form-label">Title *</label><input type="text" id="f-title" value="${esc(t?.title||'')}"></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
        <div class="form-row"><label class="form-label">Track number</label><input type="number" id="f-num" value="${esc(t?.num||(count+1))}" min="1"></div>
        <div class="form-row"><label class="form-label">Score (1–10)</label><input type="number" id="f-score" min="1" max="10" step="0.01" value="${esc(t?.score!=null?t.score:'')}"></div>
      </div>
      <div class="form-row"><label class="check-row"><input type="checkbox" id="f-standout" ${t?.standout?'checked':''}> Standout track <i class="ti ti-star" style="color:var(--accent);"></i></label></div>
      ${hasMembers?`<div class="form-row"><label class="form-label">Standout members</label>
        <div class="pick-grid">${a.members.map(m=>`<span class="pick-chip ${_pickedMembers.includes(m.id)?'on':''}" onclick="toggleMemberPick('${m.id}',this)">${m.favorite?'★ ':''}${esc(m.name)}</span>`).join('')}</div>
        <div class="form-hint">Pick any number</div></div>`:''}
      <div class="form-actions">
        <button class="btn" onclick="closeModal()">Cancel</button>
        <button class="btn btn-accent" onclick="saveTrack('${id}','${albumId}')">Save</button>
      </div>`;

  } else if(type==='scoreLog'){
    inner=histModal(id);

  } else if(type==='linkSpotify'){
    const al=db.albums.find(x=>x.id===id);
    inner=`<div class="modal-title">Link to ${catName()}</div>
      <div style="font-size:13px;color:var(--text2);margin-bottom:12px;">Attaches cover art, links and track URIs. Scores, notes and standout flags are untouched.</div>
      <div class="form-row">
        <div style="display:flex;gap:8px;"><input type="search" id="f-spotify-q" placeholder="${esc(al?.title||'Release name...')}"><button class="btn btn-sm" onclick="searchSpotify()"><i class="ti ti-search"></i></button></div>
        <div id="spotify-results"></div>
      </div>
      <div class="form-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-accent" onclick="applySpotifyLink('${id}')">Apply</button></div>`;

  }

  mr.innerHTML=`<div class="modal-backdrop" onclick="if(event.target===this)closeModal()"><div class="modal">${inner}</div></div>`;
  if(type==='album'||type==='linkSpotify') document.getElementById('f-spotify-q')?.addEventListener('keydown',e=>{ if(e.key==='Enter'){e.preventDefault();searchSpotify();} });
  if(type==='artist'){ document.getElementById('f-artist-q')?.addEventListener('keydown',e=>{ if(e.key==='Enter'){e.preventDefault();searchArtist();} }); renderTagPicks(); }
  if(type==='linkArtist'){
    _selectedArtistSpotify=null;
    document.getElementById('f-artist-q')?.addEventListener('keydown',e=>{ if(e.key==='Enter'){e.preventDefault();searchArtist();} });
    searchArtist();
  }
}
function closeModal(){ document.getElementById('modal-root').innerHTML=''; }

// pickers
function toggleMemberPick(mid,el){
  const i=_pickedMembers.indexOf(mid);
  if(i>=0) _pickedMembers.splice(i,1); else _pickedMembers.push(mid);
  el.classList.toggle('on');
}
function toggleRole(r){
  const i=_pickedRoles.indexOf(r);
  if(i>=0) _pickedRoles.splice(i,1); else _pickedRoles.push(r);
  renderRolePicks();
}
function addRoleFromInput(){
  const el=document.getElementById('f-role-input'); const v=el.value.trim().toLowerCase();
  if(v&&!_pickedRoles.includes(v)) _pickedRoles.push(v);
  el.value=''; renderRolePicks();
}
function renderRolePicks(){
  const el=document.getElementById('role-picks'); if(!el) return;
  const all=[...new Set([...COMMON_ROLES,..._pickedRoles])];
  el.innerHTML=all.map(r=>`<span class="pick-chip ${_pickedRoles.includes(r)?'on':''}" onclick="toggleRole(${jsArg(r)})">${esc(r)}</span>`).join('');
}
function toggleTag(t){
  const i=_pickedTags.indexOf(t);
  if(i>=0) _pickedTags.splice(i,1); else _pickedTags.push(t);
  renderTagPicks();
}
// A new tag takes the spelling already used in the library (kpop vs k-pop).
function snapTag(t){ const k=NpCore.normName(t); return allTags().find(x=>NpCore.normName(x)===k)||t; }
function addTagFromInput(){
  const el=document.getElementById('f-tag-input'); const v=snapTag(el.value.trim().toLowerCase());
  if(v&&!_pickedTags.includes(v)) _pickedTags.push(v);
  el.value=''; renderTagPicks();
}
function renderTagPicks(){
  const el=document.getElementById('tag-picks'); if(!el) return;
  el.innerHTML=_pickedTags.length? _pickedTags.map(t=>`<span class="pick-chip on" onclick="toggleTag(${jsArg(t)})">${esc(t)} ×</span>`).join('') : '<span style="font-size:12px;color:var(--text3);font-style:italic;">no tags</span>';
}
