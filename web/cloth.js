// The fabric. Everything knitted, stitched or felted on screen is drawn here, on the GPU.
// A piece of cloth is a grid of cells: one byte picks the yarn, one byte lifts or dims the stitch.

const NOISE = `
float h1(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ return vn(p)*.5+vn(p*2.03+7.1)*.3+vn(p*4.1+3.7)*.2; }
vec2 rot(vec2 p,float a){ float c=cos(a), s=sin(a); return vec2(p.x*c-p.y*s,p.x*s+p.y*c); }`;

const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp usampler2D;
uniform vec2 uRes; uniform float uDpr;
out vec4 o;${NOISE}`;

const GROUND_FS = `${HEAD}
uniform int uKind; uniform vec3 uInk; uniform vec2 uShift; uniform float uScale;
void main(){
  vec2 px=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y)/uDpr/uScale+uShift; vec3 c=uInk; float fold=fbm(px*.0028);
  if(uKind==0){ // felt: hair in every direction
    float f=0.; for(int i=0;i<4;i++){ float a=float(i)*.83+vn(px*.012+float(i)*9.)*2.6; vec2 q=rot(px+float(i)*37.,a); f+=vn(q*vec2(.9,.075)); } f*=.25;
    float hair=0.; for(int i=0;i<3;i++){ float a=float(i)*1.31+vn(px*.02+float(i)*5.)*3.; vec2 q=rot(px+float(i)*71.,a); hair+=smoothstep(.83,.97,vn(q*vec2(1.5,.05))); }
    c*=.86+.26*f; c+=c*hair*.10+hair*.012; c*=.93+.13*fold;
  } else if(uKind==1){ // denim: a twill, indigo warp over pale weft
    float d=(px.x+px.y*.62); float r=fract(d/3.6); float ridge=smoothstep(0.,.42,r)*(1.-smoothstep(.62,1.,r));
    float slub=vn(px*vec2(.85,.03))*.6+vn(px*vec2(.33,.012)+9.)*.4; float weft=vn(px*vec2(.05,.9)+3.);
    c=mix(mix(c,vec3(.86,.9,.97),.34+.18*weft),c*(.78+.34*slub),ridge*.85+.1); c*=.86+.22*fold;
  } else { // linen: a plain weave with uneven threads
    vec2 q=px/2.4; float wx=.5+.5*sin(q.x*6.2832), wy=.5+.5*sin(q.y*6.2832); float tx=vn(vec2(floor(q.x),q.y*.05)), ty=vn(vec2(q.x*.05,floor(q.y)+40.));
    float up=mod(floor(q.x)+floor(q.y),2.); float w=mix(wx*(.7+.5*tx),wy*(.7+.5*ty),up); c*=.90+.12*w; c*=.955+.07*fold;
  }
  o=vec4(c,1.);
}`;

const PIECE_FS = `${HEAD}
uniform vec2 uCell, uAt; uniform vec2 uTurn; uniform ivec2 uGrid; uniform usampler2D uPat; uniform vec3 uPal[32]; uniform int uMode; uniform bool uSolid; uniform vec3 uPoke; uniform float uKnit; uniform float uShadow; uniform float uFold;
bool done(ivec2 c){ if(uKnit<0.) return true; int up=uGrid.y-1-c.y; int n=up*uGrid.x+((up&1)==0?c.x:uGrid.x-1-c.x); return float(n)<uKnit; }
bool inside(ivec2 c){ return c.x>=0&&c.y>=0&&c.x<uGrid.x&&c.y<uGrid.y; }
// palette index, or -1 where there is no yarn
int pick(ivec2 c,out float lift){ lift=1.; if(!inside(c)) return uSolid&&uKnit<0.?0:-1; if(!done(c)) return -1; uvec4 t=texelFetch(uPat,c,0); lift=float(t.g)/128.; int k=int(t.r); return k==0&&!uSolid?-1:k; }
float there(vec2 g){ g-=.5; vec2 i=floor(g), f=fract(g); float l; float a=pick(ivec2(i),l)>=0?1.:0., b=pick(ivec2(i)+ivec2(1,0),l)>=0?1.:0., c=pick(ivec2(i)+ivec2(0,1),l)>=0?1.:0., d=pick(ivec2(i)+ivec2(1,1),l)>=0?1.:0.; return mix(mix(a,b,f.x),mix(c,d,f.x),f.y); }

vec4 knit(vec2 px,vec2 g){
  float big=smoothstep(8.,20.,uCell.x), asp=uCell.y/uCell.x, pix=1./(uCell.x*uDpr), cover=0., shade=1.; vec3 col=vec3(0), under=vec3(0); bool any=false; vec2 cell=floor(g);
  for(int j=0;j<3;j++){ // the stitch above lies on top, so walk from the row below up
    vec2 id=vec2(cell.x,cell.y+1.-float(j)); float lift; int k=pick(ivec2(id),lift); if(k<0) continue; vec3 yarn=uPal[k];
    float r1=h1(id+3.1), r2=h1(id*1.7+9.2); vec2 f=vec2(g.x-id.x-.5+(r1-.5)*.03,(g.y-id.y-.5)*asp+(r2-.5)*.025);
    float sx=f.x<0.?-1.:1., tilt=.38+(r2-.5)*.05, cs=cos(tilt), sn=sin(tilt); vec2 d=vec2(abs(f.x),f.y)-vec2(.265,.02);
    float u=d.y*cs-d.x*sn, v=d.x*cs+d.y*sn, L=asp*.90, W=.262, a=abs(u/L), b=abs(v/W);
    float d2=pow(a,2.6)+b*b, grad=length(vec2(2.6*pow(a,1.6)/L,2.*b/W)); d2+=((vn(px*1.3+id*5.)-.5)*.17*big+(vn(px*.55+id)-.5)*.05)*smoothstep(.45,1.,d2);
    float aa=clamp(grad*pix*.8,.01,.6), m=1.-smoothstep(1.-aa,1.+aa,d2);
    if(j>0) shade*=mix(1.,.5,(1.-smoothstep(.95,2.1,d2+.18))*(1.-m));
    if(j==1){ under=yarn; any=true; }
    if(m<=.001) continue;
    float z=sqrt(max(0.,1.-min(d2,1.))); vec3 n=normalize(vec3((v/W)*sx*cs*.95-(u/L)*sn*sx*.3,(u/L)*.42+(v/W)*sn*.5,z*1.05+.22)), l=normalize(vec3(-.42,-.62,.72));
    float ply=sin((u*.8+v*1.5)*26.), hair=vn(vec2((u*1.1+v*1.5)*46.,(v*.8-u*.5)*9.)+id*3.3);
    float li=(.45+.80*max(0.,dot(n,l)))*mix(1.,.93+.075*ply+.22*(hair-.5),big)*(.955+.09*r1)*lift*mix(.64,1.,smoothstep(0.,.42,1.-d2+.02));
    vec3 y=yarn*li+yarn*pow(max(0.,dot(reflect(-l,n),vec3(0,0,1))),10.)*.10*big;
    col=mix(col,y,m); shade=mix(shade,1.,m); cover=max(cover,m); any=true; if(j!=1&&under==vec3(0)) under=yarn;
  }
  if(!any) return vec4(0);
  float l; bool own=pick(ivec2(cell),l)>=0; return vec4(mix(under*.2,col,cover)*shade,own?1.:cover);
}

vec4 cross_(vec2 px,vec2 g){ // cross-stitch on Aida cloth
  vec2 id=floor(g), f=fract(g)-.5; float pix=1./(uCell.x*uDpr); vec3 base=uPal[0]; float hole=length(abs(f)-.5);
  vec2 w=fract(g*4.); float weave=.5+.5*sin((mod(floor(g.x*4.)+floor(g.y*4.),2.)>.5?w.x:w.y)*3.1416); vec3 c=base*(.90+.07*weave+.05*(vn(px*.8)-.5)); c*=mix(.42,1.,smoothstep(.05,.15,hole));
  for(int j=0;j<9;j++){ vec2 o2=vec2(float(j%3)-1.,float(j/3)-1.), i2=id+o2; float lift; int k=pick(ivec2(i2),lift); if(k<=0) continue; vec2 q=f-o2; float r=h1(i2+2.7);
    for(int s=0;s<2;s++){ vec2 e=normalize(s==0?vec2(1.,1.):vec2(1.,-1.)); float t=dot(q,e), v=dot(q,vec2(-e.y,e.x))+(r-.5)*.03; float len=.60, wd=.165+.012*sin(t*9.+r*6.), dd=length(vec2(max(0.,abs(t)-len+wd),v))/wd; float aa=clamp(pix/wd*.9,.02,.8), m=1.-smoothstep(1.-aa,1.+aa,dd);
      c*=mix(1.,.58,(1.-smoothstep(1.,1.8,dd))*(1.-m)); float z=sqrt(max(0.,1.-min(dd*dd,1.))), li=.56+.52*z+.09*sin((t*1.7+v*2.6)*34.)*z-.12*v/wd*(s==0?1.:-1.); c=mix(c,uPal[k]*li*lift,m); } }
  return vec4(c,1.);
}

void main(){
  vec2 px=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y)/uDpr, dv=px-uPoke.xy; float dd=length(dv), k=uPoke.z*exp(-dd*dd/12100.), slope=k*dd/110.; vec2 sd=dd>0.?dv/dd:vec2(0), qx=px-dv*k*.22;
  vec2 lp=qx-uAt; lp=vec2(lp.x*uTurn.x+lp.y*uTurn.y,-lp.x*uTurn.y+lp.y*uTurn.x); vec2 g=lp/uCell;
  vec4 c=uMode==1?cross_(qx,g):knit(qx,g);
  c.rgb*=mix(1.,.90+.2*fbm(px*.0032),uFold); c.rgb*=1.-dot(sd,vec2(.5,.7))*slope*.30;
  if(uShadow>0.&&c.a<1.){ vec2 so=vec2(-.35,-.75)*min(uCell.x,16.); vec2 s2=lp+so; float s=there(s2/uCell)*.5+there((s2+so*.7)/uCell)*.3+there((s2+so*1.6)/uCell)*.2; c=vec4(c.rgb*c.a,c.a)+vec4(0.,0.,0.,s*uShadow*(1.-c.a)); } else c.rgb*=c.a;
  o=c;
}`;

const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

// A grid of stitches. set() picks yarn by palette index; lift is brightness, 128 = as dyed.
class Grid {
  constructor(cols, rows, fill = 0) { this.cols = cols; this.rows = rows; this.data = new Uint8Array(cols * rows * 2); this.dirty = true; for (let i = 0; i < cols * rows; i++) { this.data[i * 2] = fill; this.data[i * 2 + 1] = 128; } }
  has(c, r) { return c >= 0 && r >= 0 && c < this.cols && r < this.rows; }
  get(c, r) { return this.has(c, r) ? this.data[(r * this.cols + c) * 2] : 0; }
  set(c, r, ink, lift = 128) { if (!this.has(c, r)) return; const i = (r * this.cols + c) * 2; this.data[i] = ink; this.data[i + 1] = lift; this.dirty = true; }
  lift(c, r, v) { if (this.has(c, r)) { this.data[(r * this.cols + c) * 2 + 1] = v; this.dirty = true; } }
  rect(c, r, w, h, ink, lift) { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) this.set(c + x, r + y, ink, lift); }
  text(str, font, c, r, ink, { align = 'left', lift = 128, gap = 0 } = {}) { // r is the baseline
    const F = GLYPHS[font], w = textWidth(str, font, gap); if (align === 'center') c -= Math.round(w / 2); else if (align === 'right') c -= w;
    for (const ch of str) { const g = glyph(F, ch); for (let y = 0; y < g.rows.length; y++) { let b = g.rows[y], x = -6; while (b) { if (b & 1n) this.set(c + x, r + g.y + y, ink, lift); b >>= 1n; x++; } } c += g.adv + gap; }
    return w;
  }
  art(lines, c, r, inks) { lines.forEach((l, y) => [...l].forEach((ch, x) => { if (inks[ch] != null) this.set(c + x, r + y, inks[ch]); })); }
}
const glyphCache = new Map();
function glyph(F, ch) {
  const raw = F.glyphs[ch] ?? F.glyphs[ch.normalize?.('NFD')[0]] ?? F.glyphs['-']; let g = glyphCache.get(raw);
  if (!g) { const [adv, y, rows] = raw.split(','); g = { adv: +adv, y: +y, rows: rows ? rows.split('.').map((s) => [...s].reduce((n, d) => n * 36n + BigInt(parseInt(d, 36)), 0n)) : [] }; glyphCache.set(raw, g); }
  return g;
}
const textWidth = (str, font, gap = 0) => [...str].reduce((n, ch) => n + glyph(GLYPHS[font], ch).adv + gap, -gap);
const canKnit = (str) => [...str].every((ch) => GLYPHS.small.glyphs[ch] ?? GLYPHS.small.glyphs[ch.normalize('NFD')[0]]);

class Cloth {
  constructor(canvas) {
    const gl = (this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' }));
    this.canvas = canvas; this.ok = !!gl; if (!gl) return;
    const make = (fs) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, '#version 300 es\nin vec2 a; void main(){ gl_Position=vec4(a,0.,1.); }'], [gl.FRAGMENT_SHADER, fs]]) { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); gl.attachShader(p, x); } gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); const u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n.replace('[0]', '')] = gl.getUniformLocation(p, n); } return { p, u }; };
    this.groundP = make(GROUND_FS); this.pieceP = make(PIECE_FS); this.tex = new WeakMap();
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  }
  size(w, h, dpr) { this.w = w; this.h = h; this.dpr = dpr; const W = Math.round(w * dpr), H = Math.round(h * dpr); if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; } }
  clip(y0 = 0, y1 = this.h) { const gl = this.gl; if (y0 <= 0 && y1 >= this.h) { gl.disable(gl.SCISSOR_TEST); return; } gl.enable(gl.SCISSOR_TEST); gl.scissor(0, Math.round((this.h - y1) * this.dpr), this.canvas.width, Math.max(0, Math.round((y1 - y0) * this.dpr))); }
  use(P) { const gl = this.gl; gl.useProgram(P.p); gl.viewport(0, 0, this.canvas.width, this.canvas.height); gl.uniform2f(P.u.uRes, this.canvas.width, this.canvas.height); gl.uniform1f(P.u.uDpr, this.dpr); return P.u; }
  ground({ kind = 'felt', color, scale = 1, shift = [0, 0] }) { const gl = this.gl, u = this.use(this.groundP); gl.disable(gl.BLEND); gl.uniform1i(u.uKind, { felt: 0, denim: 1, linen: 2 }[kind]); gl.uniform3fv(u.uInk, hexRgb(color)); gl.uniform2f(u.uShift, ...shift); gl.uniform1f(u.uScale, scale); gl.drawArrays(gl.TRIANGLES, 0, 3); }
  piece({ grid, cell, at = [0, 0], turn = 0, pal, mode = 'knit', solid = false, poke = [0, 0, 0], knit = -1, shadow = 0, fold = 1 }) {
    const gl = this.gl, u = this.use(this.pieceP); let t = this.tex.get(grid);
    gl.activeTexture(gl.TEXTURE0);
    if (!t) { t = gl.createTexture(); this.tex.set(grid, t); gl.bindTexture(gl.TEXTURE_2D, t); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE); grid.dirty = true; } else gl.bindTexture(gl.TEXTURE_2D, t);
    if (grid.dirty) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8UI, grid.cols, grid.rows, 0, gl.RG_INTEGER, gl.UNSIGNED_BYTE, grid.data); grid.dirty = false; }
    const flat = new Float32Array(96); pal.forEach((h, i) => h && flat.set(hexRgb(h), i * 3));
    gl.uniform2f(u.uCell, ...cell); gl.uniform2f(u.uAt, ...at); gl.uniform2f(u.uTurn, Math.cos(turn), Math.sin(turn)); gl.uniform2i(u.uGrid, grid.cols, grid.rows); gl.uniform1i(u.uPat, 0); gl.uniform3fv(u.uPal, flat); gl.uniform1i(u.uMode, mode === 'cross' ? 1 : 0); gl.uniform1i(u.uSolid, solid ? 1 : 0); gl.uniform3f(u.uPoke, ...poke); gl.uniform1f(u.uKnit, knit); gl.uniform1f(u.uShadow, shadow); gl.uniform1f(u.uFold, fold);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
