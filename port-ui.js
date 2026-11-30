// Browser loader: an immutable manifest fixes the total before any transfer starts.
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const sizes = JSON.parse($('port-asset-sizes').textContent);
  const hashes = JSON.parse($('port-asset-hashes').textContent);
  const paths = Object.keys(sizes);
  const total = paths.reduce((sum,path)=>sum+sizes[path],0);
  const originalFetch = window.fetch.bind(window);
  const completedPaths = new Set();
  const progress = new Map(), jobs = new Map(), memory = new Map(), queue = [];
  let loaded=0, running=0, completed=0, initialized=false, ready=false, error='', phaseAt=0;
  const cacheReady = (async()=>{try{return await caches.open('wolleyniybabeht-assets-v1');}catch{return null;}})();
  const key = path => {const u=new URL(path,location.href);u.searchParams.set('asset-sha256',hashes[path]);return u.href;};
  function count(path,n){const old=progress.get(path)||0;const next=Math.min(sizes[path],Math.max(old,n));loaded+=next-old;progress.set(path,next);}
  const delay = ms => new Promise(resolve=>setTimeout(resolve,ms));
  async function download(path){
    const cache=await cacheReady, cacheKey=key(path);
    if(cache){try{const hit=await cache.match(cacheKey);if(hit&&Number(hit.headers.get('Content-Length'))===sizes[path]){count(path,sizes[path]);return true;}}catch{}}
    for(let attempt=0;attempt<6;attempt++){
      let retryAfter=0;
      try{
        const controller=new AbortController();
        const timeout=setTimeout(()=>controller.abort(),45000);
        let bytes;
        try{
          const response=await originalFetch(new URL(path,location.href),{signal:controller.signal,cache:'no-cache'});
          if(!response.ok){retryAfter=Number(response.headers.get('Retry-After'))*1000||0;const e=new Error(`HTTP ${response.status} downloading ${path}`);e.permanent=response.status>=400&&response.status<500&&response.status!==408&&response.status!==429;throw e;}
          const chunks=[];let received=0;const reader=response.body?.getReader();
          if(reader){for(;;){const item=await reader.read();if(item.done)break;chunks.push(item.value);received+=item.value.length;count(path,received);}}
          else{const b=new Uint8Array(await response.arrayBuffer());chunks.push(b);received=b.length;count(path,received);}
          bytes=new Uint8Array(received);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
          const digest=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join('');
          let actual=bytes.length===sizes[path]?await digest(bytes):'';
          // Repair Git-normalized text only if the original checksum verifies it.
          if(actual!==hashes[path]&&path.startsWith('data/')&&bytes.length<1048576&&!bytes.includes(0)){
            try{
              const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
              const lf=text.replace(/\r\n/g,'\n');
              for(const candidate of [lf,lf.replace(/\n/g,'\r\n')]){
                const repaired=new TextEncoder().encode(candidate);
                if(repaired.length===sizes[path]&&await digest(repaired)===hashes[path]){bytes=repaired;actual=hashes[path];break;}
              }
            }catch{}
          }
          if(bytes.length!==sizes[path])throw new Error(`Incomplete download: ${path} (expected ${sizes[path]} bytes, received ${received})`);
          if(actual!==hashes[path])throw new Error(`Download checksum mismatch: ${path}`);
          count(path,bytes.length);
        }finally{clearTimeout(timeout);}
        if(cache){try{await cache.put(cacheKey,new Response(bytes,{headers:{'Content-Length':String(bytes.length),'Content-Type':path.startsWith('game.wasm.')?'application/wasm':'application/octet-stream'}}));return true;}catch{}}
        memory.set(path,bytes);return false;
      }catch(e){if(e.permanent||attempt===5)throw e;await delay(Math.min(15000,Math.max(retryAfter,500*2**attempt)));}
    }
  }
  function pump(){while(running<3&&queue.length){const job=queue.shift();running++;download(job.path).then(result=>{completedPaths.add(job.path);completed=completedPaths.size;job.resolve(result);},job.reject).finally(()=>{running--;pump();});}}
  function ensure(path){if(!jobs.has(path)){jobs.set(path,new Promise((resolve,reject)=>{queue.push({path,resolve,reject});pump();}));}return jobs.get(path);}
  window.fetch=async function(input,init){
    const u=new URL(typeof input==='string'||input instanceof URL?String(input):input.url,location.href);
    const base=new URL('.',location.href);
    const path=u.pathname.startsWith(base.pathname)?u.pathname.slice(base.pathname.length):'';
    if(u.origin!==location.origin||!Object.hasOwn(sizes,path)||(init?.method&&init.method!=='GET'))return originalFetch(input,init);
    const cached=await ensure(path);
    if(cached){const cache=await cacheReady;const hit=cache&&await cache.match(key(path));if(hit)return hit;}
    const bytes=memory.get(path);
    if(bytes){memory.delete(path);return new Response(bytes,{headers:{'Content-Length':String(bytes.length),'Content-Type':path.startsWith('game.wasm.')?'application/wasm':'application/octet-stream'}});}
    // The runtime normally retains full parts. If it evicts one, reload it without counting it twice.
    jobs.delete(path);return window.fetch(input,init);
  };
  document.body.insertAdjacentHTML('beforeend',`<section id="port-loader" aria-label="Game loading progress"><div class="port-loader-line"><span id="port-loader-title">Preparing game\u2026</span></div><div class="port-loader-track" role="progressbar" aria-label="Download progress" aria-valuemin="0" aria-valuemax="100"><div id="port-loader-fill"></div></div><div id="port-loader-detail"></div></section>`);
  const loader=$('port-loader'),title=$('port-loader-title'),fill=$('port-loader-fill'),track=loader.querySelector('[role="progressbar"]');
  document.querySelector('.loading-intro')?.appendChild(loader);
  const assetsReady=Promise.all(paths.map(ensure)).catch(e=>{error=e.message;window.dispatchEvent(new Event('game-load-error'));throw e;});
  assetsReady.catch(()=>{});
  let lastTime=performance.now(),lastFrames=0;
  function tick(now){
    const frames=window.Module?.uewPresents||0;
    if(now-lastTime>=500){$('fps').textContent=Math.max(0,Math.round((frames-lastFrames)*1000/(now-lastTime)))+' FPS';lastFrames=frames;lastTime=now;}
    const all=completed===paths.length;
    if(!ready&&all&&initialized&&frames>60){ready=true;fill.style.width='100%';window.dispatchEvent(new Event('game-ready'));}
    loader.hidden=ready&&!error;
    if(error){if(loader.parentElement!==document.body)document.body.appendChild(loader);title.textContent=error+'. Reload to retry.';}
    else if(!all){const pc=Math.min(99,Math.floor(loaded/total*100));title.textContent=`Downloading game files\u2026 ${(loaded/1048576).toFixed(0)} / ${(total/1048576).toFixed(0)} MB (${pc}%)`;fill.style.width=pc+'%';track.setAttribute('aria-valuenow',String(pc));}
    else{if(!phaseAt)phaseAt=now;title.textContent=initialized?'Starting the game\u2026':'Compiling game\u2026';fill.style.width='100%';track.setAttribute('aria-valuenow','100');}
    requestAnimationFrame(tick);
  }
  window.PortUI={assetsReady,progress:{get loaded(){return loaded;},total,get completed(){return completed;},files:paths.length},runtimeReady(){initialized=true;},status(text){if(/fail|abort|error|device.*lost|graphics driver reset/i.test(text||'')){error=text;window.dispatchEvent(new Event('game-load-error'));}}};
  requestAnimationFrame(tick);
})();
