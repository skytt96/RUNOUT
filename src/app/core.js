/* RUNOUT — shared state, helpers, theme, loading and saving. Classic script: shares globals with the other files. */
const ALBUM_TYPES = ['album','mini','ep','single','repackage','compilation','live','mixtape','soundtrack'];
const ARTIST_KINDS = ['group','solo','band','duo','collective'];
// K-pop features (Settings → K-pop): members and biases, comebacks, Bias Duel, the K-pop
// recap and K-pop release types. Off only hides them; nothing in the library changes.
const kpopOn = () => settings?.kpop === true;
const kpopInLibrary = () => db.comebacks.length>0 || db.artists.some(a=>MC.isKpop(a)||(a.members||[]).length>0);
const typeLabel = t => !kpopOn() && t==='mini' ? 'ep' : t;
// Release dates: written out on the release page, on hover where lists show the year
const relDate = al => RC.releaseDate(al, relToday());
const dateHtml = al => { const d=relDate(al); return `<time datetime="${esc(d.iso)}" ${d.long?`title="${esc(d.long)}"`:''}>${esc(d.short)}</time>`; };
const yearHtml = al => { const d=relDate(al); return `<time datetime="${esc(d.iso)}" ${d.long?`class="has-date" title="${esc(d.long)}"`:''}>${esc(al.year)}</time>`; };
const byDate = (x,y) => x.year-y.year || String(x.releaseDate||x.year).localeCompare(String(y.releaseDate||y.year));
// Dates missing from older imports are looked up once per artist, when a page needs them
const _datesTried = new Set();
async function fillDates(artistId, listOnly){
  const key=artistId+(listOnly?'':':'+state.albumId), need=db.albums.filter(x=>x.artistId===artistId&&!x.releaseDate&&x.spotifyId&&(listOnly||x.id===state.albumId));
  if(!need.length||_datesTried.has(key)) return;
  _datesTried.add(key);
  if(!await cbEnsureDates(need,null,listOnly)) return;
  if(state.albumId){ const el=document.getElementById('album-date'), al=db.albums.find(x=>x.id===state.albumId); if(el&&al) el.innerHTML=dateHtml(al); }
  else if(state.artistId===artistId&&(state.artistSubTab||'disc')==='disc') renderDiscResults(artistId);
}
// <option>s for a release type; without K-pop there is no mini album or repackage to pick
function typeOptions(types, cur, label=t=>t){
  const list = kpopOn() ? types : types.filter(t=>t===cur || !(['mini','repackage'].includes(t) || (t==='ep'&&cur==='mini')));
  return list.map(t=>`<option value="${t}" ${t===cur?'selected':''}>${esc(label(t))}</option>`).join('');
}
function applyKpop(){ document.querySelector('.nav-item[data-tab="bias"]')?.toggleAttribute('hidden',!kpopOn()); }
// Decided once: on for a library that already has K-pop in it, off for everyone new
async function decideKpop(){
  if(settings.kpop==null && _dbOk){ settings.kpop=kpopInLibrary(); try{ await window.api.settingsWrite(settings); }catch{} }
  applyKpop();
}
async function setKpop(on){
  settings.kpop=on; applyKpop();
  try{ await window.api.settingsWrite(settings); }catch{}
  render(); toast(on?'K-pop features are on':'K-pop features are hidden');
}
const COMMON_ROLES = ['leader','vocal','main vocal','rap','dance','visual','maknae','guitar','bass','drums','keys','production','songwriting'];

let db = { schemaVersion:8, artists:[], albums:[], tracks:[], awards:[], artistNotes:{}, duelPools:[], festivals:[], festivalActs:[], festivalSlots:[], festivalBlocks:[], setReviews:[], trackedReleases:[], watchedArtists:[], spottedReleases:[], comebacks:[], gigs:[] };
let settings = { spotifyClientId:'', spotifyClientSecret:'', spotifyMarket:'US', theme:'dark' };
let state = { tab:'artists', artistId:null, albumId:null, artistSubTab:'disc', memberId:null, festivalId:null, gigId:null, festTab:'lineup', festDay:null };

let aFilter = { q:'', kind:'all', tag:'all', sortBy:'name' };
let aSel = { on:false, ids:new Set(), shown:[] };
let discFilter = { q:'', type:'all', listened:'all', sortBy:'year_desc' };
let standoutFilter = { albumId:'all', memberId:'all', sortBy:'score' };
let statsFilter = { artistId:'all', year:'all', tag:'all', tab:'top', showAllTop:false, relSort:'score', relShow:'all' };

// ─── Utils ────────────────────────────────────────────────────────────────────
function esc(s){ if(s==null) return ''; return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }
// A value inside an onclick="fn(…)" attribute: quotes in names can't break out of it
const jsArg=v=>esc(JSON.stringify(v??''));
function uid(){ return '_'+Math.random().toString(36).slice(2,9); }
function fmtDur(ms){ if(!ms) return ''; const s=Math.round(ms/1000); return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`; }
function fmtScore(n){ if(n==null) return '—'; const f=parseFloat(n); return isNaN(f)?'—':(Number.isInteger(f)?f.toFixed(1):f.toFixed(2)); }
// Share card always renders one decimal, regardless of the two-decimal
// precision scores can be entered with elsewhere in the app.
function scoreBand(f){ return f>=8?'g':f>5.5?'y':f>2?'o':'r'; }
function meterHTML(n,size){ const f=n==null||n===''?NaN:parseFloat(n); const band=isNaN(f)?'':scoreBand(f); let h=''; for(let i=1;i<=10;i++){ const lit=!isNaN(f)&&(i===10?f>=9.5:f>=i-0.25); h+='<i'+(lit?' class="'+band+'"':'')+'></i>'; } return '<span class="meter'+(size==='lg'?' meter-lg':'')+'" role="img" aria-label="'+(isNaN(f)?'Not rated':'Score '+f.toFixed(2)+' of 10')+'">'+h+'</span>'; }
function liveMeter(inp){ const host=inp.closest('.track-row, .album-score-row'); const m=host&&host.querySelector('.meter'); if(!m) return; const v=inp.value===''?null:inp.value; m.outerHTML=meterHTML(v, m.classList.contains('meter-lg')?'lg':''); }
// Paint every score number (text or input) in its meter band colour.
const SCORE_NUM_SEL='.artist-avg > span, .album-score-main, .standout-score, .top-score, .st-big, .live-score, .rv-sl-score, .fest-card-avg, .lineup-score, .ss-score, .rank-manual, .cb-num';
const SCORE_INPUT_SEL='.track-score-input, .album-score-input, .stats-score-input, .ss-input, .cb-in';
function bandFor(raw){ const f=parseFloat(String(raw==null?'':raw).replace(',','.')); return isNaN(f)||f<0||f>10?null:scoreBand(f); }
function paintScore(el){ const v=el.matches(SCORE_INPUT_SEL)?el.value:(el.firstChild&&el.firstChild.nodeType===3?el.firstChild.nodeValue:el.textContent); const b=bandFor(v)||(el.matches(SCORE_INPUT_SEL)?null:'n'); if(b){ if(el.dataset.band!==b) el.dataset.band=b; } else if(el.dataset.band) delete el.dataset.band; }
function paintScores(root){ (root||document).querySelectorAll(SCORE_NUM_SEL+','+SCORE_INPUT_SEL).forEach(paintScore); }
let _paintQ=false;
new MutationObserver(()=>{ if(_paintQ) return; _paintQ=true; requestAnimationFrame(()=>{ _paintQ=false; paintScores(); }); }).observe(document.documentElement,{childList:true,subtree:true,characterData:true});
document.addEventListener('input',e=>{ if(e.target.matches&&e.target.matches(SCORE_INPUT_SEL)) paintScore(e.target); },true);
document.addEventListener('change',e=>{ if(e.target.matches&&e.target.matches(SCORE_INPUT_SEL)) paintScore(e.target); },true);
function fmtScore1(n){ if(n==null) return '—'; const f=parseFloat(n); return isNaN(f)?'—':f.toFixed(1); }
// Share images are always dark: score numbers use the dark-theme meter colours,
// banded by the one-decimal value the card shows (so a printed 8.0 is green).
const SHARE_BAND_C={ r:'#FF5A4E', o:'#FF8A3D', y:'#FFD84A', g:'#B6F24A' };
function shareScoreColor(n, fallback){ const s=fmtScore1(n); return s==='—' ? (fallback||'#8E9490') : SHARE_BAND_C[scoreBand(parseFloat(s))]; }
function debounce(fn,ms){ let t; return (...a)=>{ clearTimeout(t); t=setTimeout(()=>fn(...a),ms); }; }

function trackAvg(albumId){ const s=db.tracks.filter(t=>t.albumId===albumId&&t.score!=null); return s.length? s.reduce((x,t)=>x+parseFloat(t.score),0)/s.length : null; }
function artistAvg(artistId){ const s=db.albums.filter(a=>a.artistId===artistId&&a.score!=null); return s.length? s.reduce((x,a)=>x+parseFloat(a.score),0)/s.length : null; }
function getArtist(id){ return db.artists.find(a=>a.id===id); }
function getMember(artistId,memberId){ return getArtist(artistId)?.members?.find(m=>m.id===memberId); }
function allTags(){ return [...new Set(db.artists.flatMap(a=>a.tags||[]))].sort(); }
function albumArtist(album){ return getArtist(album.artistId); }
function trackAlbum(t){ return db.albums.find(a=>a.id===t.albumId); }

function memberChips(artistId, ids){
  if(!kpopOn()) return '';
  if(!ids?.length) return '';
  const art = getArtist(artistId); if(!art) return '';
  return ids.map(mid=>{
    const m = art.members?.find(x=>x.id===mid); if(!m) return '';
    return `<span class="member-chip ${m.favorite?'bias':''}">${esc(m.name)}</span>`;
  }).join('');
}

let _toastT=null;
function toast(msg,dur=2500){ const el=document.getElementById('toast'); el.textContent=msg; el.classList.add('show'); clearTimeout(_toastT); _toastT=setTimeout(()=>el.classList.remove('show'),dur); }

document.addEventListener('wheel', e=>{ if(e.target.type==='number') e.target.blur(); }, {passive:true});
document.addEventListener('keydown', e=>{ if(e.key==='Escape') closeModal(); });

// Open spotify: URIs and https links via the OS/Spotify app instead of navigating the app window
document.addEventListener('click', e=>{
  const a = e.target.closest('a[href]');
  if(!a) return;
  const href = a.getAttribute('href');
  if(href && (href.startsWith('spotify:') || href.startsWith('http'))){
    e.preventDefault();
    window.api.openExternal(href);
  }
});

const debouncedArtistResults = debounce(()=>renderArtistResults(),150);
const debouncedDiscResults = debounce(id=>renderDiscResults(id),150);

// ─── Catalogue ────────────────────────────────────────────────────────────────
// Lookups use Spotify when a key is set, otherwise Deezer (main/catalog.js).
// Links made on Deezer have ids starting with "dz:" and stay on Deezer.
const hasSpotifyKey=()=>!!(settings.spotifyClientId&&(settings.spotifyClientSecret||settings.spotifyLoggedIn));
const catName=()=>hasSpotifyKey()?'Spotify':'Deezer';
const catIcon=()=>hasSpotifyKey()?'ti-brand-spotify':'ti-brand-deezer';
const isDz=id=>/^dz:/.test(id||'');
const srcName=id=>isDz(id)?'Deezer':'Spotify';
const srcIcon=id=>isDz(id)?'ti-brand-deezer':'ti-brand-spotify';
const srcUrl=(kind,id)=>isDz(id)?`https://www.deezer.com/${kind}/${id.slice(3)}`:`spotify:${kind}:${id}`;
const srcOpenBtn=(kind,id)=>`<button class="icon-btn" title="Open in ${srcName(id)}" onclick="window.api.openExternal('${esc(srcUrl(kind,id))}')"><i class="ti ${srcIcon(id)}"></i></button>`;

// ─── Theme ────────────────────────────────────────────────────────────────────
function applyTheme(t){
  document.documentElement.setAttribute('data-theme', t==='light'?'light':'dark');
  const icon=document.getElementById('theme-toggle-icon');
  if(icon) icon.className = t==='light' ? 'ti ti-moon' : 'ti ti-sun';
  try{ window.api.setTitleBarTheme?.(t==='light'?'light':'dark'); }catch{}
}
const TB_LABELS={artists:'Artists',releases:'Releases',nowplaying:'Now Playing',festivals:'Live',bias:'Bias Duel',awards:'Recap',stats:'Stats',scrobbles:'Scrobbles',settings:'Settings', queue:'Rating queue', timeline:'Timeline' };
function updateTitlebar(){ const el=document.getElementById('tb-page'); if(el) el.textContent=TB_LABELS[state.tab]||''; }
async function toggleTheme(){
  settings.theme = settings.theme==='light' ? 'dark' : 'light';
  applyTheme(settings.theme);
  await window.api.settingsWrite(settings);
}

// ─── Data ─────────────────────────────────────────────────────────────────────
let _dbOk=false;
async function loadDb(){
  try{
    db = await window.api.dbRead(); _dbOk = !(await window.api.backupStatus()).locked;
    db.artists=db.artists||[]; db.albums=db.albums||[]; db.tracks=db.tracks||[]; db.awards=RecapCore.migrateAwards(db.awards||[]); db.artistNotes=db.artistNotes||{}; db.duelPools=db.duelPools||[];
    ['festivals','festivalActs','festivalSlots','festivalBlocks','setReviews','trackedReleases','watchedArtists','spottedReleases','comebacks','gigs'].forEach(k=>{ db[k]=db[k]||[]; });
  }catch{ toast('Could not read your library file.'); }
  vxClear(); try{ rdSnapshot(); }catch{}
}
async function saveDb(){
  vxClear();
  try{ rdStamp(); }catch(e){ console.error('Score history',e); }
  try{ const r=await window.api.dbWrite(db); if(r&&r.ok===false) toast(r.error||'Save failed.', 6000); }
  catch{ toast('Save failed.'); }
}
async function loadSettings(){
  try{ settings = await window.api.settingsRead(); applyTheme(settings.theme); }
  catch{ applyTheme('dark'); }
  refreshStartup();
}
async function checkSpotify(){
  const dot=document.getElementById('spotify-dot'), lbl=document.getElementById('spotify-label');
  const src=catName().toLowerCase(); let ok=false;
  try{ ok=(await window.api.spotifyHealth()).ok; }catch{}
  dot.className='spotify-dot '+(ok?'ok':'err'); lbl.textContent=src+(ok?' on':' err');
}
