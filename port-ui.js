// Web presentation layer. Native game assets and save data remain in the runtime.
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const canvas = $('canvas');
  const manifest = JSON.parse($('port-asset-sizes').textContent);
  const wasmTotal = Object.entries(manifest).filter(([p]) => p.startsWith('game.wasm.')).reduce((n,[,s])=>n+s,0);
  document.body.insertAdjacentHTML('beforeend', `
    <section id="port-loader" aria-label="Game loading progress" data-indeterminate="true">
      <div class="port-loader-line"><span id="port-loader-title">Preparing game</span></div>
      <div class="port-loader-track" role="progressbar" aria-label="Download progress" aria-valuemin="0" aria-valuemax="100"><div id="port-loader-fill"></div></div>
      <div id="port-loader-detail">Connecting…</div>
    </section>
`);
  const loader=$('port-loader'), title=$('port-loader-title'), detail=$('port-loader-detail');
  document.querySelector('.loading-intro')?.appendChild(loader);
  const track=loader.querySelector('[role="progressbar"]'), fill=$('port-loader-fill');
  let initialized=false, seenMenu=false, error='', busySince=0, quietSince=0;
  const transfers={code:{loaded:0,total:wasmTotal,active:0},data:{loaded:0,total:0,active:0}};
  const mb=n=>(n/1048576).toFixed(1)+' MB';
  const originalFetch=window.fetch.bind(window);
  // Count bytes as consumers read each response. This includes Range responses,
  // cached responses, and servers returning a full part instead of a byte range.
  window.fetch=async function(input,init) {
    const url=new URL(typeof input==='string'||input instanceof URL?String(input):input.url,location.href);
    const relative=url.pathname.slice(new URL('.',location.href).pathname.length);
    const kind=url.origin===location.origin && (/^game\.wasm\.\d+$/.test(relative)?'code':relative.startsWith('data/')?'data':null);
    if(!kind)return originalFetch(input,init);
    const stats=transfers[kind];stats.active++;
    let received=0,expected=0,finished=false;
    const finish=()=>{if(finished)return;finished=true;stats.active--;if(kind==='data'&&received<expected)stats.total-=expected-received;};
    try {
      const response=await originalFetch(input,init);
      if(!response.ok){finish();if(!seenMenu)error=`Download failed (${response.status}). Reload to retry.`;return response;}
      const range=(init&&new Headers(init.headers).get('Range'))||(input instanceof Request&&input.headers.get('Range'));
      const match=range&&/bytes=(\d+)-(\d+)/.exec(range);
      expected=Number(response.headers.get('Content-Length')) || (response.status===206&&match?+match[2]-+match[1]+1:manifest[relative]||0);
      if(kind==='data')stats.total+=expected;
      if(!response.body){finish();return response;}
      const reader=response.body.getReader();
      const body=new ReadableStream({
        async pull(control){try{const result=await reader.read();if(result.done){finish();control.close();return;}received+=result.value.byteLength;stats.loaded+=result.value.byteLength;if(kind==='data'&&received>expected){stats.total+=received-expected;expected=received;}control.enqueue(result.value);}catch(e){finish();control.error(e);}},
        cancel(reason){finish();return reader.cancel(reason);}
      });
      const wrapped=new Response(body,{status:response.status,statusText:response.statusText,headers:response.headers});
      Object.defineProperty(wrapped,'url',{value:response.url});
      return wrapped;
    }catch(e){finish();if(!seenMenu)error='Download interrupted. Reload to retry.';throw e;}
  };
  let prevTime=performance.now(),prevFrames=0;
  function tick(now){
    const frames=window.Module&&Module.uewPresents||0;
    if(now-prevTime>=500){$('fps').textContent=Math.max(0,Math.round((frames-prevFrames)*1000/(now-prevTime)))+' FPS';prevFrames=frames;prevTime=now;}
    const code=transfers.code,data=transfers.data,busy=code.active+data.active;
    if(busy)quietSince=0;else if(!quietSince)quietSince=now;
    if(!seenMenu&&initialized&&frames>60&&quietSince&&now-quietSince>1000){seenMenu=true;window.dispatchEvent(new Event('game-ready'));}
    if(busy&&!busySince)busySince=now;if(!busy)busySince=0;
    if(error){loader.hidden=false;title.textContent=error;loader.dataset.indeterminate='false';detail.textContent='';}
    else {
      const codeDone=code.loaded>=wasmTotal;
      const show=!seenMenu || (data.active>0&&busySince&&now-busySince>450);
      loader.hidden=!show;
      if(seenMenu&&loader.parentElement!==document.body)document.body.appendChild(loader);
      let value=null; const loaded=code.loaded+data.loaded,total=wasmTotal+data.total;
      if(!codeDone||data.active){value=total?loaded/total:0;title.textContent=`Downloading game files… ${(loaded/1048576).toFixed(0)} / ${(total/1048576).toFixed(0)} MB (${Math.floor(value*100)}%)`;}
      else {if(!window.__portLoadTime)window.__portLoadTime=now;value=frames>0?.96:(40+54*(1-Math.exp(-(now-window.__portLoadTime)/9000)))/100;title.textContent=frames>0?'Starting the game…':'Loading game data…';}
      loader.dataset.indeterminate=String(value===null);
      if(value!==null){const n=Math.min(100,Math.max(0,Math.floor(value*100)));fill.style.width=n+'%';track.setAttribute('aria-valuenow',n);}
      else{track.removeAttribute('aria-valuenow');}
      detail.textContent='';
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  const nativeStatus=$('status');
  if(nativeStatus)new MutationObserver(()=>{if(window.PortUI)window.PortUI.status(nativeStatus.textContent);}).observe(nativeStatus,{childList:true,characterData:true,subtree:true});
  window.PortUI={transfers,runtimeReady(){initialized=true;},status(text){if(/fail|abort|error|device.*lost|graphics driver reset/i.test(text||'')){error=text;window.dispatchEvent(new Event('game-load-error'));}}};
})();
