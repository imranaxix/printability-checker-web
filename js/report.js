/**
 * Client-side SVG projection builder + PNG & HTML Support Check report generator.
 * Runs 100% in the browser using HTML5 <canvas> and Blob downloads.
 */

function formatDuration(sec) {
  const s = Math.max(0, Math.round(sec || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m`;
  return `${s}s`;
}

function buildCardSvg(part, width = 340, height = 165) {
  const padX = 14, padTop = 10, padBot = 14;
  const plateY = height - padBot;
  const pw = Math.max(1, part.projW || 1);
  const ph = Math.max(1, part.projH || 1);
  const scale = Math.min((width - 2 * padX) / pw, (plateY - padTop - 2) / ph);
  const xOff = padX + ((width - 2 * padX) - pw * scale) * 0.5;

  const runsToPath = (runs) => {
    let d = '';
    for (let i = 0; i < runs.length; i += 3) {
      const u = runs[i], z = runs[i + 1], len = runs[i + 2];
      const x = xOff + u * scale;
      const y = plateY - 1 - (z + 1) * scale;
      const w = Math.max(0.9, len * scale);
      const h = Math.max(1.0, scale + 0.35);
      d += `M${x.toFixed(1)},${y.toFixed(1)}h${w.toFixed(1)}v${h.toFixed(1)}h-${w.toFixed(1)}z`;
    }
    return d;
  };

  const supD = runsToPath(part.supRuns || []);
  const modD = runsToPath(part.modelRuns || []);

  return [
    `<svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" xmlns="http://www.w3.org/2000/svg">`,
    `<line x1="${padX}" y1="${plateY}" x2="${width - padX}" y2="${plateY}" stroke="#9fb1be" stroke-width="1.5"/>`,
    supD ? `<path d="${supD}" fill="#f27420"/>` : '',
    modD ? `<path d="${modD}" fill="#216182"/>` : '',
    `</svg>`,
  ].join('\n');
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadPngReport(result) {
  const parts = result.parts;
  const rows = [];
  const reg = [], wide = [];
  for (const p of parts) {
    const w = Math.max(p.dimsMm[0], p.dimsMm[1], 1);
    const h = Math.max(p.dimsMm[2], 1);
    if (w / h >= 3.2) wide.push(p); else reg.push(p);
  }
  let i = 0;
  while (i < reg.length) {
    const rem = reg.length - i;
    if (i === 0 && rem >= 6) { rows.push(reg.slice(i, i + 2)); i += 2; }
    else if (rem >= 4) { rows.push(reg.slice(i, i + 4)); i += 4; }
    else { rows.push(reg.slice(i, i + rem)); i += rem; }
  }
  for (const wp of wide) rows.push([wp]);

  const W = 1280, M = 34, headerH = 136, footerH = 46, rgap = 16, cgap = 16;
  const rheights = rows.map(r => (r.length === 1 ? 205 : r.length === 2 ? 255 : 235));
  const H = headerH + rheights.reduce((a, b) => a + b, 0) + Math.max(0, rows.length - 1) * rgap + footerH + 24;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#edf2f6';
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = '#112a3c';
  ctx.font = 'bold 30px -apple-system, Segoe UI, Roboto, sans-serif';
  ctx.fillText(`${result.title}   /   Support check`, M, 48);

  ctx.fillStyle = '#3a5263';
  ctx.font = '15px -apple-system, Segoe UI, Roboto, sans-serif';
  const orientNote = result.autoLayFlat ? 'Auto-laid flat (optimized)' : 'Supplied orientations';
  ctx.fillText(
    `Browser Layer Simulation  •  ${result.nozzleSize} mm nozzle  •  ${result.layerHeight} mm layers  •  ${result.supportAngle}° support angle  •  ${orientNote}`,
    M, 78
  );

  ctx.fillStyle = '#112a3c';
  ctx.font = 'bold 16px -apple-system, Segoe UI, Roboto, sans-serif';
  const anySup = parts.some(p => p.status === 'FAIL');
  ctx.fillText(
    anySup
      ? 'Blue shows the model. Orange shows where supports are recommended during the diagnostic slice.'
      : `No unsupported islands detected on any of the ${parts.length} part(s). Physical print testing is still required.`,
    M, 110
  );

  let y = headerH;
  for (let ri = 0; ri < rows.length; ri++) {
    const row = rows[ri], rh = rheights[ri], nc = row.length;
    const cw = Math.floor((W - 2 * M - (nc - 1) * cgap) / nc);
    for (let ci = 0; ci < nc; ci++) {
      const p = row[ci];
      const x = M + ci * (cw + cgap);
      drawRoundedRect(ctx, x, y, cw, rh, 12);
      ctx.fillStyle = '#ffffff';
      ctx.fill();

      ctx.fillStyle = '#445c6c';
      ctx.font = 'bold 15px -apple-system, Segoe UI, Roboto, sans-serif';
      ctx.fillText(String(p.index).padStart(2, '0'), x + 14, y + 26);
      ctx.fillStyle = '#112a3c';
      ctx.fillText(p.displayName.slice(0, 26), x + 44, y + 26);

      ctx.beginPath();
      ctx.arc(x + cw - 18, y + 20, 6, 0, Math.PI * 2);
      ctx.fillStyle = p.status === 'PASS' ? '#229a58' : '#d93838';
      ctx.fill();

      // Draw blue/orange projection
      const padX = 16, padTop = 44, plateY = y + rh - 34;
      const availW = cw - 2 * padX, availH = plateY - (y + padTop) - 2;
      const scale = Math.min(availW / Math.max(1, p.projW), availH / Math.max(1, p.projH));
      const xOff = x + padX + (availW - p.projW * scale) * 0.5;

      ctx.fillStyle = '#9fb1be';
      ctx.fillRect(x + padX, plateY, availW, 2);

      const drawRuns = (runs, color) => {
        ctx.fillStyle = color;
        for (let k = 0; k < runs.length; k += 3) {
          const u = runs[k], z = runs[k+1], len = runs[k+2];
          ctx.fillRect(xOff + u * scale, plateY - (z + 1) * scale, Math.max(1, len * scale), Math.max(1.2, scale + 0.35));
        }
      };
      drawRuns(p.supRuns || [], '#f27420');
      drawRuns(p.modelRuns || [], '#216182');

      ctx.fillStyle = '#5a6e7d';
      ctx.font = '12px -apple-system, Segoe UI, Roboto, sans-serif';
      const meta = `${formatDuration(p.printTimeSec)}  •  ${p.filamentWeightG}g${p.supportWeightG > 0 ? `  •  ${p.supportWeightG}g sup` : ''}`;
      ctx.fillText(meta, x + 14, y + rh - 12);
    }
    y += rh + rgap;
  }

  ctx.fillStyle = '#3a5263';
  ctx.font = '13px -apple-system, Segoe UI, Roboto, sans-serif';
  ctx.fillText(
    'Side projections at different scales. Simulated locally in browser — support suggestions are printer-dependent and need a physical test.',
    M, H - 18
  );

  canvas.toBlob(blob => {
    const safe = (result.title || 'model').replace(/[^\w\-]+/g, '_');
    triggerDownload(blob, `${safe}_Support_Check.png`);
  }, 'image/png');
}

function downloadHtmlReport(result) {
  const esc = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  const cards = result.parts.map(p => {
    const sw = (p.colors || []).map(c => `<span class="sw"><i style="background:${c.hex}"></i>${esc(c.name)} ${c.pct}%</span>`).join('');
    const svg = buildCardSvg(p, 340, 165);
    return `<div class="card"><div class="ch"><b>${String(p.index).padStart(2,'0')} ${esc(p.displayName)}</b>
      <span class="badge ${p.status.toLowerCase()}">${p.status === 'PASS' ? 'SUPPORT-FREE' : 'NEEDS SUPPORTS'}</span></div>
      ${svg}${sw ? `<div class="sws">${sw}</div>` : ''}
      <div class="cm">${formatDuration(p.printTimeSec)} • ${p.filamentWeightG}g ${esc(result.materialType)}${p.supportWeightG > 0 ? ` • ${p.supportWeightG}g sup` : ''} • ${esc(p.orientationUsed)}</div></div>`;
  }).join('');

  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/>
<title>${esc(result.title)} / Support check</title>
<style>body{margin:0;padding:28px;background:#edf2f6;color:#112a3c;font-family:-apple-system,Segoe UI,Roboto,sans-serif}
.wrap{max-width:1180px;margin:0 auto}h1{margin:0;font-size:28px}.sub{color:#3a5263;margin:6px 0 14px;font-size:14px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:14px}
.card{background:#fff;border-radius:12px;padding:12px 14px;box-shadow:0 1px 3px rgba(17,42,60,.08)}
.ch{display:flex;justify-content:space-between;align-items:center;font-size:14px;margin-bottom:6px}
.badge{padding:2px 8px;border-radius:999px;font-size:10px;font-weight:700;color:#fff}.pass{background:#229a58}.fail{background:#d93838}
.sws{display:flex;flex-wrap:wrap;gap:5px;justify-content:center;margin-top:4px}.sw{font-size:10.5px;display:inline-flex;align-items:center;gap:4px;color:#3a5263}
.sw i{width:9px;height:9px;border-radius:50%;display:inline-block;border:1px solid #9fb1be}
.cm{font-size:11.5px;color:#3a5263;text-align:center;margin-top:6px}.foot{margin-top:18px;font-size:12px;color:#3a5263}</style>
</head><body><div class="wrap"><h1>${esc(result.title)} / Support check</h1>
<div class="sub">Browser Layer Simulation • ${result.nozzleSize} mm nozzle • ${result.layerHeight} mm layers • ${result.supportAngle}° support angle</div>
<div class="grid">${cards}</div>
<div class="foot">Simulated locally in browser — physical print testing is still required.</div></div></body></html>`;

  const safe = (result.title || 'model').replace(/[^\w\-]+/g, '_');
  triggerDownload(new Blob([html], { type: 'text/html' }), `${safe}_Support_Check.html`);
}
