/* RUNOUT — ranking and tier list share images. Classic script: shares globals with the other files. */
// ─── Share: ranking formats + tier list ──────────────────────────────────────
const SHARE_FORMATS=[['top10','Top 10'],['topbottom','Top & bottom 10'],['full','Full list'],['tiers','Tier list']];
const SHARE_C={ bg:'#111315', bg2:'#1A1C1E', bg3:'#232629', text:'#E9EBE6', text2:'#A6ABA6', text3:'#8E9490', accent:'#FFB020', border:'#2E3236' };
const SHARE_TIER_C={ S:'#B6F24A', A:'#FFB020', B:'#C2C6C1', C:'#A6ABA6', D:'#8E9490' };
let _shareFmt='top10', _shareRatings=false, _shareArtistId=null, _shareTok=0;
const _shareImgCache=new Map();

function loadShareFonts(){
  return Promise.all(['700 20px "Schibsted Grotesk"','600 20px "Schibsted Grotesk"','400 20px "Instrument Sans"','500 20px "Instrument Sans"','400 20px "JetBrains Mono"','500 20px "JetBrains Mono"']
    .map(f=>document.fonts.load(f).catch(()=>null))).then(()=>document.fonts.ready);
}
function shareImg(url){
  if(!url) return Promise.resolve(null);
  if(!_shareImgCache.has(url)){
    _shareImgCache.set(url,(async()=>{
      try{ const r=await window.api.fetchImageAsDataUrl(url); return r.ok?await loadImage(r.dataUrl):null; }catch{ return null; }
    })());
  }
  return _shareImgCache.get(url);
}

async function openTopShare(artistId){
  _shareArtistId=artistId; _shareRatings=false;
  const tiers=DC.computeTiers(getPool(artistId));
  if(_shareFmt==='tiers'&&tiers.state==='hidden') _shareFmt='top10';
  const mr=document.getElementById('modal-root');
  mr.innerHTML=`<div class="modal-backdrop" onclick="if(event.target===this)closeModal()">
    <div class="modal" style="max-width:760px;">
      <div class="seg" style="margin-bottom:12px;flex-wrap:wrap;">
        ${SHARE_FORMATS.map(([k,l])=>`<button class="seg-btn ${_shareFmt===k?'on':''}" data-fmt="${k}" onclick="setShareFmt('${k}')"
          ${k==='tiers'&&tiers.state==='hidden'?`disabled title="${esc(tierStatusLine(tiers))}"`:''}>${l}</button>`).join('')}
      </div>
      <div class="share-preview-wrap" id="share-preview-wrap"><div class="search-loading">Building card…</div></div>
      <div class="form-actions" style="justify-content:space-between;align-items:center;">
        <label class="check-row" id="share-ratings-row" style="${_shareFmt==='tiers'?'visibility:hidden;':''}"><input type="checkbox" onchange="_shareRatings=this.checked;refreshRankShare()"> Show ratings</label>
        <div style="display:flex;gap:8px;">
          <button class="btn" onclick="closeModal()">Close</button>
          <button class="btn btn-sm btn-ghost" id="share-save-btn" onclick="saveRankShare()" disabled><i class="ti ti-device-floppy"></i> Save</button>
          <button class="btn btn-accent btn-sm" id="share-copy-btn" onclick="copyRankShare()" disabled><i class="ti ti-copy"></i> Copy</button>
        </div>
      </div>
    </div></div>`;
  refreshRankShare();
}

function setShareFmt(f){
  _shareFmt=f;
  document.querySelectorAll('.seg-btn[data-fmt]').forEach(b=>b.classList.toggle('on',b.dataset.fmt===f));
  const rr=document.getElementById('share-ratings-row'); if(rr) rr.style.visibility=f==='tiers'?'hidden':'';
  refreshRankShare();
}

async function refreshRankShare(){
  const tok=++_shareTok;
  const a=getArtist(_shareArtistId), pool=getPool(_shareArtistId);
  ['share-save-btn','share-copy-btn'].forEach(id=>{ const b=document.getElementById(id); if(b) b.disabled=true; });
  const wrap=document.getElementById('share-preview-wrap');
  if(wrap&&!wrap.querySelector('img')) wrap.innerHTML='<div class="search-loading">Building card…</div>';
  try{
    const url=_shareFmt==='tiers'?await buildTierCard(a,pool):await buildRankCard(a,pool,_shareFmt,_shareRatings);
    if(tok!==_shareTok) return; // a newer format was picked meanwhile
    _shareCardDataUrl=url;
    const w=document.getElementById('share-preview-wrap');
    if(w) w.innerHTML=`<img src="${url}" alt="Share card preview" class="share-preview-img">`;
    ['share-save-btn','share-copy-btn'].forEach(id=>{ const b=document.getElementById(id); if(b) b.disabled=false; });
  }catch(e){
    if(tok!==_shareTok) return;
    const w=document.getElementById('share-preview-wrap');
    if(w) w.innerHTML=`<div class="search-loading" style="color:var(--accent);">Could not build card: ${esc(e.message||'unknown error')}</div>`;
  }
}

function shareProvisionalOk(){
  if(_shareFmt!=='tiers') return true;
  const t=DC.computeTiers(getPool(_shareArtistId));
  if(t.state!=='provisional') return true;
  return confirm(`These tiers are still provisional — ${plural(t.duelsToFinal,'more duel')} until they're final, and songs may still move a tier or two. Share anyway?`);
}
async function copyRankShare(){ if(shareProvisionalOk()) await copyShareCard(); }
async function saveRankShare(){
  if(!_shareCardDataUrl||!shareProvisionalOk()) return;
  const a=getArtist(_shareArtistId);
  const safe=s=>String(s||'').replace(/[^\w\- ]/g,'').trim().replace(/\s+/g,'-');
  const suffix={top10:'top10',topbottom:'top-and-bottom-10',full:'full-ranking',tiers:'tier-list'}[_shareFmt];
  const r=await window.api.saveImage(_shareCardDataUrl,`${safe(a?.name)}-${suffix}.png`.toLowerCase());
  if(r.ok) toast('Saved');
}

// Shared header: artist image + small label + name. Returns the y below the divider.
function drawShareHeader(ctx,W,PAD,artistImg,a,label){
  const C=SHARE_C, imgS=180;
  ctx.save(); roundedRectPath(ctx,PAD,PAD,imgS,imgS,4); ctx.clip();
  if(artistImg){ const s=Math.min(artistImg.width,artistImg.height); ctx.drawImage(artistImg,(artistImg.width-s)/2,(artistImg.height-s)/2,s,s,PAD,PAD,imgS,imgS); }
  else { ctx.fillStyle=C.bg2; ctx.fillRect(PAD,PAD,imgS,imgS); }
  ctx.restore();
  ctx.strokeStyle=C.border; ctx.lineWidth=1; roundedRectPath(ctx,PAD,PAD,imgS,imgS,4); ctx.stroke();
  const ix=PAD+imgS+44, iw=W-PAD-ix;
  ctx.textAlign='left';
  ctx.fillStyle=C.text2; ctx.font='400 22px "JetBrains Mono", monospace'; ctx.fillText(label,ix,PAD+58);
  ctx.fillStyle=C.text; ctx.font='700 56px "Schibsted Grotesk", sans-serif';
  let ny=PAD+124; wrapText(ctx,a.name,iw,2).forEach(l=>{ ctx.fillText(l,ix,ny); ny+=62; });
  const y=PAD+imgS+20;
  ctx.strokeStyle=C.border; ctx.beginPath(); ctx.moveTo(PAD,y); ctx.lineTo(W-PAD,y); ctx.stroke();
  return y;
}

function drawTierBadge(ctx,letter,x,cy,size){
  const col=SHARE_TIER_C[letter];
  ctx.save();
  roundedRectPath(ctx,x,cy-size/2,size,size,2);
  ctx.globalAlpha=.16; ctx.fillStyle=col; ctx.fill(); ctx.globalAlpha=1;
  ctx.strokeStyle=col; ctx.lineWidth=1.5; ctx.stroke();
  ctx.fillStyle=col; ctx.font=`500 ${Math.round(size*.55)}px "JetBrains Mono", monospace`; ctx.textAlign='center';
  ctx.fillText(letter,x+size/2,cy+size*.2);
  ctx.restore();
}

async function buildRankCard(a,pool,fmt,showRatings){
  const W=1080, PAD=64, C=SHARE_C;
  await loadShareFonts();
  const list=DC.ranked(pool), n=list.length;
  const tiers=DC.computeTiers(pool);
  const badges=tiers.state==='final';
  if(fmt==='topbottom'&&n<20) fmt='full';
  let entries;
  if(fmt==='top10') entries=list.slice(0,10).map((s,i)=>({s,rank:i+1}));
  else if(fmt==='topbottom') entries=[...list.slice(0,10).map((s,i)=>({s,rank:i+1})),{divider:true},...list.slice(n-10).map((s,i)=>({s,rank:n-9+i}))];
  else entries=list.map((s,i)=>({s,rank:i+1}));
  const label={top10:`TOP ${Math.min(10,n)}`,topbottom:'TOP & BOTTOM 10',full:`FULL RANKING · ${n} SONGS`}[fmt];

  const compact=fmt==='full';
  const rowH=compact?64:88, cs=compact?44:60, divH=48;
  const titleFont=compact?26:30, subFont=compact?17:19, rankFont=compact?26:34;
  const imgs=await Promise.all([shareImg(a.image),...entries.map(e=>e.divider?null:shareImg(e.s.cover))]);
  const artistImg=imgs[0];

  const measure=document.createElement('canvas').getContext('2d');
  measure.font=`500 ${rankFont}px "JetBrains Mono", monospace`;
  const maxRank=Math.max(...entries.filter(e=>!e.divider).map(e=>e.rank));
  const rankW=Math.ceil(measure.measureText(String(maxRank).padStart(2,'0')).width)+22;

  const headBottom=PAD+200, listTop=headBottom+20;
  const bodyH=entries.reduce((t,e)=>t+(e.divider?divH:rowH),0);
  const H=listTop+bodyH+PAD-16;
  const canvas=document.createElement('canvas'); canvas.width=W; canvas.height=H;
  const ctx=canvas.getContext('2d'); ctx.textBaseline='alphabetic';
  ctx.fillStyle=C.bg; ctx.fillRect(0,0,W,H);
  drawShareHeader(ctx,W,PAD,artistImg,a,label);

  let y=listTop;
  entries.forEach((e,i)=>{
    if(e.divider){
      ctx.textAlign='center'; ctx.fillStyle=C.text3; ctx.font='400 22px "JetBrains Mono", monospace';
      ctx.fillText('· · ·',W/2,y+divH/2+8); ctx.textAlign='left';
      y+=divH; return;
    }
    const s=e.s, mid=y+rowH/2, top1=e.rank===1;
    ctx.textAlign='left';
    ctx.fillStyle=top1?C.accent:C.text3; ctx.font=`${top1?500:400} ${rankFont}px "JetBrains Mono", monospace`;
    ctx.fillText(String(e.rank).padStart(2,'0'),PAD,mid+rankFont*.35);
    let x=PAD+rankW;
    if(badges){ const bs=compact?30:36; drawTierBadge(ctx,tiers.byId.get(s.id),x,mid,bs); x+=bs+16; }
    const img=imgs[i+1];
    ctx.save(); roundedRectPath(ctx,x,mid-cs/2,cs,cs,2); ctx.clip();
    if(img) ctx.drawImage(img,x,mid-cs/2,cs,cs); else { ctx.fillStyle=C.bg2; ctx.fillRect(x,mid-cs/2,cs,cs); }
    ctx.restore();
    const tx=x+cs+(compact?18:24), tw=W-PAD-(showRatings?110:0)-tx-16;
    ctx.fillStyle=top1?C.accent:C.text; ctx.font=`${top1?500:400} ${titleFont}px "Instrument Sans", sans-serif`;
    ctx.fillText(truncateText(ctx,s.title,tw),tx,mid-(compact?2:2));
    ctx.fillStyle=C.text3; ctx.font=`400 ${subFont}px "JetBrains Mono", monospace`;
    ctx.fillText(truncateText(ctx,[s.releaseTitle,s.releaseYear].filter(Boolean).join('  ·  '),tw),tx,mid+(compact?22:28));
    if(showRatings){
      ctx.textAlign='right'; ctx.fillStyle=C.accent; ctx.font=`400 ${compact?24:28}px "JetBrains Mono", monospace`;
      ctx.fillText(String(Math.round(s.rating)),W-PAD,mid+10); ctx.textAlign='left';
    }
    const next=entries[i+1];
    if(next&&!next.divider){ ctx.strokeStyle=C.border; ctx.beginPath(); ctx.moveTo(PAD,y+rowH); ctx.lineTo(W-PAD,y+rowH); ctx.stroke(); }
    y+=rowH;
  });
  return canvas.toDataURL('image/png');
}

async function buildTierCard(a,pool){
  const W=1600, PAD=64, C=SHARE_C;
  await loadShareFonts();
  const tiers=DC.computeTiers(pool);
  if(tiers.state==='hidden') throw new Error(tierStatusLine(tiers));
  const all=DC.TIERS.flatMap(L=>tiers.rows[L]);
  const [artistImg,...covers]=await Promise.all([shareImg(a.image),...all.map(s=>shareImg(s.cover))]);
  const coverOf=new Map(all.map((s,i)=>[s.id,covers[i]]));

  const labelW=120, x0=PAD+labelW+28, areaW=W-PAD-x0-12;
  const pillH=58, cov=44, padL=7, padR=20, txtGap=12, gap=10, rowPad=18, rowGap=12, minRow=112;
  const maxPill=Math.min(areaW,560);
  const pillFont='500 24px "Instrument Sans", sans-serif';
  const measure=document.createElement('canvas').getContext('2d'); measure.font=pillFont;
  const chrome=padL+cov+txtGap+padR;

  // Lay out cover chips per tier (greedy wrap)
  const layout=DC.TIERS.map(L=>{
    const lines=[[]]; let lineW=0;
    for(const s of tiers.rows[L]){
      let text=s.title, w=measure.measureText(text).width+chrome;
      if(w>maxPill){ text=truncateText(measure,text,maxPill-chrome); w=maxPill; }
      if(lines.at(-1).length&&lineW+gap+w>areaW){ lines.push([]); lineW=0; }
      lineW+=(lines.at(-1).length?gap:0)+w;
      lines.at(-1).push({text,w,img:coverOf.get(s.id)});
    }
    const nLines=tiers.rows[L].length?lines.length:1;
    const h=Math.max(minRow,nLines*pillH+(nLines-1)*gap+rowPad*2);
    return {L,lines,h,empty:!tiers.rows[L].length};
  });

  const listTop=PAD+200+28;
  const H=listTop+layout.reduce((t,r)=>t+r.h,0)+rowGap*(layout.length-1)+PAD;
  const canvas=document.createElement('canvas'); canvas.width=W; canvas.height=H;
  const ctx=canvas.getContext('2d'); ctx.textBaseline='alphabetic';
  ctx.fillStyle=C.bg; ctx.fillRect(0,0,W,H);
  drawShareHeader(ctx,W,PAD,artistImg,a,'TIER LIST');

  let y=listTop;
  for(const r of layout){
    const col=SHARE_TIER_C[r.L];
    // label block
    ctx.save(); roundedRectPath(ctx,PAD,y,labelW,r.h,2);
    ctx.globalAlpha=.16; ctx.fillStyle=col; ctx.fill(); ctx.globalAlpha=1;
    ctx.strokeStyle=col; ctx.lineWidth=1.5; ctx.stroke(); ctx.restore();
    ctx.fillStyle=col; ctx.font='700 60px "Schibsted Grotesk", sans-serif'; ctx.textAlign='center';
    ctx.fillText(r.L,PAD+labelW/2,y+r.h/2+21); ctx.textAlign='left';
    // row background
    ctx.save(); roundedRectPath(ctx,x0-12,y,W-PAD-(x0-12),r.h,2); ctx.fillStyle=C.bg2; ctx.fill();
    ctx.strokeStyle=C.border; ctx.lineWidth=1; ctx.stroke(); ctx.restore();
    if(r.empty){
      ctx.fillStyle=C.text3; ctx.font='400 24px "JetBrains Mono", monospace'; ctx.fillText('—',x0+6,y+r.h/2+8);
    } else {
      const totalH=r.lines.length*pillH+(r.lines.length-1)*gap;
      let py=y+(r.h-totalH)/2;
      for(const line of r.lines){
        let px=x0;
        for(const p of line){
          ctx.save(); roundedRectPath(ctx,px,py,p.w,pillH,2);
          ctx.fillStyle=C.bg2; ctx.fill(); ctx.strokeStyle=C.border; ctx.lineWidth=1; ctx.stroke(); ctx.restore();
          // round cover
          const cx=px+padL+cov/2, cy=py+pillH/2;
          ctx.save(); roundedRectPath(ctx,cx-cov/2,cy-cov/2,cov,cov,2); ctx.clip();
          if(p.img){ const m=Math.min(p.img.width,p.img.height); ctx.drawImage(p.img,(p.img.width-m)/2,(p.img.height-m)/2,m,m,cx-cov/2,cy-cov/2,cov,cov); }
          else { ctx.fillStyle=C.bg3; ctx.fillRect(cx-cov/2,cy-cov/2,cov,cov); }
          ctx.restore();
          ctx.fillStyle=C.text; ctx.font=pillFont; ctx.fillText(p.text,px+padL+cov+txtGap,cy+8);
          px+=p.w+gap;
        }
        py+=pillH+gap;
      }
    }
    y+=r.h+rowGap;
  }
  return canvas.toDataURL('image/png');
}
