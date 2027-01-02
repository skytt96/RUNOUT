/* RUNOUT — artist page: discography, standouts, members, timeline. Classic script: shares globals with the other files. */
// ─── Artist detail ────────────────────────────────────────────────────────────
function renderArtistView(){ const r=renderArtistViewInner(); fillDates(state.artistId,true); try{ lfDecorate(); }catch(e){} return r; }
// The library keeps the medium photo; Spotify and Deezer have the same one larger
const bigPhoto=u=>String(u||'').replace('/image/ab67616100005174','/image/ab6761610000e5eb').replace(/(dzcdn\.net\/images\/artist\/[^/]*\/)\d+x\d+/,'$11000x1000');
// The artist's photo, sharp, on a blurred band of itself; without a photo it is a plain header
function artistStats(a){
  const rel=mainReleases(db.albums.filter(x=>x.artistId===a.id)), avg=artistAvg(a.id), heard=rel.filter(x=>x.listened).length;
  return rel.length?`${avg!=null?`${meterHTML(avg,'lg')}<b>${fmtScore(avg)}</b><span>average ·</span>`:''}<span>${heard} of ${rel.length} release${rel.length===1?'':'s'} heard</span>`:'';
}
function artistHeader(a,metaBits,tags){
  // the medium photo is enough for the blur; the sharp one falls back to it, then the header goes plain
  const back=a.image?`<div class="ah-art"><img src="${esc(a.image)}" alt="" onerror="this.closest('.ah').classList.remove('ah-photo')"></div>`:'';
  const photo=a.image?`<img class="ah-pic" src="${esc(bigPhoto(a.image))}" data-md="${esc(a.image)}" alt="" onerror="this.dataset.md&&this.src!==this.dataset.md?(this.src=this.dataset.md,this.dataset.md=''):this.remove()">`:'';
  return `<header class="ah ${a.image?'ah-photo':''}">${back}
    <div class="ah-in">
      ${photo}
      <div class="ah-main">
        <div class="ah-name"><h1 class="page-title">${esc(a.name)}</h1>${favHeart(a,'ah-fav')}</div>
        <div class="artist-meta ah-meta">${metaBits.join('<span style="color:var(--text3)">·</span>')}${lfReady()?`<span class="lf-count lf-sep" data-lf-artist="${esc(a.name)}" style="display:none"></span>`:''}</div>
        ${tags?`<div class="ah-tags">${tags}</div>`:''}
        <div class="ah-stats">${artistStats(a)}</div>
      </div>
      <div class="page-actions ah-btns">
        ${a.spotifyId
          ? `<button class="btn btn-sm ${isDz(a.spotifyId)?'':'btn-spotify'}" onclick="openSyncModal('${a.id}')"><i class="ti ti-refresh"></i> Sync discography</button>${albumsMissingTracks(a.id).length?`<button class="btn btn-sm" onclick="pullTracksForArtist('${a.id}')" title="Linked releases without tracks"><i class="ti ti-download"></i> Pull tracks (${albumsMissingTracks(a.id).length})</button>`:''}`
          : `<button class="btn btn-sm btn-ghost" onclick="openModal('linkArtist','${a.id}')"><i class="ti ${catIcon()}"></i> Link ${catName()}</button>`}
        <button class="btn btn-sm btn-ghost" onclick="openModal('artistNote','${a.id}')"><i class="ti ti-notes"></i> Notes</button>
        <button class="btn btn-sm btn-ghost" onclick="openModal('artist','${a.id}')"><i class="ti ti-edit"></i> Edit</button>
        <button class="btn btn-accent btn-sm" onclick="openModal('album','','${a.id}')"><i class="ti ti-plus"></i> Release</button>
      </div>
    </div>
  </header>`;
}
function renderArtistViewInner(){
  const root=document.getElementById('view-root');
  const a=getArtist(state.artistId);
  const note=db.artistNotes?.[a.id];
  const hasMembers=kpopOn()&&(a.members||[]).length>0;
  const showCb=kpopOn()&&MC.isKpop(a);
  if(state.artistSubTab==='comebacks'&&!showCb || state.artistSubTab==='members'&&!kpopOn()) state.artistSubTab='disc';
  const tab=state.artistSubTab||'disc';

  if(document.getElementById('artist-tab-content')?.dataset.artist!==a.id){
    const metaBits=[];
    metaBits.push(`<span class="kind-pill">${esc(a.kind)}</span>`);
    if(a.debut) metaBits.push(esc(a.debut));
    if(a.country) metaBits.push(esc(a.country));
    if(a.label) metaBits.push(esc(a.label));
    const tags=(a.tags||[]).map(t=>`<span class="tag-chip">${esc(t)}</span>`).join('');

    let h=artistHeader(a,metaBits,tags);
    h+=renderArtistReleaseStrip(a);
    if(note) h+=`<div class="artist-note-block">${esc(note)}</div>`;
    h+=`<div class="sub-tabs" id="artist-sub-tabs">
      <div class="sub-tab" id="st-disc" onclick="setArtistTab('disc')">Discography</div>
      <div class="sub-tab" id="st-standouts" onclick="setArtistTab('standouts')">Standouts</div>
      <div class="sub-tab" id="st-ranking" onclick="setArtistTab('ranking')">Power Ranking</div>
      ${kpopOn()?`<div class="sub-tab" id="st-members" onclick="setArtistTab('members')">Members${hasMembers?` <span style="color:var(--text3);font-size:11px;">${a.members.length}</span>`:''}</div>`:''}
      ${showCb?`<div class="sub-tab" id="st-comebacks" onclick="setArtistTab('comebacks')">Comebacks</div>`:''}
      <div class="sub-tab" id="st-timeline" onclick="setArtistTab('timeline')">By year</div>
      <div class="sub-tab" id="st-live" onclick="setArtistTab('live')">Live${(n=>n?` <span style="color:var(--text3);font-size:11px;">${n}</span>`:'')(liveSetsForArtist(a.id).length+gigsUpcomingFor(a.id).length)}</div>
    </div><div id="artist-tab-content" data-artist="${a.id}"></div>`;
    root.innerHTML=h;
  } else { const st=root.querySelector('.ah-stats'); if(st) st.innerHTML=artistStats(a); }   // the header stays, its numbers follow

  ['disc','standouts','ranking','members','comebacks','timeline','live'].forEach(t=>document.getElementById(`st-${t}`)?.classList.toggle('active',t===tab));

  const c=document.getElementById('artist-tab-content');
  if(tab==='disc') c.innerHTML=renderDiscography(a);
  else if(tab==='standouts') c.innerHTML=renderStandouts(a);
  else if(tab==='members') c.innerHTML=renderMembers(a);
  else if(tab==='ranking') c.innerHTML=renderRanking(a);
  else if(tab==='live') c.innerHTML=renderLiveTab(a);
  else if(tab==='comebacks') c.innerHTML=renderComebacksTab(a);
  else c.innerHTML=renderTimeline(a);
}
function setArtistTab(t){ state.artistSubTab=t; state.memberId=null; renderArtistView(); }

// ─── Discography ──────────────────────────────────────────────────────────────
function renderDiscography(a){
  const usedTypes=[...new Set(db.albums.filter(x=>x.artistId===a.id).map(x=>typeLabel(x.type)))];
  const shell=`<div class="filter-bar">
    <input type="search" id="disc-q" placeholder="Search releases..." oninput="discFilter.q=this.value;debouncedDiscResults('${a.id}')">
    <select id="disc-type" onchange="discFilter.type=this.value;renderDiscResults('${a.id}')">
      <option value="all">All types</option>${usedTypes.map(t=>`<option value="${t}">${typeLabel(t)}</option>`).join('')}
    </select>
    <select id="disc-listened" onchange="discFilter.listened=this.value;renderDiscResults('${a.id}')">
      <option value="all">All</option><option value="yes">Listened</option><option value="no">Not listened</option>
      <option value="scored">Scored</option><option value="unscored">Unscored</option>
    </select>
    <select id="disc-sort" onchange="discFilter.sortBy=this.value;renderDiscResults('${a.id}')">
      <option value="year">Year ↑</option><option value="year_desc">Year ↓</option>
      <option value="score">Score ↓</option><option value="track_avg">Track avg ↓</option><option value="title">Title A–Z</option>
    </select>
    <span class="filter-count" id="disc-count"></span>
  </div><div id="disc-results"></div>`;
  setTimeout(()=>{
    const q=document.getElementById('disc-q'); if(q) q.value=discFilter.q;
    const t=document.getElementById('disc-type'); if(t) t.value=discFilter.type;
    const l=document.getElementById('disc-listened'); if(l) l.value=discFilter.listened;
    const s=document.getElementById('disc-sort'); if(s) s.value=discFilter.sortBy;
    renderDiscResults(a.id);
  },0);
  return shell;
}

function renderDiscResults(artistId){
  const el=document.getElementById('disc-results'); const cnt=document.getElementById('disc-count');
  if(!el) return;
  // Main releases, with other versions folded under them. Searching looks through everything.
  const all=db.albums.filter(x=>x.artistId===artistId); let list=discFilter.q?[...all]:mainReleases(all); const total=list.length, hidden=all.length-mainReleases(all).length;
  if(discFilter.q){ const q=discFilter.q.toLowerCase(); list=list.filter(x=>x.title.toLowerCase().includes(q)); }
  if(discFilter.type!=='all') list=list.filter(x=>typeLabel(x.type)===discFilter.type);
  if(discFilter.listened==='yes') list=list.filter(x=>x.listened);
  else if(discFilter.listened==='no') list=list.filter(x=>!x.listened);
  else if(discFilter.listened==='scored') list=list.filter(x=>x.score!=null);
  else if(discFilter.listened==='unscored') list=list.filter(x=>x.score==null);

  if(discFilter.sortBy==='year') list.sort(byDate);
  else if(discFilter.sortBy==='year_desc') list.sort((x,y)=>byDate(y,x));
  else if(discFilter.sortBy==='score') list.sort((x,y)=>(parseFloat(y.score)||0)-(parseFloat(x.score)||0));
  else if(discFilter.sortBy==='title') list.sort((x,y)=>x.title.localeCompare(y.title));
  else if(discFilter.sortBy==='track_avg') list.sort((x,y)=>(trackAvg(y.id)||0)-(trackAvg(x.id)||0));

  if(cnt) cnt.textContent=(list.length===total?`${total} release${total===1?'':'s'}`:`${list.length} / ${total}`)+(hidden&&!discFilter.q?` · ${verCount(hidden,'other version')}`:'');
  const filtered=discFilter.q||discFilter.type!=='all'||discFilter.listened!=='all', rest=filtered?'':verOrphans(artistId);
  if(!list.length){ el.innerHTML=`<div class="empty-state"><i class="ti ti-vinyl"></i><p>${total?'No releases match the filter.':rest?'No main releases yet.':'No releases yet.'}</p></div>${rest}`; return; }

  el.innerHTML=`<div class="album-list">`+list.map(x=>{
    const tracks=db.tracks.filter(t=>t.albumId===x.id);
    const cover=x.cover?`<img src="${esc(x.cover)}" alt="${esc(x.title)}" loading="lazy" onerror="this.style.display='none'">`:`<i class="ti ti-vinyl"></i>`;
    const dot=x.listened?`<span class="listened-dot" title="Listened"></span>`:`<span class="unlistened-dot" title="Not listened"></span>`;
    const sp=x.spotifyUri?`<a href="${esc(x.spotifyUri)}" class="spotify-link" title="Open in Spotify" onclick="event.stopPropagation()"><i class="ti ti-brand-spotify"></i></a>`:'';
    const avg=trackAvg(x.id);
    const sm=memberChips(artistId,x.standoutMembers);
    return `<div class="album-row" onclick="goAlbum('${x.id}')">
      <div class="album-thumb">${cover}</div>
      <div class="album-info">
        <div class="album-row-title">${esc(x.title)} ${dot}</div>
        <div class="album-row-meta"><span class="type-pill tp-${esc(typeLabel(x.type))}">${esc(typeLabel(x.type))}</span><span>${yearHtml(x)}</span><span>${tracks.length} track${tracks.length!==1?'s':''}</span>${discFilter.q&&isAlt(x)?'<span>other version</span>':verButton(x)}${sp}${sm}</div>
        ${x.note?`<div class="album-row-note">${esc(x.note)}</div>`:''}
      </div>
      <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
        <button class="icon-btn" onclick="event.stopPropagation();openModal('album','${x.id}','${artistId}')" title="Edit"><i class="ti ti-edit"></i></button>
        <div class="album-score-col">
          ${meterHTML(x.score)}
          <div class="album-score-main">${fmtScore(x.score)}<span>/10</span></div>
          ${avg!=null?`<div class="album-score-avg">avg ${fmtScore(avg)}</div>`:''}
        </div>
      </div>
    </div>${discFilter.q?'':verPanel(x)}`;
  }).join('')+`</div>${rest}`;
}

// ─── Standouts ────────────────────────────────────────────────────────────────
function renderStandouts(a){
  const all=db.tracks.filter(t=>{ const al=trackAlbum(t); return al&&al.artistId===a.id&&t.standout; });
  const albs=[...new Set(all.map(t=>t.albumId))].map(id=>db.albums.find(x=>x.id===id)).filter(Boolean);
  const hasMembers=kpopOn()&&(a.members||[]).length>0;
  const shell=`<div class="filter-bar">
    <select id="so-album" onchange="standoutFilter.albumId=this.value;renderStandoutResults('${a.id}')">
      <option value="all">All releases</option>${albs.map(x=>`<option value="${x.id}">${esc(x.title)}</option>`).join('')}
    </select>
    ${hasMembers?`<select id="so-member" onchange="standoutFilter.memberId=this.value;renderStandoutResults('${a.id}')">
      <option value="all">Any member</option>${a.members.map(m=>`<option value="${m.id}">${esc(m.name)}</option>`).join('')}
    </select>`:''}
    <select id="so-sort" onchange="standoutFilter.sortBy=this.value;renderStandoutResults('${a.id}')">
      <option value="score">Sort: Score ↓</option><option value="album">Sort: Release order</option>
    </select>
    <span class="filter-count" id="so-count"></span>
  </div><div id="standout-results"></div>`;
  setTimeout(()=>{
    const al=document.getElementById('so-album'); if(al) al.value=standoutFilter.albumId;
    const me=document.getElementById('so-member'); if(me) me.value=standoutFilter.memberId;
    const s=document.getElementById('so-sort'); if(s) s.value=standoutFilter.sortBy;
    renderStandoutResults(a.id);
  },0);
  return shell;
}

function renderStandoutResults(artistId){
  const el=document.getElementById('standout-results'); const cnt=document.getElementById('so-count');
  if(!el) return;
  let list=db.tracks.filter(t=>{ const al=trackAlbum(t); return al&&al.artistId===artistId&&t.standout; });
  const total=list.length;
  if(standoutFilter.albumId!=='all') list=list.filter(t=>t.albumId===standoutFilter.albumId);
  if(standoutFilter.memberId!=='all') list=list.filter(t=>(t.standoutMembers||[]).includes(standoutFilter.memberId));
  if(standoutFilter.sortBy==='score') list.sort((x,y)=>(parseFloat(y.score)||0)-(parseFloat(x.score)||0));
  else list.sort((x,y)=>{ const ax=trackAlbum(x),ay=trackAlbum(y); return (ax?.year||0)-(ay?.year||0)||x.num-y.num; });

  if(cnt) cnt.textContent=`${list.length} / ${total}`;
  if(!list.length){ el.innerHTML=`<div class="empty-state"><i class="ti ti-star"></i><p>No standout tracks match. Flag tracks with ★ when scoring.</p></div>`; return; }

  el.innerHTML=list.map(t=>{
    const al=trackAlbum(t);
    const sp=t.spotifyUri?`<a href="${esc(t.spotifyUri)}" class="spotify-link" title="Open in Spotify"><i class="ti ti-brand-spotify"></i></a>`:'';
    return `<div class="standout-row">
      <div class="standout-info">
        <div class="standout-title">${esc(t.title)} ${memberChips(artistId,t.standoutMembers)}</div>
        <div class="standout-sub">${esc(al?.title)} · ${al?yearHtml(al):''} · track ${t.num}${t.durationMs?' · '+fmtDur(t.durationMs):''}</div>
      </div>${sp}
      <div class="standout-score">${fmtScore(t.score)}<span style="font-size:10px;color:var(--text3);">/10</span></div>
    </div>`;
  }).join('');
}

// ─── Members ──────────────────────────────────────────────────────────────────
function renderMembers(a){
  const members=a.members||[];
  let h=`<div class="filter-bar">
    <button class="btn btn-sm btn-accent" onclick="openModal('member','','${a.id}')"><i class="ti ti-plus"></i> Add member</button>
    ${MembersCore.isKpop(a)?`<button class="btn btn-sm" onclick="wdFill('${a.id}')"><i class="ti ti-database-import"></i> ${members.length?'Update':'Fill'} from Wikidata</button>`:''}
    <span class="filter-count">${members.length} member${members.length!==1?'s':''}</span>
  </div>`;

  if(!members.length){
    return h+`<div class="empty-state"><i class="ti ti-users"></i><p>No members yet.<br><span style="font-size:12px;">Optional — useful for groups and bands where you want to track standout performers.</span></p></div>`;
  }

  h+=`<div class="member-grid">`+members.map(m=>{
    const open=m.id===state.memberId;
    const tCount=memberTracks(a,m).length, aCount=memberReleases(a,m).length;
    return `<div class="member-card ${m.favorite?'bias':''} ${m.active===false?'member-inactive':''} ${open?'is-open':''}" data-member="${m.id}" role="button" tabindex="0" aria-expanded="${open}" onclick="viewMember('${m.id}')" onkeydown="if(event.target===this&&(event.key==='Enter'||event.key===' ')){event.preventDefault();viewMember('${m.id}')}">
      <div class="member-card-actions">
        <button class="icon-btn" style="font-size:15px;" onclick="event.stopPropagation();openModal('member','${m.id}','${a.id}')" title="Edit"><i class="ti ti-edit"></i></button>
        <button class="icon-btn is-delete" style="font-size:15px;" onclick="event.stopPropagation();deleteMember('${a.id}','${m.id}')" title="Delete"><i class="ti ti-trash"></i></button>
      </div>
      ${memberPhotoHtml(a,m)}
      <div class="member-name">${m.favorite?'<span class="bias-star">★</span> ':''}${esc(m.name)}</div>
      ${m.realName?`<div class="member-real">${esc(m.realName)}</div>`:''}
      <div class="member-roles">${(m.roles||[]).map(r=>`<span class="role-chip">${esc(r)}</span>`).join('')}</div>
      ${(tCount||aCount)?`<div class="member-stat">${tCount} track${tCount!==1?'s':''}${aCount?` · ${aCount} release${aCount!==1?'s':''}`:''}</div>`:''}
      ${m.note&&!open?`<div class="member-note">${esc(m.note)}</div>`:''}
    </div>${open?memberPanel(a,m):''}`;
  }).join('')+`</div>`;
  return h;
}
const memberTracks=(a,m)=>db.tracks.filter(t=>(t.standoutMembers||[]).includes(m.id)&&trackAlbum(t)?.artistId===a.id).sort((x,y)=>(parseFloat(y.score)||0)-(parseFloat(x.score)||0));
const memberReleases=(a,m)=>db.albums.filter(x=>x.artistId===a.id&&(x.standoutMembers||[]).includes(m.id)).sort((x,y)=>x.year-y.year);
const memberPhotoHtml=(a,m,cls='')=>`<div class="member-photo ph-edit ${cls}" title="${m.image?'Adjust photo':'Add a photo'}" onclick="event.stopPropagation();memberPhoto('${a.id}','${m.id}')">${m.image?`<img src="${esc(m.image)}" alt="${esc(m.name)}" loading="lazy" onerror="this.style.display='none'">`:`<i class="ti ti-user"></i>`}</div>`;

// Opens a member below their row, closes the one that was open. The clicked card
// stays where it is on screen, even when a panel above it closes.
function viewMember(id){
  const a=getArtist(state.artistId), was=state.memberId, m=(a.members||[]).find(x=>x.id===id&&x.id!==was);
  const card=document.querySelector(`.member-card[data-member="${id}"]`); if(!card) return;
  const top=card.getBoundingClientRect().top;
  state.memberId=m?id:null;
  renderArtistView();
  const now=document.querySelector(`.member-card[data-member="${id}"]`);
  window.scrollBy(0,now.getBoundingClientRect().top-top); now.focus({preventScroll:true});
  const p=document.querySelector('.member-panel'); if(!p) return;
  p.classList.add('opening');
  // once it is open: scroll just far enough to show it, but never past its card
  setTimeout(()=>{ if(!p.isConnected) return;
    const over=p.getBoundingClientRect().bottom+24-window.innerHeight, room=now.getBoundingClientRect().top-60;
    if(over>0&&room>0) window.scrollBy({top:Math.min(over,room),behavior:'smooth'});
  },220);
}

// The panel spans the row under the open card; the grid is dense, so the cards after it move up beside it
function memberPanel(a,m){
  const tracks=memberTracks(a,m), albums=memberReleases(a,m);
  const row=(al,title,sub,score)=>`<div class="standout-row rc-click" onclick="goAlbum('${al.id}')"><div class="standout-info"><div class="standout-title">${esc(title)}</div><div class="standout-sub">${esc(sub)}</div></div><div class="standout-score">${fmtScore(score)}</div></div>`;
  return `<div class="member-panel"><div class="member-panel-in">
    <div class="mp-who">${memberPhotoHtml(a,m,'lg')}
      <div class="mp-name">${m.favorite?'<span class="bias-star">★</span> ':''}${esc(m.name)}</div>
      ${m.note?`<div class="mp-note">${esc(m.note)}</div>`:''}
      <div class="mp-btns">${MembersCore.isKpop(a)?`<button class="btn btn-sm" ${fancamAttrs(a.id,m)}><i class="ti ti-brand-youtube"></i> Fancams</button>`:''}
        <button class="btn btn-sm btn-ghost" onclick="openModal('member','${m.id}','${a.id}')"><i class="ti ti-edit"></i> Edit</button></div>
    </div>
    <div class="mp-col"><div class="section-label">Standout tracks · ${tracks.length}</div>
      ${tracks.map(t=>{ const al=trackAlbum(t); return row(al,t.title,`${al.title} · ${al.year}`,t.score); }).join('')||'<div class="rc-dim mp-none">None yet. Pick standout members when you edit a track.</div>'}</div>
    ${albums.length?`<div class="mp-col"><div class="section-label">Standout on releases · ${albums.length}</div>${albums.map(x=>row(x,x.title,`${x.year} · ${typeLabel(x.type)}`,x.score)).join('')}</div>`:''}
    <button class="icon-btn mp-close" title="Close" onclick="viewMember('${m.id}')"><i class="ti ti-x"></i></button>
  </div></div>`;
}

// ─── Timeline ─────────────────────────────────────────────────────────────────
function renderTimeline(a){
  const albums=mainReleases(db.albums.filter(x=>x.artistId===a.id)).sort(byDate);
  const byYear={}; albums.forEach(x=>{ (byYear[x.year]=byYear[x.year]||[]).push(x); });
  if(!Object.keys(byYear).length) return `<div class="empty-state"><i class="ti ti-calendar"></i><p>No releases to display.</p></div>`;
  return `<div class="timeline-items">`+Object.keys(byYear).sort().map(yr=>`
    <div class="timeline-year-row"><div class="tl-year">${esc(yr)}</div>
    <div class="tl-pills">${byYear[yr].map(x=>`<span class="tl-pill" title="${esc(relDate(x).long)}" onclick="goAlbum('${x.id}')">${esc(x.title)}</span>`).join('')}</div></div>`).join('')+`</div>`;
}
