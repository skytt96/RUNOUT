/* RUNOUT — release share image. Classic script: shares globals with the other files. */
// ─── Share card ───────────────────────────────────────────────────────────────
// Renders a clean, uncluttered PNG summary of an album's rating — cover art,
// title/artist, the score, and standout tracks only. No app chrome, no full
// tracklist. Always rendered in the dark aesthetic regardless of the app's
// current theme, since it's meant to look like a poster, not a screenshot.

let _shareCardDataUrl = null;

async function openShareModal(albumId){
  const al=db.albums.find(x=>x.id===albumId); if(!al) return;
  const a=getArtist(al.artistId);
  const mr=document.getElementById('modal-root');
  mr.innerHTML=`<div class="modal-backdrop" onclick="if(event.target===this)closeModal()">
    <div class="modal" style="max-width:520px;">
      <div class="share-preview-wrap" id="share-preview-wrap">
        <div class="search-loading">Building card…</div>
      </div>
      <div class="form-actions" style="justify-content:space-between;">
        <button class="btn" onclick="closeModal()">Close</button>
        <div style="display:flex;gap:8px;">
          <button class="btn btn-sm btn-ghost" id="share-save-btn" onclick="saveShareCard('${al.id}')" disabled><i class="ti ti-device-floppy"></i> Save</button>
          <button class="btn btn-accent btn-sm" id="share-copy-btn" onclick="copyShareCard()" disabled><i class="ti ti-copy"></i> Copy</button>
        </div>
      </div>
    </div></div>`;

  try{
    _shareCardDataUrl = await buildShareCard(al, a);
    const wrap=document.getElementById('share-preview-wrap');
    if(wrap) wrap.innerHTML=`<img src="${_shareCardDataUrl}" alt="Share card preview" class="share-preview-img">`;
    document.getElementById('share-save-btn').disabled=false;
    document.getElementById('share-copy-btn').disabled=false;
  }catch(e){
    const wrap=document.getElementById('share-preview-wrap');
    if(wrap) wrap.innerHTML=`<div class="search-loading" style="color:var(--accent);">Could not build card: ${esc(e.message||'unknown error')}</div>`;
  }
}

async function buildShareCard(al, a){
  const W=1080, PAD=64;
  const C = { bg:'#111315', bg2:'#1A1C1E', bg3:'#232629', text:'#E9EBE6', text2:'#A6ABA6', text3:'#8E9490', accent:'#FFB020', border:'#2E3236' };

  await loadShareFonts();

  // Cover art — fetched through the main process to avoid canvas CORS-tainting
  let coverImg=null;
  if(al.cover){
    try{
      const r=await window.api.fetchImageAsDataUrl(al.cover);
      if(r.ok) coverImg=await loadImage(r.dataUrl);
    }catch{}
  }

  const tracks=db.tracks.filter(t=>t.albumId===al.id).sort((x,y)=>x.num-y.num);
  const avg=trackAvg(al.id);

  // ── Pass 1: measure with a scratch context so we know the final height
  // before creating the real canvas (canvas size must be set up front). ──
  const measure=document.createElement('canvas').getContext('2d');
  measure.font='700 52px "Schibsted Grotesk", sans-serif';
  const titleLines=wrapText(measure, al.title, W-PAD*2-300, 3);

  const coverSize=280;
  const headerContentH=Math.max(coverSize, 254+titleLines.length*58);
  const headerTop=PAD;
  const headerBottom=headerTop+headerContentH;
  const rowH=52;
  const listTop=headerBottom+64;
  const listHeaderH=44;
  const rowsH=tracks.length*rowH;
  const bottomPad=56;
  const totalH=listTop+listHeaderH+rowsH+bottomPad;

  // ── Pass 2: draw for real ──
  const canvas=document.createElement('canvas');
  canvas.width=W; canvas.height=totalH;
  const ctx=canvas.getContext('2d');
  ctx.textBaseline='alphabetic';

  ctx.fillStyle=C.bg;
  ctx.fillRect(0,0,W,totalH);

  // Cover (left)
  const coverX=PAD, coverY=headerTop, radius=4;
  ctx.save();
  roundedRectPath(ctx,coverX,coverY,coverSize,coverSize,radius);
  ctx.clip();
  if(coverImg){
    ctx.drawImage(coverImg,coverX,coverY,coverSize,coverSize);
  } else {
    ctx.fillStyle=C.bg2; ctx.fillRect(coverX,coverY,coverSize,coverSize);
    ctx.fillStyle=C.text3;
    ctx.font='400 80px "Instrument Sans", sans-serif';
    ctx.textAlign='center';
    ctx.fillText('♪', coverX+coverSize/2, coverY+coverSize/2+28);
    ctx.textAlign='left';
  }
  ctx.restore();
  ctx.strokeStyle=C.border; ctx.lineWidth=1;
  roundedRectPath(ctx,coverX,coverY,coverSize,coverSize,radius);
  ctx.stroke();

  // Title/artist/score (right of cover)
  const infoX=coverX+coverSize+44;
  const infoW=W-PAD-infoX;
  let iy=coverY+50;

  ctx.textAlign='left';
  ctx.fillStyle=C.text2;
  ctx.font='400 22px "JetBrains Mono", monospace';
  const metaBits=[a?.name||'', al.year, typeLabel(al.type)].filter(Boolean).join('  ·  ');
  ctx.fillText(truncateText(ctx,metaBits,infoW), infoX, iy);
  iy+=62;

  ctx.fillStyle=C.text;
  ctx.font='700 52px "Schibsted Grotesk", sans-serif';
  const titleLinesFinal=wrapText(ctx, al.title, infoW, 3);
  titleLinesFinal.forEach(line=>{ ctx.fillText(line, infoX, iy); iy+=58; });
  iy+=18;

  // Score
  const scoreText=fmtScore1(al.score);
  ctx.font='600 88px "Schibsted Grotesk", sans-serif';
  const scoreW=ctx.measureText(scoreText).width;
  ctx.fillStyle=shareScoreColor(al.score, C.text3);
  ctx.fillText(scoreText, infoX, iy+70);
  ctx.font='400 24px "JetBrains Mono", monospace';
  ctx.fillStyle=C.text3;
  ctx.fillText('/10', infoX+scoreW+8, iy+70);
  if(avg!=null){
    ctx.font='400 18px "JetBrains Mono", monospace';
    ctx.fillStyle=C.text3;
    ctx.fillText(`track avg ${fmtScore1(avg)}`, infoX, iy+100);
  }

  // Divider
  ctx.strokeStyle=C.border; ctx.lineWidth=1;
  ctx.beginPath(); ctx.moveTo(PAD,headerBottom); ctx.lineTo(W-PAD,headerBottom); ctx.stroke();

  // Tracklist header
  let y=headerBottom+44;
  ctx.fillStyle=C.text3;
  ctx.font='400 17px "JetBrains Mono", monospace';
  ctx.fillText('TRACKS', PAD, y);
  y+=38;

  // Track rows
  const numColW=54, scoreColW=110;
  const titleColX=PAD+numColW;
  const titleColW=W-PAD-scoreColW-titleColX;

  tracks.forEach((t,i)=>{
    const rowY=y+i*rowH;
    const baseline=rowY+rowH/2+10;

    ctx.fillStyle=C.text3;
    ctx.font='400 20px "JetBrains Mono", monospace';
    ctx.fillText(String(t.num).padStart(2,'0'), PAD, baseline);

    const isStandout=!!t.standout;
    ctx.fillStyle=isStandout?C.accent:C.text;
    ctx.font=isStandout?'500 28px "Instrument Sans", sans-serif':'400 28px "Instrument Sans", sans-serif';
    const prefix=isStandout?'★  ':'';
    const label=truncateText(ctx, prefix+t.title, titleColW);
    ctx.fillText(label, titleColX, baseline);

    ctx.textAlign='right';
    ctx.fillStyle=shareScoreColor(t.score, C.text3);
    ctx.font='400 28px "JetBrains Mono", monospace';
    ctx.fillText(fmtScore1(t.score), W-PAD, baseline);
    ctx.textAlign='left';

    if(i<tracks.length-1){
      ctx.strokeStyle=C.border; ctx.lineWidth=1;
      ctx.beginPath(); ctx.moveTo(PAD,rowY+rowH); ctx.lineTo(W-PAD,rowY+rowH); ctx.stroke();
    }
  });

  return canvas.toDataURL('image/png');
}

function truncateText(ctx,text,maxWidth){
  text=String(text);
  if(ctx.measureText(text).width<=maxWidth) return text;
  let t=text;
  while(t.length>1 && ctx.measureText(t+'…').width>maxWidth) t=t.slice(0,-1);
  return t+'…';
}

function loadImage(src){
  return new Promise((resolve,reject)=>{
    const img=new Image();
    img.onload=()=>resolve(img);
    img.onerror=reject;
    img.src=src;
  });
}

function roundedRectPath(ctx,x,y,w,h,r){
  ctx.beginPath();
  ctx.moveTo(x+r,y);
  ctx.arcTo(x+w,y,x+w,y+h,r);
  ctx.arcTo(x+w,y+h,x,y+h,r);
  ctx.arcTo(x,y+h,x,y,r);
  ctx.arcTo(x,y,x+w,y,r);
  ctx.closePath();
}

function wrapText(ctx,text,maxWidth,maxLines){
  const words=String(text).split(' ');
  const lines=[]; let cur='';
  for(const w of words){
    const test=cur?cur+' '+w:w;
    if(ctx.measureText(test).width>maxWidth && cur){ lines.push(cur); cur=w; }
    else cur=test;
    if(lines.length===maxLines-1 && ctx.measureText(cur).width>maxWidth){
      while(ctx.measureText(cur+'…').width>maxWidth && cur.length>1) cur=cur.slice(0,-1);
      cur+='…'; break;
    }
  }
  if(cur) lines.push(cur);
  return lines.slice(0,maxLines);
}

async function copyShareCard(){
  if(!_shareCardDataUrl) return;
  const r=await window.api.copyImageToClipboard(_shareCardDataUrl);
  if(r.ok) toast('Copied to clipboard'); else toast(r.error||'Copy failed');
}

async function saveShareCard(albumId){
  if(!_shareCardDataUrl) return;
  const al=db.albums.find(x=>x.id===albumId);
  const a=al?getArtist(al.artistId):null;
  const safe=s=>String(s||'').replace(/[^\w\- ]/g,'').trim().replace(/\s+/g,'-');
  const name=`runout-${safe(a?.name)}-${safe(al?.title)}.png`.toLowerCase();
  const r=await window.api.saveImage(_shareCardDataUrl, name);
  if(r.ok) toast('Saved');
}
