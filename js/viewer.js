/**
 * 60 FPS Hardware-Accelerated WebGL 3D Inspector (zero external dependencies).
 */
let _gl = null, _glState = null, _raf = false;
let _yaw = 0.72, _pitch = 0.38, _dist = 2.3, _panX = 0, _panY = 0;
let _drag = false, _lastX = 0, _lastY = 0, _shift = false;

function _compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  return s;
}

function initWebGL(canvas) {
  if (_gl) return true;
  _gl = canvas.getContext('webgl', { antialias: true, alpha: true }) || canvas.getContext('experimental-webgl');
  if (!_gl) return false;

  const mp = _gl.createProgram();
  _gl.attachShader(mp, _compile(_gl, _gl.VERTEX_SHADER, `
    attribute vec3 aPos; attribute vec3 aNorm; uniform mat4 uMVP; varying vec3 vNorm;
    void main(){ vNorm = aNorm; gl_Position = uMVP * vec4(aPos, 1.0); }`));
  _gl.attachShader(mp, _compile(_gl, _gl.FRAGMENT_SHADER, `
    precision mediump float; varying vec3 vNorm; uniform vec3 uColor;
    void main(){
      vec3 n = normalize(vNorm);
      float d1 = max(dot(n, normalize(vec3(0.55, 0.75, 0.85))), 0.0);
      float d2 = max(dot(n, normalize(vec3(-0.6, -0.4, 0.3))), 0.0) * 0.45;
      float hemi = 0.28 + 0.14 * n.z;
      gl_FragColor = vec4(uColor * (hemi + d1 * 0.78 + d2 * 0.45), 1.0);
    }`));
  _gl.linkProgram(mp);

  const lp = _gl.createProgram();
  _gl.attachShader(lp, _compile(_gl, _gl.VERTEX_SHADER, `
    attribute vec3 aPos; uniform mat4 uMVP; void main(){ gl_Position = uMVP * vec4(aPos, 1.0); }`));
  _gl.attachShader(lp, _compile(_gl, _gl.FRAGMENT_SHADER, `
    precision mediump float; uniform vec4 uColor; void main(){ gl_FragColor = uColor; }`));
  _gl.linkProgram(lp);

  const grid = [];
  for (let i = -5; i <= 5; i++) {
    const v = i * 0.2;
    grid.push(-1, v, 0, 1, v, 0, v, -1, 0, v, 1, 0);
  }
  const gridBuf = _gl.createBuffer();
  _gl.bindBuffer(_gl.ARRAY_BUFFER, gridBuf);
  _gl.bufferData(_gl.ARRAY_BUFFER, new Float32Array(grid), _gl.STATIC_DRAW);

  _glState = { mp, lp, gridBuf, gridCount: grid.length / 3, posBuf: null, nrmBuf: null, supBuf: null, triVerts: 0, supVerts: 0, maxDim: 1, cz: 0, canvas };
  _gl.enable(_gl.DEPTH_TEST);

  canvas.addEventListener('mousedown', e => { _drag = true; _shift = e.shiftKey || e.button === 2; _lastX = e.clientX; _lastY = e.clientY; });
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  window.addEventListener('mouseup', () => _drag = false);
  window.addEventListener('mousemove', e => {
    if (!_drag || !_glState) return;
    const dx = e.clientX - _lastX, dy = e.clientY - _lastY;
    _lastX = e.clientX; _lastY = e.clientY;
    if (_shift) { _panX += dx * 0.003 * _dist; _panY -= dy * 0.003 * _dist; }
    else { _yaw -= dx * 0.009; _pitch = Math.max(-1.48, Math.min(1.52, _pitch + dy * 0.009)); }
    scheduleGL();
  });
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    _dist = Math.max(0.6, Math.min(8.0, _dist * (e.deltaY > 0 ? 1.1 : 0.9)));
    scheduleGL();
  }, { passive: false });
  return true;
}

function _mul4(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      o[c*4+r] = a[r]*b[c*4] + a[4+r]*b[c*4+1] + a[8+r]*b[c*4+2] + a[12+r]*b[c*4+3];
  return o;
}

function _mvp(aspect) {
  const f = 1 / Math.tan(Math.PI / 8), near = 0.05, far = 20;
  const P = new Float32Array([f/aspect,0,0,0, 0,f,0,0, 0,0,(far+near)/(near-far),-1, 0,0,(2*far*near)/(near-far),0]);
  const cy = Math.cos(_yaw), sy = Math.sin(_yaw), cp = Math.cos(_pitch), sp = Math.sin(_pitch);
  const ex = _dist*cp*sy, ey = -_dist*cp*cy, ez = _dist*sp;
  const z = [ex, ey, ez], zl = Math.hypot(...z) || 1; z[0]/=zl; z[1]/=zl; z[2]/=zl;
  const x = [-z[1], z[0], 0], xl = Math.hypot(...x) || 1; x[0]/=xl; x[1]/=xl; x[2]/=xl;
  const y = [z[1]*x[2]-z[2]*x[1], z[2]*x[0]-z[0]*x[2], z[0]*x[1]-z[1]*x[0]];
  const V = new Float32Array([
    x[0],y[0],z[0],0, x[1],y[1],z[1],0, x[2],y[2],z[2],0,
    -(x[0]*ex+x[1]*ey+x[2]*ez)+_panX, -(y[0]*ex+y[1]*ey+y[2]*ez)+_panY, -(z[0]*ex+z[1]*ey+z[2]*ez), 1
  ]);
  const s = 1.2 / Math.max(_glState.maxDim, 1e-4);
  const M = new Float32Array([s,0,0,0, 0,s,0,0, 0,0,s,0, 0,0,-_glState.cz*s,1]);
  return _mul4(P, _mul4(V, M));
}

function scheduleGL() {
  if (_raf) return;
  _raf = true;
  requestAnimationFrame(() => { _raf = false; renderGL(); });
}

function renderGL() {
  if (!_gl || !_glState || !_glState.posBuf) return;
  const c = _glState.canvas;
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  _gl.viewport(0, 0, c.width, c.height);
  _gl.clearColor(dark ? 0.05 : 0.955, dark ? 0.08 : 0.968, dark ? 0.115 : 0.98, 1);
  _gl.clear(_gl.COLOR_BUFFER_BIT | _gl.DEPTH_BUFFER_BIT);

  const mvp = _mvp(c.width / c.height);
  _gl.useProgram(_glState.lp);
  const lPos = _gl.getAttribLocation(_glState.lp, 'aPos');
  const lMVP = _gl.getUniformLocation(_glState.lp, 'uMVP');
  const lCol = _gl.getUniformLocation(_glState.lp, 'uColor');
  _gl.enableVertexAttribArray(lPos);

  const gS = Math.max(_glState.maxDim, 1e-4) / 1.2;
  _gl.uniformMatrix4fv(lMVP, false, _mul4(mvp, new Float32Array([gS,0,0,0, 0,gS,0,0, 0,0,gS,0, 0,0,0,1])));
  _gl.uniform4f(lCol, dark ? 0.25 : 0.68, dark ? 0.34 : 0.74, dark ? 0.42 : 0.80, 0.55);
  _gl.bindBuffer(_gl.ARRAY_BUFFER, _glState.gridBuf);
  _gl.vertexAttribPointer(lPos, 3, _gl.FLOAT, false, 0, 0);
  _gl.drawArrays(_gl.LINES, 0, _glState.gridCount);

  if (!document.getElementById('toggleWire3d').checked) {
    _gl.useProgram(_glState.mp);
    const mPos = _gl.getAttribLocation(_glState.mp, 'aPos');
    const mNrm = _gl.getAttribLocation(_glState.mp, 'aNorm');
    _gl.uniformMatrix4fv(_gl.getUniformLocation(_glState.mp, 'uMVP'), false, mvp);
    _gl.uniform3f(_gl.getUniformLocation(_glState.mp, 'uColor'), 0.16, 0.44, 0.58);
    _gl.enableVertexAttribArray(mPos);
    _gl.bindBuffer(_gl.ARRAY_BUFFER, _glState.posBuf);
    _gl.vertexAttribPointer(mPos, 3, _gl.FLOAT, false, 0, 0);
    _gl.enableVertexAttribArray(mNrm);
    _gl.bindBuffer(_gl.ARRAY_BUFFER, _glState.nrmBuf);
    _gl.vertexAttribPointer(mNrm, 3, _gl.FLOAT, false, 0, 0);
    _gl.drawArrays(_gl.TRIANGLES, 0, _glState.triVerts);
  } else {
    _gl.useProgram(_glState.lp);
    _gl.uniformMatrix4fv(lMVP, false, mvp);
    _gl.uniform4f(lCol, 0.16, 0.44, 0.58, 0.85);
    _gl.bindBuffer(_gl.ARRAY_BUFFER, _glState.posBuf);
    _gl.vertexAttribPointer(lPos, 3, _gl.FLOAT, false, 0, 0);
    _gl.drawArrays(_gl.LINES, 0, _glState.triVerts);
  }

  if (document.getElementById('toggleSupports3d').checked && _glState.supVerts > 0) {
    _gl.useProgram(_glState.lp);
    _gl.uniformMatrix4fv(lMVP, false, mvp);
    _gl.uniform4f(lCol, 0.95, 0.45, 0.12, 0.95);
    _gl.bindBuffer(_gl.ARRAY_BUFFER, _glState.supBuf);
    _gl.vertexAttribPointer(lPos, 3, _gl.FLOAT, false, 0, 0);
    _gl.drawArrays(_gl.LINES, 0, _glState.supVerts);
  }
}

function loadPartIntoViewer(part, canvas) {
  if (!initWebGL(canvas)) return false;
  if (_glState.posBuf) _gl.deleteBuffer(_glState.posBuf);
  if (_glState.nrmBuf) _gl.deleteBuffer(_glState.nrmBuf);
  if (_glState.supBuf) _gl.deleteBuffer(_glState.supBuf);

  _glState.posBuf = _gl.createBuffer();
  _gl.bindBuffer(_gl.ARRAY_BUFFER, _glState.posBuf);
  _gl.bufferData(_gl.ARRAY_BUFFER, part.posArr, _gl.STATIC_DRAW);

  _glState.nrmBuf = _gl.createBuffer();
  _gl.bindBuffer(_gl.ARRAY_BUFFER, _glState.nrmBuf);
  _gl.bufferData(_gl.ARRAY_BUFFER, part.nrmArr, _gl.STATIC_DRAW);

  _glState.supBuf = _gl.createBuffer();
  _gl.bindBuffer(_gl.ARRAY_BUFFER, _glState.supBuf);
  _gl.bufferData(_gl.ARRAY_BUFFER, part.supArr, _gl.STATIC_DRAW);

  _glState.triVerts = part.posArr.length / 3;
  _glState.supVerts = part.supArr.length / 3;
  _glState.maxDim = Math.max(part.dimsMm[0], part.dimsMm[1], part.dimsMm[2], 1);
  _glState.cz = part.dimsMm[2] * 0.5;
  setCamPreset('iso');
  return true;
}

function setCamPreset(name) {
  _panX = 0; _panY = 0; _dist = 2.3;
  if (name === 'iso') { _yaw = 0.72; _pitch = 0.38; }
  else if (name === 'front') { _yaw = 0; _pitch = 0.05; }
  else if (name === 'side') { _yaw = Math.PI / 2; _pitch = 0.05; }
  else if (name === 'top') { _yaw = 0; _pitch = 1.48; }
  scheduleGL();
}
