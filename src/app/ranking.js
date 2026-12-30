/* RUNOUT — Song Duels: ranking tab and pool builder. Classic script: shares globals with the other files. */
// ─── Song Duels — Power Ranking ───────────────────────────────────────────────
// Core maths/pairing lives in duel-core.js (window.DuelCore) so it can be
// tested outside the app. Everything here is UI + persistence.
const DC = window.DuelCore;

function getPool(artistId){ return (db.duelPools||[]).find(p=>p.artistId===artistId); }
function todayIso(){ return rdToday(); }   // this PC's date, not UTC

// A pool song links to a library track by stored id, else by any Spotify id
// of the song or its duplicate versions. Deleted tracks simply stop matching.
function libTrackFor(song){
  if(song.trackId){ const t=db.tracks.find(x=>x.id===song.trackId); if(t) return t; }
  const ids=new Set([song.spotifyId,...(song.altIds||[])].filter(Boolean));
  return db.tracks.find(t=>t.spotifyId&&ids.has(t.spotifyId))||null;
}

let _rankView='list';
function setRankView(v){ const y=window.scrollY; _rankView=v; renderArtistView(); window.scrollTo(0,y); }

function tierBadge(letter,faded){
  return `<span class="tier-badge tier-${letter}${faded?' prov':''}" title="${faded?'Tier '+letter+' (provisional)':'Tier '+letter}">${letter}</span>`;
}
function plural(n,w){ return `${n} ${w}${n!==1?'s':''}`; }
function tierStatusLine(t){
  if(t.state==='hidden'){
    if(t.reason==='too-few-songs') return 'Tiers need at least 6 songs in the pool';
    return `Tiers unlock after ${plural(t.duelsToShow,'more duel')}`;
  }
  if(t.state==='provisional') return `Tiers provisional · final after ${plural(t.duelsToFinal,'more duel')}`;
  return 'Tiers final';
}

function renderTierBoard(tiers){
  const prov=tiers.state==='provisional';
  return `<div class="tier-board">`+DC.TIERS.map(L=>{
    const songs=tiers.rows[L];
    const chips=songs.length?songs.map(s=>{
      const tip=[s.title,s.releaseTitle,s.releaseYear,Math.round(s.rating)].filter(Boolean).join(' · ');
      return `<div class="tier-chip${s.duels<DC.TIER_FINAL_AT?' unsettled':''}" title="${esc(tip)}">
        <span class="tier-chip-cover">${s.cover?`<img src="${esc(s.cover)}" alt="" loading="lazy" onerror="this.style.display='none'">`:''}</span>
        <span class="tier-chip-title">${esc(s.title)}</span></div>`;
    }).join(''):'<span class="tier-empty">—</span>';
    return `<div class="tier-row"><div class="tier-label tier-${L}${prov?' prov':''}">${L}</div><div class="tier-songs">${chips}</div></div>`;
  }).join('')+`</div>
  <div class="rank-legend">Sorted by rating within each tier · faded songs have fewer than ${DC.TIER_FINAL_AT} duels, so their tier may still move</div>`;
}

function renderRanking(a){
  const pool=getPool(a.id);
  if(!pool){
    if(!a.spotifyId){
      return `<div class="empty-state"><i class="ti ti-swords"></i><p>Link ${esc(a.name)} to ${catName()} to build a duel pool from their discography.</p>
        <button class="btn btn-sm" style="margin-top:12px;" onclick="openModal('linkArtist','${a.id}')"><i class="ti ${catIcon()}"></i> Link ${catName()}</button></div>`;
    }
    return `<div class="empty-state"><i class="ti ti-swords"></i><p>Rank every ${esc(a.name)} song against each other, two at a time.<br>
      <span style="font-size:12px;">Pulls the full discography, filters remixes and alternate versions, then you review before locking.</span></p>
      <button class="btn btn-accent btn-sm" style="margin-top:14px;" onclick="openPoolBuilder('${a.id}')"><i class="ti ti-plus"></i> Build duel pool</button></div>`;
  }

  const pr=DC.progress(pool);
  const list=DC.ranked(pool);
  const pct=pr.total?Math.round(pr.settled/pr.total*100):0;
  const tiers=DC.computeTiers(pool);
  const showTiers=tiers.state!=='hidden';
  const view=showTiers?_rankView:'list';

  const withManual=list.map(s=>({s,t:libTrackFor(s)})).filter(x=>x.t&&x.t.score!=null)
    .sort((x,y)=>parseFloat(y.t.score)-parseFloat(x.t.score));
  const manualRank=new Map(withManual.map((x,i)=>[x.s.id,i+1]));

  let h=`<div class="rank-head">
    <div class="rank-progress">
      <div class="rank-progress-text"><b>${pr.settled}</b> of ${pr.total} settled · ${plural(pr.duels,'duel')}</div>
      <div class="rank-bar"><div class="rank-bar-fill" style="width:${pct}%"></div></div>
      <div class="rank-tier-status tier-state-${tiers.state}">${tierStatusLine(tiers)}</div>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
      <div class="seg">
        <button class="seg-btn ${view==='list'?'on':''}" onclick="setRankView('list')">List</button>
        <button class="seg-btn ${view==='tiers'?'on':''}" onclick="setRankView('tiers')" ${showTiers?'':`disabled title="${esc(tierStatusLine(tiers))}"`}>Tiers</button>
      </div>
      <button class="btn btn-sm btn-ghost" onclick="openTopShare('${a.id}')" ${list.length?'':'disabled'}><i class="ti ti-share-2"></i> Share</button>
      <button class="btn btn-sm btn-ghost" onclick="openPoolBuilder('${a.id}')"><i class="ti ti-list-check"></i> Edit pool</button>
      <button class="btn btn-sm btn-accent" onclick="openDuel('${a.id}')" ${list.length>=2?'':'disabled'}><i class="ti ti-swords"></i> Duel</button>
    </div>
  </div>`;

  if(!pr.duels){
    h+=`<div class="rank-hint">No duels yet — everything sits at the starting rating. Hit <b>Duel</b> to start; roughly ${pr.total*4} duels settles this pool.</div>`;
  }

  if(view==='tiers') return h+renderTierBoard(tiers);

  h+=`<div class="rank-list">`+list.map((s,i)=>{
    const t=libTrackFor(s);
    const mr=manualRank.get(s.id);
    const diverge=mr!=null && Math.abs(mr-(i+1))>=10;
    const unsettled=s.duels<DC.SETTLED_AT;
    const thumb=s.cover?`<img src="${esc(s.cover)}" alt="" loading="lazy" onerror="this.style.display='none'">`:'<i class="ti ti-music"></i>';
    const badge=showTiers?tierBadge(tiers.byId.get(s.id), tiers.state==='provisional'||s.duels<DC.TIER_FINAL_AT):'';
    return `<div class="rank-row">
      <div class="rank-num">${i+1}</div>
      <div class="rank-thumb">${thumb}</div>
      <div class="rank-info">
        <div class="rank-title">${badge}<span class="rank-title-text">${esc(s.title)}</span>${unsettled?' <span class="unsettled-dot" title="Fewer than '+DC.SETTLED_AT+' duels — position not settled yet"></span>':''}</div>
        <div class="rank-sub">${esc(s.releaseTitle||'')}${s.releaseYear?' · '+esc(s.releaseYear):''}</div>
      </div>
      ${s.spotifyUri?`<a href="${esc(s.spotifyUri)}" class="spotify-link" title="Open in Spotify"><i class="ti ti-brand-spotify"></i></a>`:''}
      <div class="rank-col rank-duels" title="${s.wins}W · ${s.losses}L · ${s.draws}D">${s.duels} <span>duels</span></div>
      <div class="rank-col rank-manual" title="Your manual track score${mr?` (#${mr} by score)`:''}">${t&&t.score!=null?fmtScore(t.score):'—'}${diverge?` <span class="rank-diverge" title="Ranked #${i+1} by duels but #${mr} by your manual score">⚡</span>`:''}</div>
      <div class="rank-col rank-rating">${Math.round(s.rating)}</div>
    </div>`;
  }).join('')+`</div>
  <div class="rank-legend">Rating starts at 1500 · <span class="unsettled-dot"></span> fewer than ${DC.SETTLED_AT} duels · ⚡ duel rank and manual-score rank 10+ places apart</div>`;
  return h;
}

// ─── Pool builder (build + edit) ─────────────────────────────────────────────
let _pb=null; // { artistId, cands, editing }

async function openPoolBuilder(artistId){
  const a=getArtist(artistId);
  if(!a?.spotifyId){ openModal('linkArtist',artistId); return; }
  const pool=getPool(artistId);
  const mr=document.getElementById('modal-root');
  mr.innerHTML=`<div class="modal-backdrop"><div class="modal" style="max-width:680px;">
    <div class="modal-title">${pool?'Edit':'Build'} duel pool — ${esc(a.name)}</div>
    <div class="search-loading" id="pb-status">Fetching discography from ${catName()}…</div>
    <div class="form-actions"><button class="btn" onclick="closeModal()">Cancel</button></div>
  </div></div>`;

  const off=window.api.onPoolProgress(p=>{
    const el=document.getElementById('pb-status');
    if(el&&p.total) el.textContent=`Fetching tracks — release ${p.done} of ${p.total}…`;
  });
  const r=await window.api.spotifyArtistTracks(a.spotifyId);
  off();
  const status=document.getElementById('pb-status');
  if(!status) return; // cancelled while fetching — nothing saved
  if(!r.ok){
    status.innerHTML=`<span style="color:var(--accent);">Could not build the pool.</span><br><br>
      <span style="font-family:var(--mono);font-size:11px;color:var(--text2);word-break:break-word;">${esc(r.error)}</span>`;
    return;
  }

  const excludedIds=new Set((pool?.excluded||[]).map(x=>x.spotifyId));
  const cands=DC.buildCandidates(r.data,{excludedIds});
  if(pool){
    for(const c of cands){
      const ids=c.versions.map(v=>v.spotifyId);
      const song=pool.songs.find(s=>ids.includes(s.spotifyId)||(s.altIds||[]).some(x=>ids.includes(x)));
      if(song){
        c.songId=song.id;
        c.include=song.active!==false;
        const idx=c.versions.findIndex(v=>v.spotifyId===song.spotifyId);
        if(idx>=0) c.repIndex=idx;
      }
    }
  }
  if(!cands.length){ status.textContent=catName()+' returned no tracks for this artist.'; return; }
  _pb={ artistId, cands, editing:!!pool };
  renderPoolBuilder();
}

function pbMeta(c){
  const v=c.versions[c.repIndex];
  return `${esc(v.releaseTitle)}${v.releaseYear?' · '+esc(v.releaseYear):''}${v.durationMs?' · '+fmtDur(v.durationMs):''}`;
}

function pbRow(c){
  const v=c.versions[c.repIndex];
  const pool=getPool(_pb.artistId);
  const song=c.songId&&pool?pool.songs.find(s=>s.id===c.songId):null;
  const thumb=v.cover?`<img src="${esc(v.cover)}" alt="" loading="lazy">`:'<i class="ti ti-music"></i>';
  const dupes=c.versions.length>1
    ? `<select class="pb-rep" onclick="event.stopPropagation()" onchange="pbSetRep('${c.key}',this.value)" title="This song appears on ${c.versions.length} releases — pick which version represents it">
        ${c.versions.map((x,i)=>`<option value="${i}" ${i===c.repIndex?'selected':''}>${esc(x.releaseTitle)}${x.releaseYear?' ('+x.releaseYear+')':''}</option>`).join('')}
       </select>`
    : '';
  return `<label class="sync-row pb-row ${c.include?'on':''}" data-key="${c.key}">
    <input type="checkbox" ${c.include?'checked':''} onchange="pbToggle('${c.key}')">
    <div class="sr-thumb">${thumb}</div>
    <div class="sr-info">
      <div class="sr-title">${esc(v.title)}</div>
      <div class="sr-meta" id="pbm-${c.key}">${pbMeta(c)}</div>
      ${c.versions.length>1?`<div class="sr-meta">on ${c.versions.length} releases · ${dupes}</div>`:''}
    </div>
    ${c.reason?`<span class="sync-badge" title="${c.match?'Matched “'+esc(c.match)+'”':''}">${esc(c.reason)}</span>`:''}
    ${song?`<span class="sync-badge">in pool · ${song.duels} duels</span>`:''}
  </label>`;
}

function renderPoolBuilder(){
  const a=getArtist(_pb.artistId);
  const inc=_pb.cands.filter(c=>!c.reason);
  const exc=_pb.cands.filter(c=>c.reason);
  const groups={};
  exc.forEach(c=>{ (groups[c.reason]=groups[c.reason]||[]).push(c); });
  const dupCount=_pb.cands.filter(c=>c.versions.length>1).length;

  const mr=document.getElementById('modal-root');
  mr.innerHTML=`<div class="modal-backdrop"><div class="modal" style="max-width:680px;">
    <div class="modal-title">${_pb.editing?'Edit':'Build'} duel pool — ${esc(a.name)}</div>
    <div style="font-size:12px;color:var(--text2);margin-bottom:14px;line-height:1.5;">
      ${_pb.cands.length} unique songs found${dupCount?` · ${dupCount} appear on several releases and were merged`:''}.
      Alternate versions are unticked by default — tick any you want in the running.
    </div>
    <div style="max-height:52vh;overflow-y:auto;padding-right:4px;" id="pb-scroll">
      <div class="section-label" style="margin-bottom:8px;">Songs · ${inc.length}</div>
      <div class="sync-list">${inc.map(pbRow).join('')}</div>
      ${Object.keys(groups).map(reason=>`
        <div style="margin-top:18px;padding-top:14px;border-top:1px solid var(--border);">
          <div class="section-label" style="margin-bottom:8px;">${esc(reason)} · ${groups[reason].length}</div>
          <div class="sync-list">${groups[reason].map(pbRow).join('')}</div>
        </div>`).join('')}
    </div>
    <div class="form-actions" style="justify-content:space-between;align-items:center;">
      <div>${_pb.editing?`<button class="btn btn-sm btn-ghost" onclick="pbReset()" title="Clear all duels and ratings, keep the song list"><i class="ti ti-refresh"></i> Reset ratings</button>`:''}</div>
      <div style="display:flex;gap:8px;align-items:center;">
        <span id="pb-count" style="font-size:12px;font-family:var(--mono);color:var(--text3);"></span>
        <button class="btn" onclick="closeModal()">Cancel</button>
        <button class="btn btn-accent" id="pb-lock" onclick="pbLock()">Lock pool</button>
      </div>
    </div>
  </div></div>`;
  pbUpdateCount();
}

// Toggle without re-rendering, so scroll position and loaded covers survive
function pbToggle(key){
  const c=_pb.cands.find(x=>x.key===key); if(!c) return;
  c.include=!c.include;
  document.querySelector(`.pb-row[data-key="${key}"]`)?.classList.toggle('on',c.include);
  pbUpdateCount();
}
function pbSetRep(key,idx){
  const c=_pb.cands.find(x=>x.key===key); if(!c) return;
  c.repIndex=parseInt(idx,10)||0;
  const el=document.getElementById(`pbm-${key}`); if(el) el.innerHTML=pbMeta(c);
}
function pbUpdateCount(){
  const n=_pb.cands.filter(c=>c.include).length;
  const cnt=document.getElementById('pb-count'); if(cnt) cnt.textContent=`${n} selected`;
  const btn=document.getElementById('pb-lock');
  if(btn){ btn.disabled=n<4; btn.style.opacity=n<4?'0.5':''; btn.title=n<4?'A pool needs at least 4 songs':''; }
}

async function pbLock(){
  const chosen=_pb.cands.filter(c=>c.include);
  if(chosen.length<4){ toast('A pool needs at least 4 songs'); return; }
  let pool=getPool(_pb.artistId);
  if(!pool){
    pool={ id:uid(), artistId:_pb.artistId, createdAt:todayIso(), lockedAt:null, songs:[], excluded:[], history:[] };
    db.duelPools.push(pool);
  }
  let added=0;
  for(const c of _pb.cands){
    const v=c.versions[c.repIndex];
    if(c.songId){
      const s=pool.songs.find(x=>x.id===c.songId);
      if(s){
        s.active=c.include;
        // Representative changed → swap display data, keep rating + history
        Object.assign(s,{ title:v.title, spotifyId:v.spotifyId, spotifyUri:v.uri, releaseTitle:v.releaseTitle,
          releaseYear:v.releaseYear, cover:v.cover, coverLg:v.coverLg, durationMs:v.durationMs,
          altIds:c.versions.map(x=>x.spotifyId).filter(Boolean) });
      }
    } else if(c.include){
      const s=DC.newSongFromCandidate(c,uid());
      s.trackId=libTrackFor(s)?.id||null;
      pool.songs.push(s); added++;
    }
    // Remember curation so a later re-sync doesn't re-suggest rejected songs
    const ids=c.versions.map(x=>x.spotifyId).filter(Boolean);
    pool.excluded=(pool.excluded||[]).filter(x=>!ids.includes(x.spotifyId));
    if(!c.include) pool.excluded.push({ spotifyId:v.spotifyId, title:v.title, reason:c.reason||'unticked' });
  }
  pool.lockedAt=todayIso();
  const editing=_pb.editing;
  _pb=null;
  await saveDb(); closeModal();
  state.artistSubTab='ranking';
  renderArtistView();
  toast(editing?`Pool updated${added?` · ${added} new song${added!==1?'s':''} start at 1500`:''}`:`Pool locked · ${chosen.length} songs`);
}

async function pbReset(){
  const pool=getPool(_pb?.artistId); if(!pool) return;
  if(!confirm(`Reset all ${pool.history.length} duels for this pool? The song list is kept; every rating goes back to 1500. This can't be undone.`)) return;
  pool.history=[];
  DC.recompute(pool);
  await saveDb();
  toast('Ratings reset');
  closeModal(); renderArtistView();
}
