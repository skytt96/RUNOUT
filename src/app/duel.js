/* RUNOUT — duel screen. Classic script: shares globals with the other files. */
// ─── Duel screen ─────────────────────────────────────────────────────────────
let _duel=null; // { artistId, pair:[a,b], skipped:Set, busy }

function openDuel(artistId){
  const pool=getPool(artistId); if(!pool) return;
  _duel={ artistId, pair:null, skipped:new Set(), busy:false };
  duelNext();
  if(!_duel.pair){ toast('Need at least 2 active songs'); _duel=null; return; }
  document.addEventListener('keydown',duelKeys,true);
  document.documentElement.classList.add('duel-open');
  renderDuel();
}

// The duel overlay serves Power Ranking (one artist's pool) and the Bias Duel.
function duelPool(){ return _duel&&_duel.bias?biasPool():getPool(_duel.artistId); }
function duelNext(){
  const pool=duelPool();
  _duel.pair=DC.pickPair(pool,Math.random,_duel.skipped);
}

function duelCard(s,side){
  const img=s.coverLg||s.cover, m=_duel.bias&&getMember(s.artistId,s.memberId);
  return `<div class="duel-card" onclick="duelPick('${side}')"${_duel.bias?` oncontextmenu="event.preventDefault();duelPhoto('${side}')"`:''}>
    <div class="duel-cover">${img?`<img src="${esc(img)}" alt="" onerror="this.remove()">`:`<i class="ti ti-${_duel&&_duel.bias?'user':'music'}"></i>`}</div>
    <div class="duel-title">${esc(s.title)}</div>
    <div class="duel-sub">${esc(s.releaseTitle||'')}${s.releaseYear?' · '+esc(s.releaseYear):''}</div>
    ${s.spotifyUri?`<button class="duel-play" title="Open in Spotify" onclick="event.stopPropagation();window.api.openExternal('${esc(s.spotifyUri)}')"><i class="ti ti-brand-spotify"></i></button>`:''}
    ${_duel.bias?`<button class="duel-play duel-photo" title="Change photo (or right-click)" aria-label="Change photo of ${esc(s.title)}" onclick="event.stopPropagation();duelPhoto('${side}')"><i class="ti ti-crop"></i></button>`:''}
    ${m?`<button class="btn btn-sm btn-ghost duel-yt" ${fancamAttrs(s.artistId,m)}><i class="ti ti-brand-youtube"></i> Fancams</button>`:''}
    <div class="duel-key">${side==='a'?'←':'→'}</div>
  </div>`;
}

function renderDuel(){
  const root=document.getElementById('duel-root');
  if(!_duel){ root.innerHTML=''; return; }
  const a=_duel.bias?{name:'Bias Duel'}:getArtist(_duel.artistId);
  const pool=duelPool();
  const pr=DC.progress(pool);
  const [L,R]=_duel.pair;
  root.innerHTML=`<div class="duel-overlay${_duel.bias?' bias':''}">
    <div class="duel-top">
      <div><div class="duel-artist">${esc(a.name)}</div>
      <div class="duel-counter">Duel ${pr.duels+1} · ${pr.settled} of ${pr.total} settled</div></div>
      <button class="btn btn-sm" onclick="closeDuel()">Done <span class="duel-kbd">Esc</span></button>
    </div>
    <div class="duel-bar"><div class="rank-bar-fill" style="width:${pr.total?Math.round(pr.settled/pr.total*100):0}%"></div></div>
    <div class="duel-arena" id="duel-arena">
      ${duelCard(L,'a')}
      <div class="duel-vs">vs</div>
      ${duelCard(R,'b')}
    </div>
    ${_duel.bias?'<div class="duel-tip">Right-click a photo to change it</div>':''}
    <div class="duel-controls">
      <button class="btn btn-sm btn-ghost" onclick="duelUndo()" ${pr.duels?'':'disabled'}><i class="ti ti-arrow-back-up"></i> Undo <span class="duel-kbd">Ctrl+Z</span></button>
      <button class="btn btn-sm" onclick="duelPick('draw')"><i class="ti ti-equal"></i> Can't decide <span class="duel-kbd">↓</span></button>
      <button class="btn btn-sm btn-ghost" onclick="duelSkip()"><i class="ti ti-player-skip-forward"></i> Skip <span class="duel-kbd">Space</span></button>
    </div>
  </div>`;
}

// Bias Duel: change a photo without leaving the duel; the same two stay up
function duelPhoto(side){
  if(!_duel||_duel.busy||!_duel.pair) return;
  const s=_duel.pair[side==='a'?0:1];
  memberPhoto(s.artistId,s.memberId,null,()=>{
    if(!_duel?.bias) return;
    const songs=biasPool().songs;
    _duel.pair=_duel.pair.map(x=>songs.find(y=>y.id===x.id)||x);
    renderDuel();
  });
}

async function duelPick(side){
  if(!_duel||_duel.busy||!_duel.pair) return;
  _duel.busy=true;
  const pool=duelPool();
  const [L,R]=_duel.pair;
  const result=side==='a'?'a':side==='b'?'b':'draw';
  DC.recordDuel(pool,L.id,R.id,result);
  saveDb();
  const arena=document.getElementById('duel-arena');
  if(arena){
    const cards=arena.querySelectorAll('.duel-card');
    if(result==='a') cards[0]?.classList.add('won'); else if(result==='b') cards[1]?.classList.add('won');
    arena.classList.add('leaving');
  }
  setTimeout(()=>{ if(!_duel) return; duelNext(); _duel.busy=false; renderDuel(); },150);
}

function duelSkip(){
  if(!_duel||_duel.busy||!_duel.pair) return;
  const [L,R]=_duel.pair;
  _duel.skipped.add(DC.pairKey(L.id,R.id));
  duelNext(); renderDuel();
}

async function duelUndo(){
  if(!_duel||_duel.busy) return;
  const pool=duelPool();
  const last=DC.undoLast(pool);
  if(!last){ toast('Nothing to undo'); return; }
  await saveDb();
  // Put the undone pair back on screen so it can be re-decided
  const L=pool.songs.find(s=>s.id===last.a), R=pool.songs.find(s=>s.id===last.b);
  if(L&&R&&L.active!==false&&R.active!==false) _duel.pair=[L,R]; else duelNext();
  renderDuel();
  toast('Last duel undone');
}

function duelKeys(e){
  if(!_duel) return;
  if(document.getElementById('modal-root').innerHTML||document.getElementById('photo-root')) return;
  const k=e.key;
  if(k==='ArrowLeft'){ e.preventDefault(); duelPick('a'); }
  else if(k==='ArrowRight'){ e.preventDefault(); duelPick('b'); }
  else if(k==='ArrowDown'){ e.preventDefault(); duelPick('draw'); }
  else if(k===' '){ e.preventDefault(); duelSkip(); }
  else if((e.ctrlKey||e.metaKey)&&k.toLowerCase()==='z'){ e.preventDefault(); duelUndo(); }
  else if(k==='Escape'){ e.preventDefault(); e.stopPropagation(); closeDuel(); }
}

function closeDuel(){
  document.removeEventListener('keydown',duelKeys,true);
  document.documentElement.classList.remove('duel-open');
  const wasBias=_duel&&_duel.bias;
  _duel=null;
  renderDuel();
  if(wasBias){ if(state.tab==='bias'&&!state.artistId) renderBiasView(); return; }
  if(state.artistId){ state.artistSubTab='ranking'; renderArtistView(); }
}
