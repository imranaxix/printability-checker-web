/**
 * Web Worker running STL / 3MF parsing and layer-by-layer support analysis off the UI thread.
 */
importScripts('parsers.js', 'slicer.js');

self.onmessage = async (ev) => {
  const { files, cfg } = ev.data;
  const t0 = performance.now();
  try {
    const components = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      self.postMessage({
        type: 'progress',
        pct: Math.round((i / Math.max(1, files.length)) * 18),
        stage: `Parsing ${f.name}…`,
        detail: `File ${i + 1}/${files.length}`,
      });
      const buf = await f.arrayBuffer();
      const parsed = f.name.toLowerCase().endsWith('.3mf')
        ? await parse3mfBuffer(buf, f.name)
        : parseStlBuffer(buf, f.name);
      components.push(...parsed);
    }

    if (!components.length) {
      throw new Error('No printable mesh geometry found in the selected file(s).');
    }

    const parts = [];
    const transfers = [];
    let totalTime = 0, totalFil = 0, totalSup = 0;

    for (let i = 0; i < components.length; i++) {
      const comp = components[i];
      const basePct = 18 + (i / components.length) * 80;
      const span = 80 / components.length;

      const res = analyzeComponent(comp, cfg, (stage, frac) => {
        self.postMessage({
          type: 'progress',
          pct: Math.round(basePct + frac * span),
          stage: `Analyzing ${i + 1}/${components.length}: ${comp.displayName} — ${stage}`,
          detail: `Part ${i + 1}/${components.length}`,
        });
      });

      res.index = i + 1;
      parts.push(res);
      transfers.push(res.posArr.buffer, res.nrmArr.buffer, res.supArr.buffer);
      totalTime += res.printTimeSec;
      totalFil += res.filamentWeightG;
      totalSup += res.supportWeightG;
    }

    const supParts = parts.filter(p => p.status === 'FAIL').length;
    self.postMessage(
      {
        type: 'done',
        result: {
          title: cfg.reportTitle || files[0].name.replace(/\.(stl|3mf)$/i, ''),
          materialType: cfg.materialType,
          nozzleSize: cfg.nozzleSize,
          layerHeight: cfg.layerHeight,
          supportAngle: cfg.supportAngle,
          autoLayFlat: cfg.autoLayFlat,
          elapsedSec: Math.round((performance.now() - t0) / 100) / 10,
          totalPrintTimeSec: totalTime,
          totalFilamentG: Math.round(totalFil * 10) / 10,
          totalSupportG: Math.round(totalSup * 100) / 100,
          overallStatus: supParts > 0 ? 'FAIL' : 'PASS',
          overallMessage:
            supParts > 0
              ? `${supParts}/${parts.length} part(s) need supports (browser layer simulation). Physical testing still required.`
              : `No unsupported islands detected on any of the ${parts.length} part(s). Physical print testing is still required.`,
          parts,
        },
      },
      transfers
    );
  } catch (err) {
    self.postMessage({ type: 'error', error: err.message || String(err) });
  }
};
