/**
 * ECHO-SAR 3B — Modül 1 & Modül 2
 * Parametrik 3B Enkaz Üreteci (12×12×4 m) ve Hibrit Akustik Motor (250–2000 Hz, Maekawa Kırınımı, Çoklu Yansıma)
 */
(function (global) {
  'use strict';

  const Sim = (global.EchoSar = global.EchoSar || {});

  // Deterministik tohumlu PRNG (Tekrarlanabilir bilimsel test ortamı için - PDF Bölüm 5 & 9)
  function createRng(seed) {
    let s = (seed >>> 0) || 123456789;
    return function rand() {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function dist2(ax, ay, bx, by) {
    const dx = ax - bx;
    const dy = ay - by;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function dist3(ax, ay, az, bx, by, bz) {
    const dx = ax - bx;
    const dy = ay - by;
    const dz = az - bz;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }

  // 4 Oktav Bandı (Hz) ve dalga boyları (c = 343 m/s)
  const OCTAVE_BANDS = [250, 500, 1000, 2000];
  const SOUND_SPEED = 343.0;
  // Frekansa bağlı beton zayıflama katsayıları (dB / metre beton kalınlığı)
  const CONCRETE_ATTEN_DB = [16.0, 23.5, 32.0, 42.5];

  /**
   * Maekawa Kırınım Zayıflaması (dB)
   * N = 2 * delta / lambda (Fresnel sayısı)
   */
  function maekawaDiffractionLossDb(pathDiffMeters, freqHz) {
    const lambda = SOUND_SPEED / freqHz;
    const N = (2.0 * Math.max(0, pathDiffMeters)) / lambda;
    if (N <= -0.19) return 0;
    const val = 10.0 * Math.log10(3.0 + 20.0 * Math.max(0.001, N));
    return clamp(val, 4.8, 26.0);
  }

  /**
   * Deprem Bölgesi (5 adet 12×12×4 m enkaz sektörü + çevre yıkıntılar + iş makineleri + sektör içi/dışı insan gürültü kaynakları + İHA üssü)
   */
  const SECTOR_PRESETS = [
    {
      id: 'A-1',
      code: 'SEKTÖR A-1',
      name: 'Çökmüş Apartman Bloğu',
      densityLabel: 'Yüksek Yoğunluk',
      wx: -15.5,
      wy: 9.5,
      slabCount: 7,
      voidCount: 5,
      silentRatio: 0.4,
      echoTrapCount: 3,
      insideHumanCount: 2,
      insideHumanRole: 'Enkaz Üstü Yakınlar',
      insideHumanPowerDb: 78.0,
      humanNoiseTag: '🗣️ Sektör İçi: 2 Kişi',
      noiseLevelLabel: '82 dBA (Makine + İç İnsan)',
      desc: 'Çok katlı eğik plakalar, enkaz içi insan seslenmesi ve aynasal yankı tuzakları.'
    },
    {
      id: 'B-2',
      code: 'SEKTÖR B-2',
      name: 'Ticari Yapı Enkazı',
      densityLabel: 'Orta Yoğunluk',
      wx: 2.5,
      wy: 11.0,
      slabCount: 6,
      voidCount: 4,
      silentRatio: 0.5,
      echoTrapCount: 2,
      insideHumanCount: 0,
      insideHumanRole: '',
      insideHumanPowerDb: 0,
      humanNoiseTag: '🗣️ Yakın Dış: 3 Kişi',
      noiseLevelLabel: '79 dBA (Ekskavatör + Çevre İnsan)',
      desc: 'Sektör kenarında bekleyen kalabalık gürültüsü, Maekawa kırınımı ve sessiz boşluklar.'
    },
    {
      id: 'C-3',
      code: 'SEKTÖR C-3',
      name: 'Köşe Yıkıntısı (Ağır Gürültü)',
      densityLabel: 'Çok Yüksek / Ağır SNR',
      wx: 19.5,
      wy: 7.5,
      slabCount: 8,
      voidCount: 6,
      silentRatio: 0.35,
      echoTrapCount: 3,
      insideHumanCount: 2,
      insideHumanRole: 'Gönüllü Ekip (İç)',
      insideHumanPowerDb: 80.0,
      humanNoiseTag: '🗣️ İç: 2 + Yakın Dış: 2 Kişi',
      noiseLevelLabel: '89 dBA (Makine + İç/Dış İnsan)',
      desc: 'Ağır iş makinesi + sektör içi ve yakın çevre insan/telsiz gürültüsü; 3B DOA filtre kritik.'
    },
    {
      id: 'D-4',
      code: 'SEKTÖR D-4',
      name: 'Kademeli Döşeme Çökmesi',
      densityLabel: 'Sessiz Boşluk Senaryosu',
      wx: -8.0,
      wy: -9.5,
      slabCount: 6,
      voidCount: 4,
      silentRatio: 0.75,
      echoTrapCount: 2,
      insideHumanCount: 0,
      insideHumanRole: '',
      insideHumanPowerDb: 0,
      humanNoiseTag: '🗣️ Yakın Dış: 2 Kişi',
      noiseLevelLabel: '77 dBA (Jeneratör + Dış Seslenme)',
      desc: 'İçeride boşluklar sessiz, dış kenarda seslenen yakınlar var; Aktif Chirp + DOA gerekir.'
    },
    {
      id: 'E-5',
      code: 'SEKTÖR E-5',
      name: 'Yan Blok Yıkıntısı',
      densityLabel: 'Karışık Eğimli Plakalar',
      wx: 11.5,
      wy: -10.5,
      slabCount: 7,
      voidCount: 5,
      silentRatio: 0.4,
      echoTrapCount: 2,
      insideHumanCount: 2,
      insideHumanRole: 'Enkaz İçi Gönüllüler',
      insideHumanPowerDb: 77.0,
      humanNoiseTag: '🗣️ Sektör İçi: 2 Kişi',
      noiseLevelLabel: '81 dBA (Kırıcı + İç İnsan)',
      desc: 'Dik eğimli (>30°) yüzeyler, sektör içi konuşma gürültüsü ve derin çatlak pencereleri.'
    }
  ];

  function createDisasterWorld(baseSeed) {
    const rng = createRng(baseSeed || 20261202);

    // İHA Kalkış ve Şarj İstasyonu
    const homePad = {
      wx: -25.0,
      wy: -15.5,
      wz: 0.25
    };

    // Saha Çevresindeki İş Makinesi Gürültü Kaynakları (1–3 kaynak her sektörü etkiler)
    const machineries = [
      {
        id: 'M-1',
        name: 'Ağır Ekskavatör #1',
        type: 'excavator',
        wx: -25.5,
        wy: 14.5,
        wz: 0.0,
        powerDb: 94.0,
        rot: 0.35
      },
      {
        id: 'M-2',
        name: 'Hidrolik Kırıcı & Vinç',
        type: 'excavator',
        wx: 29.0,
        wy: 13.5,
        wz: 0.0,
        powerDb: 97.0,
        rot: 2.55
      },
      {
        id: 'M-3',
        name: 'Saha Dizel Jeneratörü',
        type: 'generator',
        wx: 3.5,
        wy: -21.0,
        wz: 0.0,
        powerDb: 88.5,
        rot: 1.57
      }
    ];

    // Sektörlerin Dışında ama Yakınında Konuşan / Seslenen İnsan Grupları (500–2000 Hz konuşma bandı gürültüsü)
    const jx = () => (rng() - 0.5) * 0.6;
    const jy = () => (rng() - 0.5) * 0.5;
    const outsideGroupDefs = [
      {
        id: 'H-OUT-B2',
        sectorId: 'B-2',
        locationType: 'outside',
        label: 'Çevre Kalabalığı',
        shortLabel: 'Dış İnsan Grubu (B-2)',
        powerDb: 79.0,
        wx: 1.8 + jx(),
        wy: 2.3 + jy(),
        wz: 0.0,
        facing: Math.PI * 0.48, // B-2 enkazına dönük
        members: [
          { dx: -0.75, dy: -0.15, isRescue: false, coat: '#f43f5e', pants: '#334155', phase: 0.4 },
          { dx: 0.15, dy: 0.25, isRescue: false, coat: '#fb7185', pants: '#1e293b', phase: 2.1 },
          { dx: 0.90, dy: -0.25, isRescue: true, coat: '#f97316', pants: '#1e293b', phase: 4.0 }
        ]
      },
      {
        id: 'H-OUT-D4',
        sectorId: 'D-4',
        locationType: 'outside',
        label: 'Aile Yakınları',
        shortLabel: 'Dış İnsanlar (D-4)',
        powerDb: 77.5,
        wx: -5.2 + jx(),
        wy: -1.4 + jy(),
        wz: 0.0,
        facing: -Math.PI * 0.55, // D-4 enkazına dönük
        members: [
          { dx: -0.58, dy: -0.08, isRescue: false, coat: '#f43f5e', pants: '#334155', phase: 1.2 },
          { dx: 0.56, dy: 0.12, isRescue: false, coat: '#fb923c', pants: '#1e293b', phase: 3.5 }
        ]
      },
      {
        id: 'H-OUT-C3',
        sectorId: 'C-3',
        locationType: 'outside',
        label: 'Saha Ekibi & Telsiz',
        shortLabel: 'Dış Ekip/Telsiz (C-3)',
        powerDb: 81.0,
        wx: 15.6 + jx(),
        wy: -0.7 + jy(),
        wz: 0.0,
        facing: Math.PI * 0.42, // C-3 enkazına dönük
        members: [
          { dx: -0.55, dy: -0.1, isRescue: true, coat: '#f97316', pants: '#1e293b', phase: 0.9 },
          { dx: 0.58, dy: 0.15, isRescue: true, coat: '#fb7185', pants: '#334155', phase: 2.8 }
        ]
      }
    ];

    const outsideHumanGroups = outsideGroupDefs.map(g => ({
      id: g.id,
      sectorId: g.sectorId,
      locationType: g.locationType,
      label: g.label,
      shortLabel: g.shortLabel,
      powerDb: g.powerDb,
      wx: g.wx,
      wy: g.wy,
      wz: g.wz,
      people: g.members.map((m, i) => ({
        id: `${g.id}-P${i + 1}`,
        groupId: g.id,
        sectorId: g.sectorId,
        locationType: 'outside',
        wx: g.wx + m.dx,
        wy: g.wy + m.dy,
        wz: 0.0,
        facing: g.facing + (i - 0.5) * 0.25,
        isRescue: m.isRescue,
        coat: m.coat,
        pants: m.pants,
        phaseOffset: m.phase,
        powerDb: g.powerDb - 2.0
      }))
    }));

    // Arka plan hasarlı bina kalıntıları (Görsel bağlam için deprem bölgesi atmosferi)
    const ruins = [
      { wx: -29, wy: 2, w: 6.5, d: 9.0, h: 7.5, rot: 0.08, floors: 3 },
      { wx: -6, wy: 23.5, w: 11.0, d: 5.5, h: 9.2, rot: -0.05, floors: 4 },
      { wx: 14, wy: 22.5, w: 9.5, d: 6.0, h: 6.8, rot: 0.11, floors: 3 },
      { wx: 30.5, wy: -4, w: 6.0, d: 10.5, h: 8.4, rot: -0.12, floors: 3 },
      { wx: -19, wy: -22.5, w: 8.0, d: 5.0, h: 5.2, rot: 0.04, floors: 2 },
      { wx: 22, wy: -21.5, w: 8.5, d: 5.5, h: 6.0, rot: -0.07, floors: 2 }
    ];

    const sectors = SECTOR_PRESETS.map((preset, idx) =>
      generateSector(preset, idx, Math.floor(rng() * 1e9) + idx * 7919, machineries, outsideHumanGroups)
    );

    const humanGroups = [...outsideHumanGroups];
    for (const sec of sectors) {
      if (sec.insideHumanGroup) {
        humanGroups.push(sec.insideHumanGroup);
      }
    }

    return {
      seed: baseSeed,
      homePad,
      machineries,
      outsideHumanGroups,
      humanGroups,
      ruins,
      sectors
    };
  }

  /**
   * 12×12×4 m Parametrik Enkaz Sektörü Üreteci + Önbellekli Yüzey Düğümleri (0.5 m çözünürlük -> 24×24 = 576 düğüm)
   */
  function generateSector(preset, index, seed, machineries, outsideHumanGroups) {
    const rng = createRng(seed);
    const SIZE_X = 12.0;
    const SIZE_Y = 12.0;
    const MAX_Z = 4.0;
    const RES = 0.5;
    const GRID_N = 24; // 12m / 0.5m

    // 1) Eğik Beton Plakalar (Tilted Concrete Slabs)
    const slabs = [];
    for (let i = 0; i < preset.slabCount; i++) {
      // Sektör içinde dengeli dağılım
      const col = i % 3;
      const row = Math.floor(i / 3);
      const cx = clamp(2.3 + col * 3.6 + (rng() - 0.5) * 2.1, 1.8, 10.2);
      const cy = clamp(2.4 + row * 3.8 + (rng() - 0.5) * 2.1, 1.8, 10.2);
      const w = 3.2 + rng() * 2.5;
      const d = 2.6 + rng() * 2.3;
      const thickness = 0.30 + rng() * 0.14;
      const yaw = (rng() - 0.5) * Math.PI;
      // Bazı plakalar >30° eğimli olsun ki Güvenlik Katmanı maskelesin!
      const isSteep = (i === preset.slabCount - 1) || (rng() < 0.26);
      const tiltDeg = isSteep ? (32.0 + rng() * 11.0) : (8.0 + rng() * 19.5);
      const tiltRad = (tiltDeg * Math.PI) / 180.0;
      const baseZ = 0.85 + rng() * 1.65;

      slabs.push({
        id: i,
        cx,
        cy,
        cz: baseZ,
        w,
        d,
        thickness,
        yaw,
        tiltDeg,
        tiltRad,
        shade: 0.78 + rng() * 0.24
      });
    }

    // 2) İç Boşluklar (3–8 adet, aktif sesli veya tamamen sessiz) ve Yüzey Çatlak/Yarık Bağlantıları
    const voids = [];
    const crevices = [];
    for (let v = 0; v < preset.voidCount; v++) {
      // Boşlukların birbirinden makul uzaklıkta olması
      let vx = 2.0 + rng() * 8.0;
      let vy = 2.0 + rng() * 8.0;
      for (let attempt = 0; attempt < 12; attempt++) {
        const candX = 1.8 + rng() * 8.4;
        const candY = 1.8 + rng() * 8.4;
        let ok = true;
        for (const prev of voids) {
          if (dist2(candX, candY, prev.x, prev.y) < 2.6) {
            ok = false;
            break;
          }
        }
        if (ok) {
          vx = candX;
          vy = candY;
          break;
        }
      }
      const vz = 0.45 + rng() * 1.15; // Enkaz altı derinlik
      const radius = 0.85 + rng() * 0.65;
      const isSilent = (v === 0) ? (preset.silentRatio >= 0.75 ? false : false) : (rng() < preset.silentRatio);
      // D-4 senaryosunda çoğunluğu sessiz yapalım, en az 1 zayıf pasif, geri kalanı sessiz boşluk olsun
      const silentFlag = preset.id === 'D-4' ? (v > 0) : (v === preset.voidCount - 1 ? true : isSilent);

      const rt60 = 0.56 + rng() * 0.34; // İç boşluk yankılanma süresi (sn)
      const c50 = -4.5 - rng() * 4.2;   // Boşluk rezonansı nedeniyle düşük C50 (dB)
      const sourceDb = silentFlag ? 0.0 : (46.0 + rng() * 13.0);

      // Her iç boşluğun yüzeye sızan 1 veya 2 dar yarığı (duyulabilirlik penceresi merkezi)
      const numCracks = rng() < 0.38 ? 2 : 1;
      const voidCracks = [];
      for (let c = 0; c < numCracks; c++) {
        const offsetAngle = rng() * Math.PI * 2;
        const offsetDist = 0.35 + rng() * 1.25;
        const kx = clamp(vx + Math.cos(offsetAngle) * offsetDist, 1.0, 11.0);
        const ky = clamp(vy + Math.sin(offsetAngle) * offsetDist, 1.0, 11.0);
        const apertureWidth = 0.05 + rng() * 0.14; // 5–19 cm dar yarık
        const crackObj = {
          id: `${preset.id}-W${crevices.length + 1}`,
          voidIndex: v,
          x: kx,
          y: ky,
          z: 0, // Yüzey yüksekliği hesaplanınca doldurulacak
          aperture: apertureWidth,
          couplingDb: -2.2 - rng() * 4.8, // Çok yüksek akustik iletkenlik (-2..-7 dB)
          isSilentVoid: silentFlag,
          discovered: false,
          verifiedMultiView: false
        };
        crevices.push(crackObj);
        voidCracks.push(crackObj);
      }

      voids.push({
        index: v,
        id: `V-${v + 1}`,
        x: vx,
        y: vy,
        z: vz,
        radius,
        isSilent: silentFlag,
        sourceDb,
        rt60,
        c50,
        cracks: voidCracks,
        detected: false
      });
    }

    // 3) Sahte Aynasal Yankı Tuzakları (Eğik beton yüzeylerden çoklu yansıma odakları)
    const echoTraps = [];
    for (let e = 0; e < preset.echoTrapCount; e++) {
      let ex = 1.6 + rng() * 8.8;
      let ey = 1.6 + rng() * 8.8;
      for (let attempt = 0; attempt < 15; attempt++) {
        const cx = 1.5 + rng() * 9.0;
        const cy = 1.5 + rng() * 9.0;
        let farFromTrue = true;
        for (const cr of crevices) {
          if (dist2(cx, cy, cr.x, cr.y) < 2.3) {
            farFromTrue = false;
            break;
          }
        }
        if (farFromTrue) {
          ex = cx;
          ey = cy;
          break;
        }
      }
      echoTraps.push({
        id: `ECHO-${e + 1}`,
        x: ex,
        y: ey,
        z: 0,
        apparentDb: -7.5 - rng() * 4.5, // İlk bakışta güçlü görünen yanıltıcı yankı!
        reflectorSlabIdx: e % slabs.length,
        rejected: false,
        inspectedCount: 0
      });
    }

    // Yardımcı: Herhangi bir (lx, ly) noktasında enkaz yüzey yüksekliği z(x,y) ve eğim hesabı
    function evalSurfaceElevation(lx, ly) {
      // Temel moloz yığını yüksekliği
      const mound =
        0.45 +
        0.55 * Math.sin(lx * 0.42 + index) * Math.cos(ly * 0.38 - index * 0.5) +
        0.35 * Math.exp(-((lx - 6.0) * (lx - 6.0) + (ly - 6.0) * (ly - 6.0)) / 26.0);
      let topZ = clamp(mound, 0.25, 2.2);
      let topSlopeDeg = 9.0;
      let topSlabId = -1;

      for (const s of slabs) {
        const dx = lx - s.cx;
        const dy = ly - s.cy;
        const cosY = Math.cos(-s.yaw);
        const sinY = Math.sin(-s.yaw);
        const rx = dx * cosY - dy * sinY;
        const ry = dx * sinY + dy * cosY;

        if (Math.abs(rx) <= s.w * 0.5 && Math.abs(ry) <= s.d * 0.5) {
          const slabZ = s.cz + rx * Math.sin(s.tiltRad) + s.thickness * 0.5;
          if (slabZ > topZ) {
            topZ = clamp(slabZ, 0.3, MAX_Z - 0.15);
            topSlopeDeg = s.tiltDeg;
            topSlabId = s.id;
          }
        }
      }
      return { z: topZ, slopeDeg: topSlopeDeg, slabId: topSlabId };
    }

    // Çatlak ve sahte yankı yüzey yüksekliklerini ata
    for (const cr of crevices) {
      cr.z = evalSurfaceElevation(cr.x, cr.y).z;
    }
    for (const tr of echoTraps) {
      tr.z = evalSurfaceElevation(tr.x, tr.y).z;
    }

    // Donatı demiri / keskin engel noktaları (çarpışma mesafesi < 0.35 m maskesi için)
    const rebarHazards = [];
    const hazardCount = 5 + Math.floor(rng() * 3);
    for (let h = 0; h < hazardCount; h++) {
      let hx = 1.2 + rng() * 9.6;
      let hy = 1.2 + rng() * 9.6;
      // Gerçek pencerelerin tam üstünü kapatmasın
      let safe = true;
      for (const cr of crevices) {
        if (dist2(hx, hy, cr.x, cr.y) < 1.0) safe = false;
      }
      if (safe) {
        const hz = evalSurfaceElevation(hx, hy).z;
        rebarHazards.push({ x: hx, y: hy, z: hz, height: 0.55 + rng() * 0.45 });
      }
    }

    // 3b) Sektör İçi Gürültü Yapan İnsanlar (Bazı sektörlerde enkaz üstünde konuşan / seslenen gönüllü veya yakınlar)
    const insideHumans = [];
    let insideHumanGroup = null;
    if (preset.insideHumanCount > 0) {
      // Düz ve erişilebilir bir iç nokta seç (gerçek yarıklardan ve merkez etiketinden makul uzaklıkta)
      let anchorLx = 3.2;
      let anchorLy = 3.2;
      let bestAnchorScore = -1e9;
      for (let attempt = 0; attempt < 36; attempt++) {
        const cx = 1.9 + rng() * 8.2;
        const cy = 1.9 + rng() * 8.2;
        const surf = evalSurfaceElevation(cx, cy);
        if (surf.slopeDeg > 27.5) continue;
        let minCrackD = 99;
        for (const cr of crevices) {
          minCrackD = Math.min(minCrackD, dist2(cx, cy, cr.x, cr.y));
        }
        let minRebarD = 99;
        for (const rb of rebarHazards) {
          minRebarD = Math.min(minRebarD, dist2(cx, cy, rb.x, rb.y));
        }
        const distCenter = dist2(cx, cy, 6.0, 6.0);
        // Yarıklara >=1.8m, donatıya >=1.1m, merkeze >=1.5m uzaklık tercih et
        const score =
          Math.min(minCrackD, 3.2) * 2.2 +
          Math.min(minRebarD, 2.0) * 1.4 +
          (distCenter > 1.5 && distCenter < 4.8 ? 1.5 : 0) -
          surf.slopeDeg * 0.06;
        if (score > bestAnchorScore) {
          bestAnchorScore = score;
          anchorLx = cx;
          anchorLy = cy;
        }
      }

      const pairOffsets = [
        { dx: -0.58, dy: -0.22, coat: '#f43f5e', pants: '#1e293b', isRescue: preset.id === 'C-3' },
        { dx: 0.62, dy: 0.28, coat: '#fb923c', pants: '#334155', isRescue: preset.id !== 'A-1' },
        { dx: -0.15, dy: 0.78, coat: '#fb7185', pants: '#1e293b', isRescue: false }
      ];
      let sumWx = 0;
      let sumWy = 0;
      let sumWz = 0;

      for (let hi = 0; hi < preset.insideHumanCount; hi++) {
        const off = pairOffsets[hi % pairOffsets.length];
        const hlx = clamp(anchorLx + off.dx, 1.4, 10.6);
        const hly = clamp(anchorLy + off.dy, 1.4, 10.6);
        const hSurf = evalSurfaceElevation(hlx, hly);
        const hwx = preset.wx - SIZE_X * 0.5 + hlx;
        const hwy = preset.wy - SIZE_Y * 0.5 + hly;
        const hwz = hSurf.z;
        const facingToCenter = Math.atan2(6.0 - hly, 6.0 - hlx);

        insideHumans.push({
          id: `H-IN-${preset.id}-P${hi + 1}`,
          groupId: `H-IN-${preset.id}`,
          sectorId: preset.id,
          locationType: 'inside',
          lx: hlx,
          ly: hly,
          lz: hwz,
          wx: hwx,
          wy: hwy,
          wz: hwz,
          facing: facingToCenter + (hi === 0 ? 0.35 : -0.35),
          isRescue: off.isRescue,
          coat: off.coat,
          pants: off.pants,
          phaseOffset: hi * 2.1 + index * 0.9,
          powerDb: preset.insideHumanPowerDb - 1.8
        });
        sumWx += hwx;
        sumWy += hwy;
        sumWz += hwz;
      }

      const cnt = insideHumans.length;
      insideHumanGroup = {
        id: `H-IN-${preset.id}`,
        sectorId: preset.id,
        locationType: 'inside',
        label: preset.insideHumanRole || 'Enkaz İçi İnsanlar',
        shortLabel: `İç İnsan (${preset.id})`,
        powerDb: preset.insideHumanPowerDb,
        lx: insideHumans.reduce((a, p) => a + p.lx, 0) / cnt,
        ly: insideHumans.reduce((a, p) => a + p.ly, 0) / cnt,
        lz: sumWz / cnt,
        wx: sumWx / cnt,
        wy: sumWy / cnt,
        wz: sumWz / cnt,
        people: insideHumans
      };
    }

    // Bu sektörün hemen dış sınırına konumlanmış yakın dış insan grupları (etiket/rapor gösterimi için)
    const nearbyOutsideHumans = (outsideHumanGroups || []).filter(g => g.sectorId === preset.id);

    // Bu sektörde gürültü hesabı yapılacak tüm insan grupları (iç + dış)
    const relevantHumanGroups = [...(outsideHumanGroups || [])];
    if (insideHumanGroup) relevantHumanGroups.push(insideHumanGroup);

    // 4) Önbellekli 24×24 Yüzey Düğümleri ve Gerçek 3B Akustik İletkenlik Alanı (<1 ms adım süresi için önbellekleme)
    const nodes = [];
    let maskedSlopeNodes = 0;
    let maskedClearanceNodes = 0;
    let maskedHumanNodes = 0;

    for (let gy = 0; gy < GRID_N; gy++) {
      for (let gx = 0; gx < GRID_N; gx++) {
        const lx = (gx + 0.5) * RES;
        const ly = (gy + 0.5) * RES;
        const wx = preset.wx - SIZE_X * 0.5 + lx;
        const wy = preset.wy - SIZE_Y * 0.5 + ly;

        const surf = evalSurfaceElevation(lx, ly);

        // En yakın donatı / dik plaka kenarı çarpışma açıklığı (m)
        let minClearance = 0.85;
        for (const rb of rebarHazards) {
          const d = dist2(lx, ly, rb.x, rb.y);
          if (d < minClearance) minClearance = d;
        }

        // Sektör içi insanlara güvenli mesafe (İHA insan üzerine iniş yapamaz: >= 0.75 m)
        let minHumanClearance = 9.9;
        for (const hp of insideHumans) {
          const dh = dist2(lx, ly, hp.lx, hp.ly);
          if (dh < minHumanClearance) minHumanClearance = dh;
        }

        const slopeSafe = surf.slopeDeg <= 30.0;
        const clearanceSafe = minClearance >= 0.35;
        const humanSafe = minHumanClearance >= 0.75;
        if (!slopeSafe) maskedSlopeNodes++;
        if (!clearanceSafe) maskedClearanceNodes++;
        if (!humanSafe) maskedHumanNodes++;

        // İş makinesi gürültüsü + Beton plaka gürültü gölgesi (Maekawa engellemesi)
        let totalMachineryLinear = 0;
        let shadowBenefitDb = 0;
        for (const mac of machineries) {
          const dMac = Math.max(4.0, dist2(wx, wy, mac.wx, mac.wy));
          const freeSpaceDb = mac.powerDb - 20.0 * Math.log10(dMac) - 8.0;

          // Düğüm ile iş makinesi arasında daha yüksek bir beton plaka varsa gürültü gölgesi oluşur!
          const dirX = (mac.wx - wx) / dMac;
          const dirY = (mac.wy - wy) / dMac;
          const checkLx = clamp(lx + dirX * 1.4, 0.2, 11.8);
          const checkLy = clamp(ly + dirY * 1.4, 0.2, 11.8);
          const barrierZ = evalSurfaceElevation(checkLx, checkLy).z;
          let barrierLoss = 0;
          if (barrierZ > surf.z + 0.32) {
            const pathDiff = Math.sqrt(1.4 * 1.4 + Math.pow(barrierZ - surf.z, 2)) - 1.4;
            barrierLoss = maekawaDiffractionLossDb(pathDiff, 500);
          }
          shadowBenefitDb = Math.max(shadowBenefitDb, barrierLoss);
          const effectiveMacDb = freeSpaceDb - barrierLoss;
          totalMachineryLinear += Math.pow(10, effectiveMacDb / 10.0);
        }
        const machineryNoiseDb = 10.0 * Math.log10(Math.max(1e-3, totalMachineryLinear));

        // İnsan konuşma / seslenme gürültüsü (500–2000 Hz konuşma bandı + 1000 Hz Maekawa plaka gölgesi)
        let totalHumanLinear = 0;
        let maxHumanContribDb = 0;
        let nearestHumanGroup = null;
        for (const hGrp of relevantHumanGroups) {
          const dHum = Math.max(1.2, dist2(wx, wy, hGrp.wx, hGrp.wy));
          if (dHum > 20.0) continue;
          const freeSpeechDb = hGrp.powerDb - 20.0 * Math.log10(dHum) - 5.5;

          const dirX = (hGrp.wx - wx) / dHum;
          const dirY = (hGrp.wy - wy) / dHum;
          const checkDist = Math.min(1.3, dHum * 0.45);
          const checkLx = clamp(lx + dirX * checkDist, 0.2, 11.8);
          const checkLy = clamp(ly + dirY * checkDist, 0.2, 11.8);
          const barrierZ = evalSurfaceElevation(checkLx, checkLy).z;
          let speechBarrierLoss = 0;
          if (barrierZ > surf.z + 0.30) {
            const pathDiff = Math.sqrt(checkDist * checkDist + Math.pow(barrierZ - surf.z, 2)) - checkDist;
            speechBarrierLoss = maekawaDiffractionLossDb(pathDiff, 1000);
          }
          shadowBenefitDb = Math.max(shadowBenefitDb, speechBarrierLoss * 0.85);
          const effSpeechDb = freeSpeechDb - speechBarrierLoss;
          if (effSpeechDb > maxHumanContribDb) {
            maxHumanContribDb = effSpeechDb;
            nearestHumanGroup = hGrp;
          }
          totalHumanLinear += Math.pow(10, effSpeechDb / 10.0);
        }
        const humanNoiseDb = totalHumanLinear > 1e-3 ? clamp(10.0 * Math.log10(totalHumanLinear), 30.0, 86.0) : 30.0;
        const ambientNoiseDb = 10.0 * Math.log10(Math.max(1e-3, totalMachineryLinear + totalHumanLinear));

        // Gerçek Akustik İletkenlik (dB: -45 dB sağır beton -> -2 dB açık duyulabilirlik penceresi)
        // 4 oktav bandında yarık sızıntısı + Maekawa kırınımı + beton zayıflaması
        let bestConductivityDb = -43.5 - rng() * 2.0;
        let linkedVoidIdx = -1;
        let isSilentLink = false;
        const bandConductivity = [-46, -46, -46, -46];

        for (const cr of crevices) {
          const dCrack = dist2(lx, ly, cr.x, cr.y);
          // Yarık çevresinde Maekawa kırınımı + yüzey sızıntısı
          for (let b = 0; b < 4; b++) {
            const freq = OCTAVE_BANDS[b];
            const directLeak =
              cr.couplingDb -
              (dCrack < 0.45
                ? dCrack * 5.2
                : 2.3 + maekawaDiffractionLossDb(dCrack * 0.28, freq) + dCrack * (3.2 + b * 1.35));
            // Doğrudan beton içinden sızıntı (kalın plaka yüksek frekansı bastırır)
            const vObj = voids[cr.voidIndex];
            const dVoid3 = dist3(lx, ly, surf.z, vObj.x, vObj.y, vObj.z);
            const throughSlab = -8.0 - CONCRETE_ATTEN_DB[b] * Math.max(0.35, dVoid3 * 0.42);
            const combinedBand = 10.0 * Math.log10(Math.pow(10, directLeak / 10) + Math.pow(10, throughSlab / 10));
            if (combinedBand > bandConductivity[b]) {
              bandConductivity[b] = clamp(combinedBand, -46.0, -1.5);
            }
          }

          const avgCond =
            0.32 * bandConductivity[0] +
            0.30 * bandConductivity[1] +
            0.22 * bandConductivity[2] +
            0.16 * bandConductivity[3];

          const localPeak =
            cr.couplingDb -
            (dCrack < 0.55 ? dCrack * 6.0 : 3.3 + dCrack * 7.4);

          const nodeCond = Math.max(avgCond, localPeak);
          if (nodeCond > bestConductivityDb) {
            bestConductivityDb = clamp(nodeCond, -45.0, -1.8);
            if (dCrack < 1.65) {
              linkedVoidIdx = cr.voidIndex;
              isSilentLink = cr.isSilentVoid;
            }
          }
        }

        // Sahte aynasal yankı etkisi (Pasif tek bakışta yüksek görünen yanıltıcı yansıma)
        let falseEchoBoostDb = -60.0;
        let trapRef = null;
        for (const tr of echoTraps) {
          const dTrap = dist2(lx, ly, tr.x, tr.y);
          if (dTrap < 1.55) {
            const boost = tr.apparentDb - dTrap * 9.5;
            if (boost > falseEchoBoostDb) {
              falseEchoBoostDb = boost;
              trapRef = tr;
            }
          }
        }

        nodes.push({
          idx: gy * GRID_N + gx,
          gx,
          gy,
          lx,
          ly,
          lz: surf.z,
          wx,
          wy,
          wz: surf.z,
          slopeDeg: surf.slopeDeg,
          clearanceM: minClearance,
          humanClearanceM: minHumanClearance,
          slabId: surf.slabId,
          safeStatic: slopeSafe && clearanceSafe && humanSafe,
          slopeSafe,
          clearanceSafe,
          humanSafe,
          machineryNoiseDb,
          humanNoiseDb,
          nearestHumanGroup: humanNoiseDb >= 50.0 ? nearestHumanGroup : null,
          ambientNoiseDb,
          shadowBenefitDb,
          trueConductivityDb: bestConductivityDb,
          bandConductivity,
          linkedVoidIdx,
          isSilentLink,
          falseEchoBoostDb,
          trapRef
        });
      }
    }

    return {
      ...preset,
      seed,
      sizeX: SIZE_X,
      sizeY: SIZE_Y,
      maxZ: MAX_Z,
      res: RES,
      gridN: GRID_N,
      slabs,
      voids,
      crevices,
      echoTraps,
      rebarHazards,
      insideHumans,
      insideHumanGroup,
      nearbyOutsideHumans,
      nodes,
      maskedSlopeNodes,
      maskedClearanceNodes,
      maskedHumanNodes,
      scanned: false,
      lastReport: null,
      evalSurfaceElevation
    };
  }

  /**
   * Modül 2 & 3: Hibrit Akustik Ölçüm ve 4-Mikrofonlu "Dur-Dinle" Öznitelik Çıkarımı
   * Kip seçenekleri:
   * - 'short_passive': Kısa pasif dinleme (düşük enerji, hızlı tarama)
   * - 'long_passive' : Uzun pasif dinleme (aralıklı zayıf sesleri yakalar, 3B DOA insan sesi bastırma + SNR kazancı)
   * - 'active_chirp' : Aktif eşleşik filtreli chirp darbesi (sessiz boşlukları C50/RT60 ile yakalar, insan sesine dayanıklı!)
   */
  function performStopAndListenMeasurement(sector, node, mode, visitHistory, rngFn) {
    const rand = rngFn || Math.random;
    const trueCond = node.trueConductivityDb; // [-45 .. -2] dB

    // Aktif veya pasif kaynağın sinyali
    let passiveSignalDb = -52.0;
    let cavityRt60 = 0.16 + rand() * 0.05; // Sağır beton yüzeyde kısa sönümleme
    let cavityC50 = 7.5 + rand() * 2.0;    // Sağır yüzeyde yüksek C50

    if (node.linkedVoidIdx >= 0) {
      const vObj = sector.voids[node.linkedVoidIdx];
      cavityRt60 = vObj.rt60 * clamp((trueCond + 32) / 26, 0.25, 1.0);
      cavityC50 = vObj.c50 * clamp((trueCond + 30) / 25, 0.2, 1.0);
      if (!vObj.isSilent) {
        // Aralıklı zayıf canlı akustik sinyali: uzun pasif dinlemede yakalama olasılığı çok daha yüksek
        const intermittencyFactor = mode === 'long_passive' ? 1.0 : (rand() < 0.72 ? 0.85 : 0.35);
        passiveSignalDb = (vObj.sourceDb * intermittencyFactor) + trueCond;
      } else {
        // Sessiz boşluk: pasif dinlemede yalnızca çok zayıf yapısal mikro-titreşim sızıntısı var
        passiveSignalDb = -36.0 + (trueCond + 20.0) * 0.35;
      }
    } else {
      passiveSignalDb = -46.0 + (trueCond + 45.0) * 0.55;
    }

    // Sahte Aynasal Yankı Kontrolü (Çoklu Bakış Tutarlılığı - PDF Bölüm 6 & 7)
    let isFalseEchoTriggered = false;
    let isFalseEchoRejectedNow = false;
    if (node.trapRef && !node.trapRef.rejected && node.falseEchoBoostDb > -18.0) {
      // Yakın çevrede (< 2.2m) daha önce başka bir ölçüm yapıldıysa çoklu bakış tutarlılığı sahte yankıyı yakalar!
      let nearbyPriorViews = 0;
      for (const prev of visitHistory) {
        const dPrev = dist2(node.lx, node.ly, prev.node.lx, prev.node.ly);
        if (dPrev > 0.35 && dPrev <= 2.35) {
          nearbyPriorViews++;
        }
      }
      node.trapRef.inspectedCount++;
      if (nearbyPriorViews >= 1 || mode === 'active_chirp' || node.trapRef.inspectedCount >= 2) {
        node.trapRef.rejected = true;
        isFalseEchoRejectedNow = true;
      } else {
        isFalseEchoTriggered = true;
      }
    }

    // İnsan Konuşma / Seslenme Gürültüsü Etkileşimi ve 4-Mikrofon 3B DOA / Eşleşik Filtre Bastırması
    const humanNoiseDb = node.humanNoiseDb || 30.0;
    const humanInterferenceDetected = humanNoiseDb >= 54.0 && !!node.nearestHumanGroup;
    let humanSuppressionDb = 0.0;
    let humanNoiseFiltered = false;
    if (humanInterferenceDetected) {
      if (mode === 'active_chirp') {
        // Eşleşik filtreli aktif chirp darbesi insan konuşma spektrumuna dik olduğu için yüksek bastırma sağlar
        humanSuppressionDb = 13.5 + rand() * 2.5;
        humanNoiseFiltered = true;
      } else if (mode === 'long_passive') {
        // 4-mikrofonlu dörtyüzlü dizi 3B geliş açısı (yatay insan sesi vs enkaz altı düşey sızıntı) ile filtreler
        humanSuppressionDb = 9.5 + rand() * 2.2;
        humanNoiseFiltered = true;
      } else if (node.shadowBenefitDb >= 4.2) {
        humanSuppressionDb = 6.5;
        humanNoiseFiltered = true;
      } else {
        // Kısa pasif kip: yüzey insan konuşması 500–2000 Hz bandında anlık girişim yaratır
        humanSuppressionDb = 2.0;
      }
    }
    const residualHumanPenaltyDb = humanInterferenceDetected
      ? Math.max(0, (humanNoiseDb - 52.0) * 0.45 - humanSuppressionDb * 0.42)
      : 0;

    // Etkin SNR ve Kipe Göre Tahmin Edilen Akustik İletkenlik (GP gözlemi y_obs)
    const integrationGainDb = mode === 'long_passive' ? 5.8 : mode === 'active_chirp' ? 9.5 : 1.5;
    const effectiveSnrDb =
      (mode === 'active_chirp' ? 62.0 + trueCond : passiveSignalDb + 42.0) -
      (node.ambientNoiseDb - 52.0) -
      residualHumanPenaltyDb +
      integrationGainDb;

    let observedConductivityDb;
    let obsNoiseStd;

    if (mode === 'active_chirp') {
      // Aktif Chirp: Hem aktif hem SESSİZ boşlukların gerçek akustik iletkenliğini C50/RT60 ile yüksek doğrulukla ölçer!
      obsNoiseStd = 1.45 + (humanInterferenceDetected ? 0.25 : 0);
      observedConductivityDb = trueCond + (rand() - 0.5) * 2.2;
    } else if (mode === 'long_passive') {
      obsNoiseStd = 2.1 + (humanInterferenceDetected ? 0.45 : 0);
      if (node.isSilentLink) {
        // Sessiz boşlukta pasif dinleme sadece hafif yarık empedans farkı sezer ("şüpheli sessiz yarık")
        observedConductivityDb = Math.min(trueCond * 0.55 - 9.5, -16.5) + (rand() - 0.5) * 2.8;
      } else {
        observedConductivityDb = trueCond + (rand() - 0.5) * 2.6;
      }
    } else {
      // Kısa pasif: insan konuşma gürültüsü yakınsa gözlem belirsizliği artar
      const speechJitter = humanInterferenceDetected ? 1.4 : 0;
      obsNoiseStd = 3.1 + speechJitter;
      if (node.isSilentLink) {
        observedConductivityDb = -26.0 + (trueCond + 30.0) * 0.32 + (rand() - 0.5) * (3.5 + speechJitter * 1.6);
      } else {
        observedConductivityDb = trueCond + (rand() - 0.5) * (3.8 + speechJitter * 1.8);
      }
    }

    // Eğer henüz elenmemiş sahte yankı varsa tek bakışta yanıltıcı yüksek sinyal üretir
    if (isFalseEchoTriggered) {
      observedConductivityDb = Math.max(observedConductivityDb, node.falseEchoBoostDb + (rand() - 0.5) * 2.0);
    }

    observedConductivityDb = clamp(observedConductivityDb, -45.0, -1.5);

    // 4 Oktav Bandı Tayfsal Enerji (0..100% görselleştirme için normalize)
    // İş makinesi 250 Hz'de, insan konuşma gürültüsü 500–2000 Hz konuşma formantlarında yükselme oluşturur!
    const octaveLevels = node.bandConductivity.map((bDb, idx) => {
      const modeBoost = mode === 'active_chirp' ? 12 : mode === 'long_passive' ? 5 : 0;
      const macFloor = idx === 0 ? ((node.machineryNoiseDb || node.ambientNoiseDb) - 64) * 0.8 : ((node.machineryNoiseDb || node.ambientNoiseDb) - 72) * 0.35;
      const speechWeights = [0.12, 0.72, 0.95, 0.65];
      const speechFloor = humanInterferenceDetected
        ? Math.max(0, (humanNoiseDb - 50) * speechWeights[idx] * (humanNoiseFiltered ? 0.45 : 0.92))
        : 0;
      const raw = clamp(((bDb + 46.0 + modeBoost) / 45.0) * 86.0 + Math.max(0, macFloor * 0.55) + speechFloor, 6, 98);
      return Math.round(raw);
    });

    // GCC-PHAT ve SRP-PHAT öznitelikleri
    const gccConsistency = isFalseEchoTriggered
      ? 0.42 + rand() * 0.14 // Tek bakışta sahte yankıda faz tutarlılığı orta-şüpheli
      : clamp(
          ((observedConductivityDb + 45.0) / 43.0) * 0.88 +
            0.1 -
            (humanInterferenceDetected && !humanNoiseFiltered ? 0.14 : 0),
          0.12,
          0.98
        );

    const srpPowerDb = clamp(observedConductivityDb + integrationGainDb * 0.4, -44.0, -0.8);

    // Pencere ve boşluk doğrulama kontrolü
    let confirmedWindow = null;
    if (!isFalseEchoTriggered && observedConductivityDb >= -13.2) {
      for (const cr of sector.crevices) {
        if (dist2(node.lx, node.ly, cr.x, cr.y) <= 1.35) {
          // Sessiz boşluk yalnızca Aktif Chirp (veya çoklu yüksek çözünürlüklü doğrulama) ile kesinleşir
          if (!cr.isSilentVoid || mode === 'active_chirp') {
            cr.discovered = true;
            cr.verifiedMultiView = true;
            sector.voids[cr.voidIndex].detected = true;
            confirmedWindow = cr;
          }
        }
      }
    }

    return {
      node,
      mode,
      observedConductivityDb,
      obsNoiseStd,
      effectiveSnrDb,
      shadowBenefitDb: node.shadowBenefitDb,
      humanNoiseDb,
      humanInterferenceDetected,
      humanNoiseFiltered,
      humanSuppressionDb,
      humanSourceGroup: node.nearestHumanGroup,
      gccConsistency,
      srpPowerDb,
      rt60: cavityRt60,
      c50: cavityC50,
      octaveLevels,
      isFalseEchoTriggered,
      isFalseEchoRejectedNow,
      confirmedWindow,
      suspiciousSilentAnomaly:
        mode !== 'active_chirp' &&
        node.isSilentLink &&
        node.trueConductivityDb > -14.0 &&
        !confirmedWindow
    };
  }

  Sim.OCTAVE_BANDS = OCTAVE_BANDS;
  Sim.createRng = createRng;
  Sim.clamp = clamp;
  Sim.dist2 = dist2;
  Sim.dist3 = dist3;
  Sim.createDisasterWorld = createDisasterWorld;
  Sim.performStopAndListenMeasurement = performStopAndListenMeasurement;
})(window);
