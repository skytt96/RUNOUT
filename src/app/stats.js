/* RUNOUT — Stats page. Classic script: shares globals with the other files. */
// ─── Stats ────────────────────────────────────────────────────────────────────
function renderStatsView(){
  const root=document.getElementById('view-root');
  const years=[...new Set(db.albums.map(a=>a.year))].sort((a,b)=>b-a);
  if(!document.getElementById('stats-results')){
    root.innerHTML=`<div class="page-header"><div class="page-title">Stats</div></div>
    <div class="seg stats-tabs" id="stats-tabs"></div>
    <div class="filter-bar" style="margin-bottom:1.5rem;">
      <select id="sf-artist" onchange="statsFilter.artistId=this.value;renderStatsResults()">
        <option value="all">All artists</option>${db.artists.map(a=>`<option value="${a.id}">${esc(a.name)}</option>`).join('')}
      </select>
      <select id="sf-tag" onchange="statsFilter.tag=this.value;renderStatsResults()">
        <option value="all">All tags</option>${allTags().map(t=>`<option value="${esc(t)}">${esc(t)}</option>`).join('')}
      </select>
      <select id="sf-year" onchange="statsFilter.year=this.value;renderStatsResults()">
        <option value="all">All years</option>${years.map(y=>`<option value="${y}">${y}</option>`).join('')}
      </select>
    </div><div id="stats-results"></div>`;
    document.getElementById('sf-artist').value=statsFilter.artistId;
    document.getElementById('sf-tag').value=statsFilter.tag;
    document.getElementById('sf-year').value=statsFilter.year;
  }
  renderStatsResults();
}

function statsScope(){
  let artists=db.artists;
  if(statsFilter.tag!=='all') artists=artists.filter(a=>(a.tags||[]).includes(statsFilter.tag));
  if(statsFilter.artistId!=='all') artists=artists.filter(a=>a.id===statsFilter.artistId);
  const artIds=new Set(artists.map(a=>a.id));

  let albums=countedReleases(db.albums.filter(a=>artIds.has(a.artistId)));
  if(statsFilter.year!=='all') albums=albums.filter(a=>String(a.year)===statsFilter.year);
  const albIds=new Set(albums.map(a=>a.id));
  const tracks=db.tracks.filter(t=>albIds.has(t.albumId)), songs=uniqueSongs(tracks);   // songs: each one once
  const backlog=albums.filter(a=>!a.listened);

  return {artists,albums,tracks,songs,backlog};
}
const STATS_TABS=[['top','Top'],['releases','All releases'],['todo','To do'],['plays','Plays vs score'],['artists','Artists'],['years','Years'],['dist','Distribution']];
function statsOpenAlbum(id){ const al=db.albums.find(a=>a.id===id); if(!al) return; goArtist(al.artistId); goAlbum(al.id); }
function renderStatsResults(){
  const el=document.getElementById('stats-results'); if(!el) return;
  const tabs=document.getElementById('stats-tabs');
  if(tabs){
    const {albums,tracks,backlog}=statsScope();
    const todoN=backlog.length+albums.filter(a=>a.listened&&a.score==null).length;
    const n={top:'',releases:albums.length,todo:todoN,artists:'',years:'',dist:'',plays:''};
    tabs.innerHTML=STATS_TABS.map(([k,l])=>`<button class="seg-btn ${statsFilter.tab===k?'on':''}" onclick="statsFilter.tab='${k}';renderStatsResults()">${l}${n[k]!==''?` <span class="seg-n">${n[k]}</span>`:''}</button>`).join('');
  }
  if(statsFilter.tab==='releases') return renderStatsReleases(el);
  if(statsFilter.tab==='todo') return renderStatsTodo(el);
  if(statsFilter.tab==='artists') return renderStatsArtists(el);
  if(statsFilter.tab==='years') return renderStatsYears(el);
  if(statsFilter.tab==='dist') return renderStatsDist(el);
  if(statsFilter.tab==='plays') return renderStatsPlays(el);
  return renderStatsTop(el);
}
function relScoreInput(a){
  return `<input type="number" class="stats-score-input" data-rel-score="${a.id}" min="1" max="10" step="0.01" value="${a.score!=null?a.score:''}" placeholder="—" title="Release score" onclick="event.stopPropagation()" onchange="inlineScoreAlbum('${a.id}',this.value).then(()=>{ if(statsFilter.tab==='todo') renderStatsResults(); })" onkeydown="if(event.key==='Enter')this.blur()">`;
}
function useAvgBtn(a){
  const avg=trackAvg(a.id); if(avg==null) return '';
  const r2=Math.round(avg*100)/100;
  if(a.score!=null&&Math.abs(parseFloat(a.score)-r2)<0.005) return '';
  return `<button class="icon-btn" title="Use track avg (${fmtScore(r2)})" onclick="event.stopPropagation();useTrackAvg('${a.id}')"><i class="ti ti-arrow-left"></i></button>`;
}
function renderStatsReleases(el){
  const {albums}=statsScope();
  let list=[...albums];
  if(statsFilter.relShow==='listened') list=list.filter(a=>a.listened);
  if(statsFilter.relShow==='rated') list=list.filter(a=>a.score!=null);
  const num=x=>x==null?-1:parseFloat(x);
  const gap=a=>{ const v=trackAvg(a.id); return a.score!=null&&v!=null?Math.abs(parseFloat(a.score)-v):-1; };
  const S={ score:(a,b)=>num(b.score)-num(a.score), avg:(a,b)=>num(trackAvg(b.id))-num(trackAvg(a.id)), gap:(a,b)=>gap(b)-gap(a),
    year:(a,b)=>(b.year||0)-(a.year||0), title:(a,b)=>a.title.localeCompare(b.title), artist:(a,b)=>(getArtist(a.artistId)?.name||'').localeCompare(getArtist(b.artistId)?.name||'') };
  list.sort((a,b)=>S[statsFilter.relSort](a,b)||a.title.localeCompare(b.title));
  let h=`<div class="stats-sec-hd">
    <div class="seg">${[['all','All'],['listened','Listened'],['rated','Rated']].map(([k,l])=>`<button class="seg-btn ${statsFilter.relShow===k?'on':''}" onclick="statsFilter.relShow='${k}';renderStatsResults()">${l}</button>`).join('')}</div>
    <select onchange="statsFilter.relSort=this.value;renderStatsResults()">${[['score','Sort: release score'],['avg','Sort: track avg'],['gap','Sort: score vs avg gap'],['year','Sort: year'],['artist','Sort: artist'],['title','Sort: title']].map(([k,l])=>`<option value="${k}" ${statsFilter.relSort===k?'selected':''}>${l}</option>`).join('')}</select>
  </div>`;
  if(!list.length){ el.innerHTML=h+'<div class="empty-state"><p>No releases match.</p></div>'; return; }
  h+=`<div class="rel-table"><div class="rel-th"><span></span><span>Release</span><span>Year</span><span>Track avg</span><span>Score</span></div>`+list.map(a=>{
    const ar=getArtist(a.artistId), avg=trackAvg(a.id);
    const ts=db.tracks.filter(t=>t.albumId===a.id), sc=ts.filter(t=>t.score!=null).length;
    const diverge=a.score!=null&&avg!=null&&Math.abs(parseFloat(a.score)-avg)>=1;
    return `<div class="rel-tr clickable" onclick="statsOpenAlbum('${a.id}')">
      <div class="rel-cover">${a.cover?`<img src="${esc(a.cover)}" loading="lazy" alt="">`:''}</div>
      <div class="top-info"><div class="top-title">${esc(a.title)}</div><div class="top-sub">${esc(ar?.name)} · <span class="type-pill tp-${esc(typeLabel(a.type))}">${esc(typeLabel(a.type))}</span>${a.listened?'':' · <span class="unl">not listened</span>'}</div></div>
      <div class="rel-num">${yearHtml(a)}</div>
      <div class="rel-num ${diverge?'diverge':''}" title="${sc} of ${ts.length} tracks scored">${avg!=null?fmtScore(avg)+(diverge?' ⚡':''):'—'}</div>
      <div class="rel-score">${useAvgBtn(a)}${relScoreInput(a)}</div>
    </div>`;
  }).join('')+`</div>`;
  el.innerHTML=h;
}
const avgOf=xs=>xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:null;
function scoreBar(v){ return v==null?'<div class="sbar"></div>':`<div class="sbar"><div class="sbar-fill" style="width:${Math.max(0,Math.min(100,v*10))}%"></div></div>`; }
function renderStatsArtists(el){
  const {artists,albums,songs}=statsScope();
  const rows=artists.map(a=>{
    const als=albums.filter(x=>x.artistId===a.id), rated=als.filter(x=>x.score!=null);
    const ts=songs.filter(t=>als.some(x=>x.id===t.albumId)&&t.score!=null);
    const best=[...rated].sort((x,y)=>y.score-x.score)[0];
    return {a,n:als.length,nr:rated.length,avg:avgOf(rated.map(x=>parseFloat(x.score))),tavg:avgOf(ts.map(t=>parseFloat(t.score))),best};
  }).filter(r=>r.n);
  rows.sort((x,y)=>(y.avg??-1)-(x.avg??-1)||(y.tavg??-1)-(x.tavg??-1)||x.a.name.localeCompare(y.a.name));
  if(!rows.length){ el.innerHTML='<div class="empty-state"><p>No artists match.</p></div>'; return; }
  let rank=0;
  el.innerHTML=`<div class="form-hint" style="margin-bottom:10px">Ranked by average release score; track average breaks ties. Artists without rated releases come last.</div>
  <div class="rel-table"><div class="st-th st-art"><span></span><span>Artist</span><span>Releases</span><span>Rated</span><span>Track avg</span><span>Release avg</span></div>`+rows.map(r=>{
    if(r.avg!=null) rank++;
    return `<div class="st-tr st-art clickable" onclick="goArtist('${r.a.id}')">
      <div class="top-rank">${r.avg!=null?rank:''}</div>
      <div class="top-info" style="display:flex;align-items:center;gap:10px"><div class="sr-thumb round">${r.a.image?`<img src="${esc(r.a.image)}" loading="lazy" alt="">`:'<i class="ti ti-user"></i>'}</div>
        <div style="min-width:0"><div class="top-title">${esc(r.a.name)}</div><div class="top-sub">${r.best?`best: ${esc(r.best.title)} · ${fmtScore(r.best.score)}`:'no rated releases'}</div></div></div>
      <div class="rel-num">${r.n}</div>
      <div class="rel-num">${Math.round(r.nr/r.n*100)}%</div>
      <div class="rel-num">${r.tavg!=null?fmtScore(r.tavg):'—'}</div>
      <div class="st-bar-cell">${scoreBar(r.avg)}<span class="st-big">${r.avg!=null?fmtScore(r.avg):'—'}</span></div>
    </div>`;}).join('')+`</div>`;
}
function renderStatsYears(el){
  const {albums}=statsScope();
  const years=[...new Set(albums.map(a=>a.year).filter(Boolean))].sort((a,b)=>b-a);
  if(!years.length){ el.innerHTML='<div class="empty-state"><p>No releases match.</p></div>'; return; }
  const rows=years.map(y=>{ const als=albums.filter(a=>a.year===y), rated=als.filter(a=>a.score!=null); const best=[...rated].sort((a,b)=>b.score-a.score)[0];
    return {y,n:als.length,nr:rated.length,avg:avgOf(rated.map(a=>parseFloat(a.score))),best}; });
  const peak=rows.filter(r=>r.avg!=null).sort((a,b)=>b.avg-a.avg)[0];
  el.innerHTML=`${peak?`<div class="form-hint" style="margin-bottom:10px">Strongest year so far: <b>${peak.y}</b> (${fmtScore(peak.avg)} across ${peak.nr} rated release${peak.nr===1?'':'s'}).</div>`:''}
  <div class="rel-table"><div class="st-th st-yr"><span>Year</span><span>Releases</span><span>Best release</span><span>Average release score</span></div>`+rows.map(r=>`
    <div class="st-tr st-yr">
      <div class="st-big">${r.y}</div>
      <div class="rel-num">${r.nr}/${r.n} rated</div>
      <div class="top-info">${r.best?`<span class="np-link" onclick="statsOpenAlbum('${r.best.id}')">${esc(r.best.title)}</span> <span class="top-sub">· ${esc(getArtist(r.best.artistId)?.name||'')} · ${fmtScore(r.best.score)}</span>`:'<span class="top-sub">—</span>'}</div>
      <div class="st-bar-cell">${scoreBar(r.avg)}<span class="st-big">${r.avg!=null?fmtScore(r.avg):'—'}</span></div>
    </div>`).join('')+`</div>`;
}
function renderStatsDist(el){
  const {albums,songs}=statsScope();
  const what=statsFilter.distOf||'releases';
  const vals=(what==='tracks'?songs:albums).filter(x=>x.score!=null).map(x=>parseFloat(x.score)).sort((a,b)=>a-b);
  const seg=`<div class="stats-sec-hd"><div class="seg">${[['releases','Release scores'],['tracks','Track scores']].map(([k,l])=>`<button class="seg-btn ${what===k?'on':''}" onclick="statsFilter.distOf='${k}';renderStatsResults()">${l}</button>`).join('')}</div></div>`;
  if(!vals.length){ el.innerHTML=seg+'<div class="empty-state"><p>Nothing rated yet.</p></div>'; return; }
  const buckets=Array.from({length:10},(_,i)=>({lo:i+1,n:0}));
  vals.forEach(v=>{ const b=Math.min(9,Math.max(0,Math.floor(v)-1)); buckets[b].n++; });
  const max=Math.max(...buckets.map(b=>b.n));
  const mean=avgOf(vals), med=vals.length%2?vals[(vals.length-1)/2]:(vals[vals.length/2-1]+vals[vals.length/2])/2;
  const top=vals.filter(v=>v>=9).length;
  el.innerHTML=seg+`<div class="stat-grid" style="margin-bottom:1.5rem">
    <div class="stat-card"><div class="stat-label">Rated</div><div class="stat-value">${vals.length}</div></div>
    <div class="stat-card"><div class="stat-label">Average</div><div class="stat-value">${fmtScore(mean)}</div></div>
    <div class="stat-card"><div class="stat-label">Median</div><div class="stat-value">${fmtScore(med)}</div></div>
    <div class="stat-card"><div class="stat-label">9 or higher</div><div class="stat-value">${Math.round(top/vals.length*100)}%</div></div>
  </div>
  <div class="dist">${buckets.map(b=>`<div class="dist-col" title="${b.n} ${what==='tracks'?'track':'release'}${b.n===1?'':'s'} scored ${b.lo===10?'10':`${b.lo}–${b.lo}.99`}">
    <div class="dist-n">${b.n||''}</div><div class="dist-bar-wrap"><div class="dist-bar" style="height:${max?b.n/max*100:0}%"></div></div><div class="dist-lbl">${b.lo}</div></div>`).join('')}</div>
  <div class="form-hint" style="margin-top:8px">Each bar counts scores from that number up to the next (8 = 8.00–8.99).</div>`;
}
function renderStatsTodo(el){
  const {albums,tracks,backlog}=statsScope();
  const unrated=albums.filter(a=>a.listened&&a.score==null);
  const partly=albums.map(a=>{ const ts=tracks.filter(t=>t.albumId===a.id); return {a, n:ts.length, open:ts.filter(t=>t.score==null).length}; }).filter(x=>x.n&&x.open&&x.open<x.n).sort((x,y)=>x.open-y.open);
  const row=(a,right)=>{ const ar=getArtist(a.artistId); return `<div class="backlog-row clickable" onclick="statsOpenAlbum('${a.id}')"><div class="rel-cover sm">${a.cover?`<img src="${esc(a.cover)}" loading="lazy" alt="">`:''}</div><div class="backlog-info"><div class="backlog-title">${esc(a.title)}</div><div class="backlog-sub">${esc(ar?.name)} · ${yearHtml(a)}</div></div>${right}</div>`; };
  let h=`<div class="run-suggest-row" style="margin-bottom:1.75rem;"><span class="rc-dim" style="flex:1;font-size:13px;">Rate these one at a time, by keyboard</span><button class="btn btn-sm btn-accent" onclick="switchTab('queue')"><i class="ti ti-list-check"></i> Open the rating queue</button></div>`+lfTodoHtml();
  h+=`<div class="section-label" style="margin-bottom:10px;">Listened, no release score · ${unrated.length}</div>`;
  h+=unrated.length?`<div class="backlog-list" style="margin-bottom:1.75rem;">`+unrated.map(a=>row(a,`<div class="rel-score">${useAvgBtn(a)}${relScoreInput(a)}</div>`)).join('')+`</div>`:`<p class="todo-empty">Every listened release has a score.</p>`;
  h+=`<div class="section-label" style="margin-bottom:10px;">Not listened yet · ${backlog.length}</div>`;
  h+=backlog.length?`<div class="backlog-list" style="margin-bottom:1.75rem;">`+backlog.map(a=>row(a,`<div style="display:flex;gap:6px;"><button class="btn btn-sm btn-ghost" onclick="event.stopPropagation();runStart('${a.id}')" title="Listen through on Spotify and score each track as it ends"><i class="ti ti-player-play"></i> Run</button><button class="btn btn-sm" onclick="event.stopPropagation();markListened('${a.id}')">Mark listened</button></div>`)).join('')+`</div>`:`<p class="todo-empty">Backlog is empty.</p>`;
  h+=`<div class="section-label" style="margin-bottom:10px;">Partly rated tracks · ${partly.length}</div>`;
  h+=partly.length?`<div class="backlog-list">`+partly.map(x=>row(x.a,`<span class="todo-n">${x.open} of ${x.n} tracks unrated</span>`)).join('')+`</div>`:`<p class="todo-empty">No half-rated releases.</p>`;
  el.innerHTML=h;
}
function renderStatsTop(el){
  const {artists,albums,songs,backlog}=statsScope();
  const topA=[...albums.filter(a=>a.score!=null)].sort((a,b)=>parseFloat(b.score)-parseFloat(a.score)).slice(0,statsFilter.showAllTop?Infinity:10);
  const topT=[...songs.filter(t=>t.score!=null)].sort((a,b)=>parseFloat(b.score)-parseFloat(a.score)).slice(0,statsFilter.showAllTop?Infinity:10);
  const nA=albums.filter(a=>a.score!=null).length, nT=songs.filter(t=>t.score!=null).length;

  let h=`<div class="stat-grid">
    <div class="stat-card"><div class="stat-label">Artists</div><div class="stat-value">${artists.length}</div></div>
    <div class="stat-card"><div class="stat-label">Releases</div><div class="stat-value">${albums.length}</div></div>
    <div class="stat-card"><div class="stat-label">Tracks</div><div class="stat-value">${songs.length}</div></div>
    <div class="stat-card"><div class="stat-label">Backlog</div><div class="stat-value">${backlog.length}</div></div>
  </div>`;

  if(topA.length){
    h+=`<div class="stats-sec-hd"><div class="section-label" style="margin:0">Top releases · ${nA} rated</div>${nA>10||nT>10?`<button class="btn btn-sm btn-ghost" onclick="statsFilter.showAllTop=!statsFilter.showAllTop;renderStatsResults()">${statsFilter.showAllTop?'Show top 10':'Show all'}</button>`:''}</div><div class="top-list" style="margin-bottom:1.5rem;">`+topA.map((a,i)=>{
      const ar=getArtist(a.artistId); const avg=trackAvg(a.id);
      return `<div class="top-row clickable" onclick="statsOpenAlbum('${a.id}')"><div class="top-rank">${i+1}</div><div class="top-info"><div class="top-title">${esc(a.title)}</div><div class="top-sub">${esc(ar?.name)} · ${yearHtml(a)}${avg!=null?' · avg '+fmtScore(avg):''}</div></div><div class="top-score">${fmtScore(a.score)}</div></div>`;
    }).join('')+`</div>`;
  }
  if(topT.length){
    h+=`<div class="section-label" style="margin-bottom:10px;">Top tracks · ${nT} rated</div><div class="top-list" style="margin-bottom:1.5rem;">`+topT.map((t,i)=>{
      const al=trackAlbum(t); const ar=al?getArtist(al.artistId):null;
      return `<div class="top-row clickable" onclick="statsOpenAlbum('${al?.id}')"><div class="top-rank">${i+1}</div><div class="top-info"><div class="top-title">${esc(t.title)}${t.standout?' <i class="ti ti-star" style="color:var(--accent);font-size:11px;"></i>':''}</div><div class="top-sub">${esc(ar?.name)} · ${esc(al?.title)}</div></div><div class="top-score">${fmtScore(t.score)}</div></div>`;
    }).join('')+`</div>`;
  }

  // Bias overview — only artists that have members
  const withMembers=artists.filter(a=>kpopOn()&&(a.members||[]).length>0);
  if(withMembers.length){
    h+=`<div class="section-label" style="margin-bottom:10px;">Bias & standout members</div><div class="bias-list" style="margin-bottom:1.5rem;">`;
    withMembers.forEach(a=>{
      const bias=(a.members||[]).find(m=>m.favorite);
      // most-tagged member
      const counts={};
      db.tracks.forEach(t=>{ const al=trackAlbum(t); if(al&&al.artistId===a.id) (t.standoutMembers||[]).forEach(mid=>counts[mid]=(counts[mid]||0)+1); });
      const topMid=Object.keys(counts).sort((x,y)=>counts[y]-counts[x])[0];
      const topM=topMid?a.members.find(m=>m.id===topMid):null;
      const photo=bias?.image?`<img src="${esc(bias.image)}" loading="lazy" onerror="this.style.display='none'">`:`<i class="ti ti-user"></i>`;
      h+=`<div class="bias-row">
        <div class="bias-photo">${photo}</div>
        <div style="flex:1;min-width:0;">
          <div class="top-title">${esc(a.name)}</div>
          <div class="top-sub">${bias?`★ ${esc(bias.name)}`:'no bias set'}${topM?` · most tagged: ${esc(topM.name)} (${counts[topMid]})`:''}</div>
        </div>
      </div>`;
    });
    h+=`</div>`;
  }

  el.innerHTML=h;
}
