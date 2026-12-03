/**
 * ECHO-SAR 3B — Canlı Mini GP Grafikleri ve Tarama Sonu 0.5 m Akustik İletkenlik / Duyulabilirlik Haritası Raporu
 */
(function (global) {
  'use strict';

  const Sim = (global.EchoSar = global.EchoSar || {});

  /**
   * Sağ paneldeki canlı 24×24 (0.5 m) GP iletkenlik önizlemesi
   */
  function drawMiniGP(canvas, sector, session) {
    const ctx = canvas.getContext('2d');
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#080e19';
    ctx.fillRect(0, 0, W, H);

    if (!sector || !session) {
      ctx.fillStyle = '#64748b';
      ctx.font = '11px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Sektör seçildiğinde', W * 0.5, H * 0.46);
      ctx.fillText('canlı güncellenir', W * 0.5, H * 0.58);
      return;
    }

    const G = sector.gridN;
    const cw = W / G;
    const ch = H / G;
    const gp = session.gp;

    for (let gy = 0; gy < G; gy++) {
      for (let gx = 0; gx < G; gx++) {
        const idx = gy * G + gx;
        const py = H - (gy + 1) * ch;
        const px = gx * cw;
        ctx.fillStyle = Sim.conductivityColor(gp.mean[idx], 1.0);
        ctx.fillRect(px, py, cw + 0.6, ch + 0.6);
      }
    }

    // Sektör içi insan gürültüsü konumları
    for (const hp of sector.insideHumans || []) {
      const px = (hp.lx / sector.sizeX) * W;
      const py = H - (hp.ly / sector.sizeY) * H;
      ctx.fillStyle = '#fb7185';
      ctx.strokeStyle = '#080e19';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(px, py, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Ziyaret edilen noktalar
    for (const h of session.history) {
      const px = (h.node.lx / sector.sizeX) * W;
      const py = H - (h.node.ly / sector.sizeY) * H;
      ctx.fillStyle = h.mode === 'active_chirp' ? '#e879f9' : '#ffffff';
      ctx.beginPath();
      ctx.arc(px, py, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /**
   * Sağ paneldeki canlı Belirsizlik Azaltma Hızı eğrisi
   */
  function drawMiniUncertaintyCurve(canvas, session) {
    const ctx = canvas.getContext('2d');
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#080e19';
    ctx.fillRect(0, 0, W, H);

    const padL = 26, padR = 10, padT = 12, padB = 20;
    const pw = W - padL - padR;
    const ph = H - padT - padB;

    // Izgara çizgileri
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    for (let k = 0; k <= 4; k++) {
      const y = padT + (k / 4) * ph;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(W - padR, y);
      ctx.stroke();
    }

    ctx.fillStyle = '#64748b';
    ctx.font = '9px JetBrains Mono, monospace';
    ctx.textAlign = 'right';
    ctx.fillText('100%', padL - 3, padT + 4);
    ctx.fillText('50%', padL - 3, padT + ph * 0.5 + 3);
    ctx.fillText('0%', padL - 3, padT + ph + 3);

    if (!session || session.uncertaintyCurve.length < 1) return;

    const curve = session.uncertaintyCurve;
    const maxStep = Math.max(16, session.maxSteps);

    // Alan dolgusu
    ctx.beginPath();
    curve.forEach((pt, idx) => {
      const x = padL + (pt.step / maxStep) * pw;
      const y = padT + (1.0 - pt.uncertPct / 100.0) * ph;
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    const lastX = padL + (curve[curve.length - 1].step / maxStep) * pw;
    ctx.lineTo(lastX, padT + ph);
    ctx.lineTo(padL, padT + ph);
    ctx.closePath();
    ctx.fillStyle = 'rgba(34, 211, 238, 0.16)';
    ctx.fill();

    // Eğri çizgisi
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    curve.forEach((pt, idx) => {
      const x = padL + (pt.step / maxStep) * pw;
      const y = padT + (1.0 - pt.uncertPct / 100.0) * ph;
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }

  function prepareHiDpiCanvas(canvas, fallbackW, targetH) {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = Math.max(220, Math.round(rect.width || fallbackW));
    const H = Math.max(120, Math.round(targetH));
    if (canvas.width !== Math.floor(W * dpr) || canvas.height !== Math.floor(H * dpr)) {
      canvas.width = Math.floor(W * dpr);
      canvas.height = Math.floor(H * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    canvas._logicalW = W;
    canvas._logicalH = H;
    return { ctx, W, H };
  }

  /**
   * Bilineer enterpolasyonlu yüksek çözünürlüklü 12×12 m Akustik Harita Raporu Çizimi
   */
  function renderReportMainMap(canvas, reportData, layerMode, selectedSliceY) {
    const rect = canvas.getBoundingClientRect();
    const side = Math.max(240, Math.min(520, Math.round(rect.width || 520)));
    const { ctx, W, H } = prepareHiDpiCanvas(canvas, 520, side);
    const pad = W < 360 ? 26 : 34;
    canvas._pad = pad;
    const mapW = W - pad * 2;
    const mapH = H - pad * 2;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#070d18';
    ctx.fillRect(0, 0, W, H);

    const { sector, gp, summary, history } = reportData;
    const G = sector.gridN; // 24

    // Sürekli (enterpolasyonlu) 96×96 alt-hücre ısı haritası
    const SUB = 96;
    const cellW = mapW / SUB;
    const cellH = mapH / SUB;

    function sampleBilinear(arr, lx, ly) {
      const fx = Sim.clamp(lx / sector.res - 0.5, 0, G - 1.001);
      const fy = Sim.clamp(ly / sector.res - 0.5, 0, G - 1.001);
      const x0 = Math.floor(fx), y0 = Math.floor(fy);
      const x1 = Math.min(G - 1, x0 + 1), y1 = Math.min(G - 1, y0 + 1);
      const tx = fx - x0, ty = fy - y0;
      const v00 = arr[y0 * G + x0];
      const v10 = arr[y0 * G + x1];
      const v01 = arr[y1 * G + x0];
      const v11 = arr[y1 * G + x1];
      return (v00 * (1 - tx) + v10 * tx) * (1 - ty) + (v01 * (1 - tx) + v11 * tx) * ty;
    }

    const stdArr = new Float32Array(G * G);
    for (let i = 0; i < G * G; i++) stdArr[i] = gp.getStd(i);

    for (let sy = 0; sy < SUB; sy++) {
      const ly = ((sy + 0.5) / SUB) * sector.sizeY;
      const py = pad + mapH - (sy + 1) * cellH;
      for (let sx = 0; sx < SUB; sx++) {
        const lx = ((sx + 0.5) / SUB) * sector.sizeX;
        const px = pad + sx * cellW;

        const mu = sampleBilinear(gp.mean, lx, ly);
        const std = sampleBilinear(stdArr, lx, ly);

        if (layerMode === 'uncertainty') {
          ctx.fillStyle = Sim.uncertaintyColor(std, gp.priorStd, 1.0);
        } else if (layerMode === 'combined') {
          // USAR Karar Destek: yüksek iletkenlik ve düşük belirsizlik parlak yeşil/altın, sağır beton koyu lacivert
          const scoreDb = mu - std * 0.65;
          ctx.fillStyle = Sim.conductivityColor(scoreDb, 1.0);
        } else {
          ctx.fillStyle = Sim.conductivityColor(mu, 1.0);
        }
        ctx.fillRect(px, py, cellW + 0.7, cellH + 0.7);
      }
    }

    // Güvenlik katmanı tarafından maskelenen (>30° eğim veya <0.35m açıklık) düğümleri hafif taralı göster
    for (const nd of sector.nodes) {
      if (nd.safeStatic) continue;
      const px = pad + (nd.lx / sector.sizeX) * mapW;
      const py = pad + mapH - (nd.ly / sector.sizeY) * mapH;
      ctx.fillStyle = 'rgba(239, 68, 68, 0.24)';
      ctx.fillRect(px - mapW / 48, py - mapH / 48, mapW / 24, mapH / 24);
    }

    // 0.5 m ve 2.0 m koordinat ızgarası
    for (let m = 0; m <= 12; m += 2) {
      const x = pad + (m / 12) * mapW;
      const y = pad + mapH - (m / 12) * mapH;
      ctx.strokeStyle = m % 4 === 0 ? 'rgba(226, 232, 240, 0.22)' : 'rgba(226, 232, 240, 0.09)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, pad); ctx.lineTo(x, pad + mapH); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(pad, y); ctx.lineTo(pad + mapW, y); ctx.stroke();

      ctx.fillStyle = '#94a3b8';
      ctx.font = '10px JetBrains Mono, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${m}m`, x, pad + mapH + 15);
      ctx.textAlign = 'right';
      ctx.fillText(`${m}m`, pad - 6, y + 3);
    }

    // Eğik beton plaka konturları
    ctx.save();
    for (const s of sector.slabs) {
      const cx = pad + (s.cx / 12) * mapW;
      const cy = pad + mapH - (s.cy / 12) * mapH;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-s.yaw);
      ctx.strokeStyle = s.tiltDeg > 30 ? 'rgba(248, 113, 113, 0.65)' : 'rgba(226, 232, 240, 0.34)';
      ctx.lineWidth = 1.2;
      ctx.strokeRect((-s.w * 0.5 / 12) * mapW, (-s.d * 0.5 / 12) * mapH, (s.w / 12) * mapW, (s.d / 12) * mapH);
      ctx.restore();
    }
    ctx.restore();

    // Seçili Dikey Kesit Hattı (Kesikli Beyaz-Camgöbeği Çizgi)
    if (selectedSliceY != null) {
      const slicePy = pad + mapH - (selectedSliceY / 12.0) * mapH;
      ctx.save();
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = 'rgba(103, 232, 249, 0.85)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(pad, slicePy);
      ctx.lineTo(pad + mapW, slicePy);
      ctx.stroke();
      ctx.restore();
    }

    // İHA Ziyaret Yörüngesi ve Dur-Dinle Ölçüm Noktaları
    if (history && history.length > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      history.forEach((h, idx) => {
        const px = pad + (h.node.lx / 12) * mapW;
        const py = pad + mapH - (h.node.ly / 12) * mapH;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.restore();

      history.forEach(h => {
        const px = pad + (h.node.lx / 12) * mapW;
        const py = pad + mapH - (h.node.ly / 12) * mapH;
        ctx.fillStyle =
          h.mode === 'active_chirp' ? '#c084fc' : h.mode === 'long_passive' ? '#34d399' : '#38bdf8';
        ctx.strokeStyle = '#09101d';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(px, py, 4.0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });
    }

    // Elenen Sahte Yankı Odakları (Turuncu ✕)
    for (const tr of sector.echoTraps) {
      if (!tr.rejected) continue;
      const px = pad + (tr.x / 12) * mapW;
      const py = pad + mapH - (tr.y / 12) * mapH;
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(px - 6, py - 6); ctx.lineTo(px + 6, py + 6);
      ctx.moveTo(px + 6, py - 6); ctx.lineTo(px - 6, py + 6);
      ctx.stroke();
    }

    // Sektör İçi Gürültü Yapan İnsanlar (Konum + 0.75 m Güvenlik Halkası + Akustik Etki Çemberi)
    if (sector.insideHumans && sector.insideHumans.length > 0) {
      for (const hp of sector.insideHumans) {
        const px = pad + (hp.lx / 12) * mapW;
        const py = pad + mapH - (hp.ly / 12) * mapH;
        const safeR = (0.75 / 12) * mapW;
        const noiseR = (2.6 / 12) * mapW;

        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = 'rgba(251, 113, 133, 0.45)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(px, py, noiseR, 0, Math.PI * 2);
        ctx.stroke();

        ctx.setLineDash([2, 2]);
        ctx.fillStyle = 'rgba(244, 63, 94, 0.22)';
        ctx.strokeStyle = 'rgba(251, 113, 133, 0.9)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(px, py, safeR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        // İnsan ikonu noktası
        ctx.fillStyle = '#fb7185';
        ctx.strokeStyle = '#fff1f2';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(px, py, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      if (sector.insideHumanGroup) {
        const grp = sector.insideHumanGroup;
        const gpx = pad + (grp.lx / 12) * mapW;
        const gpy = pad + mapH - (grp.ly / 12) * mapH;
        const lbl = `🗣️ İç İnsan (${grp.people.length} Kişi • ${grp.powerDb.toFixed(0)} dBA)`;
        ctx.font = '700 9.5px Inter, sans-serif';
        ctx.textAlign = 'center';
        const tw = ctx.measureText(lbl).width + 10;
        const bx = Sim.clamp(gpx, pad + tw * 0.5 + 4, pad + mapW - tw * 0.5 - 4);
        const by = Sim.clamp(gpy - 22, pad + 12, pad + mapH - 12);
        ctx.fillStyle = 'rgba(54, 14, 30, 0.92)';
        ctx.strokeStyle = 'rgba(251, 113, 133, 0.85)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.roundRect(bx - tw * 0.5, by - 9, tw, 16, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fecdd3';
        ctx.fillText(lbl, bx, by + 2.5);
      }
    }

    // Sektör Dışı Yakın İnsan Grupları (Harita Sınır Kenarında Yön ve Şiddet Etiketi)
    if (sector.nearbyOutsideHumans && sector.nearbyOutsideHumans.length > 0) {
      for (const og of sector.nearbyOutsideHumans) {
        const relLx = og.wx - (sector.wx - 6.0);
        const relLy = og.wy - (sector.wy - 6.0);
        const edgeLx = Sim.clamp(relLx, 0.8, 11.2);
        const edgeLy = Sim.clamp(relLy, 0.8, 11.2);
        const ex = pad + (edgeLx / 12) * mapW;
        const ey = pad + mapH - (edgeLy / 12) * mapH;
        const arrow = relLy < 0 ? '↓' : relLy > 12 ? '↑' : relLx < 0 ? '←' : '→';
        const lbl = `${arrow} 🗣️ Yakın Dış: ${og.label} (${og.powerDb.toFixed(0)} dBA)`;
        ctx.font = '700 9.5px Inter, sans-serif';
        ctx.textAlign = 'center';
        const tw = ctx.measureText(lbl).width + 10;
        const bx = Sim.clamp(ex, pad + tw * 0.5 + 2, pad + mapW - tw * 0.5 - 2);
        const by = relLy < 0 ? pad + mapH - 11 : relLy > 12 ? pad + 11 : Sim.clamp(ey, pad + 14, pad + mapH - 14);
        ctx.fillStyle = 'rgba(48, 18, 28, 0.92)';
        ctx.strokeStyle = 'rgba(251, 146, 60, 0.85)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.roundRect(bx - tw * 0.5, by - 8, tw, 16, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fed7aa';
        ctx.fillText(lbl, bx, by + 3);
      }
    }

    // Doğrulanan AFAD/USAR Duyulabilirlik Pencereleri (P#1, P#2...)
    for (const pw of summary.priorityWindows) {
      const px = pad + (pw.node.lx / 12) * mapW;
      const py = pad + mapH - (pw.node.ly / 12) * mapH;
      const ringCol = pw.isSilentDetected ? '#e879f9' : '#fde047';

      ctx.strokeStyle = ringCol;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(px, py, 11, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = 'rgba(7, 13, 24, 0.88)';
      ctx.fillRect(px - 15, py - 24, 30, 14);
      ctx.fillStyle = ringCol;
      ctx.font = '700 10px JetBrains Mono, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`P#${pw.rank}`, px, py - 14);
    }
  }

  /**
   * Dikey 3B Enkaz Kesiti (Derinlik Z: 0–4 m) — Yüzeydeki duyulabilirlik pencerelerinin iç boşluklarla bağını gösterir
   */
  function renderCrossSection(canvas, reportData, sliceY) {
    const rect = canvas.getBoundingClientRect();
    const targetW = Math.max(240, Math.round(rect.width || 520));
    const targetH = targetW < 380 ? 170 : 185;
    const { ctx, W, H } = prepareHiDpiCanvas(canvas, 520, targetH);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#070d18';
    ctx.fillRect(0, 0, W, H);

    const { sector, gp, summary } = reportData;
    const padL = W < 360 ? 30 : 36, padR = 14, padT = 20, padB = 24;
    const pw = W - padL - padR;
    const ph = H - padT - padB;

    const toX = lx => padL + (lx / 12.0) * pw;
    const toY = lz => padT + ph - (lz / 4.2) * ph;

    // Enkaz kütlesi profil dolgusu
    ctx.beginPath();
    ctx.moveTo(toX(0), toY(0));
    for (let s = 0; s <= 60; s++) {
      const lx = (s / 60) * 12.0;
      const zSurf = sector.evalSurfaceElevation(lx, sliceY).z;
      ctx.lineTo(toX(lx), toY(zSurf));
    }
    ctx.lineTo(toX(12), toY(0));
    ctx.closePath();
    ctx.fillStyle = 'rgba(51, 65, 85, 0.72)';
    ctx.fill();

    // Üst yüzey iletkenlik şeridi
    for (let s = 0; s < 48; s++) {
      const lx0 = (s / 48) * 12.0;
      const lx1 = ((s + 1) / 48) * 12.0;
      const z0 = sector.evalSurfaceElevation(lx0, sliceY).z;
      const z1 = sector.evalSurfaceElevation(lx1, sliceY).z;
      const gx = Sim.clamp(Math.floor(lx0 / 0.5), 0, 23);
      const gy = Sim.clamp(Math.floor(sliceY / 0.5), 0, 23);
      const mu = gp.mean[gy * 24 + gx];

      ctx.strokeStyle = Sim.conductivityColor(mu, 1.0);
      ctx.lineWidth = 4.0;
      ctx.beginPath();
      ctx.moveTo(toX(lx0), toY(z0));
      ctx.lineTo(toX(lx1), toY(z1));
      ctx.stroke();
    }

    // Kesit yakınına düşen iç boşluklar ve akustik sızıntı çatlakları
    for (const v of sector.voids) {
      const dy = Math.abs(v.y - sliceY);
      if (dy > 2.8) continue;
      const scale = Sim.clamp(1.0 - dy / 3.2, 0.45, 1.0);
      const vx = toX(v.x);
      const vy = toY(v.z);
      const rx = (v.radius * scale / 12.0) * pw;
      const ry = (v.radius * 0.55 * scale / 4.2) * ph;

      ctx.fillStyle = v.isSilent ? 'rgba(192, 132, 252, 0.28)' : 'rgba(16, 185, 129, 0.30)';
      ctx.strokeStyle = v.isSilent ? '#c084fc' : '#10b981';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(vx, vy, Math.max(10, rx), Math.max(7, ry), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#f1f5f9';
      ctx.font = '600 9.5px JetBrains Mono, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(v.isSilent ? `${v.id} (Sessiz)` : `${v.id} (Aktif)`, vx, vy + 3);

      // Yarık sızıntı kanalı
      for (const cr of v.cracks) {
        const cx = toX(cr.x);
        const cy = toY(cr.z);
        ctx.save();
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = v.isSilent ? '#e879f9' : '#34d399';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(vx, vy - ry * 0.6);
        ctx.quadraticCurveTo((vx + cx) * 0.5 + 8, (vy + cy) * 0.5, cx, cy);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Kesit yakınına düşen sektör içi insanlar (enkaz yüzeyi üzerinde duran gürültü kaynağı)
    for (const hp of sector.insideHumans || []) {
      if (Math.abs(hp.ly - sliceY) > 2.8) continue;
      const hx = toX(hp.lx);
      const hy = toY(hp.lz);
      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(hx, hy);
      ctx.lineTo(hx, hy - 14);
      ctx.stroke();
      ctx.fillStyle = '#fed7aa';
      ctx.beginPath();
      ctx.arc(hx, hy - 17, 3.2, 0, Math.PI * 2);
      ctx.fill();
      // Küçük ses dalgası yayı
      ctx.strokeStyle = 'rgba(251, 113, 133, 0.85)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(hx + 4, hy - 17, 5, -0.6, 0.6);
      ctx.stroke();
      ctx.fillStyle = '#fecdd3';
      ctx.font = '700 8.5px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🗣️ İnsan', hx, hy - 23);
    }

    // Yüzeydeki P# pencereleri
    for (const p of summary.priorityWindows) {
      if (Math.abs(p.node.ly - sliceY) > 2.2) continue;
      const px = toX(p.node.lx);
      const py = toY(p.node.lz);
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(px, py - 5, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = '700 9.5px JetBrains Mono, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`P#${p.rank}`, px, py - 12);
    }

    // Eksen etiketleri
    ctx.fillStyle = '#94a3b8';
    ctx.font = '10px JetBrains Mono, monospace';
    ctx.textAlign = 'right';
    for (let z = 0; z <= 4; z += 2) {
      ctx.fillText(`${z}m`, padL - 6, toY(z) + 3);
    }
    ctx.textAlign = 'center';
    for (let x = 0; x <= 12; x += 3) {
      ctx.fillText(`${x}m`, toX(x), H - 7);
    }
  }

  /**
   * MaskablePPO vs Sabit Izgara vs Açgözlü İzleme Performans Kıyaslaması Grafiği
   */
  function renderBenchmarkChart(canvas, benchResults) {
    const rect = canvas.getBoundingClientRect();
    const targetW = Math.max(240, Math.round(rect.width || 520));
    const isCompact = targetW < 430;
    const targetH = isCompact ? 210 : 155;
    const { ctx, W, H } = prepareHiDpiCanvas(canvas, 520, targetH);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#070d18';
    ctx.fillRect(0, 0, W, H);

    if (!benchResults) return;

    const rows = [
      { key: 'ppo', label: 'MaskablePPO (Önerilen)', col1: '#10b981', col2: '#22d3ee' },
      { key: 'grid', label: 'Sabit Izgara (Klasik)', col1: '#64748b', col2: '#94a3b8' },
      { key: 'greedy', label: 'Açgözlü İzleme (Klasik)', col1: '#f59e0b', col2: '#fbbf24' }
    ];

    if (isCompact) {
      const padL = 12, padR = 44, padT = 30, rowH = 58;
      const barMaxW = Math.max(60, W - padL - padR);

      ctx.font = '600 9.5px Inter, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#10b981';
      ctx.fillText('■ Yakalama (%)', padL, 15);
      ctx.fillStyle = '#22d3ee';
      ctx.fillText('■ Belirsizlik Azaltma (%)', padL + 98, 15);

      rows.forEach((r, idx) => {
        const res = benchResults[r.key];
        if (!res) return;
        const yBase = padT + idx * rowH;
        const capPct = Math.round(res.captureRate * 100);
        const uncPct = res.uncertReductionPct;

        ctx.fillStyle = idx === 0 ? '#f8fafc' : '#cbd5e1';
        ctx.font = idx === 0 ? '700 11px Inter, sans-serif' : '500 10.5px Inter, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(r.label, padL, yBase + 11);

        const w1 = Math.max(6, (capPct / 100) * barMaxW);
        ctx.fillStyle = r.col1;
        ctx.fillRect(padL, yBase + 16, w1, 10);
        ctx.fillStyle = '#e2e8f0';
        ctx.font = '700 10px JetBrains Mono, monospace';
        ctx.fillText(`%${capPct}`, padL + w1 + 5, yBase + 25);

        const w2 = Math.max(6, (uncPct / 100) * barMaxW);
        ctx.fillStyle = r.col2;
        ctx.fillRect(padL, yBase + 30, w2, 10);
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(`%${uncPct}`, padL + w2 + 5, yBase + 39);
      });
      return;
    }

    const padL = 165, padR = 54, padT = 24, rowH = 40;
    const barMaxW = Math.max(80, W - padL - padR);

    // Üst açıklama
    ctx.font = '600 10px Inter, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#10b981';
    ctx.fillText('■ Boşluk Yakalama Oranı (%)', padL, 14);
    ctx.fillStyle = '#22d3ee';
    ctx.fillText('■ Belirsizlik Azaltma (%)', padL + 165, 14);

    rows.forEach((r, idx) => {
      const res = benchResults[r.key];
      if (!res) return;
      const yBase = padT + idx * rowH;
      const capPct = Math.round(res.captureRate * 100);
      const uncPct = res.uncertReductionPct;

      ctx.fillStyle = idx === 0 ? '#f8fafc' : '#cbd5e1';
      ctx.font = idx === 0 ? '700 11px Inter, sans-serif' : '500 11px Inter, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(r.label, padL - 10, yBase + 15);

      // Çubuk 1: Boşluk Yakalama Oranı
      const w1 = Math.max(6, (capPct / 100) * barMaxW);
      ctx.fillStyle = r.col1;
      ctx.fillRect(padL, yBase + 3, w1, 11);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '700 10px JetBrains Mono, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`%${capPct}`, padL + w1 + 5, yBase + 12);

      // Çubuk 2: Belirsizlik Azaltma Oranı
      const w2 = Math.max(6, (uncPct / 100) * barMaxW);
      ctx.fillStyle = r.col2;
      ctx.fillRect(padL, yBase + 17, w2, 11);
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(`%${uncPct}`, padL + w2 + 5, yBase + 26);
    });
  }

  Sim.drawMiniGP = drawMiniGP;
  Sim.drawMiniUncertaintyCurve = drawMiniUncertaintyCurve;
  Sim.renderReportMainMap = renderReportMainMap;
  Sim.renderCrossSection = renderCrossSection;
  Sim.renderBenchmarkChart = renderBenchmarkChart;
})(window);
