/**
 * ECHO-SAR 3B — Web Audio API Sentetik Akustik Motor
 * İHA rotor sesi (dur-dinle protokolünde sıfırlanır!), iş makinesi uğultusu ve 250–2000 Hz Aktif Chirp darbesi
 */
(function (global) {
  'use strict';

  const Sim = (global.EchoSar = global.EchoSar || {});

  class AcousticAudioSynth {
    constructor() {
      this.ctx = null;
      this.enabled = true;
      this.rotorGain = null;
      this.rotorOsc1 = null;
      this.rotorOsc2 = null;
      this.rumbleGain = null;
    }

    _ensureInit() {
      if (!this.enabled) return false;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return false;
        this.ctx = new AudioCtx();

        // İHA 4-pervane motor uğultusu (Uçuşta açık, Dur-Dinle'de 0!)
        this.rotorGain = this.ctx.createGain();
        this.rotorGain.gain.value = 0.0;

        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 260;

        this.rotorOsc1 = this.ctx.createOscillator();
        this.rotorOsc1.type = 'sawtooth';
        this.rotorOsc1.frequency.value = 108;

        this.rotorOsc2 = this.ctx.createOscillator();
        this.rotorOsc2.type = 'triangle';
        this.rotorOsc2.frequency.value = 164;

        this.rotorOsc1.connect(filter);
        this.rotorOsc2.connect(filter);
        filter.connect(this.rotorGain);
        this.rotorGain.connect(this.ctx.destination);

        this.rotorOsc1.start();
        this.rotorOsc2.start();

        // Uzak iş makinesi alçak frekans uğultusu
        this.rumbleGain = this.ctx.createGain();
        this.rumbleGain.gain.value = 0.0;
        const rumbleOsc = this.ctx.createOscillator();
        rumbleOsc.type = 'sine';
        rumbleOsc.frequency.value = 58;
        rumbleOsc.connect(this.rumbleGain);
        this.rumbleGain.connect(this.ctx.destination);
        rumbleOsc.start();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return true;
    }

    setEnabled(flag) {
      this.enabled = !!flag;
      if (!this.enabled && this.ctx && this.rotorGain) {
        const now = this.ctx.currentTime;
        this.rotorGain.gain.setTargetAtTime(0, now, 0.04);
        this.rumbleGain.gain.setTargetAtTime(0, now, 0.04);
      }
    }

    setFlightState(isFlying, isListening) {
      if (!this._ensureInit()) return;
      const now = this.ctx.currentTime;
      if (isFlying) {
        this.rotorGain.gain.setTargetAtTime(0.038, now, 0.08);
        this.rumbleGain.gain.setTargetAtTime(0.012, now, 0.1);
      } else if (isListening) {
        // DUR-DİNLE: Öz gürültüyü sıfırlamak için tahrik tamamen kapatılır!
        this.rotorGain.gain.setTargetAtTime(0.0, now, 0.03);
        this.rumbleGain.gain.setTargetAtTime(0.022, now, 0.08);
      } else {
        this.rotorGain.gain.setTargetAtTime(0.0, now, 0.08);
        this.rumbleGain.gain.setTargetAtTime(0.0, now, 0.12);
      }
    }

    /**
     * 250 Hz -> 2000 Hz Eşleşik Filtreli Aktif Chirp Darbesi + İç Boşluk Yankısı
     */
    playActiveChirp(hasCavityResonance) {
      if (!this._ensureInit()) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(250, now);
      osc.frequency.exponentialRampToValueAtTime(2000, now + 0.24);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.065, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.30);

      // Eğer altında iç boşluk varsa C50/RT60 kavite dönüş yankısı duyulur
      if (hasCavityResonance) {
        const echoOsc = this.ctx.createOscillator();
        const echoGain = this.ctx.createGain();
        echoOsc.type = 'sine';
        echoOsc.frequency.setValueAtTime(420, now + 0.26);
        echoOsc.frequency.exponentialRampToValueAtTime(980, now + 0.52);

        echoGain.gain.setValueAtTime(0.001, now + 0.26);
        echoGain.gain.linearRampToValueAtTime(0.032, now + 0.31);
        echoGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.62);

        echoOsc.connect(echoGain);
        echoGain.connect(this.ctx.destination);
        echoOsc.start(now + 0.26);
        echoOsc.stop(now + 0.64);
      }
    }

    playWindowConfirmed() {
      if (!this._ensureInit()) return;
      const now = this.ctx.currentTime;
      [660, 880].forEach((freq, i) => {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        g.gain.setValueAtTime(0.045, now + i * 0.09);
        g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.09 + 0.16);
        osc.connect(g);
        g.connect(this.ctx.destination);
        osc.start(now + i * 0.09);
        osc.stop(now + i * 0.09 + 0.17);
      });
    }

    playEchoRejected() {
      if (!this._ensureInit()) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(310, now);
      osc.frequency.linearRampToValueAtTime(190, now + 0.16);
      g.gain.setValueAtTime(0.03, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.19);
    }

    /**
     * Yakındaki insan konuşma gürültüsünün (500–1400 Hz formant bandı) algılanıp 3B DOA ile bastırılma efekti
     */
    playHumanNoiseCue(isFiltered) {
      if (!this._ensureInit()) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const bp = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.linearRampToValueAtTime(isFiltered ? 380 : 690, now + 0.14);

      bp.type = 'bandpass';
      bp.frequency.value = 950;
      bp.Q.value = 2.4;

      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(isFiltered ? 0.018 : 0.026, now + 0.025);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

      osc.connect(bp);
      bp.connect(g);
      g.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.19);
    }
  }

  Sim.AcousticAudioSynth = AcousticAudioSynth;
})(window);
