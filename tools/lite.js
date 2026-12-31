// 軽量表示の画像を撮る。tools/lite.py がページに差し込む
window.BAKE = async (views) => {
  const {st,FING}=BK, z=ms=>new Promise(r=>setTimeout(r,ms)), ph=$q('photo'), T=32, PAD=4, CELL=40, post=(n,b)=>fetch('/'+n,{method:'POST',body:b});
  setLite3(); await document.fonts.ready; await z(1500); BK.stop();
  for (const v of views) {
    const [W,H,cw,ch]= v==='all'?[1920,896,1920,205]:[1920,1312,1600,500];
    ph.style.cssText=`position:fixed;left:0;top:0;width:${cw}px;height:${ch}px`; BK.held([]); BK.free(true); v3.press([]);
    v3.resetRoll(); v3.setView(v); BK.free(true); for(let i=0;i<200;i++){PH(); if(i%20===0)await z(5);}
    // 触れるキィの地図
    const S=8, gw=cw/S, gh=Math.ceil(ch/S), names=[], ids={}; let map='';
    for(let j=0;j<gh;j++){for(let i=0;i<gw;i++){const q=v3.pick((i+.5)*S-cw/2,(j+.5)*S-ch/2,3); if(!q){map+=' ';continue} const n=q.join(':'); if(!(n in ids)){ids[n]=String.fromCharCode(65+names.length);names.push(n)} map+=ids[n]} PROG=v+' pick '+j+'/'+gh; if(j%2===0)await z(0)}
    // 管の軸の画面上の位置 [x, y, 1 mm の画素数]
    const kx=W/cw, prj=(x,y)=>{const p=new THREE.Vector3(x,y,0).applyMatrix4(BK.inst().matrixWorld).project(CM);return [W/2+p.x*W/2, H/2-p.y*ch*kx/2]}, axis=[]; for(let i=0;i<=16;i++){const x=i/16*674.6,a=prj(x,0),b=prj(x,10);axis.push([a[0],a[1],Math.hypot(b[0]-a[0],b[1]-a[1])/10].map(q=>+q.toFixed(2)))}
    R3.setPixelRatio(1); R3.setSize(W*2,H*2,false);
    const c=document.createElement('canvas');c.width=W;c.height=H;const g=c.getContext('2d',{willReadFrequently:true});g.imageSmoothingQuality='high';
    const cam2=new THREE.PerspectiveCamera();
    const shoot=async()=>{for(let i=0;i<60;i++){PH();await z(i%6?0:4)} // 動きが止まるまで
      const k=(H/W)/(ch/cw); cam2.copy(CM); cam2.aspect=W/H; cam2.fov=Math.atan(Math.tan(CM.fov*Math.PI/360)*k)*360/Math.PI; cam2.updateProjectionMatrix(); R3.shadowMap.needsUpdate=true; RAW(SC,cam2); g.drawImage(ph,0,0,W,H); return g.getImageData(0,0,W,H).data};
    const poses=[['-',()=>{BK.held([]);BK.free(true);v3.press([])}]];
    for(const n of names){const [p,h]=n.split(':');poses.push(['-'+n,()=>{BK.held([]);BK.free(true);v3.press([[p,+h]])}])}
    const seen=new Set(); for(const m in FING)for(const l of BK.opt('lever'))for(const e of BK.opt('eb')){st.lever=l;st.eb=e;BK.cur(+m);const k=BK.key();if(seen.has(k))continue;seen.add(k);poses.push([k,()=>{st.lever=l;st.eb=e;BK.cur(+m);BK.held([{key:'b',m:+m,v:.7}])}])}
    const nx=W/T,ny=H/T,vars=Array.from({length:nx*ny},()=>[]),cells=[],out={}; let base; const TH=3;
    const eq=(a,oa,sa,b,ob,sb)=>{for(let y=0;y<T;y++){let p=oa+y*sa,q=ob+y*sb;for(let x=0;x<T*4;x++)if(Math.abs(a[p+x]-b[q+x])>TH)return false}return true};
    for(const [i,[k,f]] of poses.entries()){f();const d=await shoot(); PROG=v+' '+i+'/'+poses.length+' cells '+cells.length;
      if(!base){base=new Uint8ClampedArray(d); out[k]={t:[],g:BK.G()}; await post(v+'_base.png',await new Promise(r=>c.toBlob(r,'image/png'))); continue}
      const t=[]; for(let ty=0;ty<ny;ty++)for(let tx=0;tx<nx;tx++){const o=(ty*T*W+tx*T)*4; if(eq(d,o,W*4,base,o,W*4))continue; const L=vars[ty*nx+tx]; let c0=L.find(q=>eq(d,o,W*4,q.d,0,T*4)); if(!c0){const td=new Uint8ClampedArray(T*T*4);for(let y=0;y<T;y++)td.set(d.subarray(o+y*W*4,o+y*W*4+T*4),y*T*4); c0={n:cells.length,d:td}; L.push(c0); const cc=document.createElement('canvas');cc.width=cc.height=CELL;cc.getContext('2d').drawImage(c,tx*T-PAD,ty*T-PAD,CELL,CELL,0,0,CELL,CELL); cells.push([cc,ty*nx+tx])} t.push(c0.n)}
      out[k]={t,g:BK.G()}}
    const cols=48, a=document.createElement('canvas'); a.width=cols*CELL;a.height=Math.ceil(cells.length/cols)*CELL; const ag=a.getContext('2d'); ag.fillStyle='#4d0719';ag.fillRect(0,0,a.width,a.height); cells.forEach(([q],i)=>ag.drawImage(q,i%cols*CELL,Math.floor(i/cols)*CELL));
    await post(v+'_atlas.png',await new Promise(r=>a.toBlob(r,'image/png')));
    await post(v+'.json',JSON.stringify({W,H,cw,ch,S,gw,map,names,axis,at:cells.map(q=>q[1]),pose:out}));
    PROG=v+' done cells '+cells.length+' poses '+poses.length;
  }
};
