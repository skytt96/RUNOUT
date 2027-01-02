/* RUNOUT — release page: tracks and scores. Classic script: shares globals with the other files. */
// ─── Album detail ─────────────────────────────────────────────────────────────
function renderAlbumView(){ const r=renderAlbumViewInner(); fillDates(db.albums.find(x=>x.id===state.albumId).artistId); try{ lfDecorate(); }catch(e){} try{ runDecorate(); }catch(e){} return r; }
function renderAlbumViewInner(){
  const root=document.getElementById('view-root');
  const al=db.albums.find(x=>x.id===state.albumId);
  const a=getArtist(al.artistId);
  const tracks=db.tracks.filter(t=>t.albumId===al.id).sort((x,y)=>x.num-y.num);
  const cover=al.cover?`<img src="${esc(al.cover)}" alt="${esc(al.title)}" loading="lazy" onerror="this.style.display='none'">`:`<i class="ti ti-vinyl" style="font-size:30px;"></i>`;
  const spBtn=al.spotifyUri||al.spotifyId
    ? `<a href="${esc(al.spotifyUri||srcUrl('album',al.spotifyId))}" class="btn btn-sm ${isDz(al.spotifyId)?'':'btn-spotify'}"><i class="ti ${srcIcon(al.spotifyId)}"></i> Open in ${srcName(al.spotifyId)}</a>${al.spotifyId?`<button class="btn btn-sm" onclick="reactToRelease('${esc(al.spotifyId)}')" title="Add its tracks to your listening session"><i class="ti ti-broadcast"></i> React</button>`:''}`
    : `<button class="btn btn-sm btn-ghost" onclick="openModal('linkSpotify','${al.id}')"><i class="ti ${catIcon()}"></i> Link ${catName()}</button>`;

  const ranked=db.albums.filter(x=>x.artistId===al.artistId&&x.score!=null).sort((x,y)=>parseFloat(y.score)-parseFloat(x.score));
  const rank=ranked.findIndex(x=>x.id===al.id);
  const rankBadge=rank>=0?`<span class="album-rank-badge">#${rank+1} of ${ranked.length} · ${esc(a.name)}</span>`:'';

  const avg=trackAvg(al.id);
  const scored=tracks.filter(t=>t.score!=null).length;
  const diverge=avg!=null&&al.score!=null&&Math.abs(parseFloat(al.score)-avg)>=1;
  const hasMembers=kpopOn()&&(a.members||[]).length>0;

  let h=`<div class="page-header">
    <div style="font-size:13px;color:var(--text3);font-family:var(--mono);">${esc(a.name)}</div>
    <div class="page-actions">${runButtonHtml(al)}${spBtn}
      ${arvButtonHtml(al)}
      <button class="btn btn-sm btn-ghost" onclick="openShareModal('${al.id}')"><i class="ti ti-share-2"></i> Share</button>
      <button class="btn btn-sm btn-ghost" onclick="openModal('album','${al.id}','${al.artistId}')"><i class="ti ti-edit"></i> Edit</button>
      <button class="btn btn-accent btn-sm" onclick="openModal('track','','${al.id}')"><i class="ti ti-plus"></i> Track</button>
    </div>
  </div>
  <div class="album-header-card">
    <div class="album-cover-lg">${cover}</div>
    <div style="flex:1;">
      <div class="album-header-title">${esc(al.title)}</div>
      <div class="album-header-meta">
        <span class="type-pill tp-${esc(typeLabel(al.type))}">${esc(typeLabel(al.type))}</span>
        <span id="album-date">${dateHtml(al)}</span>
        <span class="listened-toggle" onclick="toggleAlbumListened('${al.id}')" title="Click to toggle">
          ${al.listened?'<span class="listened-dot"></span> listened':'<span class="unlistened-dot"></span> not listened'}
        </span>
        ${rankBadge}
        ${arvMarkHtml(al)}
        ${lfReady()?`<span class="lf-count" data-lf-album="${lfKey(getArtist(al.artistId)?.name||'',al.title)}" style="display:none"></span>`:''}
      </div>
      <div class="album-score-row">
        <span style="align-self:center;display:inline-flex;flex-shrink:0;min-width:max-content;margin-right:4px;">${meterHTML(al.score,'lg')}</span>
        <div style="display:flex;align-items:baseline;gap:4px;">
          <input type="number" class="album-header-score album-score-input" min="1" max="10" step="0.01" value="${al.score!=null?al.score:''}" placeholder="—" title="Release score — type to change, Enter to save" style="width:${Math.max(1,String(al.score??'').length)+1}ch" oninput="this.style.width=(Math.max(1,this.value.length)+1)+'ch';liveMeter(this)"
            onchange="inlineScoreAlbum('${al.id}',this.value)" onkeydown="if(event.key==='Enter')this.blur()">
          <span style="font-size:13px;color:var(--text3);font-family:var(--mono);">/10</span>
        </div>
        <div class="album-avg-wrap">${albumAvgHtml(al)}</div>
        ${histSlot('a'+al.id)}
      </div>
      ${hasMembers?`<div style="margin-top:10px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <span style="font-size:11px;font-family:var(--mono);color:var(--text3);text-transform:uppercase;letter-spacing:.05em;">Standout</span>
        ${memberChips(al.artistId,al.standoutMembers)||'<span style="font-size:12px;color:var(--text3);font-style:italic;">none</span>'}
        <button class="icon-btn" style="font-size:14px;" onclick="openModal('albumMembers','${al.id}')" title="Set standout members"><i class="ti ti-pencil"></i></button>
      </div>`:''}
      ${verNote(al)}
      ${al.note?`<div class="album-header-note">${esc(al.note)}</div>`:''}
    </div>
  </div>
  ${cbCardHtml(al)}
  ${listenNudgeHtml(al)}
  <div class="section-label" id="tracks-label">Tracks</div>`;

  if(!tracks.length){
    h+=`<div class="empty-state"><i class="ti ti-music"></i><p>No tracks yet.</p>
      ${al.spotifyId?`<button class="btn btn-sm ${isDz(al.spotifyId)?'':'btn-spotify'}" style="margin-top:12px;" onclick="pullTracks('${al.id}')"><i class="ti ti-download"></i> Pull tracks from ${srcName(al.spotifyId)}</button>`:''}
    </div>`;
  } else {
    h+=`<div class="track-list">`+tracks.map(t=>{
      const sp=t.spotifyUri?`<a href="${esc(t.spotifyUri)}" class="spotify-link" title="Open in Spotify"><i class="ti ti-brand-spotify"></i></a>`:'';
      return `<div class="track-row" data-track-id="${t.id}">
        <div class="track-num">${t.num}</div>
        <div class="track-name ${t.standout?'standout':''}">
          <span>${esc(t.title)}</span>
          ${memberChips(al.artistId,t.standoutMembers)}
          ${histSlot('t'+t.id)}
        </div>
        ${lfReady()?`<span class="lf-tcount" data-lf-track="${lfKey(getArtist(al.artistId)?.name||'',t.title)}"></span>`:''}
        <div class="track-dur">${t.durationMs?fmtDur(t.durationMs):''}</div>
        <div class="track-actions">${starBtn(t)}${sp}
          <button class="icon-btn np-heard ${(t.heard||t.score!=null)?'on':''}" style="font-size:15px;" onclick="toggleTrackHeard('${t.id}')" title="${t.score!=null?'Rated tracks count as heard':(t.heard?'Heard — click to undo':'Mark as heard')}"><i class="ti ti-ear"></i></button>
          <button class="icon-btn" style="font-size:15px;" onclick="openModal('track','${t.id}','${al.id}')" title="Edit"><i class="ti ti-edit"></i></button>
          <button class="icon-btn" style="font-size:15px;" onclick="deleteTrack('${t.id}')" title="Delete"><i class="ti ti-trash"></i></button>
        </div>
        ${meterHTML(t.score)}
        <div class="score-stepper">
          <input type="number" class="track-score-input" min="1" max="10" step="0.01" value="${t.score!=null?t.score:''}" placeholder="—" title="Score 1–10"
            oninput="liveMeter(this)" onfocus="trackRowFocus(this,true)" onblur="trackRowFocus(this,false)"
            onchange="inlineScoreTrack('${t.id}',this.value)"
            onkeydown="if(event.key==='Tab'){event.preventDefault();focusNextTrackScore(this)}">
          <div class="score-stepper-arrows">
            <button type="button" tabindex="-1" onclick="stepTrackScore(this,0.1)" title="+0.1"><i class="ti ti-chevron-up"></i></button>
            <button type="button" tabindex="-1" onclick="stepTrackScore(this,-0.1)" title="-0.1"><i class="ti ti-chevron-down"></i></button>
          </div>
        </div>
      </div>`;
    }).join('')+`</div>`;
  }
  root.innerHTML=h+etchStrip(al);
}

// ─── Standout star ───────────────────────────────────────────────────────────
// The same button on the release page, Now Playing and the bar. It changes in place,
// so a score you're typing somewhere else on the page is left alone.
const starTitle=on=>on?'Standout track. Click to undo':'Make this a standout track';
function starBtn(t){
  const on=!!t.standout;
  return `<button class="icon-btn star-btn ${on?'on':''}" data-star="${t.id}" aria-pressed="${on}" title="${starTitle(on)}" onclick="toggleStandout('${t.id}')"><i class="ti ti-star${on?'-filled':''}"></i></button>`;
}
async function toggleStandout(trackId){
  const t=db.tracks.find(x=>x.id===trackId); if(!t) return;
  const on=t.standout=!t.standout;
  document.querySelectorAll(`[data-star="${trackId}"]`).forEach(b=>{
    b.classList.toggle('on',on); b.setAttribute('aria-pressed',on); b.title=starTitle(on);
    b.firstElementChild.className='ti ti-star'+(on?'-filled':'');
  });
  document.querySelector(`.track-row[data-track-id="${trackId}"] .track-name`)?.classList.toggle('standout',on);
  await saveDb();
  if(document.getElementById('standout-results')&&trackAlbum(t)?.artistId===state.artistId) renderStandoutResults(state.artistId);
}

function trackRowFocus(inputEl,on){
  const row=inputEl.closest('.track-row');
  if(row) row.classList.toggle('editing',on);
}

function stepTrackScore(btnEl,delta){
  const wrap=btnEl.closest('.score-stepper');
  const input=wrap.querySelector('.track-score-input');
  const row=wrap.closest('.track-row');
  const trackId=row?.dataset.trackId;
  let v=parseFloat(input.value);
  if(isNaN(v)) v=delta>0?1:10; // starting from empty: up begins at 1, down begins at 10
  v=Math.max(1,Math.min(10,parseFloat((v+delta).toFixed(2))));
  input.value=v;
  liveMeter(input); paintScore(input);
  input.focus();
  if(trackId) inlineScoreTrack(trackId,String(v));
}

// Release score next to the track average. The release score stays its own
// number (coherence etc. can move it); "Use track avg" copies the average once.
function albumAvgHtml(al){
  const ts=db.tracks.filter(t=>t.albumId===al.id), avg=trackAvg(al.id);
  if(avg==null) return '';
  const scored=ts.filter(t=>t.score!=null).length;
  const r2=Math.round(avg*100)/100;
  const diverge=al.score!=null&&Math.abs(parseFloat(al.score)-avg)>=1;
  const same=al.score!=null&&Math.abs(parseFloat(al.score)-r2)<0.005;
  return `<div class="album-track-avg ${diverge?'diverge':''}" title="${scored} of ${ts.length} tracks scored">track avg ${fmtScore(avg)}${diverge?' ⚡':''}</div>
    ${same?'':`<button class="btn btn-sm btn-ghost avg-use" onclick="useTrackAvg('${al.id}')" title="Set the release score to the track average (${fmtScore(r2)})"><i class="ti ti-arrow-left"></i> Use track avg</button>`}`;
}
function updateAlbumAvgUi(albumId){
  const al=db.albums.find(x=>x.id===albumId), el=document.querySelector('.album-avg-wrap');
  if(al&&el&&state.albumId===albumId){ el.innerHTML=albumAvgHtml(al); cbRefreshCard(); }
}
async function inlineScoreAlbum(id,raw){
  const al=db.albums.find(x=>x.id===id); if(!al) return;
  const v=String(raw).trim()===''?null:parseFloat(parseFloat(raw).toFixed(2));
  if(v!==null&&(isNaN(v)||v<1||v>10)){ toast('Scores go from 1 to 10'); refreshView(); return; }
  al.score=v; await saveDb();
  updateAlbumAvgUi(id);
  const inp=document.querySelector(`[data-rel-score="${id}"]`); if(inp&&inp!==document.activeElement) inp.value=v??'';
}
async function useTrackAvg(id){
  const avg=trackAvg(id); if(avg==null) return;
  const v=Math.round(avg*100)/100;
  await inlineScoreAlbum(id,String(v));
  const inp=document.querySelector('.album-score-input'); if(inp&&state.albumId===id){ inp.value=v; inp.style.width=(Math.max(1,String(v).length)+1)+'ch'; }
  if(state.tab==='stats'&&!state.albumId) renderStatsResults();
  toast(`Release score set to ${fmtScore(v)}`);
}

async function inlineScoreTrack(id,raw){
  const t=db.tracks.find(x=>x.id===id); if(!t) return;
  const v=raw.trim()===''?null:parseFloat(parseFloat(raw).toFixed(2));
  if(v!==null&&(isNaN(v)||v<1||v>10)) return;
  t.score=v; if(v!=null) t.heard=true; await saveDb(); npRefreshUI(); updateListenNudge(t.albumId);
  const al=db.albums.find(x=>x.id===t.albumId);
  const avg=trackAvg(t.albumId);
  const scored=db.tracks.filter(x=>x.albumId===t.albumId&&x.score!=null).length;
  const totalT=db.tracks.filter(x=>x.albumId===t.albumId).length;
  const diverge=avg!=null&&al?.score!=null&&Math.abs(parseFloat(al.score)-avg)>=1;
  updateAlbumAvgUi(t.albumId);
}
function focusNextTrackScore(cur){
  const ins=[...document.querySelectorAll('.track-score-input')];
  const i=ins.indexOf(cur); if(i>=0&&i<ins.length-1) ins[i+1].focus();
}
