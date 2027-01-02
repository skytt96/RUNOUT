/* RUNOUT — tabs, back / forward history, breadcrumbs. Classic script: shares globals with the other files. */
// ─── Nav ──────────────────────────────────────────────────────────────────────
// Re-render whatever page is open after a change made elsewhere (Now Playing bar,
// background pulls) — but never while you're typing in it.
function refreshView(){
  const ae=document.activeElement;
  if(ae && document.getElementById('view-root')?.contains(ae) && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return;
  render();
}
// ─── Back / forward history ──────────────────────────────────────────────────
// Every page the app renders (tab, artist, release, festival) is recorded once;
// mouse back/forward, Alt+←/→ and the ‹ › buttons walk it. Scroll is restored.
const _hist={ stack:[], i:-1, walking:false };
function histKey(){ return [state.tab, state.artistId||'', state.albumId||'', state.festivalId||'', state.gigId||''].join('|'); }
function histRecord(){
  if(_hist.walking) return;
  const k=histKey(), cur=_hist.stack[_hist.i];
  if(cur && cur.key===k) return;
  if(cur) cur.y=window.scrollY;
  _hist.stack=_hist.stack.slice(0,_hist.i+1);
  _hist.stack.push({ key:k, tab:state.tab, artistId:state.artistId, albumId:state.albumId, festivalId:state.festivalId, gigId:state.gigId, y:0 });
  if(_hist.stack.length>100) _hist.stack.shift();
  _hist.i=_hist.stack.length-1;
  histButtons();
}
function histButtons(){
  const b=document.getElementById('hist-back'), f=document.getElementById('hist-fwd');
  if(b) b.classList.toggle('off', _hist.i<=0);
  if(f) f.classList.toggle('off', _hist.i>=_hist.stack.length-1);
}
function histGo(dir){
  if(document.getElementById('modal-root')?.innerHTML.trim()){ if(dir<0) closeModal(); return; }
  const j=_hist.i+dir; if(j<0||j>=_hist.stack.length) return;
  const ae=document.activeElement; // let a half-typed score save first
  if(ae&&ae.matches&&ae.matches(SCORE_INPUT_SEL)&&ae.value!==ae.defaultValue) ae.dispatchEvent(new Event('change',{bubbles:true}));
  if(ae&&ae.blur&&ae!==document.body) ae.blur();
  const cur=_hist.stack[_hist.i]; if(cur) cur.y=window.scrollY;
  const e=_hist.stack[j];
  if(e.artistId&&!getArtist(e.artistId)){ _hist.stack.splice(j,1); if(j<_hist.i) _hist.i--; histButtons(); return histGo(dir); }
  if(e.albumId&&!db.albums.some(x=>x.id===e.albumId)){ _hist.stack.splice(j,1); if(j<_hist.i) _hist.i--; histButtons(); return histGo(dir); }
  _hist.i=j; _hist.walking=true;
  try{
    state.tab=e.tab; state.artistId=e.artistId; state.albumId=e.albumId; state.festivalId=e.festivalId; state.gigId=e.gigId||null; state.memberId=null;
    const inPage=e.artistId;
    document.querySelectorAll('.nav-item').forEach(el=>el.classList.toggle('active', !inPage && el.dataset.tab===e.tab));
    if(e.tab==='artists'&&!e.artistId) document.getElementById('view-root').innerHTML='';
    render();
  } finally { _hist.walking=false; }
  histButtons();
  requestAnimationFrame(()=>window.scrollTo(0,e.y||0));
}
document.addEventListener('mousedown',e=>{ if(e.button===3||e.button===4) e.preventDefault(); });
document.addEventListener('mouseup',e=>{ if(e.button===3){ e.preventDefault(); histGo(-1); } else if(e.button===4){ e.preventDefault(); histGo(1); } });
document.addEventListener('keydown',e=>{ if(e.altKey&&!e.ctrlKey&&!e.metaKey&&(e.key==='ArrowLeft'||e.key==='ArrowRight')){ e.preventDefault(); histGo(e.key==='ArrowLeft'?-1:1); } });
try{ window.api.onNav && window.api.onNav(d=>histGo(d)); }catch(e){}
function switchTab(t){
  state.tab=t; state.artistId=null; state.albumId=null; state.memberId=null; state.festivalId=null; state.gigId=null;
  document.querySelectorAll('.nav-item').forEach(el=>el.classList.toggle('active',el.dataset.tab===t));
  render();
}
function render(){
  if(state.tab==='bias'&&!kpopOn()){ state.tab='artists'; document.querySelectorAll('.nav-item').forEach(el=>el.classList.toggle('active',el.dataset.tab==='artists'&&!state.artistId)); }
  histRecord();
  updateTitlebar();
  renderBreadcrumbs();
  document.getElementById('content')?.classList.toggle('wide', !!state.festivalId && !state.artistId && state.festTab==='planner');
  document.getElementById('content')?.classList.toggle('wide-md', (state.tab==='scrobbles'||state.tab==='awards'||state.tab==='stats'||state.tab==='timeline'||state.tab==='queue') && !state.artistId && !state.albumId && !state.festivalId && !state.gigId);
  document.getElementById('content')?.classList.toggle('artist', !!state.artistId && !state.albumId);
  if(state.albumId) return renderAlbumView();
  if(state.artistId) return renderArtistView();
  if(state.festivalId) return renderFestivalView();
  if(state.gigId) return renderGigView();
  if(state.tab==='festivals') return renderLiveView();
  if(state.tab==='releases') return renderReleasesView();
  if(state.tab==='nowplaying') return renderNowPlayingView();
  if(state.tab==='artists') return renderArtistsView();
  if(state.tab==='awards') return renderAwardsView();
  if(state.tab==='bias') return renderBiasView();
  if(state.tab==='timeline') return renderTimelineView();
  if(state.tab==='queue') return renderQueueView();
  if(state.tab==='stats') return renderStatsView();
  if(state.tab==='scrobbles') return renderScrobblesView();
  if(state.tab==='settings') return renderSettingsView();
}
function renderBreadcrumbs(){
  const el=document.getElementById('breadcrumbs');
  if(!state.artistId && (state.festivalId||state.gigId)){
    const g=state.gigId&&getGig(state.gigId), name=g?LiveCore.gigName(g):getFest(state.festivalId)?.name;
    el.innerHTML=`<span class="bc-item" onclick="switchTab('festivals')">Live</span><span class="bc-sep">›</span><span class="bc-item active">${esc(name||'')}</span>`;
    return;
  }
  if(!state.artistId){ el.innerHTML=''; return; }
  const a=getArtist(state.artistId);
  let h=`<span class="bc-item" onclick="switchTab('artists')">Artists</span><span class="bc-sep">›</span>`;
  if(state.albumId){
    const al=db.albums.find(x=>x.id===state.albumId);
    h+=`<span class="bc-item" onclick="goArtist('${a.id}')">${esc(a.name)}</span><span class="bc-sep">›</span><span class="bc-item active">${esc(al.title)}</span>`;
  } else h+=`<span class="bc-item active">${esc(a.name)}</span>`;
  el.innerHTML=h;
}
function goArtist(id){
  state.artistId=id; state.albumId=null; state.memberId=null; state.festivalId=null; state.gigId=null;
  discFilter={q:'',type:'all',listened:'all',sortBy:'year_desc'};
  standoutFilter={albumId:'all',memberId:'all',sortBy:'score'};
  document.querySelectorAll('.nav-item').forEach(el=>el.classList.remove('active'));
  render();
}
function goAlbum(id){ state.albumId=id; render(); }
