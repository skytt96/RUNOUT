/* RUNOUT — saving, deleting, "listened" suggestions. Classic script: shares globals with the other files. */
// ─── CRUD ─────────────────────────────────────────────────────────────────────
async function saveArtist(id){
  const name=document.getElementById('f-name').value.trim(); if(!name) return;
  const ex=id?getArtist(id):null;
  const data={
    name,
    kind:document.getElementById('f-kind').value,
    debut:parseInt(document.getElementById('f-debut').value)||null,
    label:document.getElementById('f-label').value.trim(),
    country:document.getElementById('f-country').value.trim(),
    image:document.getElementById('f-image').value.trim(),
    tags:[..._pickedTags],
    spotifyId:_selectedArtistSpotify?.spotifyId||ex?.spotifyId||null,
    spotifyUri:_selectedArtistSpotify?.spotifyUri||ex?.spotifyUri||null
  };
  const wasUnlinked=!ex?.spotifyId;
  let artistId=id;
  if(id){ Object.assign(ex,data); }
  else { artistId=uid(); db.artists.push({ id:artistId, members:[], ...data }); }
  const nowLinked=!!data.spotifyId;
  _selectedArtistSpotify=null;
  await saveDb(); closeModal(); render();
  // Offer sync straight after linking
  if(nowLinked&&wasUnlinked&&!db.albums.some(x=>x.artistId===artistId)){
    setTimeout(()=>openSyncModal(artistId),150);
  }
}

async function deleteArtist(id){
  const a=getArtist(id);
  const n=db.albums.filter(x=>x.artistId===id).length;
  const hasPool=(db.duelPools||[]).some(p=>p.artistId===id);
  if(!confirm(`Delete ${a.name} and all ${n} release${n!==1?'s':''} with their tracks${hasPool?', plus their duel pool and power ranking':''}?`)) return;
  const albIds=db.albums.filter(x=>x.artistId===id).map(x=>x.id);
  db.artists=db.artists.filter(x=>x.id!==id);
  db.albums=db.albums.filter(x=>x.artistId!==id);
  db.tracks=db.tracks.filter(t=>!albIds.includes(t.albumId));
  db.duelPools=(db.duelPools||[]).filter(p=>p.artistId!==id);
  (db.festivalActs||[]).forEach(fa=>{ if(fa.artistId===id) fa.artistId=null; }); // festival acts stay, just unlinked
  (db.gigs||[]).forEach(g=>g.acts.forEach(x=>{ if(x.artistId===id) x.artistId=null; }));
  (db.trackedReleases||[]).forEach(r=>{ if(r.artistId===id){ r.artistId=null; if(r.status==='added') r.albumId=null; } });
  (db.watchedArtists||[]).forEach(w=>{ if(w.artistId===id) w.artistId=null; });
  delete db.artistNotes[id];
  ComebackCore.prune(db);
  if(state.artistId===id){ state.artistId=null; state.albumId=null; state.tab='artists'; }
  await saveDb(); render();
}

async function saveArtistNote(id){
  db.artistNotes[id]=document.getElementById('f-note').value.trim();
  await saveDb(); closeModal();
  document.getElementById('artist-tab-content')?.remove();
  render();
}

async function saveMember(id,artistId){
  const a=getArtist(artistId); if(!a) return;
  const name=document.getElementById('f-mname').value.trim(); if(!name) return;
  const photo=await memberPhotoFields(id?a.members.find(x=>x.id===id):null); if(!photo) return;
  const data={
    name,
    realName:document.getElementById('f-mreal').value.trim(),
    roles:[..._pickedRoles],
    ...photo,
    note:document.getElementById('f-mnote').value.trim(),
    favorite:document.getElementById('f-mfav').checked,
    active:document.getElementById('f-mactive').checked
  };
  a.members=a.members||[];
  // only one bias per artist
  if(data.favorite) a.members.forEach(m=>{ if(m.id!==id) m.favorite=false; });
  if(id){ Object.assign(a.members.find(m=>m.id===id),data); }
  else { a.members.push({ id:uid(), ...data }); }
  await saveDb(); closeModal();
  document.getElementById('artist-tab-content')?.remove();
  render();
}

async function deleteMember(artistId,memberId){
  const a=getArtist(artistId);
  const m=a.members.find(x=>x.id===memberId);
  if(!confirm(`Remove ${m.name}? Their standout tags will be cleared.`)) return;
  a.members=a.members.filter(x=>x.id!==memberId);
  db.tracks.forEach(t=>{ if(t.standoutMembers?.includes(memberId)) t.standoutMembers=t.standoutMembers.filter(x=>x!==memberId); });
  db.albums.forEach(x=>{ if(x.standoutMembers?.includes(memberId)) x.standoutMembers=x.standoutMembers.filter(y=>y!==memberId); });
  if(state.memberId===memberId) state.memberId=null;
  await saveDb();
  document.getElementById('artist-tab-content')?.remove();
  render();
}

async function saveAlbumMembers(albumId){
  const al=db.albums.find(x=>x.id===albumId); if(!al) return;
  al.standoutMembers=[..._pickedMembers];
  await saveDb(); closeModal(); render();
}

async function saveAlbum(id,artistId){
  const title=document.getElementById('f-title').value.trim();
  const year=parseInt(document.getElementById('f-year').value);
  if(!title||!year) return;
  const raw=document.getElementById('f-score').value;
  const score=raw!==''?parseFloat(parseFloat(raw).toFixed(2)):null;
  const ex=id?db.albums.find(x=>x.id===id):null;
  const data={
    title,year,type:document.getElementById('f-type').value,score,
    note:document.getElementById('f-note').value.trim(),
    cover:document.getElementById('f-cover').value.trim(),
    listened:document.getElementById('f-listened').checked,
    spotifyUri:_selectedSpotifyAlbum?.spotifyUri||ex?.spotifyUri||null,
    spotifyUrl:_selectedSpotifyAlbum?.spotifyUrl||ex?.spotifyUrl||null,
    spotifyId:_selectedSpotifyAlbum?.spotifyId||ex?.spotifyId||null,
    releaseDate:_selectedSpotifyAlbum?.releaseDate||ex?.releaseDate||null
  };
  let albumId=id;
  if(id){ Object.assign(ex,data); const v=document.getElementById('f-version')?.value; if(v) ex.versionOf=v; else delete ex.versionOf; }
  else { albumId=uid(); db.albums.push({ id:albumId, artistId, standoutMembers:[], ...data }); }
  if(_selectedSpotifyAlbum?.tracks?.length){
    if(!db.tracks.some(t=>t.albumId===albumId)){
      db.tracks.push(..._selectedSpotifyAlbum.tracks.map(t=>({
        id:uid(), albumId, title:t.title, num:t.num, score:null, standout:false, standoutMembers:[],
        spotifyUri:t.spotifyUri, spotifyUrl:t.spotifyUrl, spotifyId:t.spotifyId, durationMs:t.durationMs
      })));
      toast(`Imported ${_selectedSpotifyAlbum.tracks.length} tracks`);
    }
  }
  _selectedSpotifyAlbum=null;
  await saveDb(); closeModal(); render();
}

async function deleteAlbum(id){
  if(!confirm('Delete this release and all its tracks?')) return;
  db.albums=db.albums.filter(x=>x.id!==id);
  db.tracks=db.tracks.filter(t=>t.albumId!==id);
  ComebackCore.prune(db);
  state.albumId=null;
  await saveDb(); closeModal();
  document.getElementById('artist-tab-content')?.remove();
  render();
}

async function saveTrack(id,albumId){
  const title=document.getElementById('f-title').value.trim(); if(!title) return;
  const raw=document.getElementById('f-score').value;
  const score=raw!==''?parseFloat(parseFloat(raw).toFixed(2)):null;
  const data={
    title,
    num:parseInt(document.getElementById('f-num').value)||1,
    score,
    standout:document.getElementById('f-standout').checked,
    standoutMembers:[..._pickedMembers]
  };
  if(id){ Object.assign(db.tracks.find(x=>x.id===id),data); }
  else { db.tracks.push({ id:uid(), albumId, ...data }); }
  await saveDb(); closeModal(); render();
}

async function deleteTrack(id){
  if(!confirm('Delete this track?')) return;
  db.tracks=db.tracks.filter(x=>x.id!==id);
  ComebackCore.prune(db);
  await saveDb(); render();
}

async function markListened(id){
  const a=db.albums.find(x=>x.id===id);
  if(a){ a.listened=true; await saveDb(); renderStatsResults(); }
}

// ─── "Listened" suggestion: every track heard or rated, album not marked yet ──
function albumFullyHeard(al){
  const ts=db.tracks.filter(t=>t.albumId===al.id);
  return ts.length>0 && ts.every(t=>t.heard||t.score!=null);
}
function listenNudgeHtml(al){
  return listenedNudgeDue(al)?`<div class="listen-nudge"><i class="ti ti-ear"></i><span>You've heard every track on this release. Mark it as listened?</span>
    <button class="btn btn-sm btn-accent" onclick="markListenedFromNudge('${al.id}')">Mark listened</button>
    <button class="btn btn-sm btn-ghost" onclick="dismissListenedNudge('${al.id}')">Not now</button></div>`:'';
}
// Album page: add/remove the banner in place (no re-render, keeps focus in score boxes)
function updateListenNudge(albumId){
  if(state.albumId!==albumId) return;
  const al=db.albums.find(x=>x.id===albumId), cur=document.querySelector('.listen-nudge'), lbl=document.getElementById('tracks-label');
  if(listenedNudgeDue(al)){ if(!cur&&lbl) lbl.insertAdjacentHTML('beforebegin',listenNudgeHtml(al)); }
  else cur?.remove();
}
function listenedNudgeDue(al){ return !!al && !al.listened && !al.listenedNudgeOff && albumFullyHeard(al); }
async function markListenedFromNudge(id){
  const a=db.albums.find(x=>x.id===id); if(!a) return;
  a.listened=true; await saveDb(); hideActionToast(); refreshView(); toast(`${a.title} marked as listened`);
}
async function dismissListenedNudge(id){
  const a=db.albums.find(x=>x.id===id); if(!a) return;
  a.listenedNudgeOff=true; await saveDb(); hideActionToast(); refreshView();
}
// Called after a track's score/Heard changes outside its album page.
function maybeNudgeListened(albumId){
  const a=db.albums.find(x=>x.id===albumId);
  if(!listenedNudgeDue(a) || state.albumId===albumId) return;
  actionToast(`That's every track on ${a.title} heard.`, [
    { label:'Mark listened', fn:()=>markListenedFromNudge(a.id), accent:true },
    { label:'Not now', fn:()=>dismissListenedNudge(a.id) }
  ]);
}
let _actT=null;
function actionToast(msg, actions, dur=12000){
  let el=document.getElementById('action-toast');
  if(!el){ el=document.createElement('div'); el.id='action-toast'; document.body.appendChild(el); }
  el.innerHTML=`<span>${esc(msg)}</span>`+actions.map((a,i)=>`<button class="btn btn-sm ${a.accent?'btn-accent':'btn-ghost'}" data-i="${i}">${esc(a.label)}</button>`).join('');
  el.querySelectorAll('button').forEach(b=>b.onclick=()=>actions[+b.dataset.i].fn());
  el.classList.add('show'); clearTimeout(_actT); _actT=setTimeout(hideActionToast,dur);
}
function hideActionToast(){ document.getElementById('action-toast')?.classList.remove('show'); }

async function toggleAlbumListened(id){
  const a=db.albums.find(x=>x.id===id);
  if(!a) return;
  a.listened=!a.listened;
  await saveDb();
  if(state.albumId===id) renderAlbumView();
}
