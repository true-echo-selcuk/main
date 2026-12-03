/**
 * ECHO-SAR 3B — Etkileşimli 3B Perspektif Deprem Bölgesi, Enkaz Plakaları, İş Makineleri,
 * 4-Mikrofonlu Otonom İHA ve Hibrit Akustik Işın / GP Harita Görselleştiricisi
 */
(function (global) {
  'use strict';

  const Sim = (global.EchoSar = global.EchoSar || {});

  // Akustik iletkenlik dB -> RGB renk dönüşümü (-45 dB .. -2 dB)
  function conductivityColor(db, alpha) {
    const t = Sim.clamp((db + 44.0) / 40.0, 0, 1);
    let r, g, b;
    if (t < 0.28) {
      const k = t / 0.28;
      r = Math.round(14 + k * 18);
      g = Math.round(28 + k * 48);
      b = Math.round(68 + k * 88);
    } else if (t < 0.58) {
      const k = (t - 0.28) / 0.30;
      r = Math.round(32 - k * 18);
      g = Math.round(76 + k * 118);
      b = Math.round(156 + k * 66);
    } else if (t < 0.84) {
      const k = (t - 0.58) / 0.26;
      r = Math.round(14 + k * 34);
      g = Math.round(194 + k * 34);
      b = Math.round(222 - k * 102);
    } else {
      const k = (t - 0.84) / 0.16;
      r = Math.round(48 + k * 202);
      g = Math.round(228 - k * 4);
      b = Math.round(120 - k * 55);
    }
    return `rgba(${r},${g},${b},${alpha})`;
  }

  function uncertaintyColor(stdDb, priorStd, alpha) {
    const t = Sim.clamp(stdDb / priorStd, 0, 1);
    const r = Math.round(24 + t * 215);
    const g = Math.round(65 + (1 - Math.abs(t - 0.5) * 2) * 85);
    const b = Math.round(110 + t * 125);
    return `rgba(${r},${g},${b},${alpha})`;
  }

  class Scene3DRenderer {
    constructor(canvas, callbacks) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.callbacks = callbacks || {};

      this.world = null;
      this.activeSector = null;
      this.session = null;
      this.overlayMode = 'conductivity';
      this.showXray = false;
      this.hoveredSector = null;

      // İHA Anlık Fiziksel/Görsel Durumu
      this.uav = {
        wx: -25.0,
        wy: -15.5,
        wz: 0.45,
        yaw: 0.6,
        rotorAngle: 0,
        rotorSpeed: 0, // Dur-dinle sırasında 0 olur!
        state: 'IDLE', // IDLE | FLYING | LISTENING | RETURNING
        listenMode: null,
        listenPhase: 0,
        lastMeas: null,
        trail: []
      };

      // 3B Kamera Durumu
      this.cam = {
        tx: 0,
        ty: 1.5,
        tz: 1.2,
        yaw: -0.72,
        pitch: 0.70,
        dist: 56.0,
        goalTx: 0,
        goalTy: 1.5,
        goalTz: 1.2,
        goalYaw: -0.72,
        goalPitch: 0.70,
        goalDist: 56.0,
        fov: 50 * (Math.PI / 180)
      };

      // Toz parçacıkları (afet atmosferi)
      this.dust = [];
      for (let i = 0; i < 48; i++) {
        this.dust.push({
          x: (Math.random() - 0.5) * 62,
          y: (Math.random() - 0.5) * 46,
          z: 0.5 + Math.random() * 7.5,
          vx: 0.35 + Math.random() * 0.45,
          vy: (Math.random() - 0.5) * 0.25,
          size: 1.0 + Math.random() * 1.8
        });
      }

      this._bindEvents();
      this.resize();
      window.addEventListener('resize', () => this.resize());
      if (typeof ResizeObserver !== 'undefined' && this.canvas.parentElement) {
        this._resizeObserver = new ResizeObserver(() => this.resize());
        this._resizeObserver.observe(this.canvas.parentElement);
      }
    }

    setWorld(world) {
      this.world = world;
      if (world && world.homePad) {
        this.uav.wx = world.homePad.wx;
        this.uav.wy = world.homePad.wy;
        this.uav.wz = world.homePad.wz + 0.22;
        this.uav.state = 'IDLE';
        this.uav.rotorSpeed = 0;
        this.uav.trail = [];
        this.uav.lastMeas = null;
      }
    }

    focusOverview() {
      this.cam.goalTx = 0.5;
      this.cam.goalTy = 1.0;
      this.cam.goalTz = 1.0;
      this.cam.goalYaw = -0.68;
      this.cam.goalPitch = 0.70;
      this.cam.goalDist = 56.0;
    }

    focusSector(sector) {
      if (!sector) return;
      this.cam.goalTx = sector.wx;
      this.cam.goalTy = sector.wy;
      this.cam.goalTz = 1.35;
      this.cam.goalDist = 23.5;
      this.cam.goalPitch = 0.74;
    }

    resize() {
      const parent = this.canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.width = Math.max(1, Math.round(rect.width));
      this.height = Math.max(1, Math.round(rect.height));
      this.canvas.width = Math.max(1, Math.floor(this.width * dpr));
      this.canvas.height = Math.max(1, Math.floor(this.height * dpr));
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    _bindEvents() {
      let dragging = false;
      let dragButton = 0;
      let startX = 0;
      let startY = 0;
      let lastX = 0;
      let lastY = 0;
      let movedDist = 0;

      this.canvas.addEventListener('contextmenu', e => e.preventDefault());

      this.canvas.addEventListener('mousedown', e => {
        dragging = true;
        dragButton = e.button;
        startX = lastX = e.clientX;
        startY = lastY = e.clientY;
        movedDist = 0;
      });

      window.addEventListener('mousemove', e => {
        const rect = this.canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;

        if (dragging) {
          const dx = e.clientX - lastX;
          const dy = e.clientY - lastY;
          lastX = e.clientX;
          lastY = e.clientY;
          movedDist += Math.hypot(dx, dy);

          if (dragButton === 0) {
            this.cam.goalYaw -= dx * 0.0065;
            this.cam.goalPitch = Sim.clamp(this.cam.goalPitch + dy * 0.0055, 0.24, 1.38);
            this.cam.yaw = this.cam.goalYaw;
            this.cam.pitch = this.cam.goalPitch;
          } else {
            const panScale = this.cam.dist * 0.0014;
            const cosY = Math.cos(this.cam.yaw);
            const sinY = Math.sin(this.cam.yaw);
            this.cam.goalTx -= (-dx * sinY - dy * cosY * 0.7) * panScale;
            this.cam.goalTy -= (dx * cosY - dy * sinY * 0.7) * panScale;
          }
        } else if (mx >= 0 && my >= 0 && mx <= this.width && my <= this.height) {
          const hit = this.pickSectorAt(mx, my);
          if (hit !== this.hoveredSector) {
            this.hoveredSector = hit;
            this.canvas.style.cursor = hit ? 'pointer' : 'grab';
          }
          if (this.callbacks.onHoverSector) {
            this.callbacks.onHoverSector(hit, mx, my);
          }
        }
      });

      window.addEventListener('mouseup', e => {
        if (!dragging) return;
        dragging = false;
        if (dragButton === 0 && movedDist < 6) {
          const rect = this.canvas.getBoundingClientRect();
          const mx = e.clientX - rect.left;
          const my = e.clientY - rect.top;
          if (mx >= 0 && my >= 0 && mx <= this.width && my <= this.height) {
            const hit = this.pickSectorAt(mx, my);
            if (hit && this.callbacks.onSelectSector) {
              this.callbacks.onSelectSector(hit);
            }
          }
        }
      });

      this.canvas.addEventListener(
        'wheel',
        e => {
          e.preventDefault();
          const factor = e.deltaY > 0 ? 1.09 : 0.91;
          this.cam.goalDist = Sim.clamp(this.cam.goalDist * factor, 12.0, 82.0);
        },
        { passive: false }
      );

      // Dokunmatik Ekran Desteği (Tek parmak döndürme + dokunarak sektör seçme, iki parmak yakınlaştırma & kaydırma)
      let touchMode = null; // 'orbit' | 'pinch'
      let tLastX = 0;
      let tLastY = 0;
      let tMovedDist = 0;
      let lastPinchDist = 0;
      let lastMidX = 0;
      let lastMidY = 0;

      this.canvas.addEventListener(
        'touchstart',
        e => {
          if (e.touches.length === 1) {
            touchMode = 'orbit';
            tLastX = e.touches[0].clientX;
            tLastY = e.touches[0].clientY;
            tMovedDist = 0;
          } else if (e.touches.length >= 2) {
            touchMode = 'pinch';
            const t0 = e.touches[0];
            const t1 = e.touches[1];
            lastPinchDist = Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
            lastMidX = (t0.clientX + t1.clientX) * 0.5;
            lastMidY = (t0.clientY + t1.clientY) * 0.5;
          }
        },
        { passive: true }
      );

      this.canvas.addEventListener(
        'touchmove',
        e => {
          if (!touchMode) return;
          e.preventDefault();

          if (touchMode === 'orbit' && e.touches.length === 1) {
            const cx = e.touches[0].clientX;
            const cy = e.touches[0].clientY;
            const dx = cx - tLastX;
            const dy = cy - tLastY;
            tLastX = cx;
            tLastY = cy;
            tMovedDist += Math.hypot(dx, dy);

            this.cam.goalYaw -= dx * 0.0075;
            this.cam.goalPitch = Sim.clamp(this.cam.goalPitch + dy * 0.0065, 0.24, 1.38);
            this.cam.yaw = this.cam.goalYaw;
            this.cam.pitch = this.cam.goalPitch;
          } else if (e.touches.length >= 2) {
            touchMode = 'pinch';
            const t0 = e.touches[0];
            const t1 = e.touches[1];
            const dist = Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
            const midX = (t0.clientX + t1.clientX) * 0.5;
            const midY = (t0.clientY + t1.clientY) * 0.5;

            if (lastPinchDist > 0) {
              const scaleRatio = lastPinchDist / dist;
              this.cam.goalDist = Sim.clamp(this.cam.goalDist * scaleRatio, 12.0, 82.0);
            }

            const dMidX = midX - lastMidX;
            const dMidY = midY - lastMidY;
            const panScale = this.cam.dist * 0.0016;
            const cosY = Math.cos(this.cam.yaw);
            const sinY = Math.sin(this.cam.yaw);
            this.cam.goalTx -= (-dMidX * sinY - dMidY * cosY * 0.7) * panScale;
            this.cam.goalTy -= (dMidX * cosY - dMidY * sinY * 0.7) * panScale;

            lastPinchDist = dist;
            lastMidX = midX;
            lastMidY = midY;
          }
        },
        { passive: false }
      );

      this.canvas.addEventListener('touchend', e => {
        if (touchMode === 'orbit' && tMovedDist < 12 && e.changedTouches.length > 0) {
          const touch = e.changedTouches[0];
          const rect = this.canvas.getBoundingClientRect();
          const mx = touch.clientX - rect.left;
          const my = touch.clientY - rect.top;
          if (mx >= 0 && my >= 0 && mx <= this.width && my <= this.height) {
            const hit = this.pickSectorAt(mx, my);
            if (hit && this.callbacks.onSelectSector) {
              this.callbacks.onSelectSector(hit);
            }
          }
        }
        if (e.touches.length === 0) {
          touchMode = null;
        } else if (e.touches.length === 1) {
          touchMode = 'orbit';
          tLastX = e.touches[0].clientX;
          tLastY = e.touches[0].clientY;
          tMovedDist = 999; // İki parmaktan tek parmağa düşerken yanlışlıkla tıklama tetikleme
        }
      });
    }

    _updateCameraMatrix() {
      const c = this.cam;
      c.tx += (c.goalTx - c.tx) * 0.11;
      c.ty += (c.goalTy - c.ty) * 0.11;
      c.tz += (c.goalTz - c.tz) * 0.11;
      c.yaw += (c.goalYaw - c.yaw) * 0.14;
      c.pitch += (c.goalPitch - c.pitch) * 0.14;
      c.dist += (c.goalDist - c.dist) * 0.12;

      const cosP = Math.cos(c.pitch);
      const sinP = Math.sin(c.pitch);
      const cosY = Math.cos(c.yaw);
      const sinY = Math.sin(c.yaw);

      this.eye = {
        x: c.tx + c.dist * cosP * cosY,
        y: c.ty + c.dist * cosP * sinY,
        z: c.tz + c.dist * sinP
      };

      // İleri (forward), Sağ (right), Yukarı (up) birim vektörleri
      let fx = c.tx - this.eye.x;
      let fy = c.ty - this.eye.y;
      let fz = c.tz - this.eye.z;
      const fLen = Math.hypot(fx, fy, fz) || 1;
      fx /= fLen; fy /= fLen; fz /= fLen;

      // right = forward × worldUp(0,0,1)
      let rx = fy;
      let ry = -fx;
      let rz = 0;
      const rLen = Math.hypot(rx, ry) || 1;
      rx /= rLen; ry /= rLen;

      // up = right × forward
      const ux = ry * fz - rz * fy;
      const uy = rz * fx - rx * fz;
      const uz = rx * fy - ry * fx;

      this.basis = { fx, fy, fz, rx, ry, rz, ux, uy, uz };
      const effectiveSpan = Math.min(this.height, this.width / 1.18);
      this.focal = (effectiveSpan * 0.5) / Math.tan(c.fov * 0.5);
    }

    project(wx, wy, wz) {
      const dx = wx - this.eye.x;
      const dy = wy - this.eye.y;
      const dz = wz - this.eye.z;
      const b = this.basis;

      const zCam = dx * b.fx + dy * b.fy + dz * b.fz;
      if (zCam <= 0.45) return null;

      const xCam = dx * b.rx + dy * b.ry + dz * b.rz;
      const yCam = dx * b.ux + dy * b.uy + dz * b.uz;

      const invZ = this.focal / zCam;
      return {
        x: this.width * 0.5 + xCam * invZ,
        y: this.height * 0.5 - yCam * invZ,
        depth: zCam,
        scale: invZ
      };
    }

    /**
     * Ekran (mx, my) koordinatından z=0.8m düzlemiyle kesişim bularak hangi 12×12m enkaz sektörüne tıklandığını tespit eder
     */
    pickSectorAt(mx, my) {
      if (!this.world || !this.basis) return null;
      const nx = (mx - this.width * 0.5) / this.focal;
      const ny = (this.height * 0.5 - my) / this.focal;
      const b = this.basis;

      const dirX = b.fx + nx * b.rx + ny * b.ux;
      const dirY = b.fy + nx * b.ry + ny * b.uy;
      const dirZ = b.fz + nx * b.rz + ny * b.uz;

      if (Math.abs(dirZ) < 1e-4) return null;
      const planeZ = 1.0;
      const t = (planeZ - this.eye.z) / dirZ;
      if (t <= 0) return null;

      const hitX = this.eye.x + dirX * t;
      const hitY = this.eye.y + dirY * t;

      for (const sec of this.world.sectors) {
        if (
          Math.abs(hitX - sec.wx) <= sec.sizeX * 0.54 &&
          Math.abs(hitY - sec.wy) <= sec.sizeY * 0.54
        ) {
          return sec;
        }
      }
      return null;
    }

    /**
     * 3B Yönlendirilmiş Kutu (Oriented Box) yüzlerini derinlik sıralı çizim kuyruğuna ekler
     */
    _pushOrientedBox(facesQueue, cx, cy, cz, w, d, h, yaw, pitchTilt, baseRgb, strokeColor, alpha) {
      const hw = w * 0.5;
      const hd = d * 0.5;
      const hh = h * 0.5;
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const cosP = Math.cos(pitchTilt || 0);
      const sinP = Math.sin(pitchTilt || 0);

      const localCorners = [
        [-hw, -hd, -hh], [hw, -hd, -hh], [hw, hd, -hh], [-hw, hd, -hh],
        [-hw, -hd,  hh], [hw, -hd,  hh], [hw, hd,  hh], [-hw, hd,  hh]
      ];

      const worldPts = localCorners.map(([lx, ly, lz]) => {
        // Önce X ekseni boyunca pitch eğimi, sonra Z etrafında yaw
        const tx = lx * cosP - lz * sinP;
        const tz = lx * sinP + lz * cosP;
        const wx = cx + tx * cosY - ly * sinY;
        const wy = cy + tx * sinY + ly * cosY;
        const wz = Math.max(0.02, cz + tz);
        return { wx, wy, wz, scr: this.project(wx, wy, wz) };
      });

      const faceIndices = [
        { idx: [4, 5, 6, 7], shade: 1.05 }, // Üst yüz
        { idx: [0, 1, 5, 4], shade: 0.78 }, // Ön yan
        { idx: [1, 2, 6, 5], shade: 0.88 }, // Sağ yan
        { idx: [2, 3, 7, 6], shade: 0.68 }, // Arka yan
        { idx: [3, 0, 4, 7], shade: 0.73 }  // Sol yan
      ];

      for (const f of faceIndices) {
        const pts = [];
        let depthSum = 0;
        let allValid = true;
        for (const vi of f.idx) {
          const sp = worldPts[vi].scr;
          if (!sp) {
            allValid = false;
            break;
          }
          pts.push(sp);
          depthSum += sp.depth;
        }
        if (!allValid) continue;

        const r = Math.min(255, Math.round(baseRgb[0] * f.shade));
        const g = Math.min(255, Math.round(baseRgb[1] * f.shade));
        const b = Math.min(255, Math.round(baseRgb[2] * f.shade));
        facesQueue.push({
          depth: depthSum * 0.25,
          pts,
          fill: `rgba(${r},${g},${b},${alpha == null ? 1 : alpha})`,
          stroke: strokeColor || 'rgba(15,23,42,0.55)'
        });
      }
    }

    render(nowMs, dtSec) {
      if (!this.world) return;
      this._updateCameraMatrix();

      const ctx = this.ctx;
      ctx.clearRect(0, 0, this.width, this.height);

      // 1) Zemin Izgarası ve Afet Alanı Yolları
      this._drawGroundGrid(ctx);

      // 2) İş Makinesi ve İnsan Gürültü Dalga Halkaları
      this._drawMachineryWaves(ctx, nowMs);
      this._drawHumanNoiseWaves(ctx, nowMs);

      // 3) 3B Katı Yüzey Kuyruğu (Bina yıkıntıları, enkaz beton plakaları, iş makineleri)
      const facesQueue = [];

      // Çevre hasarlı binalar
      for (const r of this.world.ruins) {
        this._pushOrientedBox(
          facesQueue,
          r.wx,
          r.wy,
          r.h * 0.5,
          r.w,
          r.d,
          r.h,
          r.rot,
          0.03,
          [44, 54, 70],
          'rgba(100,116,139,0.28)',
          0.92
        );
        // Kırık üst kat döşemesi
        this._pushOrientedBox(
          facesQueue,
          r.wx + 0.4,
          r.wy - 0.3,
          r.h + 0.22,
          r.w * 0.78,
          r.d * 0.74,
          0.35,
          r.rot + 0.14,
          0.18,
          [58, 69, 86],
          'rgba(148,163,184,0.28)',
          0.94
        );
      }

      // İş Makineleri (Sarı/Turuncu Ekskavatör ve Jeneratörler)
      for (const mac of this.world.machineries) {
        if (mac.type === 'excavator') {
          const armSwing = Math.sin(nowMs * 0.0022 + mac.wx) * 0.14;
          // Palet gövde
          this._pushOrientedBox(facesQueue, mac.wx, mac.wy, 0.45, 3.2, 2.2, 0.9, mac.rot, 0, [52, 58, 68], 'rgba(15,23,42,0.8)', 1);
          // Sarı kabin
          this._pushOrientedBox(facesQueue, mac.wx, mac.wy, 1.35, 2.3, 1.8, 1.1, mac.rot + armSwing * 0.4, 0, [217, 142, 18], 'rgba(253,224,71,0.45)', 1);
          // Ekskavatör kolu (boom)
          const bx = mac.wx + Math.cos(mac.rot + armSwing) * 2.1;
          const by = mac.wy + Math.sin(mac.rot + armSwing) * 2.1;
          this._pushOrientedBox(facesQueue, bx, by, 2.15, 2.9, 0.42, 0.45, mac.rot + armSwing, -0.42, [234, 158, 24], 'rgba(15,23,42,0.7)', 1);
        } else {
          // Saha Jeneratörü
          this._pushOrientedBox(facesQueue, mac.wx, mac.wy, 0.75, 2.5, 1.4, 1.5, mac.rot, 0, [185, 92, 32], 'rgba(251,146,60,0.45)', 1);
        }
      }

      // Sektörlerin Eğik Beton Plakaları
      for (const sec of this.world.sectors) {
        const isSelected = this.activeSector && this.activeSector.id === sec.id;
        const slabAlpha = this.showXray && isSelected ? 0.48 : 0.96;

        for (const s of sec.slabs) {
          const wx = sec.wx - sec.sizeX * 0.5 + s.cx;
          const wy = sec.wy - sec.sizeY * 0.5 + s.cy;
          const highlightSafety =
            isSelected && this.overlayMode === 'safety' && s.tiltDeg > 30.0;
          const baseCol = highlightSafety
            ? [155, 62, 58]
            : [Math.round(86 * s.shade), Math.round(96 * s.shade), Math.round(112 * s.shade)];

          this._pushOrientedBox(
            facesQueue,
            wx,
            wy,
            s.cz,
            s.w,
            s.d,
            s.thickness,
            s.yaw,
            s.tiltRad,
            baseCol,
            isSelected ? 'rgba(148,163,184,0.42)' : 'rgba(71,85,105,0.35)',
            slabAlpha
          );
        }
      }

      // Derinliğe göre arkadan öne sırala (Painter's Algorithm)
      facesQueue.sort((a, b) => b.depth - a.depth);
      for (const f of facesQueue) {
        ctx.beginPath();
        ctx.moveTo(f.pts[0].x, f.pts[0].y);
        for (let i = 1; i < f.pts.length; i++) ctx.lineTo(f.pts[i].x, f.pts[i].y);
        ctx.closePath();
        ctx.fillStyle = f.fill;
        ctx.fill();
        ctx.strokeStyle = f.stroke;
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // 4) Sektör Sınır Çerçeveleri, GP Harita Katmanı, Donatılar ve Röntgen İç Boşlukları
      for (const sec of this.world.sectors) {
        this._drawSectorDetails(ctx, sec, nowMs);
      }

      // 5) İHA Kalkış Üssü
      this._drawHomePad(ctx, nowMs);

      // 6) Sektör İçi ve Yakın Çevre Gürültü Yapan İnsan Modelleri + Etiketler
      this._drawHumans(ctx, nowMs);
      this._drawHumanLabels(ctx);
      this._drawMachineryLabels(ctx);

      // 7) İHA Uçuş İzi, Akustik Işınlar ve 4-Mikrofonlu Otonom İHA Modeli
      this._drawUavAndAcoustics(ctx, nowMs, dtSec);

      // 8) Atmosferik Toz Parçacıkları
      this._drawDust(ctx, dtSec);
    }

    _drawGroundGrid(ctx) {
      ctx.lineWidth = 1;
      // 4m aralıklı kentsel koordinat ızgarası
      for (let x = -36; x <= 36; x += 4) {
        const p1 = this.project(x, -28, 0);
        const p2 = this.project(x, 28, 0);
        if (p1 && p2) {
          ctx.strokeStyle = x % 12 === 0 ? 'rgba(56, 189, 248, 0.13)' : 'rgba(71, 85, 105, 0.14)';
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.stroke();
        }
      }
      for (let y = -28; y <= 28; y += 4) {
        const p1 = this.project(-36, y, 0);
        const p2 = this.project(36, y, 0);
        if (p1 && p2) {
          ctx.strokeStyle = y % 12 === 0 ? 'rgba(56, 189, 248, 0.13)' : 'rgba(71, 85, 105, 0.14)';
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.stroke();
        }
      }
    }

    _drawMachineryWaves(ctx, nowMs) {
      for (const mac of this.world.machineries) {
        for (let rIdx = 0; rIdx < 3; rIdx++) {
          const phase = ((nowMs * 0.00055 + rIdx * 0.33) % 1.0);
          const rad = 2.0 + phase * 15.0;
          const alpha = (1.0 - phase) * 0.34;
          ctx.strokeStyle = `rgba(239, 68, 68, ${alpha.toFixed(3)})`;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          let started = false;
          for (let a = 0; a <= 28; a++) {
            const ang = (a / 28) * Math.PI * 2;
            const sp = this.project(mac.wx + Math.cos(ang) * rad, mac.wy + Math.sin(ang) * rad, 0.08);
            if (!sp) continue;
            if (!started) {
              ctx.moveTo(sp.x, sp.y);
              started = true;
            } else {
              ctx.lineTo(sp.x, sp.y);
            }
          }
          ctx.stroke();
        }
      }
    }

    _drawHumanNoiseWaves(ctx, nowMs) {
      const groups = this.world.humanGroups || [];
      for (const grp of groups) {
        const isInside = grp.locationType === 'inside';
        const baseZ = (grp.wz || 0) + (isInside ? 0.14 : 0.10);
        for (let rIdx = 0; rIdx < 3; rIdx++) {
          const phase = ((nowMs * 0.00095 + rIdx * 0.33 + (grp.wx * 0.07)) % 1.0);
          const rad = 0.75 + phase * (isInside ? 5.2 : 6.8);
          const alpha = (1.0 - phase) * (isInside ? 0.52 : 0.46);
          ctx.strokeStyle = `rgba(251, 113, 133, ${alpha.toFixed(3)})`;
          ctx.lineWidth = isInside ? 1.8 : 1.6;
          ctx.beginPath();
          let started = false;
          for (let a = 0; a <= 24; a++) {
            const ang = (a / 24) * Math.PI * 2;
            const sp = this.project(grp.wx + Math.cos(ang) * rad, grp.wy + Math.sin(ang) * rad, baseZ);
            if (!sp) continue;
            if (!started) {
              ctx.moveTo(sp.x, sp.y);
              started = true;
            } else {
              ctx.lineTo(sp.x, sp.y);
            }
          }
          ctx.stroke();
        }
      }
    }

    _drawHumans(ctx, nowMs) {
      const groups = this.world.humanGroups || [];
      const drawList = [];

      for (const grp of groups) {
        for (const p of grp.people || []) {
          const proj = this.project(p.wx, p.wy, p.wz + 0.9);
          if (!proj) continue;
          drawList.push({ p, grp, depth: proj.depth });
        }
      }

      // Derinliğe göre arkadan öne sırala
      drawList.sort((a, b) => b.depth - a.depth);

      for (const item of drawList) {
        const { p, grp } = item;
        const isInside = p.locationType === 'inside';
        const isSectorSelected = this.activeSector && this.activeSector.id === p.sectorId;

        // Sektör içi insanlar için 0.75 m İHA güvenlik maske halkası
        if (isInside && (isSectorSelected || this.overlayMode === 'safety')) {
          ctx.save();
          ctx.setLineDash([4, 3]);
          ctx.strokeStyle =
            this.overlayMode === 'safety'
              ? 'rgba(244, 63, 94, 0.92)'
              : 'rgba(251, 113, 133, 0.55)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          let st = false;
          for (let a = 0; a <= 20; a++) {
            const ang = (a / 20) * Math.PI * 2;
            const sp = this.project(p.wx + Math.cos(ang) * 0.75, p.wy + Math.sin(ang) * 0.75, p.wz + 0.08);
            if (!sp) continue;
            if (!st) { ctx.moveTo(sp.x, sp.y); st = true; } else ctx.lineTo(sp.x, sp.y);
          }
          ctx.stroke();
          ctx.restore();
        }

        // Konuşma / seslenme animasyon fazı
        const phase = nowMs * 0.0046 + (p.phaseOffset || 0);
        const talkPulse = Math.max(0, Math.sin(phase * 1.45));
        const armWave = Math.sin(phase * 1.15) * 0.14;

        // Omuz doğrultusu (facing vektörüne dik)
        const fwdX = Math.cos(p.facing || 0);
        const fwdY = Math.sin(p.facing || 0);
        const sideX = -fwdY;
        const sideY = fwdX;

        const baseSp = this.project(p.wx, p.wy, p.wz + 0.02);
        const feetL = this.project(p.wx - sideX * 0.14, p.wy - sideY * 0.14, p.wz + 0.02);
        const feetR = this.project(p.wx + sideX * 0.14, p.wy + sideY * 0.14, p.wz + 0.02);
        const pelvis = this.project(p.wx, p.wy, p.wz + 0.80);
        const shL = this.project(p.wx - sideX * 0.25, p.wy - sideY * 0.25, p.wz + 1.38);
        const shR = this.project(p.wx + sideX * 0.25, p.wy + sideY * 0.25, p.wz + 1.38);
        const handL = this.project(
          p.wx - sideX * 0.36 + fwdX * 0.06,
          p.wy - sideY * 0.36 + fwdY * 0.06,
          p.wz + 1.02 + armWave * 0.45
        );
        // Sağ el ağız hizasına doğru kalkık / seslenme hareketi
        const handR = this.project(
          p.wx + sideX * 0.24 + fwdX * 0.18,
          p.wy + sideY * 0.24 + fwdY * 0.18,
          p.wz + 1.42 + talkPulse * 0.18
        );
        const head = this.project(p.wx, p.wy, p.wz + 1.66);

        if (!baseSp || !pelvis || !shL || !shR || !head) continue;

        const s = Math.max(0.55, Math.min(2.6, pelvis.scale * 0.055));

        // Zemin gölgesi
        ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
        ctx.beginPath();
        ctx.ellipse(baseSp.x, baseSp.y, 4.5 * s, 2.4 * s, 0, 0, Math.PI * 2);
        ctx.fill();

        // Bacaklar
        ctx.strokeStyle = p.pants || '#1e293b';
        ctx.lineWidth = Math.max(2.0, 2.8 * s);
        ctx.lineCap = 'round';
        if (feetL) {
          ctx.beginPath();
          ctx.moveTo(pelvis.x - 1.2 * s, pelvis.y);
          ctx.lineTo(feetL.x, feetL.y);
          ctx.stroke();
        }
        if (feetR) {
          ctx.beginPath();
          ctx.moveTo(pelvis.x + 1.2 * s, pelvis.y);
          ctx.lineTo(feetR.x, feetR.y);
          ctx.stroke();
        }

        // Gövde (yüksek kontrastlı yelek / ceket)
        ctx.fillStyle = p.coat || '#f43f5e';
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(shL.x, shL.y);
        ctx.lineTo(shR.x, shR.y);
        ctx.lineTo(pelvis.x + 2.6 * s, pelvis.y);
        ctx.lineTo(pelvis.x - 2.6 * s, pelvis.y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Kurtarma / gönüllü reflektör şeridi
        if (p.isRescue) {
          const midLx = (shL.x + pelvis.x - 2.4 * s) * 0.5;
          const midLy = (shL.y + pelvis.y) * 0.5;
          const midRx = (shR.x + pelvis.x + 2.4 * s) * 0.5;
          const midRy = (shR.y + pelvis.y) * 0.5;
          ctx.strokeStyle = '#fef08a';
          ctx.lineWidth = Math.max(1.2, 1.8 * s);
          ctx.beginPath();
          ctx.moveTo(midLx, midLy);
          ctx.lineTo(midRx, midRy);
          ctx.stroke();
        }

        // Kollar
        ctx.strokeStyle = p.coat || '#f43f5e';
        ctx.lineWidth = Math.max(1.8, 2.3 * s);
        if (handL) {
          ctx.beginPath();
          ctx.moveTo(shL.x, shL.y);
          ctx.lineTo(handL.x, handL.y);
          ctx.stroke();
        }
        if (handR) {
          ctx.beginPath();
          ctx.moveTo(shR.x, shR.y);
          ctx.lineTo(handR.x, handR.y);
          ctx.stroke();
        }

        // Baş ve kask / saç
        const headR = Math.max(2.6, 3.6 * s);
        ctx.fillStyle = '#fed7aa';
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.arc(head.x, head.y, headR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        if (p.isRescue) {
          // Baret (sarı/turuncu kurtarma kaskı)
          ctx.fillStyle = '#facc15';
          ctx.beginPath();
          ctx.arc(head.x, head.y - headR * 0.15, headR * 1.08, Math.PI, Math.PI * 2);
          ctx.fill();
        }

        // Baş hizasında canlı konuşma / gürültü ses yayları ")))"
        const arcDir = grp.wx >= 0 ? -1 : 1;
        for (let w = 0; w < 2; w++) {
          const wp = ((nowMs * 0.0022 + w * 0.5 + (p.phaseOffset || 0) * 0.15) % 1.0);
          const arcR = headR + 2.5 + wp * (7.5 * s);
          const arcA = (1.0 - wp) * 0.92;
          ctx.strokeStyle = `rgba(253, 164, 175, ${arcA.toFixed(3)})`;
          ctx.lineWidth = Math.max(1.2, 1.5 * s);
          ctx.beginPath();
          if (arcDir > 0) {
            ctx.arc(head.x + headR * 0.5, head.y - headR * 0.2, arcR, -0.65, 0.65);
          } else {
            ctx.arc(head.x - headR * 0.5, head.y - headR * 0.2, arcR, Math.PI - 0.65, Math.PI + 0.65);
          }
          ctx.stroke();
        }
      }
    }

    _drawHumanLabels(ctx) {
      const groups = this.world.humanGroups || [];
      const isCompact = this.width < 520;
      ctx.font = isCompact ? '600 9.5px Inter, Segoe UI, sans-serif' : '600 10.2px Inter, Segoe UI, sans-serif';
      ctx.textAlign = 'center';

      for (const grp of groups) {
        const isInside = grp.locationType === 'inside';
        const isSectorSelected = this.activeSector && this.activeSector.id === grp.sectorId;
        const zOff = (grp.wz || 0) + (isInside ? 2.55 : 2.55);
        const sp = this.project(grp.wx, grp.wy, zOff);
        if (!sp) continue;

        const cnt = (grp.people || []).length;
        const locTag = isInside ? 'İÇ' : 'YAKIN DIŞ';
        const txt = isSectorSelected
          ? `🗣️ ${grp.label} [${locTag} • ${cnt} Kişi • ${grp.powerDb.toFixed(0)} dBA]`
          : `🗣️ ${locTag} İnsan (${cnt} Kişi • ${grp.powerDb.toFixed(0)} dBA)`;

        const tw = ctx.measureText(txt).width + 12;
        const bh = isCompact ? 17 : 19;
        ctx.fillStyle = isInside ? 'rgba(54, 14, 30, 0.88)' : 'rgba(42, 16, 28, 0.84)';
        ctx.strokeStyle = isInside ? 'rgba(251, 113, 133, 0.85)' : 'rgba(251, 146, 60, 0.72)';
        ctx.lineWidth = isSectorSelected ? 1.4 : 1.0;
        ctx.beginPath();
        ctx.roundRect(sp.x - tw * 0.5, sp.y - bh * 0.52, tw, bh, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = isInside ? '#fecdd3' : '#fed7aa';
        ctx.fillText(txt, sp.x, sp.y + 3);
      }
    }

    _drawMachineryLabels(ctx) {
      ctx.font = '600 10.5px Inter, Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      for (const mac of this.world.machineries) {
        const sp = this.project(mac.wx, mac.wy, 3.1);
        if (!sp) continue;
        const txt = `🔊 ${mac.name} (${mac.powerDb} dBA)`;
        const tw = ctx.measureText(txt).width + 12;
        ctx.fillStyle = 'rgba(28, 14, 16, 0.82)';
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.55)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(sp.x - tw * 0.5, sp.y - 10, tw, 19, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fca5a5';
        ctx.fillText(txt, sp.x, sp.y + 3);
      }
    }

    _drawHomePad(ctx, nowMs) {
      const hp = this.world.homePad;
      const rad = 2.3;
      const pts = [];
      for (let i = 0; i < 24; i++) {
        const ang = (i / 24) * Math.PI * 2;
        const sp = this.project(hp.wx + Math.cos(ang) * rad, hp.wy + Math.sin(ang) * rad, 0.08);
        if (sp) pts.push(sp);
      }
      if (pts.length > 10) {
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.closePath();
        ctx.fillStyle = 'rgba(14, 116, 144, 0.25)';
        ctx.fill();
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      const centerSp = this.project(hp.wx, hp.wy, 1.35);
      if (centerSp) {
        ctx.font = '700 11px JetBrains Mono, Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#67e8f9';
        ctx.fillText('İHA KALKIŞ ÜSSÜ [H]', centerSp.x, centerSp.y);
      }
    }

    _drawSectorDetails(ctx, sec, nowMs) {
      const hx = sec.sizeX * 0.5;
      const hy = sec.sizeY * 0.5;
      const isHovered = this.hoveredSector && this.hoveredSector.id === sec.id;
      const isSelected = this.activeSector && this.activeSector.id === sec.id;

      // 1) Zemin 12×12 m Sınır Çizgisi + Seçili/Hover ise 4 m tavan hacim kutusu
      const baseCorners = [
        this.project(sec.wx - hx, sec.wy - hy, 0.05),
        this.project(sec.wx + hx, sec.wy - hy, 0.05),
        this.project(sec.wx + hx, sec.wy + hy, 0.05),
        this.project(sec.wx - hx, sec.wy + hy, 0.05)
      ];

      if (baseCorners.every(Boolean)) {
        ctx.beginPath();
        ctx.moveTo(baseCorners[0].x, baseCorners[0].y);
        for (let i = 1; i < 4; i++) ctx.lineTo(baseCorners[i].x, baseCorners[i].y);
        ctx.closePath();
        if (isHovered && !isSelected) {
          ctx.fillStyle = 'rgba(34, 211, 238, 0.09)';
          ctx.fill();
        }
        ctx.strokeStyle = isSelected
          ? '#22d3ee'
          : isHovered
          ? '#38bdf8'
          : sec.scanned
          ? 'rgba(16, 185, 129, 0.72)'
          : 'rgba(148, 163, 184, 0.42)';
        ctx.lineWidth = isSelected || isHovered ? 2.2 : 1.3;
        ctx.stroke();

        // 12×12×4 m 3B hacim tavan tel kafesi (seçili veya üzerine gelindiğinde)
        if (isSelected || isHovered) {
          const topCorners = [
            this.project(sec.wx - hx, sec.wy - hy, sec.maxZ),
            this.project(sec.wx + hx, sec.wy - hy, sec.maxZ),
            this.project(sec.wx + hx, sec.wy + hy, sec.maxZ),
            this.project(sec.wx - hx, sec.wy + hy, sec.maxZ)
          ];
          if (topCorners.every(Boolean)) {
            ctx.save();
            ctx.setLineDash([5, 5]);
            ctx.strokeStyle = 'rgba(34, 211, 238, 0.38)';
            ctx.lineWidth = 1.1;
            ctx.beginPath();
            ctx.moveTo(topCorners[0].x, topCorners[0].y);
            for (let i = 1; i < 4; i++) ctx.lineTo(topCorners[i].x, topCorners[i].y);
            ctx.closePath();
            ctx.stroke();
            for (let i = 0; i < 4; i++) {
              ctx.beginPath();
              ctx.moveTo(baseCorners[i].x, baseCorners[i].y);
              ctx.lineTo(topCorners[i].x, topCorners[i].y);
              ctx.stroke();
            }
            ctx.restore();
          }
        }
      }

      // 2) Donatı demirleri (çarpışma engeli çubukları)
      for (const rb of sec.rebarHazards) {
        const rwx = sec.wx - hx + rb.x;
        const rwy = sec.wy - hy + rb.y;
        const pBot = this.project(rwx, rwy, rb.z);
        const pTop = this.project(rwx + 0.12, rwy - 0.08, rb.z + rb.height);
        if (pBot && pTop) {
          ctx.strokeStyle = isSelected && this.overlayMode === 'safety' ? '#ef4444' : 'rgba(180, 110, 80, 0.75)';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(pBot.x, pBot.y);
          ctx.lineTo(pTop.x, pTop.y);
          ctx.stroke();
        }
      }

      // 3) Araştırmacı Röntgeni Açık İse: Enkaz Altı Gerçek İç Boşluklar (PPO ajanından gizli katman)
      if (this.showXray) {
        for (const v of sec.voids) {
          const vwx = sec.wx - hx + v.x;
          const vwy = sec.wy - hy + v.y;
          const sp = this.project(vwx, vwy, v.z);
          if (!sp) continue;
          const radPx = Math.max(8, v.radius * sp.scale);
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, radPx, 0, Math.PI * 2);
          ctx.fillStyle = v.isSilent ? 'rgba(192, 132, 252, 0.28)' : 'rgba(16, 185, 129, 0.28)';
          ctx.fill();
          ctx.strokeStyle = v.isSilent ? '#c084fc' : '#10b981';
          ctx.lineWidth = 1.6;
          ctx.stroke();

          // Yüzey yarığına sızıntı kanalı
          for (const cr of v.cracks) {
            const csp = this.project(sec.wx - hx + cr.x, sec.wy - hy + cr.y, cr.z + 0.08);
            if (csp) {
              ctx.save();
              ctx.setLineDash([3, 3]);
              ctx.strokeStyle = v.isSilent ? 'rgba(216,180,254,0.75)' : 'rgba(52,211,153,0.8)';
              ctx.beginPath();
              ctx.moveTo(sp.x, sp.y);
              ctx.lineTo(csp.x, csp.y);
              ctx.stroke();
              ctx.restore();
            }
          }
        }
      }

      // 4) Aktif Taranan veya Taranmış Sektörün 0.5 m 3B Yüzey Bayesçi GP Haritası!
      const gpToDraw =
        isSelected && this.session
          ? this.session.gp
          : sec.lastReport
          ? sec.lastReport.gp
          : null;

      if (gpToDraw) {
        this._drawSectorSurfaceGP(ctx, sec, gpToDraw, isSelected);
      }

      // 5) Aktif Sektörde Top-6 Sınır (Frontier) Adayları ve Sahte Yankı İşaretleri
      if (isSelected && this.session && !this.session.finished) {
        for (const fr of this.session.frontiers) {
          const fsp = this.project(fr.node.wx, fr.node.wy, fr.node.wz + 0.55 + Math.sin(nowMs * 0.005) * 0.12);
          if (!fsp) continue;
          ctx.fillStyle = 'rgba(34, 211, 238, 0.9)';
          ctx.beginPath();
          ctx.moveTo(fsp.x, fsp.y - 5);
          ctx.lineTo(fsp.x + 5, fsp.y);
          ctx.lineTo(fsp.x, fsp.y + 5);
          ctx.lineTo(fsp.x - 5, fsp.y);
          ctx.closePath();
          ctx.fill();
        }
      }

      // Elenen sahte aynasal yankı noktaları
      if (isSelected || sec.scanned) {
        for (const tr of sec.echoTraps) {
          if (!tr.rejected) continue;
          const tsp = this.project(sec.wx - hx + tr.x, sec.wy - hy + tr.y, tr.z + 0.35);
          if (!tsp) continue;
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(tsp.x - 5, tsp.y - 5);
          ctx.lineTo(tsp.x + 5, tsp.y + 5);
          ctx.moveTo(tsp.x + 5, tsp.y - 5);
          ctx.lineTo(tsp.x - 5, tsp.y + 5);
          ctx.stroke();
        }
      }

      // Doğrulanan Duyulabilirlik Pencereleri (Sektör üstünde kalıcı 3B işaretçiler)
      const confirmedWindows = sec.lastReport ? sec.lastReport.summary.priorityWindows : [];
      if (confirmedWindows.length > 0) {
        for (const pw of confirmedWindows.slice(0, 4)) {
          const wsp = this.project(pw.node.wx, pw.node.wy, pw.node.wz + 0.85);
          const baseSp = this.project(pw.node.wx, pw.node.wy, pw.node.wz + 0.06);
          if (!wsp || !baseSp) continue;
          const col = pw.isSilentDetected ? '#c084fc' : '#10b981';
          ctx.strokeStyle = col;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(baseSp.x, baseSp.y);
          ctx.lineTo(wsp.x, wsp.y);
          ctx.stroke();

          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(wsp.x, wsp.y, 5.5, 0, Math.PI * 2);
          ctx.fill();

          if (isSelected) {
            ctx.font = '700 10px JetBrains Mono, Consolas, monospace';
            ctx.textAlign = 'center';
            ctx.fillStyle = '#ecfdf5';
            ctx.fillText(`P#${pw.rank} (${pw.muDb.toFixed(0)}dB)`, wsp.x, wsp.y - 9);
          }
        }
      }

      // 6) Sektör Başlık Etiketi (Havada asılı taktik etiket)
      const labelSp = this.project(sec.wx, sec.wy, 4.35);
      if (labelSp) {
        const isCompact = this.width < 480;
        const title = sec.scanned ? `✓ ${sec.code}` : sec.code;
        ctx.font = isCompact ? '700 10px Inter, Segoe UI, sans-serif' : '700 11.5px Inter, Segoe UI, sans-serif';
        ctx.textAlign = 'center';
        const padW = isCompact ? 12 : 18;
        const boxH = isCompact ? 19 : 22;
        const tw = Math.max(isCompact ? 72 : 92, ctx.measureText(title).width + padW);
        ctx.fillStyle = isSelected
          ? 'rgba(8, 47, 73, 0.92)'
          : isHovered
          ? 'rgba(14, 58, 90, 0.92)'
          : 'rgba(11, 19, 33, 0.84)';
        ctx.strokeStyle = isSelected || isHovered ? '#22d3ee' : sec.scanned ? '#10b981' : 'rgba(148,163,184,0.4)';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.roundRect(labelSp.x - tw * 0.5, labelSp.y - boxH * 0.55, tw, boxH, 6);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = isSelected || isHovered ? '#67e8f9' : sec.scanned ? '#6ee7b7' : '#e2e8f0';
        ctx.fillText(title, labelSp.x, labelSp.y + 3);
      }
    }

    _drawSectorSurfaceGP(ctx, sec, gp, isSelected) {
      const G = sec.gridN;
      const halfCell = sec.res * 0.48;

      for (let i = 0; i < sec.nodes.length; i++) {
        const nd = sec.nodes[i];
        let fill = null;

        if (this.overlayMode === 'safety') {
          fill = nd.safeStatic
            ? 'rgba(16, 185, 129, 0.24)'
            : 'rgba(239, 68, 68, 0.52)';
        } else if (this.overlayMode === 'uncertainty') {
          const std = gp.getStd(i);
          fill = uncertaintyColor(std, gp.priorStd, isSelected ? 0.50 : 0.34);
        } else {
          // Akustik iletkenlik (μ): yalnızca belirsizliği azalmış veya yüksek iletkenlikli hücreleri vurgula
          const mu = gp.mean[i];
          const std = gp.getStd(i);
          if (std > gp.priorStd * 0.94 && !sec.scanned) continue;
          const alpha = mu > -22.0 ? 0.72 : isSelected ? 0.44 : 0.32;
          fill = conductivityColor(mu, alpha);
        }

        const zLift = nd.wz + 0.06;
        const c0 = this.project(nd.wx - halfCell, nd.wy - halfCell, zLift);
        const c1 = this.project(nd.wx + halfCell, nd.wy - halfCell, zLift);
        const c2 = this.project(nd.wx + halfCell, nd.wy + halfCell, zLift);
        const c3 = this.project(nd.wx - halfCell, nd.wy + halfCell, zLift);
        if (!c0 || !c1 || !c2 || !c3) continue;

        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.moveTo(c0.x, c0.y);
        ctx.lineTo(c1.x, c1.y);
        ctx.lineTo(c2.x, c2.y);
        ctx.lineTo(c3.x, c3.y);
        ctx.closePath();
        ctx.fill();
      }
    }

    _drawUavAndAcoustics(ctx, nowMs, dtSec) {
      const u = this.uav;
      u.rotorAngle += u.rotorSpeed * dtSec;

      // 1) Sektör üzerindeki İHA Uçuş Yörüngesi
      if (u.trail.length > 1) {
        ctx.save();
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.65)';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        let started = false;
        for (const tp of u.trail) {
          const sp = this.project(tp.wx, tp.wy, tp.wz + 0.22);
          if (!sp) continue;
          if (!started) {
            ctx.moveTo(sp.x, sp.y);
            started = true;
          } else {
            ctx.lineTo(sp.x, sp.y);
          }
        }
        const curSp = this.project(u.wx, u.wy, u.wz);
        if (started && curSp) ctx.lineTo(curSp.x, curSp.y);
        ctx.stroke();
        ctx.restore();
      }

      // 2) "Dur-Dinle" (LISTENING) Sırasında Akustik Dalgalar, Chirp Darbesi ve Çoklu Yansıma / Kırınım Işınları
      if (u.state === 'LISTENING' && this.activeSector) {
        const sec = this.activeSector;
        const hx = sec.sizeX * 0.5;
        const hy = sec.sizeY * 0.5;
        const isChirp = u.listenMode === 'active_chirp';
        const isLong = u.listenMode === 'long_passive';
        const waveCol = isChirp ? '192, 132, 252' : isLong ? '16, 185, 129' : '34, 211, 238';

        // Dörtyüzlü mikrofon dizisi / aktif chirp halkaları
        for (let k = 0; k < 3; k++) {
          const p = ((nowMs * 0.0018 + k * 0.33) % 1.0);
          const r = isChirp ? (0.25 + p * 3.1) : (2.6 - p * 2.2); // Chirp dışa yayılır, pasif dinleme içe odaklanır!
          const a = (1.0 - p) * 0.72;
          ctx.strokeStyle = `rgba(${waveCol}, ${a.toFixed(3)})`;
          ctx.lineWidth = 2.0;
          ctx.beginPath();
          let st = false;
          for (let s = 0; s <= 24; s++) {
            const ang = (s / 24) * Math.PI * 2;
            const sp = this.project(u.wx + Math.cos(ang) * r, u.wy + Math.sin(ang) * r, u.wz - 0.08);
            if (!sp) continue;
            if (!st) { ctx.moveTo(sp.x, sp.y); st = true; } else ctx.lineTo(sp.x, sp.y);
          }
          ctx.stroke();
        }

        // Yakın yarıklardan gelen Maekawa Kırınım Işını veya Sahte Aynasal Yansıma Işını
        const uSp = this.project(u.wx, u.wy, u.wz - 0.1);
        if (uSp) {
          for (const cr of sec.crevices) {
            const cwx = sec.wx - hx + cr.x;
            const cwy = sec.wy - hy + cr.y;
            const d = Sim.dist2(u.wx, u.wy, cwx, cwy);
            if (d < 3.4 && (!cr.isSilentVoid || isChirp)) {
              const cSp = this.project(cwx, cwy, cr.z + 0.05);
              // Plaka kenarı Maekawa kırınım bükülme tepe noktası
              const midSp = this.project((u.wx + cwx) * 0.5, (u.wy + cwy) * 0.5, Math.max(u.wz, cr.z) + 0.55);
              if (cSp && midSp) {
                ctx.strokeStyle = isChirp ? 'rgba(216, 180, 254, 0.88)' : 'rgba(52, 211, 153, 0.85)';
                ctx.lineWidth = 2.1;
                ctx.beginPath();
                ctx.moveTo(cSp.x, cSp.y);
                ctx.quadraticCurveTo(midSp.x, midSp.y, uSp.x, uSp.y);
                ctx.stroke();
              }
            }
          }

          // Yakındaki gürültü yapan insanlardan (sektör içi veya yakın dış) İHA mikrofonuna gelen konuşma girişimi ve filtre ışını
          const hGroups = this.world.humanGroups || [];
          for (const hGrp of hGroups) {
            const dHum = Sim.dist2(u.wx, u.wy, hGrp.wx, hGrp.wy);
            if (dHum <= 10.5) {
              const hSp = this.project(hGrp.wx, hGrp.wy, (hGrp.wz || 0) + 1.65);
              if (hSp) {
                const isFiltered = isChirp || isLong;
                ctx.save();
                ctx.setLineDash([4, 4]);
                ctx.lineDashOffset = -(nowMs * 0.025);
                ctx.strokeStyle = isFiltered ? 'rgba(251, 113, 133, 0.72)' : 'rgba(244, 63, 94, 0.92)';
                ctx.lineWidth = isFiltered ? 1.7 : 2.1;
                ctx.beginPath();
                ctx.moveTo(hSp.x, hSp.y);
                ctx.lineTo(uSp.x, uSp.y);
                ctx.stroke();
                ctx.restore();

                // Işın orta noktasında canlı insan sesi / 3B DOA filtre etiketi
                const mx = (hSp.x + uSp.x) * 0.5;
                const my = (hSp.y + uSp.y) * 0.5 - 8;
                const tagTxt = isChirp
                  ? '🛡️ Chirp İnsan Sesi Filtresi'
                  : isLong
                  ? '🛡️ 3B DOA İnsan Sesi Filtresi'
                  : '🗣️ İnsan Sesi Girişimi';
                ctx.font = '600 9.5px Inter, Segoe UI, sans-serif';
                ctx.textAlign = 'center';
                const tw = ctx.measureText(tagTxt).width + 10;
                ctx.fillStyle = isFiltered ? 'rgba(13, 35, 48, 0.9)' : 'rgba(58, 14, 28, 0.9)';
                ctx.strokeStyle = isFiltered ? 'rgba(52, 211, 153, 0.75)' : 'rgba(251, 113, 133, 0.85)';
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.roundRect(mx - tw * 0.5, my - 9, tw, 17, 4);
                ctx.fill();
                ctx.stroke();
                ctx.fillStyle = isFiltered ? '#a7f3d0' : '#fecdd3';
                ctx.fillText(tagTxt, mx, my + 3);
              }
            }
          }

          // Sahte yankı tuzağı yakınındaysa turuncu sekme ışını çiz
          if (u.lastMeas && (u.lastMeas.isFalseEchoTriggered || u.lastMeas.isFalseEchoRejectedNow)) {
            const sl = sec.slabs[0];
            const rSp = this.project(sec.wx - hx + sl.cx, sec.wy - hy + sl.cy, sl.cz + 0.5);
            const mSp = this.project(this.world.machineries[0].wx, this.world.machineries[0].wy, 1.2);
            if (rSp && mSp) {
              ctx.save();
              ctx.setLineDash([5, 4]);
              ctx.strokeStyle = 'rgba(245, 158, 11, 0.85)';
              ctx.lineWidth = 1.8;
              ctx.beginPath();
              ctx.moveTo(mSp.x, mSp.y);
              ctx.lineTo(rSp.x, rSp.y);
              ctx.lineTo(uSp.x, uSp.y);
              ctx.stroke();
              ctx.restore();
            }
          }
        }
      }

      // 3) 3B Otonom Quadcopter İHA + 4 Kanallı Dörtyüzlü Mikrofon Dizisi
      const centerSp = this.project(u.wx, u.wy, u.wz);
      if (!centerSp) return;

      // Yüzey izdüşüm gölgesi
      const groundSp = this.project(u.wx, u.wy, Math.max(0.1, u.wz - 1.4));
      if (groundSp && u.state === 'FLYING') {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
        ctx.beginPath();
        ctx.ellipse(groundSp.x, groundSp.y, 10, 6, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      const armLen = 0.62;
      const armAngles = [0.78, 2.35, 3.92, 5.50];

      // İniş ayakları ve 4 kol
      for (const a of armAngles) {
        const ax = u.wx + Math.cos(u.yaw + a) * armLen;
        const ay = u.wy + Math.sin(u.yaw + a) * armLen;
        const armSp = this.project(ax, ay, u.wz + 0.05);
        if (!armSp) continue;

        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(centerSp.x, centerSp.y);
        ctx.lineTo(armSp.x, armSp.y);
        ctx.stroke();

        // Pervane diski / bıçakları
        const rPx = Math.max(5, 0.34 * armSp.scale);
        if (u.rotorSpeed > 1.0) {
          // Uçuş halinde: dönen yarı-saydam rotor diski
          ctx.fillStyle = 'rgba(103, 232, 249, 0.26)';
          ctx.strokeStyle = 'rgba(34, 211, 238, 0.8)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.ellipse(armSp.x, armSp.y, rPx, rPx * 0.55, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else {
          // DUR-DİNLE PROTOKOLÜ: Pervaneler tamamen durmuş (sabit bıçak çizgisi)
          const bAng = u.rotorAngle + a;
          ctx.strokeStyle = '#94a3b8';
          ctx.lineWidth = 2.0;
          ctx.beginPath();
          ctx.moveTo(armSp.x - Math.cos(bAng) * rPx, armSp.y - Math.sin(bAng) * rPx * 0.55);
          ctx.lineTo(armSp.x + Math.cos(bAng) * rPx, armSp.y + Math.sin(bAng) * rPx * 0.55);
          ctx.stroke();
        }
      }

      // Gövde kubbesi
      const bodyR = Math.max(5.5, 0.28 * centerSp.scale);
      ctx.fillStyle = u.state === 'LISTENING' ? '#10b981' : '#0ea5e9';
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(centerSp.x, centerSp.y, bodyR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Alt 4-kanallı dörtyüzlü sanal mikrofon dizisi podu
      const micSp = this.project(u.wx, u.wy, u.wz - 0.18);
      if (micSp) {
        ctx.fillStyle = u.listenMode === 'active_chirp' ? '#c084fc' : '#fde047';
        ctx.beginPath();
        ctx.arc(micSp.x, micSp.y, Math.max(3, bodyR * 0.52), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    _drawDust(ctx, dtSec) {
      ctx.fillStyle = 'rgba(203, 213, 225, 0.22)';
      for (const p of this.dust) {
        p.x += p.vx * dtSec;
        p.y += p.vy * dtSec;
        if (p.x > 32) p.x = -32;
        const sp = this.project(p.x, p.y, p.z);
        if (!sp) continue;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  Sim.conductivityColor = conductivityColor;
  Sim.uncertaintyColor = uncertaintyColor;
  Sim.Scene3DRenderer = Scene3DRenderer;
})(window);
