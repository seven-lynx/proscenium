var M=e=>{throw new TypeError(e)},V=e=>((e===null||typeof e!="object"||Array.isArray(e))&&M("object"),e),ne=e=>((typeof e!="number"||!Number.isFinite(e))&&M("number"),e),re=e=>{let r=ne(e);return r<0&&M("nonnegative"),r},X=e=>(typeof e!="boolean"&&M("boolean"),e),Q=e=>((typeof e!="string"||e.trim()==="")&&M("string"),e),we=(e,r,t)=>Math.min(t,Math.max(r,e));var ve=["no-preference","more","less"],xe=["none","active"],Me=["slow-2g","2g","3g","4g"];var Ne=Object.freeze(["reducedMotion","reducedTransparency","contrast","forcedColors","saveData","deviceMemoryGB","hardwareConcurrency","battery","connection"]);function oe(e={}){let r=V(e),t=(s,m=!1)=>r[s]===void 0?m:X(r[s]),n=r.contrast===void 0?"no-preference":Q(r.contrast);ve.includes(n)||M("contrast");let i="none";r.forcedColors!==void 0&&(typeof r.forcedColors=="boolean"?i=r.forcedColors?"active":"none":(i=Q(r.forcedColors),xe.includes(i)||M("forcedColors")));let u=null;if(r.battery!==void 0&&r.battery!==null){let s=V(r.battery);u={charging:s.charging===void 0?!1:X(s.charging),level:s.level===void 0?1:we(ne(s.level),0,1)}}let p=null;if(r.connection!==void 0&&r.connection!==null){let s=V(r.connection),m=s.effectiveType===void 0?"4g":Q(s.effectiveType);Me.includes(m)||M("effectiveType"),p={effectiveType:m,saveData:s.saveData===void 0?!1:X(s.saveData)}}return{reducedMotion:t("reducedMotion"),reducedTransparency:t("reducedTransparency"),contrast:n,forcedColors:i,saveData:t("saveData"),deviceMemoryGB:r.deviceMemoryGB===void 0?0:re(r.deviceMemoryGB),hardwareConcurrency:r.hardwareConcurrency===void 0?0:Math.floor(re(r.hardwareConcurrency)),battery:u,connection:p}}var L=e=>{throw new TypeError(e)},ae=e=>((e===null||typeof e!="object"||Array.isArray(e))&&L("object"),e);var J=e=>(typeof e!="boolean"&&L("boolean"),e),Ce=e=>((typeof e!="string"||e.trim()==="")&&L("string"),e);var Se=["default","high-performance","low-power"],se=/swiftshader|llvmpipe|softpipe|software|basic render/i;function ie(e={},r={}){let t=ae(e),n=ae(r),i=t.failIfMajorPerformanceCaveat===void 0?!0:J(t.failIfMajorPerformanceCaveat),u=t.antialias===void 0?!0:J(t.antialias),p=t.powerPreference===void 0?"default":Ce(t.powerPreference);Se.includes(p)||L("powerPreference");let s=n.caveat===void 0||n.caveat===null?null:J(n.caveat),m=n.renderer===void 0?"":typeof n.renderer=="string"?n.renderer:L("renderer"),A=s===!0||se.test(m),g=se.test(m)?"renderer":s===!0?"caveat":s===!1?"none":"unprobed";return{attributes:{failIfMajorPerformanceCaveat:i,powerPreference:p,antialias:u},requested:i,caveat:s,renderer:m,software:A,reason:g}}var C=Object.freeze(["horizon","crust","pan","mirage","survey"]);function h(e,r){if(typeof e!="number"||!Number.isFinite(e))throw new TypeError(`track: ${r} must be a finite number`);return e}function Ae(e){if(!Array.isArray(e)||e.length===0)throw new TypeError("track: chapterRanges needs chapters");let r=e.map(t=>({id:String(t.id),top:h(t.top,"top"),height:h(t.height,"height")})).sort((t,n)=>t.top-n.top);if(r[0].top<0)throw new RangeError("track: a chapter starts above the document");return r.map((t,n)=>{let i=t.top+t.height,u=r[n+1];if(u&&u.top<i)throw new RangeError(`track: ${t.id} overlaps ${u.id}`);return{id:t.id,index:n,start:t.top,end:i,mid:t.top+Math.min(t.height*.35,320)}})}function ce(e,r){let t=h(r,"offset");if(!Array.isArray(e)||e.length===0)throw new TypeError("track: no ranges");for(let n of e)if(t<n.end)return n.index;return e[e.length-1].index}function ue(e,r){let t=h(r,"offset");if(!Array.isArray(e)||e.length===0)throw new TypeError("track: no ranges");if(t<=e[0].start)return 0;for(let n of e)if(t<n.end){let i=Math.max(1,n.end-n.start);return n.index+Math.min(1,Math.max(0,(t-n.start)/i))}return e.length}function de({read:e,ids:r=C,stageHeight:t=0}={}){if(typeof e!="function")throw new TypeError("track: read must be a function");if(!Array.isArray(r)||r.length===0)throw new TypeError("track: ids must be a list");let n=null,i=Math.max(0,Number(t)||0),u=0,p=()=>{let s=[];for(let m=0;m<r.length;m+=1){let A=e(m);u+=1,s.push({id:r[m],top:A.top,height:A.height})}return n=Ae(s),n};return{sync(s=!1){return(n===null||s)&&p(),n},invalidate(){n=null},setStageHeight(s){return i=Math.max(0,Number(s)||0),i},get stageHeight(){return i},get ranges(){return n},get reads(){return u}}}function le(e,r){if(!e||!r)return 0;let t=(h(r.t,"t")-h(e.t,"t"))/1e3;return t<=0?0:(h(r.y,"y")-h(e.y,"y"))/t}function fe(e,r,t=.12){let n=h(e,"velocity"),i=h(r,"dt"),u=h(t,"halfLife");return i<=0||u<=0?n:n*Math.pow(.5,i/u)}var P=document.documentElement,I=document.getElementById("stage"),me=document.getElementById("backdrop"),j=document.getElementById("live"),o={canvasCreated:!1,renderer:"",tier:"high",reducedMotion:!1,fallback:"",firstFrameMs:0,frames:0,draws:0,compileMs:0,chapter:0,progress:0,error:"",ready:!1};window.__DL__=o;var he=P.getAttribute("data-reduced-motion")==="true"||typeof window.matchMedia=="function"&&window.matchMedia("(prefers-reduced-motion: reduce)").matches;o.reducedMotion=he;var Te=oe({reducedMotion:he,contrast:"no-preference",forcedColors:!1});o.prefs=Te;function q(e){o.fallback=e,o.ready=!0,P.classList.remove("gl"),P.classList.add("no-gl"),me&&(me.hidden=!1);let r=I?I.querySelector("canvas"):null;r&&r.remove(),j&&(j.textContent="")}P.classList.contains("gl")||q("no-webgl2");function Ee(){let e=document.createElement("canvas");e.setAttribute("aria-hidden","true"),I.appendChild(e);let r={alpha:!1,antialias:!1,depth:!1,stencil:!1,powerPreference:"high-performance",preserveDrawingBuffer:!1},t=e.getContext("webgl2",r);if(!t){q("no-webgl2");return}o.canvasCreated=!0;let n=t.getExtension("WEBGL_debug_renderer_info");if(o.renderer=String(n?t.getParameter(n.UNMASKED_RENDERER_WEBGL):t.getParameter(t.RENDERER)),ie(r,{renderer:o.renderer}).software){q("software-gl");return}let u=performance.now(),p=ke(t,_e,De);if(!p){q("no-program: "+o.error);return}o.compileMs=Number((performance.now()-u).toFixed(3));let s=Re(t,p),m=t.createBuffer();t.bindBuffer(t.ARRAY_BUFFER,m),t.bufferData(t.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),t.STATIC_DRAW);let A=t.getAttribLocation(p,"a_pos");t.enableVertexAttribArray(A),t.vertexAttribPointer(A,2,t.FLOAT,!1,0,0);let g={value:1},k={value:1},R={cssW:1,cssH:1},_={value:1},c={progress:0,chapter:0,scene:0,tilt:0,shimmer:0,dim:0,marker:-1,lift:0,water:0},y=de({ids:C,stageHeight:I.clientHeight,read:a=>{let d=document.getElementById(C[a]).getBoundingClientRect();return{top:d.top+window.scrollY,height:d.height}}});y.sync(!0),o.ranges=y.ranges;function b(){let a=y.ranges,f=window.scrollY+R.cssH*.35,d=ue(a,f);c.progress=d,c.scene=Math.min(C.length-1,d);let l=ce(a,window.scrollY+R.cssH*.4);return l!==c.chapter&&(c.chapter=l,P.setAttribute("data-chapter",String(l)),j&&(j.textContent=`Chapter ${l+1} of ${C.length}`)),d}let w=0,$=window.scrollY,N=performance.now(),H=N,O=0,Z=0;function z(){let a=I.getBoundingClientRect();_.value=Math.min(window.devicePixelRatio||1,1.75),R.cssW=Math.max(1,a.width),R.cssH=Math.max(1,a.height),g.value=Math.max(1,Math.round(R.cssW*_.value)),k.value=Math.max(1,Math.round(R.cssH*_.value)),e.width=g.value,e.height=k.value,e.dataset.cssWidth=String(Math.round(a.width)),e.dataset.cssHeight=String(Math.round(a.height)),t.viewport(0,0,g.value,k.value)}function K(){t.uniform2f(s.res,g.value,k.value),t.uniform1f(s.scene,c.scene),t.uniform1f(s.tilt,c.tilt),t.uniform1f(s.shimmer,c.shimmer),t.uniform1f(s.water,c.water),t.uniform1f(s.dim,c.dim),t.uniform2f(s.marker,c.marker,c.lift),t.uniform1f(s.dpr,_.value)}function D(){t.useProgram(p),K(),t.drawArrays(t.TRIANGLES,0,3),o.draws+=1,o.frames=o.draws}function ee(a){return c.shimmer=Math.min(.35,Math.abs(w)/2600),c.dim=Math.max(0,c.scene-3.55)/.45,c.water=0,Math.abs(w)>1||c.shimmer>.001}function U(a){t.useProgram(p),K(),a&&(t.drawArrays(t.TRIANGLES,0,3),o.draws+=1),t.finish()}function ge(){O===0&&!o.reducedMotion&&(O=requestAnimationFrame(te))}function te(a){O=0;let f=Math.min(.05,Math.max(0,(a-(Z||a))/1e3));Z=a,a-H>90&&(w=fe(w,f)),b();let d=ee(f);D(),d&&a-H<4e3?O=requestAnimationFrame(te):(w=0,c.shimmer=0)}function ye(){let a=performance.now(),f=window.scrollY;if(w=le({y:$,t:N},{y:f,t:a}),$=f,N=a,H=a,b(),o.reducedMotion){W();return}ge()}let G=new Set;function W(){b();let a=c.chapter;c.scene=a,!G.has(a)&&(c.tilt=0,c.shimmer=0,c.water=0,c.dim=a===4?1:0,K(),t.drawArrays(t.TRIANGLES,0,3),o.draws+=1,G.add(a),o.staticFrames=G.size)}let be=()=>{z(),y.invalidate(),y.sync(!0),o.ranges=y.ranges,b(),D()};new ResizeObserver(be).observe(document.getElementById("notebook")),window.visualViewport&&window.visualViewport.addEventListener("resize",()=>{y.setStageHeight(window.visualViewport.height),z(),D()},{passive:!0}),window.addEventListener("scroll",ye,{passive:!0}),z(),b(),o.reducedMotion?(W(),o.firstFrameMs=Number(performance.now().toFixed(3)),o.ready=!0):requestAnimationFrame(()=>{z(),b(),D(),e.classList.add("on"),o.firstFrameMs=Number(performance.now().toFixed(3)),o.ready=!0}),o.posters=()=>G.size,o.state=()=>({chapter:c.chapter,progress:c.progress,scene:c.scene,canvas:[g.value,k.value],dpr:_.value,tilt:c.tilt,shimmer:c.shimmer,frames:o.frames,draws:o.draws}),o.setChapter=a=>{let f=y.ranges[Math.max(0,Math.min(C.length-1,a))];return window.scrollTo(0,f.mid),$=window.scrollY,N=performance.now(),H=N,w=0,o.reducedMotion?(c.chapter=a,W()):(b(),ee(0),D()),o.state()},o.settle=()=>(w=0,c.shimmer=0,c.tilt=0,b(),D(),o.state()),o.measureChapters=(a=60,f=10)=>{let d=[],l=[],F=[];for(let T=0;T<C.length;T+=1){o.setChapter(T);for(let x=0;x<f;x+=1)U(!0);let v=[];for(let x=0;x<a;x+=1){let Y=performance.now();U(!1);let B=performance.now()-Y;v.push(B),l.push(B)}let E=[];for(let x=0;x<a;x+=1){let Y=performance.now();U(!0);let B=performance.now()-Y;E.push(B),F.push(B)}d.push({chapter:T,p50:S(v,.5),p95:S(v,.95),max:Math.max(...v),drawP95:S(E,.95),drawMax:Math.max(...E)})}return{value:S(l,.95),p50:S(l,.5),p95:S(l,.95),max:Math.max(...l),frames:l.length,drawP95:S(F,.95),drawMax:Math.max(...F),canvas:[g.value,k.value],dpr:_.value,chapters:d,renderer:o.renderer}},o.sampleIdle=(a=5e3)=>new Promise(f=>{let d=[],l=0,F=performance.now()+a,T=v=>{l>0&&d.push(v-l),l=v,v<F?requestAnimationFrame(T):f({samples:d.length,over33:d.filter(E=>E>33).length,over50:d.filter(E=>E>50).length,max:d.length>0?Math.max(...d):0,p95:S(d,.95)})};requestAnimationFrame(T)}),o.targets=()=>[...document.querySelectorAll('a[href], button, summary, [tabindex]:not([tabindex="-1"])')].filter(d=>{let l=d.getBoundingClientRect();return l.width>0&&l.height>0}).map(d=>{let l=d.getBoundingClientRect();return{name:d.id||d.textContent.trim().slice(0,32),w:Math.round(l.width),h:Math.round(l.height),ok:l.width>=44&&l.height>=44}}),o.focusChapter=a=>{let f=document.querySelectorAll(".chapter h2")[a];return f&&f.focus(),document.activeElement===f}}function S(e,r){if(e.length===0)return 0;let t=[...e].sort((s,m)=>s-m),n=(t.length-1)*r,i=Math.floor(n),u=Math.ceil(n);if(i===u)return Number(t[i].toFixed(3));let p=n-i;return Number((t[i]*(1-p)+t[u]*p).toFixed(3))}function pe(e,r,t){let n=e.createShader(r);return e.shaderSource(n,t),e.compileShader(n),e.getShaderParameter(n,e.COMPILE_STATUS)?n:(o.error=String(e.getShaderInfoLog(n)||"shader compile failed"),e.deleteShader(n),null)}function ke(e,r,t){let n=pe(e,e.VERTEX_SHADER,r),i=pe(e,e.FRAGMENT_SHADER,t);if(!n||!i)return null;let u=e.createProgram();return e.attachShader(u,n),e.attachShader(u,i),e.linkProgram(u),e.deleteShader(n),e.deleteShader(i),e.getProgramParameter(u,e.LINK_STATUS)?u:(o.error=String(e.getProgramInfoLog(u)||"program link failed"),e.deleteProgram(u),null)}function Re(e,r){let t=["res","scene","tilt","shimmer","water","dim","marker","dpr"],n={};for(let i of t)n[i]=e.getUniformLocation(r,`u_${i}`);return n}var _e=`#version 300 es
in vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`,De=`#version 300 es
precision highp float;
out vec4 outColor;
uniform vec2 u_res;
uniform float u_scene;
uniform float u_tilt;
uniform float u_shimmer;
uniform float u_water;
uniform float u_dim;
uniform vec2 u_marker;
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

vec3 sceneColor(int index, vec2 p) {
  vec3 c = horizonScene(p);
  // A packed instrument lightens toward the paper instead of darkening the
  // page: the canvas is never darker than the text it sits behind.
  c = mix(c, CHALK, 0.6 * clamp(u_dim, 0.0, 1.0));
  return mix(c, c * 0.88 + CHALK * 0.12, clamp(u_water, 0.0, 1.0) * 0.25);
}

void main() {
  vec2 p = gl_FragCoord.xy / u_res;
  p.y = 1.0 - p.y;
  float scene = clamp(u_scene, 0.0, 4.0);
  int first = int(floor(scene));
  int second = min(first + 1, 4);
  float blend = smoothstep(0.0, 1.0, fract(scene));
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
}`;P.classList.contains("gl")&&Ee();
