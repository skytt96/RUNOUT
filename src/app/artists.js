/* RUNOUT — artist grid and multi-select. Classic script: shares globals with the other files. */
// ─── Artists view ─────────────────────────────────────────────────────────────
function renderArtistsView(){
  const root=document.getElementById('view-root');
  if(!document.getElementById('artists-results')){
    aSel.on=false; aSel.ids.clear();
    root.innerHTML=`
      <div class="page-header"><div class="page-title">Artists</div>
        <div class="page-actions" id="artists-actions"></div></div>
      <div class="filter-bar">
        <input type="search" id="aq" placeholder="Search artists..." oninput="aFilter.q=this.value;debouncedArtistResults()">
        <select id="akind" onchange="aFilter.kind=this.value;renderArtistResults()">
          <option value="all">All kinds</option>
          ${ARTIST_KINDS.map(k=>`<option value="${k}">${k}</option>`).join('')}
        </select>
        <select id="atag" onchange="aFilter.tag=this.value;renderArtistResults()"></select>
        <select id="asort" onchange="aFilter.sortBy=this.value;renderArtistResults()">
          <option value="name">Sort: Name</option>
          <option value="avg">Sort: Avg score</option>
          <option value="albums">Sort: Album count</option>
          <option value="debut">Sort: Year</option>
        </select>
        <span class="filter-count" id="artists-count"></span>
      </div>
      <div id="artists-results"></div>`;
    document.getElementById('aq').value=aFilter.q;
    document.getElementById('akind').value=aFilter.kind;
    document.getElementById('asort').value=aFilter.sortBy;
  }
  // header actions (unlinked count can change)
  const act=document.getElementById('artists-actions');
  if(act){ const n=db.artists.filter(a=>!a.spotifyId).length;
    act.innerHTML=`${n?`<button class="btn" onclick="openBulkLink()" title="Find these artists on ${catName()} and link them in one go"><i class="ti ti-link"></i> Link ${n} to ${catName()}</button>`:''}${db.artists.some(a=>a.spotifyId)?`<button class="btn" onclick="openTagSync()" title="Add ${catName()}'s genres as tags to your artists"><i class="ti ti-tags"></i> Tags from ${catName()}</button>`:''}${db.artists.length?`<button class="btn ${aSel.on?'is-on':''}" onclick="aSelMode(!aSel.on)" title="Select several artists to watch for new releases"><i class="ti ti-checkbox"></i> ${aSel.on?'Selecting':'Select'}</button>`:''}<button class="btn btn-accent" onclick="openModal('artist')"><i class="ti ti-plus"></i> Add artist</button>`; }
  // refresh tag dropdown (tags can change)
  const tagSel=document.getElementById('atag');
  if(tagSel){
    tagSel.innerHTML=`<option value="all">All tags</option>`+allTags().map(t=>`<option value="${esc(t)}">${esc(t)}</option>`).join('');
    tagSel.value=aFilter.tag;
  }
  renderArtistResults();
}

function renderArtistResults(){
  let list=[...db.artists];
  if(aFilter.q){ const q=aFilter.q.toLowerCase();
    list=list.filter(a=>a.name.toLowerCase().includes(q)||(a.label||'').toLowerCase().includes(q)||(a.tags||[]).some(t=>t.toLowerCase().includes(q))||kpopOn()&&(a.members||[]).some(m=>m.name.toLowerCase().includes(q))); }
  if(aFilter.kind!=='all') list=list.filter(a=>a.kind===aFilter.kind);
  if(aFilter.tag!=='all') list=list.filter(a=>(a.tags||[]).includes(aFilter.tag));

  if(aFilter.sortBy==='name') list.sort((a,b)=>a.name.localeCompare(b.name));
  else if(aFilter.sortBy==='avg') list.sort((a,b)=>(artistAvg(b.id)??-1)-(artistAvg(a.id)??-1));
  else if(aFilter.sortBy==='albums') { const n=new Map(); mainReleases(db.albums).forEach(x=>n.set(x.artistId,(n.get(x.artistId)||0)+1)); list.sort((a,b)=>(n.get(b.id)||0)-(n.get(a.id)||0)); }
  else if(aFilter.sortBy==='debut') list.sort((a,b)=>(a.debut||9999)-(b.debut||9999));

  const cnt=document.getElementById('artists-count');
  if(cnt) cnt.textContent=`${list.length} / ${db.artists.length}`;

  const el=document.getElementById('artists-results');
  if(!db.artists.length){ el.innerHTML=welcomeHtml(); return; }
  if(!list.length){ el.innerHTML=`<div class="empty-state"><i class="ti ti-microphone-2"></i><p>${db.artists.length?'No artists match the filter.':''}</p></div>`; return; }

  // Favourites come first, in your own order; the sorting is for everyone else
  const fav=TLC.favourites(list), rest=list.filter(a=>!TLC.isFav(a));
  const grid=(l,drag)=>`<div class="artist-grid ${aSel.on?'is-selecting':''}">${l.map(a=>artistCard(a,drag)).join('')}</div>`;
  aSel.shown=[...fav,...rest].map(a=>a.id);
  el.innerHTML=(fav.length?`<h2 class="fav-title">Favourites${fav.length>1&&!aSel.on?' <span>Drag to change the order</span>':''}</h2>${grid(fav,fav.length>1&&!aSel.on)}${rest.length?'<h2 class="fav-title">Other artists</h2>':''}`:'')+(rest.length?grid(rest):'')+aSelBar();
}
function artistCard(a,drag){
    const albums=mainReleases(db.albums.filter(x=>x.artistId===a.id));
    const avg=artistAvg(a.id);
    const img=a.image?`<img src="${esc(a.image)}" alt="${esc(a.name)}" draggable="false" loading="lazy" onerror="this.style.display='none'">`:`<i class="ti ti-${a.kind==='solo'?'user':'users'}"></i>`;
    const bias=kpopOn()&&(a.members||[]).find(m=>m.favorite);
    const meta=[a.debut||'',a.label||''].filter(Boolean).join(' · ');
    const w=artistWatch(a), sel=aSel.on&&aSel.ids.has(a.id);
    return `<div class="artist-card ${sel?'is-sel':''}" ${drag?favDragAttrs(a.id):''} onclick="${aSel.on?`aSelToggle('${a.id}')`:`goArtist('${a.id}')`}">
      <button class="artist-watch ${w?'on':''} ${a.spotifyId?'':'unlinked'}" onclick="event.stopPropagation();toggleWatchArtist('${a.id}')" title="${w?'Watching for new releases — click to stop':a.spotifyId?'Watch for new releases':'Link to '+catName()+' to watch'}"><i class="ti ti-eye"></i></button>
      ${favHeart(a,'artist-heart')}
      <span class="artist-check">${sel?'<i class="ti ti-check"></i>':''}</span>
      <div class="artist-card-actions">
        <button class="icon-btn" onclick="event.stopPropagation();openModal('artist','${a.id}')" title="Edit"><i class="ti ti-edit"></i></button>
        <button class="icon-btn" onclick="event.stopPropagation();deleteArtist('${a.id}')" title="Delete"><i class="ti ti-trash"></i></button>
      </div>
      <div class="artist-cover">${img}</div>
      <div class="artist-name">${esc(a.name)}</div>
      <div class="artist-meta"><span class="kind-pill">${esc(a.kind)}</span>${meta?' '+esc(meta):''}</div>
      <div class="artist-meta">${albums.length} release${albums.length!==1?'s':''}${bias?` · ★ ${esc(bias.name)}`:''}</div>
      <div class="artist-avg">${meterHTML(avg)}<span>${avg!=null?fmtScore(avg):'—'}</span></div>
    </div>`;
}

// ─── Artists multi-select (watch several at once) ────────────────────────────
function aSelBar(){
  if(!aSel.on) return '';
  const n=aSel.ids.size, sel=[...aSel.ids].map(getArtist).filter(Boolean);
  const toWatch=sel.filter(a=>a.spotifyId&&!artistWatch(a)).length;
  const allShown=aSel.shown.length&&aSel.shown.every(id=>aSel.ids.has(id));
  return `<div class="sel-bar">
    <span class="sel-bar-count"><b>${n}</b> selected${n?` · ${toWatch} to watch`:''}</span>
    <button class="btn btn-sm btn-ghost" onclick="aSelAll(${allShown?'false':'true'})">${allShown?'Clear shown':`Select all shown (${aSel.shown.length})`}</button>
    ${n?`<button class="btn btn-sm btn-ghost" onclick="aSel.ids.clear();aSelRefresh()">Clear</button>`:''}
    <span class="sel-bar-sp"></span>
    <button class="btn btn-sm" onclick="aSelFav()" ${sel.some(a=>!TLC.isFav(a))?'':'disabled'}><i class="ti ti-heart"></i> Add to favourites</button>
    <button class="btn btn-sm btn-accent" onclick="aSelWatch()" ${toWatch?'':'disabled'}><i class="ti ti-eye"></i> Watch selected</button>
    <button class="btn btn-sm" onclick="aSelMode(false)">Done</button>
  </div>`;
}
function aSelRefresh(){ const y=window.scrollY; renderArtistsView(); window.scrollTo(0,y); }
function aSelMode(on){ aSel.on=on; if(!on) aSel.ids.clear(); aSelRefresh(); }
function aSelToggle(id){ aSel.ids.has(id)?aSel.ids.delete(id):aSel.ids.add(id); aSelRefresh(); }
function aSelAll(on){ aSel.shown.forEach(id=>on?aSel.ids.add(id):aSel.ids.delete(id)); aSelRefresh(); }
async function aSelFav(){ const ids=[...aSel.ids]; aSel.on=false; aSel.ids.clear(); await favMany(ids); aSelRefresh(); }
async function aSelWatch(){ const ids=[...aSel.ids]; aSel.on=false; aSel.ids.clear(); await watchMany(ids); aSelRefresh(); }
document.addEventListener('keydown',e=>{ if(e.key==='Escape'&&aSel.on&&!document.getElementById('modal-root').innerHTML&&state.tab==='artists'&&!state.artistId) aSelMode(false); }, true);
