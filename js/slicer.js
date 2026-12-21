/**
 * 100% In-Browser Layer-by-Layer Printability & Support Analyzer.
 * Performs Auto-Lay Flat orientation search, overhang & floating-island detection,
 * vertical support column projection, filament/time estimation, and WebGL mesh packing.
 */

const MATERIAL_DENSITY = { PLA: 1.24, PETG: 1.27, ABS: 1.04, TPU: 1.21 };

function eulerMatrix(rxDeg, ryDeg, rzDeg) {
  const rx = rxDeg * Math.PI / 180, ry = ryDeg * Math.PI / 180, rz = rzDeg * Math.PI / 180;
  const cx = Math.cos(rx), sx = Math.sin(rx);
  const cy = Math.cos(ry), sy = Math.sin(ry);
  const cz = Math.cos(rz), sz = Math.sin(rz);
  return [
    cy * cz, sx * sy * cz - cx * sz, cx * sy * cz + sx * sz,
    cy * sz, sx * sy * sz + cx * cz, cx * sy * sz - sx * cz,
    -sy,     sx * cy,                cx * cy,
  ];
}

function rotateTris(tris, rotDeg) {
  const m = eulerMatrix(rotDeg[0], rotDeg[1], rotDeg[2]);
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < tris.length; i += 3) {
    const x = tris[i], y = tris[i+1], z = tris[i+2];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  const cx = (minX + maxX) * 0.5, cy = (minY + maxY) * 0.5, cz = (minZ + maxZ) * 0.5;
  const out = new Float32Array(tris.length);
  let newMinZ = Infinity;
  for (let i = 0; i < tris.length; i += 3) {
    const dx = tris[i] - cx, dy = tris[i+1] - cy, dz = tris[i+2] - cz;
    const x = m[0]*dx + m[1]*dy + m[2]*dz + cx;
    const y = m[3]*dx + m[4]*dy + m[5]*dz + cy;
    const z = m[6]*dx + m[7]*dy + m[8]*dz + cz;
    out[i] = x; out[i+1] = y; out[i+2] = z;
    if (z < newMinZ) newMinZ = z;
  }
  for (let i = 2; i < out.length; i += 3) out[i] -= newMinZ;
  return out;
}

function computeBounds(tris) {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < tris.length; i += 3) {
    const x = tris[i], y = tris[i+1], z = tris[i+2];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  return {
    minX, minY, minZ, maxX, maxY, maxZ,
    dx: Math.max(0.1, maxX - minX),
    dy: Math.max(0.1, maxY - minY),
    dz: Math.max(0.1, maxZ - minZ),
  };
}

function seatOnPlate(tris) {
  const b = computeBounds(tris);
  const out = new Float32Array(tris.length);
  const cx = (b.minX + b.maxX) * 0.5;
  const cy = (b.minY + b.maxY) * 0.5;
  for (let i = 0; i < tris.length; i += 3) {
    out[i] = tris[i] - cx;
    out[i+1] = tris[i+1] - cy;
    out[i+2] = tris[i+2] - b.minZ;
  }
  return out;
}

function findBestOrientation(tris, supportAngleDeg) {
  const sinT = Math.sin(supportAngleDeg * Math.PI / 180);
  const nTris = tris.length / 9;
  const step = Math.max(1, Math.floor(nTris / 20000));

  const cands = [
    { label: 'Supplied', deg: [0, 0, 0] },
    { label: 'X 180°', deg: [180, 0, 0] },
    { label: 'X +90°', deg: [90, 0, 0] },
    { label: 'X -90°', deg: [-90, 0, 0] },
    { label: 'Y +90°', deg: [0, 90, 0] },
    { label: 'Y -90°', deg: [0, -90, 0] },
  ];

  // Sample normals, areas, centers
  const nx = [], ny = [], nz = [], area = [], cz = [];
  for (let t = 0; t < nTris; t += step) {
    const i = t * 9;
    const ux = tris[i+3]-tris[i], uy = tris[i+4]-tris[i+1], uz = tris[i+5]-tris[i+2];
    const vx = tris[i+6]-tris[i], vy = tris[i+7]-tris[i+1], vz = tris[i+8]-tris[i+2];
    const cx = uy*vz - uz*vy, cy = uz*vx - ux*vz, czv = ux*vy - uy*vx;
    const len = Math.hypot(cx, cy, czv);
    if (len < 1e-8) continue;
    nx.push(cx/len); ny.push(cy/len); nz.push(czv/len);
    area.push(len * 0.5);
    cz.push((tris[i+2] + tris[i+5] + tris[i+8]) / 3);
  }
  const count = area.length;
  if (!count) return { label: 'Supplied', deg: [0, 0, 0] };

  let bestScore = Infinity, currOh = 0, bestOh = Infinity, best = cands[0];

  for (let cIdx = 0; cIdx < cands.length; cIdx++) {
    const c = cands[cIdx];
    const m = eulerMatrix(c.deg[0], c.deg[1], c.deg[2]);
    let minZ = Infinity, maxZ = -Infinity;
    const rz = new Float32Array(count);
    for (let k = 0; k < count; k++) {
      const z = m[6]*nx[k]*0 + m[7]*ny[k]*0 + 0; // dummy
      void z;
      const t = k * step * 9;
      const pzx = (tris[t]+tris[t+3]+tris[t+6])/3;
      const pzy = (tris[t+1]+tris[t+4]+tris[t+7])/3;
      const pzz = (tris[t+2]+tris[t+5]+tris[t+8])/3;
      const zVal = m[6]*pzx + m[7]*pzy + m[8]*pzz;
      rz[k] = zVal;
      if (zVal < minZ) minZ = zVal;
      if (zVal > maxZ) maxZ = zVal;
    }
    let ohArea = 0, ohPen = 0, bedArea = 0, totArea = 0;
    for (let k = 0; k < count; k++) {
      const rnz = m[6]*nx[k] + m[7]*ny[k] + m[8]*nz[k];
      const relZ = rz[k] - minZ;
      const a = area[k];
      totArea += a;
      if (relZ <= 0.45 && rnz < -0.5) bedArea += a;
      if (rnz < -sinT && relZ > 0.45) {
        const sev = Math.min(1, Math.max(0.1, (-rnz - sinT) / Math.max(0.05, 1 - sinT)));
        ohArea += a;
        ohPen += a * (1 + 2 * sev);
      }
    }
    const bedBonus = Math.min(bedArea / Math.max(1, totArea), 0.35) * totArea * 0.45;
    const score = ohPen - bedBonus + (maxZ - minZ) * 0.05;
    if (cIdx === 0) currOh = ohArea;
    if (score < bestScore) { bestScore = score; bestOh = ohArea; best = c; }
  }

  if (best.label !== 'Supplied' && currOh > 2.0 && bestOh < currOh * 0.85) {
    return best;
  }
  return cands[0];
}

function analyzeComponent(comp, cfg, onStage) {
  let tris = seatOnPlate(comp.tris);
  let orientationUsed = 'Supplied';

  if (cfg.autoLayFlat) {
    if (onStage) onStage('Finding optimal print orientation…', 0.15);
    const best = findBestOrientation(tris, cfg.supportAngle);
    if (best.label !== 'Supplied') {
      tris = seatOnPlate(rotateTris(tris, best.deg));
      orientationUsed = `Auto-Laid Flat (${best.label})`;
    }
  }

  if (onStage) onStage('Computing volume & overhangs…', 0.35);
  const b = computeBounds(tris);
  const nTris = tris.length / 9;
  const sinT = Math.sin(cfg.supportAngle * Math.PI / 180);

  let volumeMm3 = 0, overhangArea = 0, bedArea = 0;
  for (let t = 0; t < nTris; t++) {
    const i = t * 9;
    const x0 = tris[i], y0 = tris[i+1], z0 = tris[i+2];
    const x1 = tris[i+3], y1 = tris[i+4], z1 = tris[i+5];
    const x2 = tris[i+6], y2 = tris[i+7], z2 = tris[i+8];
    // Signed tetrahedron volume
    volumeMm3 += (x0*(y1*z2 - y2*z1) - y0*(x1*z2 - x2*z1) + z0*(x1*y2 - x2*y1)) / 6.0;

    const ux = x1-x0, uy = y1-y0, uz = z1-z0;
    const vx = x2-x0, vy = y2-y0, vz = z2-z0;
    const cx = uy*vz - uz*vy, cy = uz*vx - ux*vz, cz = ux*vy - uy*vx;
    const len = Math.hypot(cx, cy, cz);
    if (len < 1e-8) continue;
    const nrz = cz / len;
    const a = len * 0.5;
    const avgZ = (z0 + z1 + z2) / 3;
    const minZ = Math.min(z0, z1, z2);
    if (minZ <= 0.4 && nrz < -0.5) bedArea += a;
    if (nrz < -sinT && avgZ > 0.55) overhangArea += a;
  }
  volumeMm3 = Math.abs(volumeMm3);

  // Layer-by-layer adaptive voxel overhang & support column simulation
  if (onStage) onStage('Simulating layers & support columns…', 0.62);
  const maxDim = Math.max(b.dx, b.dy, 1);
  const cellXY = Math.max(0.55, maxDim / 110);
  const gx = Math.min(120, Math.max(8, Math.ceil(b.dx / cellXY) + 2));
  const gy = Math.min(120, Math.max(8, Math.ceil(b.dy / cellXY) + 2));
  const layerStep = Math.max(cfg.layerHeight * 2.0, b.dz / 85, 0.32);
  const gz = Math.min(95, Math.max(4, Math.ceil(b.dz / layerStep) + 1));

  const grid = new Uint8Array(gx * gy * gz);
  const ohGrid = new Uint8Array(gx * gy * gz);
  const supGrid = new Uint8Array(gx * gy * gz);
  const idx3 = (x, y, z) => (z * gy + y) * gx + x;

  // Rasterize triangle surface samples into `grid` and ONLY true downward-facing overhangs into `ohGrid`.
  // Separating `ohGrid` prevents hollow-interior upward dome/forehead triangles from triggering false supports!
  for (let t = 0; t < nTris; t++) {
    const i = t * 9;
    const x0 = tris[i], y0 = tris[i+1], z0 = tris[i+2];
    const x1 = tris[i+3], y1 = tris[i+4], z1 = tris[i+5];
    const x2 = tris[i+6], y2 = tris[i+7], z2 = tris[i+8];

    const ux = x1-x0, uy = y1-y0, uz = z1-z0;
    const vx = x2-x0, vy = y2-y0, vz = z2-z0;
    const cx = uy*vz - uz*vy, cy = uz*vx - ux*vz, cz = ux*vy - uy*vx;
    const nLen = Math.hypot(cx, cy, cz);
    const nrz = nLen > 1e-8 ? cz / nLen : 0;
    const avgZ = (z0 + z1 + z2) / 3;
    const isOverhang = nrz < -sinT && avgZ > Math.max(0.6, layerStep * 1.5);

    const e1 = Math.hypot(ux, uy, uz);
    const e2 = Math.hypot(vx, vy, vz);
    const nS = Math.min(6, Math.max(1, Math.ceil(Math.max(e1, e2) / cellXY)));
    for (let a = 0; a <= nS; a++) {
      const u = a / nS;
      for (let c = 0; c <= nS - a; c++) {
        const v = c / nS;
        const w = 1 - u - v;
        const px = w*x0 + u*x1 + v*x2 - b.minX;
        const py = w*y0 + u*y1 + v*y2 - b.minY;
        const pz = w*z0 + u*z1 + v*z2;
        const ix = Math.min(gx - 1, Math.max(0, Math.floor(px / cellXY)));
        const iy = Math.min(gy - 1, Math.max(0, Math.floor(py / cellXY)));
        const iz = Math.min(gz - 1, Math.max(0, Math.floor(pz / layerStep)));
        const k = idx3(ix, iy, iz);
        grid[k] = 1;
        if (isOverhang) ohGrid[k] = 1;
      }
    }
  }

  // Allowed lateral overhang reach per layer step
  const reach = Math.max(1, Math.ceil((layerStep * Math.tan(cfg.supportAngle * Math.PI / 180)) / cellXY));
  let supportCells = 0;
  let overhangHits = 0;
  const supSegs = [];

  // Only inspect true downward-facing overhang cells (`ohGrid`) above the build plate.
  // If a cell has no model surface below it within `reach`, drop a vertical orange support column.
  for (let z = 2; z < gz; z++) {
    for (let y = 0; y < gy; y++) {
      for (let x = 0; x < gx; x++) {
        const cur = idx3(x, y, z);
        if (!ohGrid[cur]) continue;
        // Require a local overhang cluster (ignore isolated 1-cell micro-bevel noise)
        let neighborOh = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= gy) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            if (xx < 0 || xx >= gx) continue;
            if (ohGrid[idx3(xx, yy, z)]) neighborOh++;
          }
        }
        if (neighborOh < 3) continue;

        let ok = false;
        const zLo = Math.max(0, z - 2);
        for (let zz = z - 1; zz >= zLo && !ok; zz--) {
          for (let dy = -reach; dy <= reach && !ok; dy++) {
            const yy = y + dy;
            if (yy < 0 || yy >= gy) continue;
            for (let dx = -reach; dx <= reach; dx++) {
              const xx = x + dx;
              if (xx < 0 || xx >= gx) continue;
              if (grid[idx3(xx, yy, zz)]) { ok = true; break; }
            }
          }
        }
        if (!ok) {
          overhangHits++;
          let zBot = z - 1;
          while (zBot >= 0 && !grid[idx3(x, y, zBot)]) {
            supGrid[idx3(x, y, zBot)] = 1;
            supportCells++;
            zBot--;
          }
          if (supSegs.length < 18000) {
            const wx = b.minX + (x + 0.5) * cellXY;
            const wy = b.minY + (y + 0.5) * cellXY;
            const wzTop = z * layerStep;
            const wzBot = Math.max(0, (zBot + 1) * layerStep);
            supSegs.push(wx, wy, wzBot, wx, wy, wzTop);
          }
        }
      }
    }
  }

  // Side projection (use wider horizontal axis X or Y) for crisp blue/orange cards
  const useX = b.dx >= b.dy;
  const pW = useX ? gx : gy;
  const pH = gz;
  const modelProj = new Uint8Array(pW * pH);
  const supProj = new Uint8Array(pW * pH);
  for (let z = 0; z < gz; z++) {
    for (let y = 0; y < gy; y++) {
      for (let x = 0; x < gx; x++) {
        const k = idx3(x, y, z);
        const u = useX ? x : y;
        if (grid[k]) modelProj[z * pW + u] = 1;
        if (supGrid[k]) supProj[z * pW + u] = 1;
      }
    }
  }

  // Convert to compact run-length rectangles for ultra-fast SVG/PNG rendering
  function toRuns(mask, w, h) {
    const runs = [];
    for (let z = 0; z < h; z++) {
      let start = -1;
      for (let u = 0; u <= w; u++) {
        const on = u < w && mask[z * w + u];
        if (on && start === -1) start = u;
        else if (!on && start !== -1) { runs.push(start, z, u - start); start = -1; }
      }
    }
    return runs;
  }

  // Filament & time estimate
  const density = MATERIAL_DENSITY[cfg.materialType] || 1.24;
  const infillFrac = Math.max(0.05, Math.min(1, cfg.infillDensity / 100));
  const effVolMm3 = volumeMm3 * (0.35 + 0.65 * infillFrac);
  const filWeightG = (effVolMm3 / 1000) * density;
  const supVolMm3 = supportCells * cellXY * cellXY * layerStep * 0.22;
  const supWeightG = (supVolMm3 / 1000) * density;
  const filArea = Math.PI * (1.75 * 0.5) ** 2;
  const filLengthM = effVolMm3 / filArea / 1000;
  // Rough volumetric print-rate estimate (~6 mm³/s effective average)
  const estPrintTimeSec = Math.max(120, (effVolMm3 + supVolMm3) / 6.0);

  // Pack full-resolution WebGL buffers up to 350k triangles (zero Swiss-cheese holes!)
  if (onStage) onStage('Preparing 3D WebGL preview…', 0.90);
  const maxWebTris = 350000;
  const wStep = Math.max(1, Math.floor(nTris / maxWebTris));
  const outCount = Math.ceil(nTris / wStep);
  const posArr = new Float32Array(outCount * 9);
  const nrmArr = new Float32Array(outCount * 9);
  let p = 0;
  for (let t = 0; t < nTris; t += wStep) {
    const i = t * 9;
    const x0 = tris[i], y0 = tris[i+1], z0 = tris[i+2];
    const x1 = tris[i+3], y1 = tris[i+4], z1 = tris[i+5];
    const x2 = tris[i+6], y2 = tris[i+7], z2 = tris[i+8];
    posArr[p]   = x0; posArr[p+1] = y0; posArr[p+2] = z0;
    posArr[p+3] = x1; posArr[p+4] = y1; posArr[p+5] = z1;
    posArr[p+6] = x2; posArr[p+7] = y2; posArr[p+8] = z2;
    const cx = (y1-y0)*(z2-z0) - (z1-z0)*(y2-y0);
    const cy = (z1-z0)*(x2-x0) - (x1-x0)*(z2-z0);
    const cz = (x1-x0)*(y2-y0) - (y1-y0)*(x2-x0);
    const len = Math.hypot(cx, cy, cz) || 1;
    const nxv = cx/len, nyv = cy/len, nzv = cz/len;
    nrmArr[p]   = nxv; nrmArr[p+1] = nyv; nrmArr[p+2] = nzv;
    nrmArr[p+3] = nxv; nrmArr[p+4] = nyv; nrmArr[p+5] = nzv;
    nrmArr[p+6] = nxv; nrmArr[p+7] = nyv; nrmArr[p+8] = nzv;
    p += 9;
  }

  const supportDetected = overhangHits >= 6 && supWeightG >= 0.05;

  return {
    displayName: comp.displayName,
    status: supportDetected ? 'FAIL' : 'PASS',
    orientationUsed,
    dimsMm: [Math.round(b.dx * 10) / 10, Math.round(b.dy * 10) / 10, Math.round(b.dz * 10) / 10],
    printTimeSec: estPrintTimeSec,
    layerCount: Math.ceil(b.dz / cfg.layerHeight),
    filamentLengthM: Math.round(filLengthM * 100) / 100,
    filamentWeightG: Math.round(filWeightG * 10) / 10,
    supportCount: supportDetected ? overhangHits : 0,
    supportWeightG: supportDetected ? Math.round(supWeightG * 100) / 100 : 0,
    overhangAreaMm2: Math.round(overhangArea * 10) / 10,
    bedContactAreaMm2: Math.round(bedArea * 10) / 10,
    colors: comp.colors || [],
    projW: pW,
    projH: pH,
    modelRuns: toRuns(modelProj, pW, pH),
    supRuns: supportDetected ? toRuns(supProj, pW, pH) : [],
    posArr: posArr.subarray(0, p),
    nrmArr: nrmArr.subarray(0, p),
    supArr: supportDetected ? new Float32Array(supSegs) : new Float32Array(0),
    triCount: nTris,
  };
}
