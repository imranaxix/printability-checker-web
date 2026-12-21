/**
 * Zero-dependency browser STL (binary & ASCII) and multicolor 3MF parser.
 * Uses ZIP central directory parsing + native DecompressionStream('deflate-raw').
 */

const UNIT_TO_MM = {
  millimeter: 1.0,
  centimeter: 10.0,
  meter: 1000.0,
  inch: 25.4,
  foot: 304.8,
  micron: 0.001,
};

function cleanPartName(raw) {
  let s = (raw || 'Component').trim();
  if (s.includes('|')) s = s.split('|')[0].trim();
  s = s.replace(/^\d+[\.\-\s]+/, '').trim();
  return s || raw || 'Component';
}

function normalizeHex(c) {
  if (!c) return '#216182';
  let s = c.trim();
  if (!s.startsWith('#')) s = '#' + s;
  if (s.length === 9) return s.slice(0, 7).toUpperCase();
  return s.toUpperCase();
}

function parseStlBuffer(buf, fileName) {
  const baseName = cleanPartName(fileName.replace(/\.stl$/i, ''));
  const dv = new DataView(buf);
  let tris = null;

  if (buf.byteLength >= 84) {
    const nTris = dv.getUint32(80, true);
    if (84 + nTris * 50 === buf.byteLength && nTris > 0) {
      tris = new Float32Array(nTris * 9);
      let off = 84;
      let dst = 0;
      for (let i = 0; i < nTris; i++) {
        off += 12; // skip normal
        for (let k = 0; k < 9; k++) {
          tris[dst++] = dv.getFloat32(off, true);
          off += 4;
        }
        off += 2; // attr
      }
    }
  }

  if (!tris) {
    // ASCII STL fallback
    const text = new TextDecoder('utf-8').decode(buf);
    const verts = [];
    const re = /vertex\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      verts.push(parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3]));
    }
    const usable = Math.floor(verts.length / 9) * 9;
    tris = new Float32Array(verts.slice(0, usable));
  }

  return [{ displayName: baseName, tris, colors: [], format: 'STL' }];
}

async function inflateRaw(bytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser does not support DecompressionStream for .3mf files.');
  }
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  writer.write(bytes);
  writer.close();
  const ab = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(ab);
}

async function readZipEntries(buf) {
  const bytes = new Uint8Array(buf);
  const dv = new DataView(buf);

  // Locate End of Central Directory (EOCD) signature 0x06054b50
  let eocd = -1;
  const minPos = Math.max(0, bytes.length - 65558);
  for (let i = bytes.length - 22; i >= minPos; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1) throw new Error('Invalid 3MF archive (missing ZIP EOCD).');

  const cdCount = dv.getUint16(eocd + 10, true);
  const cdOffset = dv.getUint32(eocd + 16, true);

  const entries = {};
  const td = new TextDecoder('utf-8');
  let ptr = cdOffset;
  for (let i = 0; i < cdCount; i++) {
    if (dv.getUint32(ptr, true) !== 0x02014b50) break;
    const method = dv.getUint16(ptr + 10, true);
    const compSize = dv.getUint32(ptr + 20, true);
    const nameLen = dv.getUint16(ptr + 28, true);
    const extraLen = dv.getUint16(ptr + 30, true);
    const commentLen = dv.getUint16(ptr + 32, true);
    const localOff = dv.getUint32(ptr + 42, true);
    const name = td.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    entries[name] = { method, compSize, localOff };
  }

  async function extractText(name) {
    const e = entries[name];
    if (!e) return null;
    const lNameLen = dv.getUint16(e.localOff + 26, true);
    const lExtraLen = dv.getUint16(e.localOff + 28, true);
    const dataStart = e.localOff + 30 + lNameLen + lExtraLen;
    const slice = bytes.subarray(dataStart, dataStart + e.compSize);
    let raw;
    if (e.method === 0) raw = slice;
    else if (e.method === 8) raw = await inflateRaw(slice);
    else throw new Error(`Unsupported ZIP compression method (${e.method}) in 3MF.`);
    return td.decode(raw);
  }

  return { names: Object.keys(entries), extractText };
}

function parse3mfTransform(attr) {
  const m = [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1];
  if (!attr) return m;
  const v = attr.trim().split(/\s+/).map(Number);
  if (v.length !== 12) return m;
  return [
    v[0], v[1], v[2], 0,
    v[3], v[4], v[5], 0,
    v[6], v[7], v[8], 0,
    v[9], v[10], v[11], 1,
  ];
}

function mulMat4(a, b) {
  const o = new Array(16).fill(0);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      o[r * 4 + c] =
        a[r * 4 + 0] * b[0 * 4 + c] +
        a[r * 4 + 1] * b[1 * 4 + c] +
        a[r * 4 + 2] * b[2 * 4 + c] +
        a[r * 4 + 3] * b[3 * 4 + c];
    }
  }
  return o;
}

function transformTris(tris, m) {
  const out = new Float32Array(tris.length);
  for (let i = 0; i < tris.length; i += 3) {
    const x = tris[i], y = tris[i + 1], z = tris[i + 2];
    out[i]     = x * m[0] + y * m[4] + z * m[8]  + m[12];
    out[i + 1] = x * m[1] + y * m[5] + z * m[9]  + m[13];
    out[i + 2] = x * m[2] + y * m[6] + z * m[10] + m[14];
  }
  return out;
}

function getAttr(tagStr, name) {
  const re = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i');
  const m = re.exec(tagStr);
  return m ? m[1] : null;
}

async function parse3mfBuffer(buf, fileName) {
  const zip = await readZipEntries(buf);
  let modelName = zip.names.find(n => n.toLowerCase().includes('3d/') && n.toLowerCase().endsWith('.model'));
  if (!modelName) modelName = zip.names.find(n => n.toLowerCase().endsWith('.model'));
  if (!modelName) throw new Error('No .model XML found in 3MF archive.');

  const xml = await zip.extractText(modelName);
  const baseName = cleanPartName(fileName.replace(/\.3mf$/i, ''));

  const modelTagMatch = /<model\b[^>]*>/i.exec(xml);
  const unitName = ((modelTagMatch && getAttr(modelTagMatch[0], 'unit')) || 'millimeter').toLowerCase();
  const unitScale = UNIT_TO_MM[unitName] || 1.0;

  // Parse <basematerials> and <m:colorgroup>
  const matGroups = {};
  const bmRe = /<(?:[a-z0-9_]+:)?(basematerials|colorgroup)\b([^>]*)>([\s\S]*?)<\/(?:[a-z0-9_]+:)?\1>/gi;
  let bm;
  while ((bm = bmRe.exec(xml)) !== null) {
    const gid = getAttr(bm[2], 'id');
    const body = bm[3];
    const items = [];
    const itemRe = /<(?:[a-z0-9_]+:)?(base|color)\b([^>]*)\/?\s*>/gi;
    let im;
    while ((im = itemRe.exec(body)) !== null) {
      const name = getAttr(im[2], 'name') || `Color ${items.length + 1}`;
      const hex = normalizeHex(getAttr(im[2], 'displaycolor') || getAttr(im[2], 'color'));
      items.push({ name, hex });
    }
    if (gid) matGroups[gid] = items;
  }

  // Parse <object> blocks using fast regex scans (works inside Web Workers where DOMParser is unavailable)
  const objects = {};
  const objRe = /<object\b([^>]*)>([\s\S]*?)<\/object>/gi;
  let om;
  while ((om = objRe.exec(xml)) !== null) {
    const attrs = om[1];
    const body = om[2];
    const id = getAttr(attrs, 'id');
    if (!id) continue;
    const name = getAttr(attrs, 'name') || `${baseName} ${id}`;
    const objPid = getAttr(attrs, 'pid');
    const objPidx = getAttr(attrs, 'pindex');

    const verts = [];
    const vRe = /<vertex\b[^>]*?x="([^"]+)"[^>]*?y="([^"]+)"[^>]*?z="([^"]+)"/gi;
    let vm;
    while ((vm = vRe.exec(body)) !== null) {
      verts.push(parseFloat(vm[1]) * unitScale, parseFloat(vm[2]) * unitScale, parseFloat(vm[3]) * unitScale);
    }

    const colorCounts = {};
    const triCoords = [];
    const tRe = /<triangle\b([^>]*)\/?\s*>/gi;
    let tm;
    while ((tm = tRe.exec(body)) !== null) {
      const ta = tm[1];
      const v1 = parseInt(getAttr(ta, 'v1'), 10);
      const v2 = parseInt(getAttr(ta, 'v2'), 10);
      const v3 = parseInt(getAttr(ta, 'v3'), 10);
      if (isNaN(v1) || isNaN(v2) || isNaN(v3)) continue;
      triCoords.push(
        verts[v1*3], verts[v1*3+1], verts[v1*3+2],
        verts[v2*3], verts[v2*3+1], verts[v2*3+2],
        verts[v3*3], verts[v3*3+1], verts[v3*3+2]
      );
      const pid = getAttr(ta, 'pid') || objPid;
      const pidx = getAttr(ta, 'p1') || objPidx;
      if (pid !== null && pidx !== null) {
        const key = `${pid}:${pidx}`;
        colorCounts[key] = (colorCounts[key] || 0) + 1;
      }
    }

    const components = [];
    const cRe = /<component\b([^>]*)\/?\s*>/gi;
    let cm;
    while ((cm = cRe.exec(body)) !== null) {
      const cid = getAttr(cm[1], 'objectid');
      if (cid) {
        const xform = parse3mfTransform(getAttr(cm[1], 'transform'));
        xform[12] *= unitScale; xform[13] *= unitScale; xform[14] *= unitScale;
        components.push({ id: cid, xform });
      }
    }

    objects[id] = {
      name,
      tris: new Float32Array(triCoords),
      colorCounts,
      components,
    };
  }

  // Parse <build><item>
  const buildItems = [];
  const iRe = /<item\b([^>]*)\/?\s*>/gi;
  let bi;
  while ((bi = iRe.exec(xml)) !== null) {
    const oid = getAttr(bi[1], 'objectid');
    if (oid) {
      const xform = parse3mfTransform(getAttr(bi[1], 'transform'));
      xform[12] *= unitScale; xform[13] *= unitScale; xform[14] *= unitScale;
      buildItems.push({ id: oid, xform });
    }
  }
  if (!buildItems.length) {
    for (const oid of Object.keys(objects)) {
      buildItems.push({ id: oid, xform: parse3mfTransform(null) });
    }
  }

  function gather(oid, xf) {
    const obj = objects[oid];
    if (!obj) return { chunks: [], counts: {} };
    const chunks = [];
    const counts = {};
    if (obj.tris.length > 0) {
      chunks.push(transformTris(obj.tris, xf));
      for (const [k, v] of Object.entries(obj.colorCounts)) counts[k] = (counts[k] || 0) + v;
    }
    for (const c of obj.components) {
      const sub = gather(c.id, mulMat4(c.xform, xf));
      chunks.push(...sub.chunks);
      for (const [k, v] of Object.entries(sub.counts)) counts[k] = (counts[k] || 0) + v;
    }
    return { chunks, counts };
  }

  const results = [];
  for (const item of buildItems) {
    const { chunks, counts } = gather(item.id, item.xform);
    if (!chunks.length) continue;
    let totalLen = 0;
    for (const ch of chunks) totalLen += ch.length;
    const merged = new Float32Array(totalLen);
    let offset = 0;
    for (const ch of chunks) { merged.set(ch, offset); offset += ch.length; }

    const totalTris = Math.max(1, totalLen / 9);
    const colors = Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .map(([k, cnt]) => {
        const [pid, pidxStr] = k.split(':');
        const pidx = parseInt(pidxStr, 10);
        const grp = matGroups[pid] || [];
        const info = grp[pidx] || { name: `Color ${pidx + 1}`, hex: '#216182' };
        return { name: info.name, hex: info.hex, pct: Math.round((cnt / totalTris) * 1000) / 10 };
      });

    results.push({
      displayName: cleanPartName((objects[item.id] && objects[item.id].name) || baseName),
      tris: merged,
      colors,
      format: '3MF',
    });
  }
  return results;
}
