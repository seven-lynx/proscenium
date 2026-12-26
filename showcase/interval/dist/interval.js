var i={site:"interval",title:"Interval: a station log in four frequencies",meta:"A station log for four frequencies that no longer transmit: 5, 10, 15 and 20 MHz, one hour each, with the readings that make each hour different.",chrome:{statusLeft:"Interval / {index} of {total}",statusLeftLog:"Interval / the log",previous:"Previous",next:"Next",sound:"Sound",soundOn:"on",soundOff:"off",loading:"Loading",again:"Again",againStill:"The figure is already still.",againLabel:"Again, replay the figure",skipToLog:"Skip to the log",navLabel:"Stations",soundLabel:"Sound",statusLabel:"Station",readingsLabel:"Readings"},failure:{title:"The figure did not arrive.",body:"The readings are complete and the card is unchanged.",retry:"Try again",retrying:"Trying",log:"Read the log"},log:{kicker:"The log / four stations / one service",title:"Interval",deck:"Four frequencies, four hours, one oscillator each. Every line in this log is a reading, and every reading is computed from a distance, a layer height and an offset printed beside it.",headers:["Station","Frequency","Hour","Signature"],note:"The service closed without notice. What is left is four hours of record, kept because the arithmetic in them can be checked by anyone who has the numbers.",colophon:{invented:"The service is invented. The arithmetic is not: every reading on these cards is computed from the distance, the layer height and the offset printed beside it.",licences:"Archivo, Copyright 2020 The Archivo Project Authors, SIL Open Font License 1.1. Roboto Mono, Copyright 2015 The Roboto Mono Project Authors, SIL Open Font License 1.1.",otherSites:["Counterform","Dry Lake"]},unknown:"That station is not in the log.",unknownLink:"The four stations",live:"The log."},stations:[{id:"one",index:1,route:"/interval/one",f:5,delta0:.2,drift:.004,startLabel:"05:00",endLabel:"06:00",signature:"hour",figure:"hour",accent:"amber",at:41,extraNumeric:["05:00:00","06:00:00"],kicker:"Station 1 / 5.000 MHz / 05:00",headline:"The hour is the instrument.",deck:"Every second this service sent was counted from one oscillator, and an oscillator that runs fast makes a long hour. Ours gains 0.23 ms between 05:00 and 06:00, which is small enough to sit inside a clock and large enough to show in the record.",note:"At 05:41 the oscillator was seven parts in a hundred million fast, which over three kilometres is a fifth of a millimetre. Nobody listening heard it. The record did.",footnote:"Hour length is the interval from the 05:00:00 tick to the 06:00:00 tick, read against the reference. Offsets are measured at the carrier, not at the tick; both follow the same oscillator.",live:"Station 1 of 4, 5 MHz, the hour."},{id:"two",index:2,route:"/interval/two",f:10,delta0:.4,drift:.006,startLabel:"11:00",endLabel:"12:00",signature:"fade",figure:"sky",accent:"carrier",distance:640,height:300,rise:.6,extraNumeric:["11:12","11:19"],kicker:"Station 2 / 10.000 MHz / 11:00",headline:"The sky is the only moving part.",deck:"The carrier leaves the mast at eleven and arrives here twice: once along the ground, once off the ionosphere. The second path is 237 km longer, so the second arrival is 0.79 ms late, and the two arrivals fade as the layer rises.",note:"Between 11:12 and 11:19 the fade came twice as often as the arithmetic allows. We kept the reading we could defend and left the disagreement in this line rather than smoothing it out.",footnote:"Fade period is the time for the two arrivals to pass through one full turn of relative phase; the carrier is weakest once per turn. Path difference is the sky path minus the ground path at the hour's layer height.",live:"Station 2 of 4, 10 MHz, the sky."},{id:"three",index:3,route:"/interval/three",f:15,delta0:-.15,drift:-.0015,startLabel:"17:00",endLabel:"18:00",signature:"lean",figure:"spectrum",accent:"phosphor",spectrumWidth:.5,kicker:"Station 3 / 15.000 MHz / 17:00",headline:"Nothing is sent but the frequency.",deck:"Fifteen megahertz carried no programme, no code and no voice. The only content was the frequency itself, held for the hour, and the record of how far it moved while it was held.",note:"The trace leans left for the whole hour: nine hundredths of a hertz between the first row and the last, and no two rows agree. A carrier that holds still for an hour is the hardest thing this service ever claimed.",footnote:"One row per second, oldest at the top, half a hertz across the width. Lean is the change in offset between the first row and the last.",live:"Station 3 of 4, 15 MHz, the carrier alone."},{id:"four",index:4,route:"/interval/four",f:20,delta0:-.7,drift:-.002,startLabel:"23:00",endLabel:"00:00",signature:"fade",figure:"fade",accent:"carrier",distance:1450,height:290,rise:.35,carrier:{peak:"9 dB above the noise",null:"22 dB below the noise"},kicker:"Station 4 / 20.000 MHz / 23:00",headline:"The carrier comes back every 57.6 seconds.",deck:"At twenty megahertz the ground wave dies inside the county and only the sky wave arrives. Two paths of nearly equal strength cancel once a minute, so the carrier is inaudible for most of it.",note:"Nobody has heard this one since the service closed. We keep the row because the fade is regular, and a regular fade is a clock anyone can check with a stopwatch.",footnote:"Arrival delay is the sky path minus the ground path, divided by the speed of light. The fade is the same arithmetic as Station 2, at a lower frequency and a slower rise.",live:"Station 4 of 4, 20 MHz, the fade."}]};function j(e){let t=String(e||"/").replace(/\/+$/,""),o=t.indexOf("/interval");if(o>=0)return t.slice(0,o+9);let r=t.indexOf("/showcase/interval");return r>=0?t.slice(0,r+18):t===""?"":t}var A=Object.freeze(["log","one","two","three","four"]);function _(e,t=j(e)){let o=String(e||"/").slice(t.length).replace(/\/+$/,"");if(o===""||o==="/index.html")return"log";let r=o.match(/^\/(one|two|three|four)$/);return r?r[1]:"unknown"}function x(e,t){return t==="log"?`${e}/`:A.includes(t)?`${e}/${t}`:`${e}/`}function w(e){return A.includes(e)&&e!=="log"}function q(e,t){return e.stations.find(o=>o.id===t)??null}function V(e,t,o){let r=A.indexOf(e);if(r<0)return{id:"log",path:x(o,"log")};let n=t==="next"?r+1:r-1,s=A[n]??"log";return{id:s,path:x(o,s)}}function K(e,t){let o=e.chrome;if(t==="log"||!w(t))return o.statusLeftLog;let r=q(e,t),n=String(r.index).padStart(2,"0"),s=String(4).padStart(2,"0");return o.statusLeft.replace("{index}",n).replace("{total}",s)}function X(e,t){return t==="log"||!w(t)?e.log.live:q(e,t).live}function re(e,t=new Map){return e.stations.map(o=>({id:o.id,path:o.route,name:`Station ${o.index}`,frequency:`${o.f.toFixed(3)} MHz`,hour:o.startLabel,signature:t.get(o.id)?.signature??null}))}function oe(){let e=new Set;return{has(t){return e.has(t)},mark(t){e.add(t)},clear(){e.clear()},get size(){return e.size}}}var ne=`#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
void main() {
  gl_Position = vec4(POS[gl_VertexID], 0.0, 1.0);
}`,ae=`#version 300 es
precision highp float;

uniform vec2 uRes;
uniform int uStation;    // 0 one, 1 two, 2 three, 3 four, 4 log
uniform float uProgress; // 0 to 1: writing; 1 is the still
uniform float uTier;     // 1.0 high, 0.5 low

out vec4 outColor;

const vec3 CAB = vec3(0.0235, 0.0353, 0.0549);
const vec3 PHOS = vec3(0.9098, 0.9216, 0.8941);
const vec3 AMBER = vec3(0.9490, 0.7020, 0.2980);
const vec3 CARRIER = vec3(0.4353, 0.8275, 0.9098);
const vec3 RULE = vec3(0.1333, 0.1882, 0.2275);

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float line1(float d, float px) {
  return 1.0 - smoothstep(0.0, px * 1.35, abs(d));
}

// Station 1: sixty hairlines, one per second of the minute before the hour, brightest at the
// leading edge, each with a decaying echo so the last three are still bright when the last lands.
vec3 stationOne(vec2 p) {
  float px = 1.0 / uRes.x;
  float base = 0.31;
  vec3 col = CAB;
  float reveal = uProgress * 60.0;
  for (int i = 0; i < 60; i++) {
    float fi = float(i);
    if (fi > reveal) break;
    float x = (fi + 0.5) / 60.0;
    float h = 0.05 + 0.21 * (0.32 + 0.68 * abs(sin(fi * 1.71 + 2.13)));
    float above = step(0.0, p.y - base) * step(p.y - base, h);
    float age = fi / 59.0;
    float body = line1(p.x - x, px) * above;
    // Only the last few lines still carry an echo when the last one lands.
    float trailing = 1.0 - smoothstep(0.0, 4.0, reveal - fi);
    float dx = p.x - x;
    float echo = step(0.0, dx) * exp(-dx * 95.0) * above * 0.42 * trailing;
    col += AMBER * body * (0.34 + 0.6 * age);
    col += AMBER * echo;
  }
  col = mix(col, RULE, line1(p.y - base, 1.0 / uRes.y) * 0.85 * step(0.002, uProgress));
  col += AMBER * line1(p.y - base, 1.0 / uRes.y) * 0.16 * step(0.002, uProgress);
  return col;
}

// Station 2: a shallow sheet in three-quarter view, two swell systems crossing at eight
// degrees, and the crescent where they cancel. One raking light, from the left.
vec3 stationTwo(vec2 p) {
  float horizon = 0.22;
  if (p.y < horizon) return CAB;
  float v = (p.y - horizon) / (1.0 - horizon);
  // Two swells crossing at eight degrees in a shallow sheet; the crossing is compressed toward
  // the horizon so the crest spacing reads as distance.
  vec2 q = vec2((p.x - 0.5) * (0.7 + 1.9 * v), v * 3.2);
  float lift = smoothstep(0.0, 1.0, uProgress);
  vec2 d1 = vec2(cos(0.07), sin(0.07));
  vec2 d2 = vec2(cos(-0.07), sin(-0.07));
  float a = sin(dot(q, d1) * 9.0 + 1.2) * (0.3 + 0.7 * lift);
  float b = sin(dot(q, d2) * 9.0 - 0.4) * lift;
  float h = a + b;
  float slope = a - b;
  float lam = clamp(0.5 + 0.35 * slope, 0.0, 1.0);
  vec3 water = mix(CAB * 1.7, CARRIER * 0.46, (0.14 + 0.5 * lam) * (0.35 + 0.65 * v));
  float spec = pow(clamp(1.0 - abs(h) * 0.9, 0.0, 1.0), 9.0);
  water += CARRIER * spec * 0.16;
  float crest = smoothstep(0.86, 1.0, abs(h));
  water += CARRIER * crest * 0.22 * (0.4 + 0.6 * v);
  // The crescent: a curved lane where the two swells cancel, darkest at its middle.
  vec2 c = vec2((p.x - 0.52) * 1.55, (p.y - 0.5) * 1.05);
  float arc = abs(length(c) - 0.36);
  float crescent = exp(-pow(arc / 0.055, 2.0)) * smoothstep(0.3, 0.6, p.y) * (1.0 - v * 0.4);
  water = mix(water, CAB * 0.42, crescent * 0.92);
  water *= smoothstep(horizon, horizon + 0.18, p.y) * 0.96;
  water += CARRIER * (1.0 - smoothstep(0.0, 0.0016, abs(p.y - horizon))) * 0.22;
  return water;
}

// Station 3: the hour's spectrum, one row per second, oldest at the top, 0.5 Hz across the width,
// the trace leaning 0.09 Hz to the left over the hour. One colour; no accent.
vec3 stationThree(vec2 p) {
  float rows = 3600.0;
  float row = floor((1.0 - p.y) * rows);
  if (row > uProgress * rows) return CAB;
  float lean = 0.18;
  float jitter = (hash(vec2(row, 3.0)) - 0.5) * 0.006;
  float x0 = 0.53 - lean * (1.0 - p.y) + jitter;
  float sigma = 0.0018 + 0.0035 * p.y;
  float amp = exp(-pow((p.x - x0) / sigma, 2.0));
  float speck = 0.45 + 0.55 * hash(vec2(row, 11.0));
  float rowGap = 0.82 + 0.18 * step(0.5, fract((1.0 - p.y) * rows * 0.5));
  vec3 col = CAB + PHOS * amp * speck * rowGap;
  col += PHOS * exp(-pow((p.x - x0) / (sigma * 3.0), 2.0)) * 0.08;
  return col;
}

// Station 4: a field of grain, and a carrier line a third of the way in whose brightness varies
// along its height by the fade: brightest at the top, gone at the middle, back at the bottom.
vec3 stationFour(vec2 p) {
  float lineX = 1.0 / 3.0;
  vec2 grainP = p * uRes;
  grainP = floor(grainP / uTier) * uTier;
  float grain = hash(grainP);
  float g = smoothstep(0.55, 0.98, grain) * 0.42;
  float fade = 0.5 + 0.5 * cos((p.y - 0.5) * 6.28318);
  fade = pow(fade, 0.8);
  float integrated = clamp(uProgress * 1.35, 0.0, 1.0);
  vec3 col = CAB;
  float right = 0.3 + 0.7 * smoothstep(0.3, 0.45, p.x);
  col += CARRIER * g * right * 0.45 * (1.0 - 0.4 * integrated);
  col += CARRIER * g * right * fade * 0.22;
  float line = line1(p.x - lineX, 2.0 / uRes.x);
  col += CARRIER * line * fade * (0.15 + 0.95 * integrated);
  col += CARRIER * exp(-abs(p.x - lineX) * 42.0) * 0.05 * fade;
  return col;
}

// The log: four bands, each a settled figure at forty percent, so the index shows the four
// stations without pretending to be one of them.
vec3 logField(vec2 p) {
  float band = floor((1.0 - p.y) * 4.0);
  float local = fract((1.0 - p.y) * 4.0);
  vec2 q = vec2(p.x, 1.0 - local);
  vec3 col = CAB;
  if (band < 0.5) col = stationOne(q) * 0.4;
  else if (band < 1.5) col = stationTwo(q) * 0.4;
  else if (band < 2.5) col = stationThree(q) * 0.4;
  else col = stationFour(q) * 0.4;
  float edge = line1(p.y - (1.0 - band / 4.0), 1.0 / uRes.y);
  col = mix(col, RULE, edge * 0.8);
  return col;
}

void main() {
  vec2 p = gl_FragCoord.xy / uRes;
  vec3 col = CAB;
  if (uStation == 0) col = stationOne(p);
  else if (uStation == 1) col = stationTwo(p);
  else if (uStation == 2) col = stationThree(p);
  else if (uStation == 3) col = stationFour(p);
  else col = logField(p);
  outColor = vec4(col, 1.0);
}`;var h=Object.freeze({leave:120,seam:240,write:1120,hold:1600,plates:300,stagger:96,reduced:120,repeat:756,first:2356});function ie({firstArrival:e=!1,reduced:t=!1}={}){return t?h.reduced:e?h.first:h.repeat}function le(e){let t=h.leave+h.seam;return Math.max(0,Math.min(1,(Number(e)-t)/h.write))}function ce(e){let t=h.leave+h.seam;return Number(e)>=t&&Number(e)<t+h.hold}var se=Object.freeze({one:0,two:1,three:2,four:3,log:4});function de(e){return se[e]??se.log}function he(e){return e==="low"?.5:1}var C={cab:[6/255,9/255,14/255],rule:[34/255,48/255,58/255]};function Se(e){try{let t=e.getExtension("WEBGL_debug_renderer_info");if(t)return e.getParameter(t.UNMASKED_RENDERER_WEBGL)||""}catch{}return""}function fe(e,t,o){let r=e.createShader(t);if(e.shaderSource(r,o),e.compileShader(r),!e.getShaderParameter(r,e.COMPILE_STATUS)){let n=e.getShaderInfoLog(r);throw e.deleteShader(r),new Error(`field shader: ${n}`)}return r}function ue(e){let t=null;try{t=e.getContext("webgl2",{antialias:!1,alpha:!1,depth:!1,stencil:!1,premultipliedAlpha:!1,preserveDrawingBuffer:!0,powerPreference:"high-performance"})}catch{t=null}let o=t?Se(t):"",r=null,n=null,s=!1,d=0,g=4,v=1,S="log",m="high";function c(){if(!t)return!1;let f=fe(t,t.VERTEX_SHADER,ne),L=fe(t,t.FRAGMENT_SHADER,ae);if(r=t.createProgram(),t.attachShader(r,f),t.attachShader(r,L),t.linkProgram(r),t.deleteShader(f),t.deleteShader(L),!t.getProgramParameter(r,t.LINK_STATUS)){let R=t.getProgramInfoLog(r);throw r=null,new Error(`field program: ${R}`)}return n={res:t.getUniformLocation(r,"uRes"),station:t.getUniformLocation(r,"uStation"),progress:t.getUniformLocation(r,"uProgress"),tier:t.getUniformLocation(r,"uTier")},t.useProgram(r),t.bindVertexArray(t.createVertexArray()),!0}try{c()}catch(f){r=null,console.error(f.message)}e.addEventListener("webglcontextlost",f=>{f.preventDefault(),s=!0,p?.()}),e.addEventListener("webglcontextrestored",()=>{s=!1;try{c(),T({station:null,stationId:"log",progress:1})}catch{r=null}E?.()});let p=null,E=null;function M(){if(!t)return{width:0,height:0,dpr:1};let f=e.getBoundingClientRect(),L=Math.min(window.devicePixelRatio||1,2),R=Math.max(1,Math.round(f.width*L)),$=Math.max(1,Math.round(f.height*L));return(e.width!==R||e.height!==$)&&(e.width=R,e.height=$),t.viewport(0,0,R,$),{width:R,height:$,dpr:L}}function T({station:f=null,stationId:L="log",progress:R=1}={}){if(!t)return!1;g=de(L),v=Math.max(0,Math.min(1,Number(R))),S=L;let{width:$,height:ye}=M();return r?(t.useProgram(r),t.uniform2f(n.res,$,ye),t.uniform1i(n.station,g),t.uniform1f(n.progress,v),t.uniform1f(n.tier,he(m)),t.clearColor(C.cab[0],C.cab[1],C.cab[2],1),t.clear(t.COLOR_BUFFER_BIT),t.drawArrays(t.TRIANGLES,0,3),d+=1,!0):(t.clearColor(C.cab[0],C.cab[1],C.cab[2],1),t.clear(t.COLOR_BUFFER_BIT),!1)}function G(f){m=f}function H(){t?.getExtension("WEBGL_lose_context")?.loseContext()}function B(){t?.getExtension("WEBGL_lose_context")?.restoreContext()}function te(){T({stationId:["one","two","three","four","log"][g]??"log",progress:v})}return window.addEventListener("resize",te,{passive:!0}),{ok:!!(t&&r),renderer:o,get draws(){return d},get lost(){return s},get tier(){return m},get state(){return{stationId:S,mode:g,progress:v,size:[e.width,e.height]}},get debug(){return!t||!r?null:(t.useProgram(r),{res:n.res!==null,station:n.station!==null,progress:n.progress!==null,value:t.getUniform(r,n.res)})},resize:M,draw:T,redraw:te,setTier:G,forceContextLoss:H,forceContextRestore:B,onLost(f){p=f},onRestore(f){E=f},destroy(){t?.getExtension("WEBGL_lose_context")?.loseContext()}}}var ge=299792.458,Q=3600,F=e=>e<0?"minus":"plus",y=e=>Math.abs(e);function O(e){let t=Math.round(e),o=String(Math.abs(t)),r=[];for(let n=o.length;n>0;n-=3)r.unshift(o.slice(Math.max(0,n-3),n));return`${t<0?"-":""}${r.join(" ")}`}function me(e){let t=(3600+e/1e3).toFixed(5),[o,r]=t.split(".");return`${o}.${r.slice(0,3)} ${r.slice(3)}`}function pe(e){return(Math.floor(Number(e)*10)/10).toFixed(1)}function Le(e){let t=Number(e.f),o=Number(e.delta0),r=Number(e.drift),n=o+r*60,s=o/(t*1e6),d=n/(t*1e6),g=(s+d)/2,v=g*Q*1e3,S=(o+n)/2*Q,m={f:t,delta0:o,delta1:n,rel0:s,rel1:d,relMean:g,hourErrorMs:v,cycles:S};if(Number.isFinite(Number(e.distance))&&Number.isFinite(Number(e.height))){let c=Number(e.distance),p=Number(e.height),E=Number(e.rise),M=Math.sqrt(c*c+4*p*p),T=M-c,G=T/ge*1e3,H=4*p/M*E,B=t*1e6/(ge*1e3)*H;Object.assign(m,{distance:c,height:p,rise:E,skyPath:M,dpath:T,delayMs:G,rate:H,phaseHz:B,period:1/B})}if(Number.isFinite(Number(e.spectrumWidth))){let c=Math.abs(n-o);Object.assign(m,{leanHz:c,leanPx616:c/Number(e.spectrumWidth)*616,leanPx350:c/Number(e.spectrumWidth)*350})}if(e.at!==void 0){let c=Number(e.at),p=o+r*c;m.atMinute=c,m.atOffset=p,m.atRelative=p/(t*1e6),m.atMetresOver3km=3e3*m.atRelative}return m}function Fe(e,t){switch(e.signature){case"hour":return`Hour length ${me(t.hourErrorMs)} s`;case"fade":return`Fade period ${pe(t.period)} s`;case"lean":return`Lean ${t.leanHz.toFixed(2)} Hz`;default:throw new Error(`unknown signature: ${e.signature}`)}}function Re(e,t){let o=[],r=(n,s)=>o.push({label:n,value:s});return r("Frequency",`${e.f.toFixed(6)} MHz`),e.signature==="hour"?(r(`Offset at ${e.startLabel}`,`${F(t.delta0)} ${y(t.delta0).toFixed(2)} Hz`),r(`Offset at ${e.endLabel}`,`${F(t.delta1)} ${y(t.delta1).toFixed(2)} Hz`),r("Drift",`${F(e.drift)} ${y(e.drift).toFixed(3)} Hz per minute`),r("Relative offset",`${(y(t.relMean)*1e8).toFixed(1)} parts in 100 million`),r("Hour length",`${me(t.hourErrorMs)} s`),r("Phase at "+e.endLabel,`${F(t.cycles)} ${O(y(t.cycles))} cycles`)):e.signature==="fade"?(t.distance!==void 0&&(r("Ground distance",`${O(t.distance)} km`),r("Layer height",`${O(t.height)} km`),r("Layer rise",`${t.rise} m per second`),r("Path difference",`${t.dpath.toFixed(1)} km`),r("Arrival delay",`${t.delayMs.toFixed(2)} ms`)),r(`Offset at ${e.startLabel}`,`${F(t.delta0)} ${y(t.delta0).toFixed(2)} Hz`),r("Fade period",`${pe(t.period)} s`),e.carrier&&(r("Carrier at the peak",e.carrier.peak),r("Carrier at the null",e.carrier.null))):e.signature==="lean"&&(r(`Offset at ${e.startLabel}`,`${F(t.delta0)} ${y(t.delta0).toFixed(2)} Hz`),r(`Offset at ${e.endLabel}`,`${F(t.delta1)} ${y(t.delta1).toFixed(2)} Hz`),r("Drift",`${F(e.drift)} ${y(e.drift).toFixed(4)} Hz per minute`),r(`Phase at ${e.endLabel}`,`${F(t.cycles)} ${O(y(t.cycles))} cycles`),r("Lean",`${t.leanHz.toFixed(2)} Hz`),r("Spectrum shown",`${e.spectrumWidth} Hz across the width`),r("Rows in the hour",O(Q))),o}function xe(e){let t=Le(e);return{id:e.id,index:e.index,route:e.route,kicker:e.kicker,headline:e.headline,deck:e.deck,signature:Fe(e,t),readings:Re(e,t),note:e.note,footnote:e.footnote,live:e.live,accent:e.accent,figure:e.figure,computed:t}}var u=j(location.pathname),U=oe(),Z=new Map(i.stations.map(e=>[e.id,xe(e)])),l={route:"log",intent:0,raf:0,progress:0,ready:!1,momentRuns:0,frames:0,firstFrameMs:0,focusTarget:""},z=document.getElementById("main"),ee=document.getElementById("live"),W=document.getElementById("seam"),ve=document.getElementById("field-canvas"),b=ue(ve),N=window.matchMedia("(prefers-reduced-motion: reduce)"),a=(e,t={},o=[])=>{let r=document.createElement(e);for(let[n,s]of Object.entries(t))if(!(s==null||s===!1))if(n==="class")r.className=s;else if(n==="text")r.textContent=s;else{if(n==="html")throw new Error("no html injection");n==="dataset"?Object.assign(r.dataset,s):r.setAttribute(n,s===!0?"":String(s))}for(let n of Array.isArray(o)?o:[o])n!=null&&r.appendChild(typeof n=="string"?document.createTextNode(n):n);return r};function Y(e,t){return a("p",{class:`chip ${e}`.trim(),text:t})}function Ee(e){let t=a("article",{class:"plate plate-left","aria-labelledby":"station-heading"},[Y("kicker stagger",e.kicker),a("h1",{id:"station-heading",tabindex:"-1",class:"stagger",text:e.headline}),a("p",{class:"deck stagger",text:e.deck}),Y("signature stagger",e.signature),a("p",{class:"note stagger",text:e.note}),a("a",{class:"again stagger",href:x(u,e.id),"data-again":"","aria-label":`${i.chrome.againLabel}: ${e.signature}`,text:i.chrome.again}),a("p",{class:"footnote stagger",text:e.footnote})]),o=a("aside",{class:"ledger stagger","aria-label":i.chrome.readingsLabel},[a("p",{class:"ledger-label",text:i.chrome.readingsLabel}),a("hr",{class:"ledger-rule"}),a("dl",{},e.readings.map(r=>a("div",{class:"row"},[a("dt",{text:r.label}),a("dd",{text:r.value})])))]);return[t,o]}function Me(e){let t=a("div",{class:"log-head"},[Y("kicker",i.log.kicker),a("h1",{id:"station-heading",class:"log-title",tabindex:"-1",text:i.log.title}),a("p",{class:"log-deck",text:i.log.deck})]),o=re(i,Z),r=a("table",{class:"log-table"},[a("caption",{text:i.log.kicker}),a("thead",{},a("tr",{},i.log.headers.map(d=>a("th",{scope:"col",text:d})))),a("tbody",{},o.map(d=>a("tr",{},[a("td",{dataset:{label:i.log.headers[0]}},a("a",{href:x(u,d.id),text:d.name})),a("td",{dataset:{label:i.log.headers[1]},text:d.frequency}),a("td",{dataset:{label:i.log.headers[2]},text:d.hour}),a("td",{dataset:{label:i.log.headers[3]},text:d.signature??"unknown"})])))]),n=a("div",{class:"log-foot"},[a("p",{class:"log-note",text:i.log.note}),a("div",{class:"colophon"},[a("p",{text:i.log.colophon.invented}),a("p",{text:i.log.colophon.licences}),a("p",{},i.log.colophon.otherSites.map((d,g)=>a("span",{},[g>0?document.createTextNode(" / "):null,a("a",{href:g===0?"../counterform/":"../dry-lake/",text:d})])))])]),s=[t,r,n];return e&&s.unshift(a("div",{class:"unknown",role:"note"},[i.log.unknown,a("a",{href:x(u,"log"),text:i.log.unknownLink})])),a("section",{class:"log-sheet","aria-labelledby":"station-heading"},s)}function Te(){let e=a("nav",{"aria-label":i.chrome.navLabel}),t=a("a",{href:x(u,"log"),"data-nav":"previous",text:i.chrome.previous}),o=a("a",{href:x(u,"log"),"data-nav":"next",text:i.chrome.next});e.append(t,o);let r=a("button",{type:"button",class:"sound","aria-pressed":"false","aria-label":i.chrome.soundLabel},[a("span",{text:i.chrome.sound}),a("span",{class:"state",text:i.chrome.soundOff})]),n=a("footer",{class:"strip"},[a("p",{class:"status-left",text:K(i,"log")}),e,r]);return document.body.appendChild(n),{strip:n,previous:t,next:o,sound:r}}var k=Te();function $e(e){if(k.strip.querySelector(".status-left").textContent=K(i,e),w(e)){let t=V(e,"previous",u),o=V(e,"next",u);k.previous.href=t.path,k.previous.removeAttribute("aria-disabled"),k.next.href=o.path,k.next.removeAttribute("aria-disabled")}else k.previous.href=x(u,"log"),k.next.href=x(u,"log"),k.previous.setAttribute("aria-disabled","true"),k.next.setAttribute("aria-disabled","true")}function D(e,{unknown:t=!1}={}){if(l.route=e,document.body.dataset.route=w(e)?e:"log",z.replaceChildren(),w(e)){let o=q(i,e),r=Z.get(e);for(let n of Ee({...o,...r}))z.appendChild(n);b.draw({stationId:e,progress:1})}else z.appendChild(Me(t)),b.draw({stationId:"log",progress:1});$e(e),l.focusTarget=e}function P(e){document.body.classList.remove("leaving","entering","moment"),W.classList.remove("on"),W.style.transform="",l.progress=1;let t=z.querySelector("h1");t&&t.focus({preventScroll:!0}),ee.textContent=X(i,w(e)?e:"log")}function be(e){return Math.max(0,Math.min(1,e))}function we(e){return e<.5?4*e*e*e:1-Math.pow(-2*e+2,3)/2}function I(e,{push:t=!0,unknown:o=!1}={}){e==="unknown"&&(e="log");let r=A.includes(e)?e:"log",n=++l.intent;cancelAnimationFrame(l.raf),t&&history.pushState({route:r},"",x(u,r)),t&&o&&history.replaceState({route:"log",unknown:!0},"",x(u,"log"));let s=w(r)&&!U.has(r)&&!N.matches,d=ie({firstArrival:s,reduced:N.matches});if(N.matches){D(r,{unknown:o}),P(r);return}let g=performance.now(),v=!1;document.body.classList.add("leaving"),W.classList.add("on");let S=m=>{if(n!==l.intent)return;let c=m-g,p=be((c-h.leave)/h.seam);if(l.progress=p,W.style.transform=`translate3d(${-140+p*(window.innerWidth+260)}px, 0, 0)`,!v&&c>=h.leave+h.seam/2&&(v=!0,D(r,{unknown:o}),document.body.classList.remove("leaving"),document.body.classList.add("entering"),l.raf=requestAnimationFrame(()=>document.body.classList.remove("entering"))),v&&s){let E=le(c);ce(c)?(document.body.classList.contains("moment")||(document.body.classList.add("moment"),U.mark(r),l.momentRuns+=1),b.draw({stationId:r,progress:we(E)})):c>=h.leave+h.seam+h.hold&&(document.body.classList.remove("moment"),b.draw({stationId:r,progress:1}))}if(l.frames+=1,c>=d){P(r);return}l.raf=requestAnimationFrame(S)};l.raf=requestAnimationFrame(S)}document.addEventListener("click",e=>{let t=e.target.closest?.("a[href]");if(!t||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button!==0)return;let o=new URL(t.href,location.href);if(o.origin!==location.origin||!o.pathname.startsWith(u))return;let r=_(o.pathname,u);if(e.preventDefault(),r==="unknown"){I("log",{push:!0,unknown:!0});return}I(r,{push:!0})});document.addEventListener("keydown",e=>{document.body.classList.contains("moment")&&(document.body.classList.remove("moment"),P(l.route))});window.addEventListener("popstate",()=>{let e=_(location.pathname,u);I(e==="unknown"?"log":e,{push:!1})});document.addEventListener("click",e=>{if(!e.target.closest?.("[data-again]")||(e.preventDefault(),!w(l.route)))return;let o=l.route,r=Z.get(o),n=(s,d)=>{let g=s-d,v=we(be(g/1120));b.draw({stationId:o,progress:v}),l.frames+=1,g<1120?requestAnimationFrame(S=>n(S,d)):b.draw({stationId:o,progress:1})};if(N.matches){b.draw({stationId:o,progress:1});return}r&&(l.momentRuns+=1,document.body.classList.add("moment"),requestAnimationFrame(s=>n(s,s)),setTimeout(()=>document.body.classList.remove("moment"),1120))});var J=_(location.pathname,u);J==="unknown"?(history.replaceState({route:"log",unknown:!0},"",x(u,"log")),D("log",{unknown:!0}),P("log")):(w(J)?I(J,{push:!1}):(D("log"),ee.textContent=X(i,"log"),P("log")),l.ready=!0);requestAnimationFrame(()=>{l.firstFrameMs=performance.now()});window.__IV__={get route(){return l.route},get ready(){return l.ready},get firstFrameMs(){return l.firstFrameMs},get renderer(){return b.renderer},get fallback(){return b.ok?"":"no-webgl2"},get momentRuns(){return l.momentRuns},get frames(){return l.frames},get focusTarget(){return document.activeElement?.id??""},get status(){return k.strip.querySelector(".status-left").textContent},get live(){return ee.textContent},get stationCount(){return z.querySelectorAll(".plate-left").length},get canvasCreated(){return!!(ve&&b.ok)},get reduced(){return N.matches},navigate(e){I(e)},visit(e){U.mark(e)},clearVisits(){U.clear()},sampleClock(){return{dom:l.progress,seam:l.progress}},field:b};
