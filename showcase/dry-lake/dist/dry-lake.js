var I=e=>{throw new TypeError(e)},oe=e=>((e===null||typeof e!="object"||Array.isArray(e))&&I("object"),e),he=e=>((typeof e!="number"||!Number.isFinite(e))&&I("number"),e),pe=e=>{let r=he(e);return r<0&&I("nonnegative"),r},se=e=>(typeof e!="boolean"&&I("boolean"),e),ie=e=>((typeof e!="string"||e.trim()==="")&&I("string"),e),je=(e,r,t)=>Math.min(t,Math.max(r,e));var Ke=["no-preference","more","less"],$e=["none","active"],We=["slow-2g","2g","3g","4g"];var vt=Object.freeze(["reducedMotion","reducedTransparency","contrast","forcedColors","saveData","deviceMemoryGB","hardwareConcurrency","battery","connection"]);function ge(e={}){let r=oe(e),t=(s,p=!1)=>r[s]===void 0?p:se(r[s]),n=r.contrast===void 0?"no-preference":ie(r.contrast);Ke.includes(n)||I("contrast");let o="none";r.forcedColors!==void 0&&(typeof r.forcedColors=="boolean"?o=r.forcedColors?"active":"none":(o=ie(r.forcedColors),$e.includes(o)||I("forcedColors")));let i=null;if(r.battery!==void 0&&r.battery!==null){let s=oe(r.battery);i={charging:s.charging===void 0?!1:se(s.charging),level:s.level===void 0?1:je(he(s.level),0,1)}}let m=null;if(r.connection!==void 0&&r.connection!==null){let s=oe(r.connection),p=s.effectiveType===void 0?"4g":ie(s.effectiveType);We.includes(p)||I("effectiveType"),m={effectiveType:p,saveData:s.saveData===void 0?!1:se(s.saveData)}}return{reducedMotion:t("reducedMotion"),reducedTransparency:t("reducedTransparency"),contrast:n,forcedColors:o,saveData:t("saveData"),deviceMemoryGB:r.deviceMemoryGB===void 0?0:pe(r.deviceMemoryGB),hardwareConcurrency:r.hardwareConcurrency===void 0?0:Math.floor(pe(r.hardwareConcurrency)),battery:i,connection:m}}var G=e=>{throw new TypeError(e)},ye=e=>((e===null||typeof e!="object"||Array.isArray(e))&&G("object"),e);var ae=e=>(typeof e!="boolean"&&G("boolean"),e),Ye=e=>((typeof e!="string"||e.trim()==="")&&G("string"),e);var Ve=["default","high-performance","low-power"],xe=/swiftshader|llvmpipe|softpipe|software|basic render/i;function be(e={},r={}){let t=ye(e),n=ye(r),o=t.failIfMajorPerformanceCaveat===void 0?!0:ae(t.failIfMajorPerformanceCaveat),i=t.antialias===void 0?!0:ae(t.antialias),m=t.powerPreference===void 0?"default":Ye(t.powerPreference);Ve.includes(m)||G("powerPreference");let s=n.caveat===void 0||n.caveat===null?null:ae(n.caveat),p=n.renderer===void 0?"":typeof n.renderer=="string"?n.renderer:G("renderer"),g=s===!0||xe.test(p),l=xe.test(p)?"renderer":s===!0?"caveat":s===!1?"none":"unprobed";return{attributes:{failIfMajorPerformanceCaveat:o,powerPreference:m,antialias:i},requested:o,caveat:s,renderer:p,software:g,reason:l}}var ce=e=>Math.min(1,Math.max(0,e));function Ze(e){let r=e>>>0;return function(){r=r+1831565813>>>0;let n=r;return n=Math.imul(n^n>>>15,n|1),n^=n+Math.imul(n^n>>>7,n|61),((n^n>>>14)>>>0)/4294967296}}function Qe(e,r,t,n,o){let i=n-r,m=o-t,s=(r+n)/2,p=(t+o)/2,g=(c,d)=>(c-s)*i+(d-p)*m,l=[];for(let c=0;c<e.length;c+=1){let d=e[c],h=e[(c+1)%e.length],x=g(d[0],d[1]),M=g(h[0],h[1]);if(x<=0&&l.push(d),x<=0&&M>0||x>0&&M<=0){let w=x/(x-M);l.push([d[0]+(h[0]-d[0])*w,d[1]+(h[1]-d[1])*w])}}return l}function Je(e){let r=0;for(let t=0;t<e.length;t+=1){let[n,o]=e[t],[i,m]=e[(t+1)%e.length];r+=n*m-i*o}return Math.abs(r)/2}function ve(e=41,r={}){let t=Math.max(2,Math.floor(r.cols??6)),n=Math.max(2,Math.floor(r.rows??4)),o=ce(r.jitter??.72),i=Ze(e),m=[];for(let l=0;l<n;l+=1)for(let c=0;c<t;c+=1){let d=(c+.5+(i()-.5)*o)/t,h=(l+.5+(i()-.5)*o)/n;m.push({id:l*t+c,row:l,col:c,x:ce(d),y:ce(h),tone:.62+i()*.33,lift:.5+i()*.5})}let s=m.map((l,c)=>{let d=[[0,0],[1,0],[1,1],[0,1]];for(let h=0;h<m.length;h+=1){if(h===c)continue;let x=m[h];if(d=Qe(d,l.x,l.y,x.x,x.y),d.length<3)break}return{...l,polygon:d,sides:d.length,area:Je(d),center:[l.x,l.y]}}),p=s.reduce((l,c)=>l+c.area,0),g=[...s].sort((l,c)=>l.area-c.area);return{seed:e,cols:t,rows:n,cells:s,coverage:Number(p.toFixed(6)),smallest:Number(g[0].area.toFixed(6)),largest:Number(g[g.length-1].area.toFixed(6)),meanSides:Number((s.reduce((l,c)=>l+c.sides,0)/s.length).toFixed(2))}}function Me(e,r=256,t={}){let n=Math.max(16,Math.floor(r)),o=t.edge===void 0?.012:Number(t.edge),i=new Uint8Array(n*n),m=e.cells;for(let s=0;s<n;s+=1){let p=(s+.5)/n;for(let g=0;g<n;g+=1){let l=(g+.5)/n,c=1/0,d=1/0,h=null;for(let w of m){let E=l-w.x,f=p-w.y,S=Math.sqrt(E*E+f*f);S<c?(d=c,c=S,h=w):S<d&&(d=S)}let x=d-c<o*.45,M=Math.round((h?h.tone:.7)*255);i[s*n+g]=x?Math.round(M*.42):M}}return{size:n,data:i,edge:o}}var q=e=>{throw new TypeError(e)},Ae=e=>((e===null||typeof e!="object"||Array.isArray(e))&&q("object"),e),F=e=>((typeof e!="number"||!Number.isFinite(e))&&q("number"),e),et=e=>(typeof e!="boolean"&&q("boolean"),e);var we=e=>((!Number.isInteger(e)||e<1)&&q("integer"),e),X=(e,r,t)=>Math.min(t,Math.max(r,e)),tt={high:{maxSubsteps:8,maxSprings:64},medium:{maxSubsteps:4,maxSprings:32},low:{maxSubsteps:2,maxSprings:8}};var rt=.01,nt=10,Se=.05,Te=1e6,ot=1/240,st=.1,it=1e-9,at=1,ct=.3;function ut(e="high"){let r=typeof e=="string"?e:e?.quality??e?.tier,t=r==="medium"||r==="low"?r:["static","paused","unavailable"].includes(r)?"low":"high";return{quality:t,...tt[t]}}function Ee(e){let r=0,t=1;for(;(1+t)*Math.exp(-t)>e&&t<4e3;)t*=2;for(let n=0;n<200;n+=1){let o=(r+t)/2;(1+o)*Math.exp(-o)>e?r=o:t=o}return(r+t)/2}function ue(e={}){let r=Ae(e),t=ut(r.tier===void 0?"high":r.tier),n=(d,h,x,M)=>r[d]===void 0?h:X(F(r[d]),x,M),o=n("epsilon",.001,it,at),i=n("maxDt",1/30,ot,st),m=t.maxSubsteps,s=t.maxSprings,p=X(r.maxSubsteps===void 0?m:we(r.maxSubsteps),1,m),g=X(r.maxSprings===void 0?s:we(r.maxSprings),1,s),l=r.reducedMotion===void 0?!1:et(r.reducedMotion),c;if(r.stiffness!==void 0)c=X(F(r.stiffness),Se,Te);else{let d=n("settleTime",ct,rt,nt),h=Ee(o)/d;c=X(h*h,Se,Te)}return{stiffness:c,damping:2*Math.sqrt(c),settleTime:Ee(o)/Math.sqrt(c),epsilon:o,maxDt:i,maxSubsteps:p,maxSprings:g,reducedMotion:l,tier:t.quality}}function _e(e,r,t,n={}){let o=Ae(e),i=ue(n),m=F(o.value),s=o.velocity===void 0?0:F(o.velocity),p=F(r),g=F(t);if(g<0&&q("dt"),i.reducedMotion)return{value:p,velocity:0};let l=Math.min(g,i.maxDt),c=m-p;if(l===0||c===0&&s===0)return{value:m,velocity:s};let d=Math.sqrt(i.stiffness),h=s+d*c,x=h===0?-1:-c/h;if(c!==0&&x>0&&x<=l)return{value:p,velocity:0};let M=(c+h*l)*Math.exp(-d*l);return{value:p+M,velocity:(h-d*(c+h*l))*Math.exp(-d*l)}}var le=1.2,lt=140,Ne=Math.PI/180,Re=(e,r,t)=>Math.min(t,Math.max(r,e));function Ce(e,r={}){let t=r.scale===void 0?.12:Number(r.scale),n=r.maxDeg===void 0?le:Math.abs(Number(r.maxDeg)),o=Number(e);return Number.isFinite(o)?Re(o*t,-n,n):0}function De(e={}){let r=e.reducedMotion===!0,t=ue({settleTime:lt/1e3,epsilon:.001,reducedMotion:r}),n={value:0,velocity:0};return{get value(){return n.value},get velocity(){return n.velocity},get moving(){return!r&&(Math.abs(n.value)>5e-4||Math.abs(n.velocity)>5e-4)},step(o,i){return r?(n={value:0,velocity:0},0):(n=_e(n,Re(Number(i)||0,-le,le),o,t),n.value)},reset(){n={value:0,velocity:0}}}}var Ie=(e,r,t)=>Math.min(t,Math.max(r,e));function ke(e,r={}){let t=r.max===void 0?.0035:Ie(Number(r.max)||0,0,.005),n=Number(e);if(!Number.isFinite(n))return 0;let o=Ie(Math.abs(n)/2400,0,1);return Number((o*t).toFixed(6))}var k=Object.freeze(["horizon","crust","pan","mirage","survey"]);function T(e,r){if(typeof e!="number"||!Number.isFinite(e))throw new TypeError(`track: ${r} must be a finite number`);return e}function dt(e){if(!Array.isArray(e)||e.length===0)throw new TypeError("track: chapterRanges needs chapters");let r=e.map(t=>({id:String(t.id),top:T(t.top,"top"),height:T(t.height,"height")})).sort((t,n)=>t.top-n.top);if(r[0].top<0)throw new RangeError("track: a chapter starts above the document");return r.map((t,n)=>{let o=t.top+t.height,i=r[n+1];if(i&&i.top<o)throw new RangeError(`track: ${t.id} overlaps ${i.id}`);return{id:t.id,index:n,start:t.top,end:o,mid:t.top+Math.min(t.height*.35,320)}})}function Pe(e,r){let t=T(r,"offset");if(!Array.isArray(e)||e.length===0)throw new TypeError("track: no ranges");for(let n of e)if(t<n.end)return n.index;return e[e.length-1].index}function Le(e,r){let t=T(r,"offset");if(!Array.isArray(e)||e.length===0)throw new TypeError("track: no ranges");if(t<=e[0].start)return 0;for(let n=0;n<e.length;n+=1){let o=e[n],i=n+1<e.length?e[n+1].start:o.end;if(t<i){let m=Math.max(1,i-o.start);return n+Math.min(1,Math.max(0,(t-o.start)/m))}}return e.length}function Oe({read:e,ids:r=k,stageHeight:t=0}={}){if(typeof e!="function")throw new TypeError("track: read must be a function");if(!Array.isArray(r)||r.length===0)throw new TypeError("track: ids must be a list");let n=null,o=Math.max(0,Number(t)||0),i=0,m=()=>{let s=[];for(let p=0;p<r.length;p+=1){let g=e(p);i+=1,s.push({id:r[p],top:g.top,height:g.height})}return n=dt(s),n};return{sync(s=!1){return(n===null||s)&&m(),n},invalidate(){n=null},setStageHeight(s){return o=Math.max(0,Number(s)||0),o},get stageHeight(){return o},get ranges(){return n},get reads(){return i}}}function Fe(e,r){if(!e||!r)return 0;let t=(T(r.t,"t")-T(e.t,"t"))/1e3;return t<=0?0:(T(r.y,"y")-T(e.y,"y"))/t}function He(e,r,t=.12){let n=T(e,"velocity"),o=T(r,"dt"),i=T(t,"halfLife");return o<=0||i<=0?n:n*Math.pow(.5,o/i)}var H=document.documentElement,j=document.getElementById("stage"),ze=document.getElementById("backdrop"),Z=document.getElementById("live"),a={canvasCreated:!1,renderer:"",tier:"high",reducedMotion:!1,fallback:"",firstFrameMs:0,frames:0,draws:0,compileMs:0,chapter:0,progress:0,error:"",ready:!1};window.__DL__=a;var Ue=H.getAttribute("data-reduced-motion")==="true"||typeof window.matchMedia=="function"&&window.matchMedia("(prefers-reduced-motion: reduce)").matches;a.reducedMotion=Ue;var mt=ge({reducedMotion:Ue,contrast:"no-preference",forcedColors:!1});a.prefs=mt;function V(e){a.fallback=e,a.ready=!0,H.classList.remove("gl"),H.classList.add("no-gl"),ze&&(ze.hidden=!1);let r=j?j.querySelector("canvas"):null;r&&r.remove(),Z&&(Z.textContent="")}H.classList.contains("gl")||V("no-webgl2");function pt(){let e=document.createElement("canvas");e.setAttribute("aria-hidden","true"),j.appendChild(e);let r={alpha:!1,antialias:!1,depth:!1,stencil:!1,powerPreference:"high-performance",preserveDrawingBuffer:!1},t=e.getContext("webgl2",r);if(!t){V("no-webgl2");return}a.canvasCreated=!0;let n=t.getExtension("WEBGL_debug_renderer_info");if(a.renderer=String(n?t.getParameter(n.UNMASKED_RENDERER_WEBGL):t.getParameter(t.RENDERER)),be(r,{renderer:a.renderer}).software){V("software-gl");return}let i=performance.now(),m=ht(t,yt,xt);if(!m){V("no-program: "+a.error);return}a.compileMs=Number((performance.now()-i).toFixed(3));let s=gt(t,m),p=t.createBuffer();t.bindBuffer(t.ARRAY_BUFFER,p),t.bufferData(t.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),t.STATIC_DRAW);let g=t.getAttribLocation(m,"a_pos");t.enableVertexAttribArray(g),t.vertexAttribPointer(g,2,t.FLOAT,!1,0,0);let l=ve(41),c=Me(l,256),d=t.createTexture();t.bindTexture(t.TEXTURE_2D,d),t.pixelStorei(t.UNPACK_ALIGNMENT,1),t.texImage2D(t.TEXTURE_2D,0,t.R8,c.size,c.size,0,t.RED,t.UNSIGNED_BYTE,c.data),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_MIN_FILTER,t.LINEAR_MIPMAP_LINEAR),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_MAG_FILTER,t.LINEAR),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_WRAP_S,t.CLAMP_TO_EDGE),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_WRAP_T,t.CLAMP_TO_EDGE),t.generateMipmap(t.TEXTURE_2D),a.crustCells=l.cells.length;let h=De({reducedMotion:a.reducedMotion}),x={value:1},M={value:1},w={cssW:1,cssH:1},E={value:1},f={progress:0,chapter:0,scene:0,tilt:0,shimmer:0,phase:0,dim:0,marker:-1,lift:0},S=Oe({ids:k,stageHeight:j.clientHeight,read:u=>{let y=document.getElementById(k[u]).getBoundingClientRect();return{top:y.top+window.scrollY,height:y.height}}});S.sync(!0),a.ranges=S.ranges;function _(){let u=S.ranges,b=window.scrollY+w.cssH*.28,y=Le(u,b);f.progress=y,f.scene=Math.min(k.length-1,y);let v=Pe(u,window.scrollY+w.cssH*.4);return v!==f.chapter&&(f.chapter=v,H.setAttribute("data-chapter",String(v)),Z&&(Z.textContent=`Chapter ${v+1} of ${k.length}`)),y}let A=0,Q=window.scrollY,z=performance.now(),K=z,$=0,de=0;function W(){let u=j.getBoundingClientRect();E.value=Math.min(window.devicePixelRatio||1,1.75),w.cssW=Math.max(1,u.width),w.cssH=Math.max(1,u.height),x.value=Math.max(1,Math.round(w.cssW*E.value)),M.value=Math.max(1,Math.round(w.cssH*E.value)),e.width=x.value,e.height=M.value,e.dataset.cssWidth=String(Math.round(u.width)),e.dataset.cssHeight=String(Math.round(u.height)),t.viewport(0,0,x.value,M.value)}function J(){t.uniform2f(s.res,x.value,M.value),t.uniform1f(s.scene,f.scene),t.uniform1f(s.tilt,f.tilt),t.uniform1f(s.shimmer,f.shimmer),t.uniform1f(s.phase,f.phase),t.uniform1f(s.dim,f.dim),t.uniform2f(s.marker,f.marker,f.lift),t.uniform1f(s.dpr,E.value)}function L(){t.useProgram(m),t.activeTexture(t.TEXTURE0),t.bindTexture(t.TEXTURE_2D,d),t.uniform1i(s.crust,0),J(),t.drawArrays(t.TRIANGLES,0,3),a.draws+=1,a.frames=a.draws}function fe(u){return f.tilt=h.step(u,Ce(A))*Ne,f.shimmer=ke(A),f.phase=window.scrollY*.012,f.dim=Math.max(0,f.scene-3.55)/.45,Math.abs(A)>1||f.shimmer>0||h.moving}function ee(u){t.useProgram(m),J(),u&&(t.drawArrays(t.TRIANGLES,0,3),a.draws+=1),t.finish()}function Ge(){$===0&&!a.reducedMotion&&($=requestAnimationFrame(me))}function me(u){$=0;let b=Math.min(.05,Math.max(0,(u-(de||u))/1e3));de=u,u-K>90&&(A=He(A,b)),_();let y=fe(b);L(),y&&u-K<4e3?$=requestAnimationFrame(me):(A=0,f.shimmer=0)}function Xe(){let u=performance.now(),b=window.scrollY;if(A=Fe({y:Q,t:z},{y:b,t:u}),Q=b,z=u,K=u,_(),a.reducedMotion){te();return}Ge()}let Y=new Set;function te(){_();let u=f.chapter;f.scene=u,!Y.has(u)&&(f.tilt=0,f.shimmer=0,f.phase=0,f.dim=u===4?1:0,J(),t.drawArrays(t.TRIANGLES,0,3),a.draws+=1,Y.add(u),a.staticFrames=Y.size)}let qe=()=>{W(),S.invalidate(),S.sync(!0),a.ranges=S.ranges,_(),L()};new ResizeObserver(qe).observe(document.getElementById("notebook")),window.visualViewport&&window.visualViewport.addEventListener("resize",()=>{S.setStageHeight(window.visualViewport.height),W(),L()},{passive:!0}),window.addEventListener("scroll",Xe,{passive:!0}),W(),_(),a.reducedMotion?(te(),a.firstFrameMs=Number(performance.now().toFixed(3)),a.ready=!0):requestAnimationFrame(()=>{W(),_(),L(),e.classList.add("on"),a.firstFrameMs=Number(performance.now().toFixed(3)),a.ready=!0}),a.posters=()=>Y.size,a.state=()=>({chapter:f.chapter,progress:f.progress,scene:f.scene,canvas:[x.value,M.value],dpr:E.value,tilt:f.tilt,shimmer:f.shimmer,frames:a.frames,draws:a.draws}),a.setChapter=u=>{let b=S.ranges[Math.max(0,Math.min(k.length-1,u))];return window.scrollTo(0,Math.max(0,b.start-w.cssH*.28+8)),Q=window.scrollY,z=performance.now(),K=z,A=0,a.reducedMotion?(f.chapter=u,te()):(_(),fe(0),L()),a.state()},a.settle=()=>(A=0,f.shimmer=0,f.phase=0,h.reset(),f.tilt=0,_(),L(),a.state()),a.measureChapters=(u=60,b=10)=>{let v=[],N=[],O=[];for(let R=0;R<k.length;R+=1){a.setChapter(R);for(let D=0;D<b;D+=1)ee(!0);let C=[];for(let D=0;D<u;D+=1){let ne=performance.now();for(let U=0;U<5;U+=1)ee(!1);let B=(performance.now()-ne)/5;C.push(B),N.push(B)}let re=[];for(let D=0;D<u;D+=1){let ne=performance.now();for(let U=0;U<5;U+=1)ee(!0);let B=(performance.now()-ne)/5;re.push(B),O.push(B)}v.push({chapter:R,p50:P(C,.5),p95:P(C,.95),max:Math.max(...C),drawP95:P(re,.95),drawMax:Math.max(...re)})}return{value:P(N,.95),p50:P(N,.5),p95:P(N,.95),max:Math.max(...N),frames:N.length,drawP95:P(O,.95),drawMax:Math.max(...O),canvas:[x.value,M.value],dpr:E.value,chapters:v,renderer:a.renderer}},a.sampleIdle=(u=5e3)=>new Promise(b=>{let y=[],v=0,N=performance.now()+u,O=R=>{v>0&&y.push(R-v),v=R,R<N?requestAnimationFrame(O):b({samples:y.length,over33:y.filter(C=>C>33).length,over50:y.filter(C=>C>50).length,max:y.length>0?Math.max(...y):0,p95:P(y,.95)})};requestAnimationFrame(O)}),a.targets=()=>[...document.querySelectorAll('a[href], button, summary, [tabindex]:not([tabindex="-1"])')].filter(y=>{let v=y.getBoundingClientRect();return v.width>0&&v.height>0}).map(y=>{let v=y.getBoundingClientRect();return{name:y.id||y.textContent.trim().slice(0,32),w:Math.round(v.width),h:Math.round(v.height),ok:v.width>=44&&v.height>=44}}),a.focusChapter=u=>{let b=document.querySelectorAll(".chapter h2")[u];return b&&b.focus(),document.activeElement===b}}function P(e,r){if(e.length===0)return 0;let t=[...e].sort((s,p)=>s-p),n=(t.length-1)*r,o=Math.floor(n),i=Math.ceil(n);if(o===i)return Number(t[o].toFixed(3));let m=n-o;return Number((t[o]*(1-m)+t[i]*m).toFixed(3))}function Be(e,r,t){let n=e.createShader(r);return e.shaderSource(n,t),e.compileShader(n),e.getShaderParameter(n,e.COMPILE_STATUS)?n:(a.error=String(e.getShaderInfoLog(n)||"shader compile failed"),e.deleteShader(n),null)}function ht(e,r,t){let n=Be(e,e.VERTEX_SHADER,r),o=Be(e,e.FRAGMENT_SHADER,t);if(!n||!o)return null;let i=e.createProgram();return e.attachShader(i,n),e.attachShader(i,o),e.linkProgram(i),e.deleteShader(n),e.deleteShader(o),e.getProgramParameter(i,e.LINK_STATUS)?i:(a.error=String(e.getProgramInfoLog(i)||"program link failed"),e.deleteProgram(i),null)}function gt(e,r){let t=["res","scene","tilt","shimmer","phase","dim","marker","dpr","crust"],n={};for(let o of t)n[o]=e.getUniformLocation(r,`u_${o}`);return n}var yt=`#version 300 es
in vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`,xt=`#version 300 es
precision highp float;
out vec4 outColor;
uniform vec2 u_res;
uniform float u_scene;
uniform float u_tilt;
uniform float u_shimmer;
uniform float u_phase;
uniform float u_dim;
uniform vec2 u_marker;
uniform sampler2D u_crust;
uniform float u_dpr;

const vec3 CHALK = vec3(0.969, 0.961, 0.937);
const vec3 SALT = vec3(0.557, 0.608, 0.627);
const vec3 INK = vec3(0.106, 0.114, 0.118);
const vec3 RUST = vec3(0.706, 0.376, 0.184);
const vec3 WATER = vec3(0.784, 0.839, 0.847);

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float rule(float y, float at, float width) {
  return 1.0 - smoothstep(0.0, width, abs(y - at));
}

vec3 horizonScene(vec2 p) {
  float horizon = 0.52 + tan(u_tilt) * (p.x - 0.5);
  float ground = smoothstep(horizon - 0.001, horizon + 0.001, p.y);
  vec3 c = mix(CHALK, mix(CHALK, SALT, 0.12), ground * (0.35 + 0.65 * smoothstep(horizon, 1.0, p.y)));
  c = mix(c, mix(c, SALT, 0.22), rule(p.y, horizon + 0.30, 0.0006) * 0.6);
  c = mix(c, INK, 0.9 * rule(p.y, horizon, max(0.0009, 1.4 / u_res.y)));
  c = mix(c, INK, 0.6 * rule(p.y, horizon, 4.0 / u_res.y) * 0.18);
  return c;
}

vec3 crustScene(vec2 p) {
  // Close view: plates under a low sun, sharp in one band, soft above and
  // below. The mip level is the shallow focus; nothing else samples the crust.
  vec2 uv = vec2(p.x * 1.7 + 0.03, p.y);
  float focus = abs(p.y - 0.54);
  float lod = smoothstep(0.06, 0.40, focus) * 3.2;
  float v = textureLod(u_crust, uv, lod).r;
  vec3 plate = mix(vec3(0.62, 0.60, 0.56), CHALK, clamp(v * 1.15, 0.0, 1.0));
  float rake = 0.90 + 0.16 * (1.0 - p.y) - 0.05 * p.x;
  return plate * rake;
}

vec3 panScene(vec2 p) {
  // Wide ground field, horizon low. The air above the ground refracts the field
  // by one bounded offset; the horizon line itself stays straight.
  float horizon = ${.62};
  float band = smoothstep(horizon - 0.20, horizon + 0.02, p.y);
  float qx = p.x + sin(p.y * 80.0 + u_phase) * u_shimmer * band * (1.0 + 0.5 * sin(p.y * 31.0 - p.x * 17.0 + u_phase));
  float ground = smoothstep(horizon - 0.0015, horizon + 0.0015, p.y);
  float row = floor((p.y - horizon) * 18.0);
  float shade = 0.06 + 0.07 * hash(vec2(row, 3.0));
  vec3 c = mix(CHALK, mix(CHALK, SALT, 0.24), ground * (0.25 + 0.75 * smoothstep(horizon, 1.0, p.y)));
  c = mix(c, mix(c, SALT, shade), ground);
  float sheen = 0.06 * band * (0.5 + 0.5 * sin(qx * 18.0 + p.y * 55.0 + u_phase));
  c = mix(c, CHALK, sheen);
  c = mix(c, INK, 0.85 * rule(p.y, horizon, max(0.0012, 1.3 / u_res.y)));
  return c;
}

vec3 mirageScene(vec2 p) {
  // The band above the horizon is the ground mirrored about it, water grey and
  // analytic: no texture, so no seam at either viewport edge.
  float horizon = ${.52};
  float top = horizon - ${.12};
  vec3 c = horizonScene(p);
  float band = step(top, p.y) * step(p.y, horizon) * smoothstep(top, top + 0.03, p.y);
  float my = clamp(2.0 * horizon - p.y, 0.0, 1.0);
  float ground = smoothstep(horizon - 0.0015, horizon + 0.0015, my);
  vec3 copy = mix(CHALK, mix(CHALK, SALT, 0.20), ground * (0.3 + 0.7 * smoothstep(horizon, 1.0, my)));
  copy = mix(copy, WATER, 0.45);
  c = mix(c, copy, band * 0.78);
  c = mix(c, SALT, 0.75 * rule(p.y, top, max(0.0009, 1.2 / u_res.y)));
  return c;
}
vec3 sceneColor(int index, vec2 p) {
  vec3 c;
  if (index == 1) c = crustScene(p);
  else if (index == 2) c = panScene(p);
  else if (index == 3) c = mirageScene(p);
  else c = horizonScene(p);
  // A packed instrument lightens toward the paper instead of darkening the
  // page: the canvas is never darker than the text it sits behind.
  c = mix(c, CHALK, 0.6 * clamp(u_dim, 0.0, 1.0));
  return c;
}

void main() {
  vec2 p = gl_FragCoord.xy / u_res;
  p.y = 1.0 - p.y;
  float scene = clamp(u_scene, 0.0, 4.0);
  int first = int(floor(scene));
  int second = min(first + 1, 4);
  float blend = smoothstep(0.72, 1.0, fract(scene));
  vec3 c0 = sceneColor(first, p);
  vec3 c1 = sceneColor(second, p);
  vec3 c = mix(c0, c1, blend);

  // One rust tick at the horizon for the focused reading. It is decoration.
  if (u_marker.x >= 0.0) {
    float x = abs(p.x - u_marker.x);
    float lift = clamp(u_marker.y, 0.0, 1.0);
    float tick = (1.0 - smoothstep(0.0008, 0.0018, x)) * step(0.52 - 0.055 - lift * 0.03, p.y) * step(p.y, 0.52);
    c = mix(c, RUST, tick * 0.85);
  }

  float grain = (hash(floor(gl_FragCoord.xy)) - 0.5) * 0.006;
  c += grain;
  outColor = vec4(c, 1.0);
}`;H.classList.contains("gl")&&pt();
