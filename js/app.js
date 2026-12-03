/**
 * ECHO-SAR 3B — Ana Uygulama Denetleyicisi
 * Deprem bölgesi seçimi, İHA uçuş/dur-dinle animasyon döngüsü, canlı telemetri ve sonuç akustik harita raporu
 */
(function (global) {
  'use strict';

  const Sim = (global.EchoSar = global.EchoSar || {});

  const els = {
    policySelect: document.getElementById('policySelect'),
    overlaySelect: document.getElementById('overlaySelect'),
    speedGroup: document.getElementById('speedGroup'),
    btnMobileMenu: document.getElementById('btnMobileMenu'),
    topbarControls: document.getElementById('topbarControls'),
    viewportShell: document.getElementById('viewportShell'),
    btnXray: document.getElementById('btnXray'),
    btnAudio: document.getElementById('btnAudio'),
    btnResetZone: document.getElementById('btnResetZone'),
    btnStageFocus: document.getElementById('btnStageFocus'),
    btnPresentation: document.getElementById('btnPresentation'),
    btnNewScene: document.getElementById('btnNewScene'),
    cardSectors: document.getElementById('cardSectors'),
    cardModules: document.getElementById('cardModules'),
    cardEventLog: document.getElementById('cardEventLog'),
    cardSafety: document.getElementById('cardSafety'),
    cardAcoustics: document.getElementById('cardAcoustics'),
    cardGpPreview: document.getElementById('cardGpPreview'),
    sectorList: document.getElementById('sectorList'),
    simStateBadge: document.getElementById('simStateBadge'),
    modulePipeline: document.getElementById('modulePipeline'),
    stepCounter: document.getElementById('stepCounter'),
    eventLog: document.getElementById('eventLog'),
    simCanvas: document.getElementById('simCanvas'),
    hudPrompt: document.getElementById('hudPrompt'),
    hudPromptText: document.getElementById('hudPromptText'),
    uavLivePill: document.getElementById('uavLivePill'),
    pillState: document.getElementById('pillState'),
    pillMode: document.getElementById('pillMode'),
    pillSelfNoise: document.getElementById('pillSelfNoise'),
    hoverTooltip: document.getElementById('hoverTooltip'),
    btnOpenReportFloating: document.getElementById('btnOpenReportFloating'),
    batteryText: document.getElementById('batteryText'),
    batteryBar: document.getElementById('batteryBar'),
    energySpentText: document.getElementById('energySpentText'),
    clearanceVal: document.getElementById('clearanceVal'),
    maskedClearanceCount: document.getElementById('maskedClearanceCount'),
    slopeVal: document.getElementById('slopeVal'),
    maskedSlopeCount: document.getElementById('maskedSlopeCount'),
    oct250: document.getElementById('oct250'),
    oct500: document.getElementById('oct500'),
    oct1000: document.getElementById('oct1000'),
    oct2000: document.getElementById('oct2000'),
    featGcc: document.getElementById('featGcc'),
    featSrp: document.getElementById('featSrp'),
    featReverb: document.getElementById('featReverb'),
    featSnr: document.getElementById('featSnr'),
    uncertaintyPct: document.getElementById('uncertaintyPct'),
    miniGpCanvas: document.getElementById('miniGpCanvas'),
    miniUncertCanvas: document.getElementById('miniUncertCanvas'),
    kpiWindows: document.getElementById('kpiWindows'),
    kpiSilent: document.getElementById('kpiSilent'),
    kpiEchoRejected: document.getElementById('kpiEchoRejected'),

    // Sonuç Modalı
    reportModal: document.getElementById('reportModal'),
    reportTitle: document.getElementById('reportTitle'),
    reportSubtitle: document.getElementById('reportSubtitle'),
    btnRescanOtherPolicy: document.getElementById('btnRescanOtherPolicy'),
    btnCloseReport: document.getElementById('btnCloseReport'),
    repWindowsCount: document.getElementById('repWindowsCount'),
    repCaptureRate: document.getElementById('repCaptureRate'),
    repSilentCount: document.getElementById('repSilentCount'),
    repFalseEchoes: document.getElementById('repFalseEchoes'),
    repHumanFiltered: document.getElementById('repHumanFiltered'),
    repHumanBreakdown: document.getElementById('repHumanBreakdown'),
    repUncertDrop: document.getElementById('repUncertDrop'),
    repMaeText: document.getElementById('repMaeText'),
    repSafetyStatus: document.getElementById('repSafetyStatus'),
    repEnergyUsed: document.getElementById('repEnergyUsed'),
    reportMapTabs: document.getElementById('reportMapTabs'),
    reportMainMap: document.getElementById('reportMainMap'),
    reportMapTooltip: document.getElementById('reportMapTooltip'),
    sliceCoordLabel: document.getElementById('sliceCoordLabel'),
    reportCrossSection: document.getElementById('reportCrossSection'),
    priorityWindowTable: document.getElementById('priorityWindowTable'),
    reportBenchmarkCanvas: document.getElementById('reportBenchmarkCanvas'),
    benchmarkSection: document.getElementById('benchmarkSection'),
    reportSummaryKpis: document.getElementById('reportSummaryKpis'),
    reportMapPanel: document.getElementById('reportMapPanel'),

    // Jüri Sunum Modu Çubuğu
    tourBar: document.getElementById('tourBar'),
    tourStepBadge: document.getElementById('tourStepBadge'),
    tourDots: document.getElementById('tourDots'),
    tourTitle: document.getElementById('tourTitle'),
    tourDesc: document.getElementById('tourDesc'),
    btnTourPrev: document.getElementById('btnTourPrev'),
    btnTourNext: document.getElementById('btnTourNext'),
    btnTourExit: document.getElementById('btnTourExit')
  };

  const state = {
    seedCounter: 20261202,
    world: null,
    renderer: null,
    audio: new Sim.AcousticAudioSynth(),
    speedMult: 1,
    activeSector: null,
    session: null,

    // Görev Fazı: 'IDLE' | 'TRANSIT_TO_SECTOR' | 'MOVE_TO_NODE' | 'STOP_AND_LISTEN' | 'RETURN_HOME' | 'DONE'
    phase: 'IDLE',
    flightFrom: null,
    flightTo: null,
    flightProgress: 0,
    flightDurationSec: 1.0,
    pendingAction: null,
    dwellRemainingSec: 0,

    // Rapor Görüntüleme Durumu
    currentReport: null,
    reportLayer: 'conductivity',
    selectedSliceY: 6.0,

    // Sunum ve Odak Modları
    stageFocus: false,
    tourActive: false,
    tourStep: 0
  };

  function addLog(text, type) {
    const div = document.createElement('div');
    div.className = `log-entry ${type || ''}`;
    div.textContent = text;
    els.eventLog.prepend(div);
    while (els.eventLog.children.length > 40) {
      els.eventLog.removeChild(els.eventLog.lastChild);
    }
  }

  function highlightModule(modIndex) {
    const items = els.modulePipeline.querySelectorAll('li');
    items.forEach(li => {
      const m = Number(li.getAttribute('data-mod'));
      li.classList.toggle('active', m === modIndex || modIndex === 0);
    });
  }

  function renderSectorCards() {
    els.sectorList.innerHTML = '';
    for (const sec of state.world.sectors) {
      const isSelected = state.activeSector && state.activeSector.id === sec.id;
      const isScanning = isSelected && state.phase !== 'IDLE' && state.phase !== 'DONE';

      const hasInsideHumans = (sec.insideHumans || []).length > 0;
      const item = document.createElement('div');
      item.className = `sector-item ${isSelected ? 'selected' : ''} ${sec.scanned ? 'scanned' : ''}`;
      item.innerHTML = `
        <div class="sector-top">
          <span class="sector-name">${sec.code} • ${sec.name}</span>
          <span class="sector-status ${isScanning ? 'scanning' : sec.scanned ? 'done' : ''}">
            ${isScanning ? 'TARANIYOR' : sec.scanned ? 'HARİTALANDI' : 'HAZIR'}
          </span>
        </div>
        <div class="sector-meta">
          <span>${sec.densityLabel}</span>
          <span>${sec.noiseLevelLabel}</span>
        </div>
        <div class="sector-human-row">
          <span class="sector-human-tag ${hasInsideHumans ? '' : 'outside-only'}">${sec.humanNoiseTag || '🗣️ İnsan Gürültüsü'}</span>
        </div>
      `;
      item.addEventListener('click', () => {
        startSectorMission(sec);
        if (window.innerWidth <= 1080 && els.viewportShell) {
          els.viewportShell.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
      els.sectorList.appendChild(item);
    }
  }

  /**
   * Kullanıcı 3B sahneden veya sol listeden bir enkaz bölgesine tıkladığında görevi başlatır!
   */
  function startSectorMission(sector) {
    if (!sector) return;

    // Eğer taranmış bir sektöre tekrar tıklanırsa ve aktif tarama yoksa doğrudan yeniden tarama başlatabilir
    state.activeSector = sector;
    const policy = els.policySelect.value;
    state.session = new Sim.ExplorationSession(sector, policy, sector.seed + Math.floor(Math.random() * 900));

    state.renderer.activeSector = sector;
    state.renderer.session = state.session;
    state.renderer.focusSector(sector);

    els.reportModal.classList.add('hidden');
    els.btnOpenReportFloating.classList.add('hidden');
    els.uavLivePill.classList.remove('hidden');

    els.simStateBadge.textContent = 'TARAMA AKTİF';
    els.simStateBadge.className = 'badge badge-active';

    els.maskedSlopeCount.textContent = `Maskelenen: ${sector.maskedSlopeNodes} düğüm`;
    const humanMaskTxt = sector.maskedHumanNodes > 0 ? ` (+${sector.maskedHumanNodes} insan)` : '';
    els.maskedClearanceCount.textContent = `Maskelenen: ${sector.maskedClearanceNodes} düğüm${humanMaskTxt}`;

    // İlk hedef düğümü MaskablePPO (veya seçili politika) ile belirle
    const firstAction = state.session.selectNextAction();
    state.pendingAction = firstAction;

    // İHA üsten (veya mevcut konumundan) seçilen sektöre havalanır
    const uav = state.renderer.uav;
    uav.trail = [{ wx: uav.wx, wy: uav.wy, wz: Math.max(1.2, uav.wz) }];
    state.flightFrom = { wx: uav.wx, wy: uav.wy, wz: uav.wz };
    state.flightTo = {
      wx: firstAction.node.wx,
      wy: firstAction.node.wy,
      wz: firstAction.node.wz + 0.24
    };
    state.flightProgress = 0;
    const dist = Sim.dist3(state.flightFrom.wx, state.flightFrom.wy, state.flightFrom.wz, state.flightTo.wx, state.flightTo.wy, state.flightTo.wz);
    state.flightDurationSec = Sim.clamp(0.75 + dist * 0.045, 0.85, 2.2);
    state.phase = 'TRANSIT_TO_SECTOR';

    uav.state = 'FLYING';
    uav.rotorSpeed = 28.0;
    uav.listenMode = null;
    state.audio.setFlightState(true, false);

    const policyLabel =
      policy === 'ppo' ? 'MaskablePPO' : policy === 'grid' ? 'Sabit Izgara' : 'Açgözlü İzleme';

    els.hudPromptText.innerHTML = `<strong>${sector.code} (${sector.name}):</strong> İHA bölgeye yönlendirildi • Politika: ${policyLabel}`;
    els.eventLog.innerHTML = '';
    addLog(`[M1] ${sector.code} 12×12×4 m enkaz hacmi yüklendi (${sector.slabs.length} eğik plaka).`, 'info');
    const inCnt = (sector.insideHumans || []).length;
    const outCnt = (sector.nearbyOutsideHumans || []).reduce((a, g) => a + (g.people ? g.people.length : 0), 0);
    if (inCnt > 0 || outCnt > 0) {
      addLog(
        `[M1] İnsan gürültüsü aktif: ${inCnt} sektör içi, ${outCnt} yakın dış kişi (500–2000 Hz konuşma girişimi modelleniyor).`,
        'human'
      );
    }
    const humanMaskInfo = sector.maskedHumanNodes > 0 ? `, ${sector.maskedHumanNodes} insan güvenlik (<0.75m)` : '';
    addLog(`[M5] Güvenlik katmanı aktif: ${sector.maskedSlopeNodes} dik eğim (>30°), ${sector.maskedClearanceNodes} dar engel (<0.35m)${humanMaskInfo} maskelendi.`, 'info');
    addLog(`[İHA] Kalkış yapıldı → İlk hedef (${firstAction.node.lx.toFixed(1)}m, ${firstAction.node.ly.toFixed(1)}m).`, 'info');

    highlightModule(5);
    updateTelemetryUI(null);
    renderSectorCards();
  }

  function advanceToNextDecision() {
    const nextAction = state.session.selectNextAction();
    if (!nextAction || state.session.finished) {
      beginReturnToHome();
      return;
    }

    state.pendingAction = nextAction;
    const uav = state.renderer.uav;
    state.flightFrom = { wx: uav.wx, wy: uav.wy, wz: uav.wz };
    state.flightTo = {
      wx: nextAction.node.wx,
      wy: nextAction.node.wy,
      wz: nextAction.node.wz + 0.24
    };
    state.flightProgress = 0;
    const d = Sim.dist3(state.flightFrom.wx, state.flightFrom.wy, state.flightFrom.wz, state.flightTo.wx, state.flightTo.wy, state.flightTo.wz);
    state.flightDurationSec = Sim.clamp(0.42 + d * 0.085, 0.45, 1.25);
    state.phase = 'MOVE_TO_NODE';

    uav.state = 'FLYING';
    uav.rotorSpeed = 28.0;
    uav.listenMode = null;
    state.audio.setFlightState(true, false);

    els.pillState.textContent = 'KONUMLANIYOR';
    els.pillSelfNoise.textContent = '63.5 dB (Tahrik Açık)';
    els.pillMode.textContent = Sim.MODE_META[nextAction.mode].shortLabel;
    els.pillMode.className = `mode-chip ${Sim.MODE_META[nextAction.mode].chipClass}`;
    highlightModule(5);
  }

  function enterStopAndListen() {
    const act = state.pendingAction;
    const modeMeta = Sim.MODE_META[act.mode];
    const uav = state.renderer.uav;

    uav.wx = state.flightTo.wx;
    uav.wy = state.flightTo.wy;
    uav.wz = act.node.wz + 0.20;
    uav.trail.push({ wx: uav.wx, wy: uav.wy, wz: uav.wz });

    // DUR-DİNLE PROTOKOLÜ: Motorları kapat, öz gürültüyü sıfırla!
    uav.state = 'LISTENING';
    uav.rotorSpeed = 0.0;
    uav.listenMode = act.mode;
    state.phase = 'STOP_AND_LISTEN';
    state.dwellRemainingSec = (modeMeta.dwellMs / 1000.0);

    state.audio.setFlightState(false, true);
    if (act.mode === 'active_chirp') {
      const hasVoid = act.node.linkedVoidIdx >= 0 && act.node.trueConductivityDb > -18.0;
      state.audio.playActiveChirp(hasVoid);
    }

    els.pillState.textContent = 'DUR-DİNLE (KAYITTA)';
    els.pillSelfNoise.textContent = '0.0 dB (Motor Kapalı)';
    els.pillMode.textContent = modeMeta.shortLabel;
    els.pillMode.className = `mode-chip ${modeMeta.chipClass}`;

    els.hudPromptText.innerHTML = `<strong>Adım ${state.session.stepIndex + 1}:</strong> (${act.node.lx.toFixed(1)}, ${act.node.ly.toFixed(1)}, ${act.node.lz.toFixed(1)} m) noktasında <strong>${modeMeta.label}</strong> uygulanıyor...`;
    highlightModule(3);
  }

  function completeStopAndListenStep() {
    const stepRes = state.session.executeAction(state.pendingAction);
    const meas = stepRes.meas;
    state.renderer.uav.lastMeas = meas;

    highlightModule(4);
    updateTelemetryUI(stepRes);

    // Olay günlüğü mesajları
    const coordStr = `(${meas.node.lx.toFixed(1)}, ${meas.node.ly.toFixed(1)}m)`;
    if (meas.confirmedWindow) {
      state.audio.playWindowConfirmed();
      const winKind = meas.confirmedWindow.isSilentVoid
        ? 'AKTİF CHIRP İLE SESSİZ BOŞLUK PENCERESİ'
        : 'DUYULABİLİRLİK PENCERESİ';
      addLog(
        `✓ [Adım ${stepRes.stepIndex}] ${coordStr} → ${winKind} doğrulandı! (${meas.observedConductivityDb.toFixed(1)} dB, RT60: ${meas.rt60.toFixed(2)}s)`,
        meas.confirmedWindow.isSilentVoid ? 'chirp' : 'win'
      );
    } else if (meas.isFalseEchoRejectedNow) {
      state.audio.playEchoRejected();
      addLog(
        `✕ [Adım ${stepRes.stepIndex}] ${coordStr} → Çoklu bakış tutarlılığı ile SAHTE AYNASAL YANKI elendi!`,
        'warn'
      );
    } else if (meas.isFalseEchoTriggered) {
      addLog(
        `⚠ [Adım ${stepRes.stepIndex}] ${coordStr} → Şüpheli yansıma tepe sinyali (${meas.observedConductivityDb.toFixed(1)} dB); doğrulama gerekecek.`,
        'warn'
      );
    } else if (meas.humanInterferenceDetected) {
      state.audio.playHumanNoiseCue(meas.humanNoiseFiltered);
      const srcLoc =
        meas.humanSourceGroup && meas.humanSourceGroup.locationType === 'inside'
          ? 'sektör içi'
          : 'yakın dış';
      if (meas.humanNoiseFiltered) {
        const filterTag = meas.mode === 'active_chirp' ? 'Aktif Chirp eşleşik filtresi' : '4-mikrofon 3B DOA';
        addLog(
          `🗣️ [Adım ${stepRes.stepIndex}] ${coordStr} → ${srcLoc} insan gürültüsü (${meas.humanNoiseDb.toFixed(0)} dBA) ${filterTag} ile bastırıldı (-${meas.humanSuppressionDb.toFixed(1)} dB).`,
          'human'
        );
      } else {
        addLog(
          `🗣️ [Adım ${stepRes.stepIndex}] ${coordStr} → ${srcLoc} insan konuşma girişimi (${meas.humanNoiseDb.toFixed(0)} dBA) algılandı; SNR etkilendi.`,
          'human'
        );
      }
    } else {
      addLog(
        `• [Adım ${stepRes.stepIndex}] ${coordStr} [${stepRes.modeMeta.label}] → İletkenlik: ${meas.observedConductivityDb.toFixed(1)} dB | Belirsizlik: %${stepRes.uncertPct.toFixed(0)}`,
        meas.mode === 'active_chirp' ? 'chirp' : 'info'
      );
    }

    advanceToNextDecision();
  }

  function beginReturnToHome() {
    state.phase = 'RETURN_HOME';
    const uav = state.renderer.uav;
    const hp = state.world.homePad;

    state.flightFrom = { wx: uav.wx, wy: uav.wy, wz: uav.wz };
    state.flightTo = { wx: hp.wx, wy: hp.wy, wz: hp.wz + 0.22 };
    state.flightProgress = 0;
    state.flightDurationSec = 1.35;

    uav.state = 'RETURNING';
    uav.rotorSpeed = 26.0;
    uav.listenMode = null;
    state.audio.setFlightState(true, false);

    els.pillState.textContent = 'ÜSSE GÜVENLİ DÖNÜŞ';
    els.pillSelfNoise.textContent = '62.0 dB (Dönüş)';
    els.hudPromptText.innerHTML = `<strong>Tarama Tamamlandı:</strong> ${state.session.finishReason}`;
    addLog(`[M5] ${state.session.finishReason}`, 'info');
  }

  function finalizeMissionAndShowMap() {
    state.phase = 'DONE';
    const uav = state.renderer.uav;
    uav.wx = state.flightTo.wx;
    uav.wy = state.flightTo.wy;
    uav.wz = state.flightTo.wz;
    uav.state = 'IDLE';
    uav.rotorSpeed = 0;
    state.audio.setFlightState(false, false);

    els.uavLivePill.classList.add('hidden');
    els.simStateBadge.textContent = 'HARİTA HAZIR';
    els.simStateBadge.className = 'badge badge-done';
    highlightModule(0);

    const sec = state.activeSector;
    const summary = state.session.buildFinalSummary();
    const benchmark = Sim.runBenchmarkSuite(sec, summary);

    const reportObj = {
      sector: sec,
      gp: state.session.gp,
      summary,
      history: state.session.history,
      benchmark
    };
    sec.scanned = true;
    sec.lastReport = reportObj;
    state.currentReport = reportObj;

    renderSectorCards();
    els.btnOpenReportFloating.classList.remove('hidden');
    els.hudPromptText.innerHTML = `<strong>${sec.code} Akustik Haritası Hazır:</strong> Yeni bir enkaz bölgesine tıklayabilir veya mevcut haritayı inceleyebilirsiniz.`;

    // Sunum Modu'nda erken adımlardayken (1–5) anlatımı bölmemek için raporu otomatik açma; Adım 6'da açılacak
    if (!state.tourActive || state.tourStep >= TOUR_STEPS.length - 1) {
      openReportModal(reportObj);
    }
  }

  function updateTelemetryUI(stepRes) {
    const sess = state.session;
    if (!sess) return;

    els.stepCounter.textContent = `Adım: ${sess.stepIndex}/${sess.maxSteps}`;
    els.batteryText.textContent = `${sess.batteryPct.toFixed(1)}%`;
    els.batteryBar.style.width = `${sess.batteryPct}%`;
    const spentWh = ((100.0 - sess.batteryPct) / 100.0) * Sim.TOTAL_CAPACITY_WH;
    els.energySpentText.textContent = `Tüketim: ${spentWh.toFixed(1)} Wh`;

    const uncertPct = Math.round(sess.gp.getMeanUncertaintyRatio() * 100);
    els.uncertaintyPct.textContent = `Belirsizlik: %${uncertPct}`;

    const detectedVoids = state.activeSector.voids.filter(v => v.detected).length;
    const silentVoids = state.activeSector.voids.filter(v => v.detected && v.isSilent).length;
    const rejectedEchoes = state.activeSector.echoTraps.filter(t => t.rejected).length;

    els.kpiWindows.textContent = String(detectedVoids);
    els.kpiSilent.textContent = String(silentVoids);
    els.kpiEchoRejected.textContent = String(rejectedEchoes);

    if (stepRes && stepRes.meas) {
      const m = stepRes.meas;
      els.clearanceVal.textContent = `${m.node.clearanceM.toFixed(2)} m (≥0.35)`;
      els.slopeVal.textContent = `${m.node.slopeDeg.toFixed(1)}° (≤30°)`;

      els.oct250.style.height = `${m.octaveLevels[0]}%`;
      els.oct500.style.height = `${m.octaveLevels[1]}%`;
      els.oct1000.style.height = `${m.octaveLevels[2]}%`;
      els.oct2000.style.height = `${m.octaveLevels[3]}%`;

      els.featGcc.textContent = `${(m.gccConsistency * 100).toFixed(0)}% DOA`;
      els.featSrp.textContent = `${m.srpPowerDb.toFixed(1)} dB`;
      els.featReverb.textContent = `${m.c50.toFixed(1)}dB / ${m.rt60.toFixed(2)}s`;
      els.featSnr.textContent = m.humanInterferenceDetected
        ? `${m.effectiveSnrDb.toFixed(1)} dB (${m.humanNoiseFiltered ? 'DOA Filtre' : '🗣️ ' + m.humanNoiseDb.toFixed(0) + ' dBA'})`
        : m.shadowBenefitDb > 2.0
        ? `${m.effectiveSnrDb.toFixed(1)} dB (+${m.shadowBenefitDb.toFixed(1)} Gölge)`
        : `${m.effectiveSnrDb.toFixed(1)} dB`;
    }

    Sim.drawMiniGP(els.miniGpCanvas, state.activeSector, sess);
    Sim.drawMiniUncertaintyCurve(els.miniUncertCanvas, sess);
  }

  /**
   * Tarama Sonu 3B/2B Akustik İletkenlik ve Duyulabilirlik Haritası Modalını Açar
   */
  function openReportModal(rep) {
    if (!rep) return;
    const { sector, summary, benchmark } = rep;

    const polName =
      summary.policyType === 'ppo'
        ? 'MaskablePPO Aktif Keşif Politikası'
        : summary.policyType === 'grid'
        ? 'Sabit Izgara Politikası'
        : 'Açgözlü İzleme Politikası';

    els.reportTitle.textContent = `${sector.code} (${sector.name}) — Akustik İletkenlik ve Duyulabilirlik Haritası`;
    els.reportSubtitle.textContent = `12×12×4 m Hacim • 0.5 m Çözünürlüklü 3B Bayesçi GP • Politika: ${polName} • ${summary.steps} Dur-Dinle Adımı`;

    els.repWindowsCount.textContent = `${summary.priorityWindows.length} Pencere`;
    els.repCaptureRate.textContent = `İç Boşluk Yakalama: ${summary.detectedVoidsCount}/${summary.totalVoids} (%${Math.round(summary.captureRate * 100)})`;
    els.repSilentCount.textContent = `${summary.silentDetectedCount} Boşluk`;
    els.repFalseEchoes.textContent = `${summary.rejectedEchoCount}/${summary.totalEchoTraps} Elendi`;
    if (els.repHumanFiltered && els.repHumanBreakdown) {
      const enc = summary.humanEncounterCount || 0;
      const fil = summary.humanFilteredCount || 0;
      els.repHumanFiltered.textContent = enc > 0 ? `${fil}/${enc} Bastırıldı` : 'Girişim Yok';
      const inH = summary.insideHumanCount || 0;
      const outH = summary.outsideHumanCount || 0;
      els.repHumanBreakdown.textContent = `İç: ${inH} kişi • Yakın Dış: ${outH} kişi (3B DOA/Chirp)`;
    }
    els.repUncertDrop.textContent = `%${summary.uncertReductionPct} Azalma`;
    els.repMaeText.textContent = `Ortalama Mutlak Hata: ${summary.maeDb.toFixed(2)} dB (<3.5 dB)`;
    els.repSafetyStatus.textContent = `${summary.safetyViolations} İhlal`;
    els.repEnergyUsed.textContent = `Kalan Batarya: %${summary.batteryLeftPct.toFixed(1)} (Rezerv ≥%18)`;

    // Varsayılan kesit: en güçlü pencerenin Y koordinatı
    state.selectedSliceY =
      summary.priorityWindows.length > 0 ? summary.priorityWindows[0].node.ly : 6.0;
    els.sliceCoordLabel.textContent = `Kesit Hattı: Y = ${state.selectedSliceY.toFixed(2)} m`;

    // Öncelikli pencereler tablosunu oluştur
    if (summary.priorityWindows.length === 0) {
      els.priorityWindowTable.innerHTML = `<p class="helper-text">Bu politika ile yüksek güvenilirlikli pencere doğrulanamadı. MaskablePPO politikasını deneyin.</p>`;
    } else {
      let rowsHtml = `
        <table class="win-table">
          <thead>
            <tr>
              <th>Kod</th>
              <th>Konum (X, Y, Z)</th>
              <th>İletkenlik (μ±σ)</th>
              <th>Tespit Türü</th>
              <th>Güven</th>
            </tr>
          </thead>
          <tbody>
      `;
      for (const pw of summary.priorityWindows) {
        rowsHtml += `
          <tr data-ly="${pw.node.ly}">
            <td><strong class="${pw.isSilentDetected ? 'text-purple' : 'text-cyan'}">P#${pw.rank}</strong></td>
            <td>(${pw.node.lx.toFixed(1)}, ${pw.node.ly.toFixed(1)}, ${pw.node.lz.toFixed(1)} m)</td>
            <td>${pw.muDb.toFixed(1)} ± ${pw.stdDb.toFixed(1)} dB</td>
            <td>${pw.voidType}</td>
            <td class="text-ok">%${pw.confidence}</td>
          </tr>
        `;
      }
      rowsHtml += `</tbody></table>`;
      els.priorityWindowTable.innerHTML = rowsHtml;

      els.priorityWindowTable.querySelectorAll('tbody tr').forEach(tr => {
        tr.addEventListener('click', () => {
          state.selectedSliceY = Number(tr.getAttribute('data-ly'));
          els.sliceCoordLabel.textContent = `Kesit Hattı: Y = ${state.selectedSliceY.toFixed(2)} m`;
          refreshReportCanvases();
        });
      });
    }

    els.reportModal.classList.remove('hidden');
    refreshReportCanvases();
    Sim.renderBenchmarkChart(els.reportBenchmarkCanvas, benchmark);
  }

  function refreshReportCanvases() {
    if (!state.currentReport) return;
    Sim.renderReportMainMap(
      els.reportMainMap,
      state.currentReport,
      state.reportLayer,
      state.selectedSliceY
    );
    Sim.renderCrossSection(
      els.reportCrossSection,
      state.currentReport,
      state.selectedSliceY
    );
  }

  /**
   * Ana 60 FPS Animasyon ve Görev Durum Makinesi Döngüsü
   */
  let prevTime = performance.now();
  function tick(now) {
    const rawDt = Math.min(0.05, (now - prevTime) / 1000.0);
    prevTime = now;
    const simDt = rawDt * state.speedMult;

    if (
      state.phase === 'TRANSIT_TO_SECTOR' ||
      state.phase === 'MOVE_TO_NODE' ||
      state.phase === 'RETURN_HOME'
    ) {
      state.flightProgress += simDt / state.flightDurationSec;
      const t = Sim.clamp(state.flightProgress, 0, 1);
      // Yumuşak S-eğrisi ve parabolik güvenli seyir irtifası
      const smooth = t * t * (3 - 2 * t);
      const arcLift =
        state.phase === 'MOVE_TO_NODE'
          ? Math.sin(t * Math.PI) * 1.15
          : Math.sin(t * Math.PI) * 3.2;

      const uav = state.renderer.uav;
      const nx = state.flightFrom.wx + (state.flightTo.wx - state.flightFrom.wx) * smooth;
      const ny = state.flightFrom.wy + (state.flightTo.wy - state.flightFrom.wy) * smooth;
      const nz = state.flightFrom.wz + (state.flightTo.wz - state.flightFrom.wz) * smooth + arcLift;

      if (Math.hypot(nx - uav.wx, ny - uav.wy) > 0.01) {
        uav.yaw = Math.atan2(ny - uav.wy, nx - uav.wx);
      }
      uav.wx = nx;
      uav.wy = ny;
      uav.wz = nz;

      if (t >= 1.0) {
        if (state.phase === 'RETURN_HOME') {
          finalizeMissionAndShowMap();
        } else {
          enterStopAndListen();
        }
      }
    } else if (state.phase === 'STOP_AND_LISTEN') {
      state.dwellRemainingSec -= simDt;
      if (state.dwellRemainingSec <= 0) {
        completeStopAndListenStep();
      }
    }

    state.renderer.render(now, rawDt);
    requestAnimationFrame(tick);
  }

  function initWorld(seed) {
    state.world = Sim.createDisasterWorld(seed);
    state.activeSector = null;
    state.session = null;
    state.phase = 'IDLE';
    state.currentReport = null;

    state.renderer.activeSector = null;
    state.renderer.session = null;
    state.renderer.setWorld(state.world);
    state.renderer.focusOverview();

    els.uavLivePill.classList.add('hidden');
    els.btnOpenReportFloating.classList.add('hidden');
    els.reportModal.classList.add('hidden');
    els.simStateBadge.textContent = 'BEKLEMEDE';
    els.simStateBadge.className = 'badge badge-idle';
    els.hudPromptText.innerHTML = `<strong>Deprem Bölgesi Hazır:</strong> Otonom İHA'yı yönlendirmek için sahnedeki herhangi bir enkaz sektörüne tıklayın.`;

    els.eventLog.innerHTML = '';
    addLog('Deprem bölgesi 3B modeli oluşturuldu (5 adet 12×12×4 m enkaz sektörü).', 'info');
    addLog('İnsan gürültüsü senaryosu aktif: A-1, C-3, E-5 sektör içi; B-2, C-3, D-4 yakın dış insan grupları yerleştirildi.', 'human');
    addLog('Taramayı başlatmak için 3B sahnedeki veya üst listedeki bir bölgeye tıklayın.', 'info');

    Sim.drawMiniGP(els.miniGpCanvas, null, null);
    Sim.drawMiniUncertaintyCurve(els.miniUncertCanvas, null);
    renderSectorCards();
  }

  function setSpeedMult(mult) {
    state.speedMult = mult;
    if (!els.speedGroup) return;
    els.speedGroup.querySelectorAll('button').forEach(b => {
      b.classList.toggle('active', Number(b.getAttribute('data-speed')) === mult);
    });
  }

  function setOverlayMode(mode) {
    if (els.overlaySelect) els.overlaySelect.value = mode;
    if (state.renderer) state.renderer.overlayMode = mode;
  }

  function setStageFocus(enabled) {
    state.stageFocus = !!enabled;
    document.body.classList.toggle('stage-focus', state.stageFocus);
    if (els.btnStageFocus) {
      els.btnStageFocus.classList.toggle('active', state.stageFocus);
      els.btnStageFocus.textContent = state.stageFocus ? '◫ Panelleri Aç' : '⛶ Sade Görünüm';
    }
    if (state.renderer) {
      requestAnimationFrame(() => state.renderer.resize());
    }
  }

  /**
   * Sunumun son adımına geçildiğinde bekletmeden aktif sektörü tamamlayıp raporu açar
   */
  function fastCompleteActiveMission() {
    if (!state.world) return;
    if (!state.activeSector) {
      const demoSec = state.world.sectors[2] || state.world.sectors[0];
      state.activeSector = demoSec;
      state.session = new Sim.ExplorationSession(demoSec, 'ppo', demoSec.seed + 77);
      state.renderer.activeSector = demoSec;
      state.renderer.session = state.session;
    }
    if (state.activeSector.lastReport && state.phase === 'DONE') {
      state.currentReport = state.activeSector.lastReport;
      openReportModal(state.currentReport);
      return;
    }
    if (!state.session) {
      state.session = new Sim.ExplorationSession(
        state.activeSector,
        els.policySelect.value || 'ppo',
        state.activeSector.seed + 77
      );
      state.renderer.session = state.session;
    }

    let lastRes = null;
    while (!state.session.finished) {
      const act = state.session.selectNextAction();
      if (!act) break;
      lastRes = state.session.executeAction(act);
    }
    if (lastRes) {
      updateTelemetryUI(lastRes);
    }
    const hp = state.world.homePad;
    state.flightTo = { wx: hp.wx, wy: hp.wy, wz: hp.wz + 0.22 };
    finalizeMissionAndShowMap();
  }

  /**
   * Jüri Sunumu İçin 6 Adımlı Odaklanma Turu
   * Projeksiyon / küçük ekranda izleyicinin bakışını adım adım yönlendirir
   */
  const TOUR_STEPS = [
    {
      title: '1. 3B Deprem Bölgesi, İş Makineleri ve İnsan Gürültüsü',
      desc: 'Önce 3B sahneye bakın: 5 adet 12×12×4 m enkaz sektörü, ağır iş makineleri ile sektör içi ve yakın dış insan gürültü kaynakları birlikte modellenir.',
      targets: ['viewportShell', 'cardSectors'],
      onEnter: () => {
        els.reportModal.classList.add('hidden');
        setOverlayMode('conductivity');
        state.renderer.focusOverview();
      }
    },
    {
      title: '2. Dur-Dinle Protokolü: Öz Gürültünün 0.0 dB\'ye Düşüşü',
      desc: 'Sol üstteki canlı İHA göstergesine bakın: Uçuşta ~64 dB olan rotor sesi, iniş anında tahrik kapatılarak 0.0 dB\'ye iner ve sessiz dinleme başlar.',
      targets: ['viewportShell'],
      pillFocus: true,
      onEnter: () => {
        els.reportModal.classList.add('hidden');
        setOverlayMode('conductivity');
        if (state.phase === 'IDLE' || state.phase === 'DONE') {
          if (els.policySelect) els.policySelect.value = 'ppo';
          setSpeedMult(2);
          const demoSec = state.world.sectors[2] || state.world.sectors[0];
          startSectorMission(demoSec);
        } else if (state.activeSector) {
          state.renderer.focusSector(state.activeSector);
        }
      }
    },
    {
      title: '3. Deterministik Güvenlik Katmanı ve Enerji Rezervi',
      desc: 'Sağ üst panele ve 3B kırmızı maskelere bakın: >30° dik eğimler, <0.35 m engeller, <0.75 m insan mesafesi ve %18 dönüş rezervi sıfır ihlalle korunur.',
      targets: ['cardSafety', 'viewportShell'],
      onEnter: () => {
        els.reportModal.classList.add('hidden');
        setOverlayMode('safety');
        if (state.activeSector) state.renderer.focusSector(state.activeSector);
      }
    },
    {
      title: '4. 4-Mikrofon Spektrumu, İnsan Sesi Filtresi & Karar Günlüğü',
      desc: 'Sağdaki 250–2000 Hz spektruma ve soldaki olay günlüğüne bakın: İş makinesi ve insan konuşma gürültüsü 3B DOA ve Aktif Chirp ile bastırılır.',
      targets: ['cardAcoustics', 'cardEventLog'],
      onEnter: () => {
        els.reportModal.classList.add('hidden');
        setOverlayMode('conductivity');
      }
    },
    {
      title: '5. Canlı 0.5 m Bayesçi GP Harita ve Belirsizlik Azaltma',
      desc: 'Sağ alt panele ve 3B yüzeye bakın: Her adımda 0.5 m çözünürlüklü 3B Gauss Süreci haritası (<50 ms) güncellenir; belirsizlik (σ) hızla düşer.',
      targets: ['cardGpPreview', 'viewportShell'],
      onEnter: () => {
        els.reportModal.classList.add('hidden');
        setOverlayMode('conductivity');
        if (state.activeSector) state.renderer.focusSector(state.activeSector);
      }
    },
    {
      title: '6. Karar Destek Haritası ve Politika Kıyaslaması (PPO vs Klasik)',
      desc: 'Rapor ekranındaki algoritma kıyaslamasına ve KPI kartlarına bakın: MaskablePPO aynı enkazda Sabit Izgara ve Açgözlü yaklaşıma üstünlük sağlar.',
      targets: ['benchmarkSection', 'reportSummaryKpis', 'reportMapPanel'],
      onEnter: () => {
        setOverlayMode('conductivity');
        fastCompleteActiveMission();
        requestAnimationFrame(() => {
          if (els.benchmarkSection) {
            els.benchmarkSection.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }
        });
      }
    }
  ];

  function clearTourHighlights() {
    document.querySelectorAll('.tour-focus').forEach(el => el.classList.remove('tour-focus'));
    if (els.uavLivePill) els.uavLivePill.classList.remove('tour-pill-focus');
  }

  function applyTourStep(idx) {
    const stepIdx = Sim.clamp(idx, 0, TOUR_STEPS.length - 1);
    state.tourStep = stepIdx;
    const step = TOUR_STEPS[stepIdx];

    // Yan panelleri gösteren adımlarda Sade Görünüm kapalı olsun ki hedef kart görünsün
    if (state.stageFocus && step.targets.some(t => t.startsWith('card'))) {
      setStageFocus(false);
    }

    clearTourHighlights();
    if (step.onEnter) step.onEnter();

    let firstEl = null;
    for (const key of step.targets) {
      const targetEl = els[key];
      if (targetEl) {
        targetEl.classList.add('tour-focus');
        if (!firstEl) firstEl = targetEl;
      }
    }
    if (step.pillFocus && els.uavLivePill) {
      els.uavLivePill.classList.add('tour-pill-focus');
    }

    if (firstEl && window.innerWidth <= 1080 && els.reportModal.classList.contains('hidden')) {
      firstEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    if (els.tourStepBadge) {
      els.tourStepBadge.textContent = `ADIM ${stepIdx + 1} / ${TOUR_STEPS.length}`;
    }
    if (els.tourTitle) els.tourTitle.textContent = step.title;
    if (els.tourDesc) els.tourDesc.textContent = step.desc;
    if (els.btnTourPrev) els.btnTourPrev.disabled = stepIdx === 0;
    if (els.btnTourNext) {
      els.btnTourNext.textContent =
        stepIdx === TOUR_STEPS.length - 1 ? '✓ Turu Bitir' : 'Sonraki →';
    }
    if (els.tourDots) {
      els.tourDots.querySelectorAll('.tour-dot').forEach((d, i) => {
        d.classList.toggle('active', i === stepIdx);
      });
    }
  }

  function startPresentationMode() {
    state.tourActive = true;
    document.body.classList.add('presentation-mode');
    if (els.tourBar) els.tourBar.classList.remove('hidden');
    if (els.btnPresentation) {
      els.btnPresentation.classList.add('active');
      els.btnPresentation.textContent = '🎯 Sunum: Açık';
    }
    applyTourStep(0);
  }

  function exitPresentationMode() {
    state.tourActive = false;
    document.body.classList.remove('presentation-mode');
    clearTourHighlights();
    if (els.tourBar) els.tourBar.classList.add('hidden');
    if (els.btnPresentation) {
      els.btnPresentation.classList.remove('active');
      els.btnPresentation.textContent = '🎯 Sunum Modu';
    }
    if (els.overlaySelect && els.overlaySelect.value === 'safety') {
      setOverlayMode('conductivity');
    }
  }

  function bindUI() {
    state.renderer = new Sim.Scene3DRenderer(els.simCanvas, {
      onSelectSector: sec => {
        startSectorMission(sec);
      },
      onHoverSector: (sec, mx, my) => {
        if (!sec) {
          els.hoverTooltip.classList.add('hidden');
          return;
        }
        els.hoverTooltip.classList.remove('hidden');
        const leftPx = Math.max(8, Math.min(mx + 16, state.renderer.width - 245));
        const topPx = Math.max(12, Math.min(my - 18, state.renderer.height - 96));
        els.hoverTooltip.style.left = `${leftPx}px`;
        els.hoverTooltip.style.top = `${topPx}px`;
        els.hoverTooltip.innerHTML = `
          <strong class="text-cyan">${sec.code} • ${sec.name}</strong><br/>
          <span>Hacim: 12×12×4 m • ${sec.slabs.length} Eğik Plaka</span><br/>
          <span>Ortam: ${sec.noiseLevelLabel}</span><br/>
          <span style="color:#fda4af">${sec.humanNoiseTag || ''}</span><br/>
          <em style="color:#34d399">${sec.scanned ? '↻ Yeniden taramak için tıklayın' : '▶ İHA taramasını başlatmak için tıklayın'}</em>
        `;
      }
    });

    function setMobileMenuOpen(open) {
      if (!els.topbarControls || !els.btnMobileMenu) return;
      els.topbarControls.classList.toggle('is-open', open);
      els.btnMobileMenu.setAttribute('aria-expanded', String(open));
      els.btnMobileMenu.textContent = open ? '✕ Kapat' : '⚙️ Kontroller';
    }

    if (els.btnMobileMenu) {
      els.btnMobileMenu.addEventListener('click', () => {
        const nextOpen = !els.topbarControls.classList.contains('is-open');
        setMobileMenuOpen(nextOpen);
      });
    }

    els.overlaySelect.addEventListener('change', () => {
      state.renderer.overlayMode = els.overlaySelect.value;
    });

    els.speedGroup.querySelectorAll('button').forEach(btn => {
      btn.addEventListener('click', () => {
        els.speedGroup.querySelectorAll('button').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        state.speedMult = Number(btn.getAttribute('data-speed')) || 1;
      });
    });

    els.btnXray.addEventListener('click', () => {
      state.renderer.showXray = !state.renderer.showXray;
      els.btnXray.classList.toggle('xray-on', state.renderer.showXray);
      els.btnXray.innerHTML = `<span class="xray-dot"></span> İç Boşluk Röntgeni: ${state.renderer.showXray ? 'Açık' : 'Kapalı'}`;
    });

    els.btnAudio.addEventListener('click', () => {
      const next = !state.audio.enabled;
      state.audio.setEnabled(next);
      els.btnAudio.classList.toggle('active', next);
      els.btnAudio.textContent = next ? '🔊 Ses: Açık' : '🔇 Ses: Kapalı';
    });

    els.btnResetZone.addEventListener('click', () => {
      state.renderer.focusOverview();
      if (window.innerWidth <= 880) setMobileMenuOpen(false);
    });

    if (els.btnStageFocus) {
      els.btnStageFocus.addEventListener('click', () => {
        setStageFocus(!state.stageFocus);
        if (window.innerWidth <= 880) setMobileMenuOpen(false);
      });
    }

    if (els.btnPresentation) {
      els.btnPresentation.addEventListener('click', () => {
        if (state.tourActive) exitPresentationMode();
        else startPresentationMode();
        if (window.innerWidth <= 880) setMobileMenuOpen(false);
      });
    }

    if (els.tourDots) {
      els.tourDots.innerHTML = '';
      TOUR_STEPS.forEach((st, idx) => {
        const dot = document.createElement('button');
        dot.type = 'button';
        dot.className = 'tour-dot';
        dot.title = st.title;
        dot.setAttribute('aria-label', st.title);
        dot.addEventListener('click', () => applyTourStep(idx));
        els.tourDots.appendChild(dot);
      });
    }

    if (els.btnTourPrev) {
      els.btnTourPrev.addEventListener('click', () => {
        if (state.tourStep > 0) applyTourStep(state.tourStep - 1);
      });
    }

    if (els.btnTourNext) {
      els.btnTourNext.addEventListener('click', () => {
        if (state.tourStep >= TOUR_STEPS.length - 1) exitPresentationMode();
        else applyTourStep(state.tourStep + 1);
      });
    }

    if (els.btnTourExit) {
      els.btnTourExit.addEventListener('click', () => exitPresentationMode());
    }

    els.btnNewScene.addEventListener('click', () => {
      if (state.tourActive) exitPresentationMode();
      state.audio.setFlightState(false, false);
      state.seedCounter += 137;
      initWorld(state.seedCounter);
      if (window.innerWidth <= 880) setMobileMenuOpen(false);
    });

    els.btnOpenReportFloating.addEventListener('click', () => {
      if (state.currentReport) openReportModal(state.currentReport);
    });

    els.btnCloseReport.addEventListener('click', () => {
      els.reportModal.classList.add('hidden');
    });

    els.reportModal.addEventListener('click', e => {
      if (e.target === els.reportModal) {
        els.reportModal.classList.add('hidden');
      }
    });

    window.addEventListener('keydown', e => {
      const tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : '';
      const inControl = tag === 'input' || tag === 'textarea' || tag === 'select';

      if (e.key === 'Escape') {
        if (state.tourActive) {
          exitPresentationMode();
          return;
        }
        if (!els.reportModal.classList.contains('hidden')) {
          els.reportModal.classList.add('hidden');
        }
        return;
      }

      if (inControl) return;

      if (state.tourActive) {
        if (e.key === 'ArrowRight' || e.key === 'PageDown') {
          e.preventDefault();
          if (state.tourStep >= TOUR_STEPS.length - 1) exitPresentationMode();
          else applyTourStep(state.tourStep + 1);
        } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
          e.preventDefault();
          if (state.tourStep > 0) applyTourStep(state.tourStep - 1);
        }
        return;
      }

      if (e.key === 'p' || e.key === 'P') {
        startPresentationMode();
      } else if (e.key === 'f' || e.key === 'F') {
        setStageFocus(!state.stageFocus);
      }
    });

    window.addEventListener('resize', () => {
      if (window.innerWidth > 880) {
        setMobileMenuOpen(false);
      }
      if (!els.reportModal.classList.contains('hidden') && state.currentReport) {
        refreshReportCanvases();
        Sim.renderBenchmarkChart(els.reportBenchmarkCanvas, state.currentReport.benchmark);
      }
    });

    els.btnRescanOtherPolicy.addEventListener('click', () => {
      els.benchmarkSection.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });

    // Rapor Haritası Sekmeleri
    els.reportMapTabs.querySelectorAll('button').forEach(btn => {
      btn.addEventListener('click', () => {
        els.reportMapTabs.querySelectorAll('button').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        state.reportLayer = btn.getAttribute('data-layer');
        refreshReportCanvases();
      });
    });

    // Rapor Haritası Üzerinde Fare ve Dokunmatik Etkileşim (Koordinat İpucu + Kesit Güncelleme)
    function inspectReportMapAt(clientX, clientY, updateSlice) {
      if (!state.currentReport) return;
      const rect = els.reportMainMap.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const logW = els.reportMainMap._logicalW || 520;
      const logH = els.reportMainMap._logicalH || 520;
      const pad = els.reportMainMap._pad || 34;
      const cx = (clientX - rect.left) * (logW / rect.width);
      const cy = (clientY - rect.top) * (logH / rect.height);
      const mapW = logW - pad * 2;
      const mapH = logH - pad * 2;

      if (cx < pad || cx > pad + mapW || cy < pad || cy > pad + mapH) {
        els.reportMapTooltip.classList.add('hidden');
        return;
      }

      const lx = ((cx - pad) / mapW) * 12.0;
      const ly = ((pad + mapH - cy) / mapH) * 12.0;
      const gx = Sim.clamp(Math.floor(lx / 0.5), 0, 23);
      const gy = Sim.clamp(Math.floor(ly / 0.5), 0, 23);
      const idx = gy * 24 + gx;
      const nd = state.currentReport.sector.nodes[idx];
      const mu = state.currentReport.gp.mean[idx];
      const std = state.currentReport.gp.getStd(idx);

      els.reportMapTooltip.classList.remove('hidden');
      const tipLeft = Math.max(6, Math.min(clientX - rect.left + 12, rect.width - 195));
      const tipTop = Math.max(6, clientY - rect.top - 64);
      els.reportMapTooltip.style.left = `${tipLeft}px`;
      els.reportMapTooltip.style.top = `${tipTop}px`;
      const safetyTxt = nd.safeStatic
        ? '✓'
        : !nd.humanSafe
        ? '⚠ İnsan Güvenliği (<0.75m)'
        : '⚠ Maskeli';
      els.reportMapTooltip.innerHTML = `
        Konum: (${lx.toFixed(2)}, ${ly.toFixed(2)}, ${nd.lz.toFixed(2)} m)<br/>
        İletkenlik (μ): <strong>${mu.toFixed(1)} dB</strong><br/>
        Belirsizlik (σ): ±${std.toFixed(1)} dB<br/>
        İnsan Gürültüsü: <span style="color:#fda4af">${(nd.humanNoiseDb || 30).toFixed(1)} dBA</span><br/>
        Eğim: ${nd.slopeDeg.toFixed(1)}° ${safetyTxt}
      `;

      if (updateSlice) {
        state.selectedSliceY = Sim.clamp(ly, 0.2, 11.8);
        els.sliceCoordLabel.textContent = `Kesit Hattı: Y = ${state.selectedSliceY.toFixed(2)} m`;
        refreshReportCanvases();
      }
    }

    els.reportMainMap.addEventListener('mousemove', e => {
      inspectReportMapAt(e.clientX, e.clientY, false);
    });

    els.reportMainMap.addEventListener('mouseleave', () => {
      els.reportMapTooltip.classList.add('hidden');
    });

    els.reportMainMap.addEventListener('click', e => {
      inspectReportMapAt(e.clientX, e.clientY, true);
    });

    els.reportMainMap.addEventListener(
      'touchstart',
      e => {
        if (e.touches.length === 1) {
          inspectReportMapAt(e.touches[0].clientX, e.touches[0].clientY, true);
        }
      },
      { passive: true }
    );

    els.reportMainMap.addEventListener(
      'touchmove',
      e => {
        if (e.touches.length === 1) {
          e.preventDefault();
          inspectReportMapAt(e.touches[0].clientX, e.touches[0].clientY, true);
        }
      },
      { passive: false }
    );
  }

  bindUI();
  initWorld(state.seedCounter);
  requestAnimationFrame(tick);
})(window);
