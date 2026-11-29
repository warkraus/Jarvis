// obd.js — Lecture OBD-II via un dongle ELM327 Bluetooth LE (Web Bluetooth) + simulateur pour le mode démo.
// Fonctionne dans Chrome (Android, Windows, Mac). Safari/iPad n'a pas Web Bluetooth : mode démo uniquement.
(() => {
  'use strict';

  // Services BLE "port série" utilisés par les dongles ELM327 courants (Vgate iCar Pro BLE, vLinker, OBDLink CX…)
  const BLE_SERVICES = [0xfff0, 0xffe0, 0x18f0, 0xffb0, 'e7810a71-73ae-499d-8c15-faa9aef0c3f2'];

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ---------- Décodage des réponses ELM327 ----------
  function cleanLines(raw) {
    return String(raw || '')
      .replace(/>/g, '')
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map((l) => l.replace(/\s+/g, '').toUpperCase())
      .filter((l) => l && !l.startsWith('SEARCHING') && !l.startsWith('BUSINIT') && l !== 'OK');
  }

  // Renvoie les octets de données d'une réponse mode 01 (ex : "410C1AF8" -> [0x1A, 0xF8]) ou null.
  function parsePid(raw, pid) {
    const tag = '41' + pid.toUpperCase();
    for (const line of cleanLines(raw)) {
      if (/NODATA|ERROR|UNABLE|STOPPED|\?/.test(line)) continue;
      const i = line.indexOf(tag);
      if (i < 0) continue;
      const hex = line.slice(i + tag.length).match(/[0-9A-F]{2}/g);
      if (hex && hex.length) return hex.map((h) => parseInt(h, 16));
    }
    return null;
  }

  function decodeDTC(a, b) {
    const type = 'PCBU'[a >> 6];
    return type + ((a >> 4) & 3) + (a & 0xf).toString(16).toUpperCase() + b.toString(16).padStart(2, '0').toUpperCase();
  }

  // Réponse au mode 03 (codes défaut). Gère les trames CAN multiples ("0:4302…", "1:…").
  function parseDTCs(raw) {
    const segments = [];
    let declared = null;
    for (let line of cleanLines(raw)) {
      if (/NODATA|ERROR|UNABLE|\?/.test(line)) continue;
      if (/^[0-9A-F]{3}$/.test(line)) { declared = parseInt(line, 16); continue; } // longueur d'une réponse multi-trames
      line = line.replace(/^[0-9A-F]:/, '');
      if (line.startsWith('43')) { segments.push({ hex: line.slice(2), len: declared != null ? declared - 1 : null }); declared = null; }
      else if (segments.length) segments[segments.length - 1].hex += line;
    }
    const codes = [];
    for (const seg of segments) {
      const hex = seg.len != null ? seg.hex.slice(0, seg.len * 2) : seg.hex; // on retire le bourrage des trames CAN
      let bytes = (hex.match(/[0-9A-F]{2}/g) || []).map((h) => parseInt(h, 16));
      let count = Infinity;
      if (bytes.length % 2 === 1) count = bytes.shift(); // CAN : le 1er octet est le nombre de codes
      for (let i = 0; i + 1 < bytes.length && codes.length < 64 && i / 2 < count; i += 2) {
        if (bytes[i] === 0 && bytes[i + 1] === 0) continue;
        const c = decodeDTC(bytes[i], bytes[i + 1]);
        if (!codes.includes(c)) codes.push(c);
      }
    }
    return codes;
  }

  const DECODERS = {
    '0C': (b) => (b.length >= 2 ? (b[0] * 256 + b[1]) / 4 : null), // régime tr/min
    '0D': (b) => b[0], // vitesse km/h
    '0B': (b) => b[0], // pression collecteur absolue kPa
    '33': (b) => b[0], // pression atmosphérique kPa
    '05': (b) => b[0] - 40, // liquide de refroidissement °C
    '0F': (b) => b[0] - 40, // air d'admission °C
    '04': (b) => (b[0] * 100) / 255, // charge moteur %
    '11': (b) => (b[0] * 100) / 255, // papillon %
    '42': (b) => (b.length >= 2 ? (b[0] * 256 + b[1]) / 1000 : null), // tension calculateur V
    '5C': (b) => b[0] - 40, // huile °C (rarement dispo en standard chez VW)
    '2F': (b) => (b[0] * 100) / 255, // niveau de carburant %
  };

  // ---------- Dictionnaire de codes défaut (les plus courants + moteurs TSI) ----------
  const DTC_FR = {
    P0010: "Commande de l'arbre à cames d'admission (déphaseur), banc 1",
    P0011: "Calage de l'arbre à cames d'admission trop avancé, banc 1",
    P0016: 'Corrélation vilebrequin / arbre à cames, banc 1',
    P0030: 'Circuit de chauffage de la sonde lambda amont (banc 1, capteur 1)',
    P0031: 'Chauffage de la sonde lambda amont : tension trop basse (banc 1, capteur 1)',
    P0032: 'Chauffage de la sonde lambda amont : tension trop haute (banc 1, capteur 1)',
    P0036: 'Circuit de chauffage de la sonde lambda aval (banc 1, capteur 2)',
    P0037: 'Chauffage de la sonde lambda aval : tension trop basse (banc 1, capteur 2)',
    P0038: 'Chauffage de la sonde lambda aval : tension trop haute (banc 1, capteur 2)',
    P0087: 'Pression de rampe d’injection trop basse',
    P0101: 'Débitmètre / mesure de masse d’air : plage de fonctionnement',
    P0106: 'Capteur de pression du collecteur : plage de fonctionnement',
    P0128: 'Thermostat : température de liquide trop basse',
    P0130: 'Sonde lambda amont : défaut de circuit (banc 1, capteur 1)',
    P0171: 'Mélange trop pauvre (banc 1)',
    P0172: 'Mélange trop riche (banc 1)',
    P0234: 'Suralimentation excessive du turbo',
    P0236: 'Capteur de pression de suralimentation : plage de fonctionnement',
    P0299: 'Suralimentation insuffisante du turbo',
    P0300: 'Ratés d’allumage aléatoires',
    P0301: 'Ratés d’allumage cylindre 1',
    P0302: 'Ratés d’allumage cylindre 2',
    P0303: 'Ratés d’allumage cylindre 3',
    P0341: 'Capteur de position d’arbre à cames : plage de fonctionnement',
    P0420: 'Efficacité du catalyseur sous le seuil (banc 1)',
    P0441: 'Système d’évaporation (canister) : débit de purge incorrect',
    P0455: 'Fuite importante du système d’évaporation',
    P0506: 'Régime de ralenti trop bas',
    P0507: 'Régime de ralenti trop élevé',
    P0562: 'Tension du système trop basse',
    P0563: 'Tension du système trop haute',
    P0571: 'Contacteur de feux stop',
    P2004: 'Volets de tubulure d’admission bloqués ouverts',
    P2015: 'Capteur de position des volets d’admission',
    P2096: 'Correction de mélange en aval trop pauvre (banc 1)',
    P2097: 'Correction de mélange en aval trop riche (banc 1)',
    P2177: 'Mélange pauvre hors ralenti (banc 1)',
    P2187: 'Mélange pauvre au ralenti (banc 1)',
    P2188: 'Mélange riche au ralenti (banc 1)',
    P2279: 'Prise d’air parasite à l’admission',
    P3081: 'Température moteur trop basse (VAG)',
  };

  function describeDTC(code) {
    if (DTC_FR[code]) return DTC_FR[code];
    const t = code[0], n = parseInt(code.slice(1, 3), 10);
    if (t === 'U') return 'Communication entre calculateurs (réseau CAN)';
    if (t === 'B') return 'Carrosserie / habitacle';
    if (t === 'C') return 'Châssis (freins, direction, suspension)';
    if (code[1] !== '0') return 'Code spécifique constructeur (groupe moteur)';
    if (n <= 2) return 'Mesure air / carburant';
    if (n === 3) return 'Allumage ou ratés d’allumage';
    if (n === 4) return 'Contrôle des émissions';
    if (n === 5) return 'Régime de ralenti / vitesse';
    if (n === 6) return 'Calculateur ou ses circuits';
    if (n <= 9) return 'Boîte de vitesses';
    return 'Code moteur';
  }

  // ---------- Dongle ELM327 en Bluetooth LE ----------
  class ELM327 {
    constructor(onLost) {
      this.onLost = onLost;
      this.enc = new TextEncoder();
      this.dec = new TextDecoder();
      this.rx = '';
      this.pending = null;
      this.queue = Promise.resolve();
      this.unsupported = new Set();
      this.miss = {};
      this.closing = false;
    }

    async connect(knownDevice) {
      if (!navigator.bluetooth) throw new Error('Bluetooth indisponible dans ce navigateur. Utilisez Chrome sur Android ou sur PC.');
      this.device = knownDevice || await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: BLE_SERVICES });
      this.device.addEventListener('gattserverdisconnected', () => {
        if (!this.closing && this.onLost) this.onLost();
      });
      await this.open();
      await this.init();
    }

    async open() {
      const server = await this.device.gatt.connect();
      const services = await server.getPrimaryServices();
      let w = null, n = null;
      for (const s of services) {
        let chars;
        try { chars = await s.getCharacteristics(); } catch { continue; }
        let sw = null, sn = null;
        for (const c of chars) {
          if (!sw && (c.properties.write || c.properties.writeWithoutResponse)) sw = c;
          if (!sn && (c.properties.notify || c.properties.indicate)) sn = c;
        }
        if (sw && sn) { w = sw; n = sn; break; }
        w = w || sw; n = n || sn;
      }
      if (!w || !n) throw new Error("Dongle non reconnu : aucun canal série Bluetooth LE trouvé.");
      this.w = w; this.n = n;
      await n.startNotifications();
      n.addEventListener('characteristicvaluechanged', (e) => this.onData(e));
    }

    onData(e) {
      this.rx += this.dec.decode(e.target.value);
      if (this.rx.includes('>') && this.pending) {
        const p = this.pending, r = this.rx;
        this.pending = null; this.rx = '';
        clearTimeout(p.t);
        p.resolve(r);
      }
    }

    write(data) {
      const w = this.w;
      if (w.properties.write && w.writeValueWithResponse) return w.writeValueWithResponse(data);
      if (w.writeValueWithoutResponse) return w.writeValueWithoutResponse(data);
      return w.writeValue(data);
    }

    sendRaw(cmd, timeout) {
      return new Promise((resolve, reject) => {
        this.rx = '';
        const t = setTimeout(() => { this.pending = null; reject(new Error('Délai dépassé : ' + cmd)); }, timeout);
        this.pending = { resolve, t };
        this.write(this.enc.encode(cmd + '\r')).catch((err) => { clearTimeout(t); this.pending = null; reject(err); });
      });
    }

    // Les commandes passent une par une (l'ELM327 ne gère qu'une requête à la fois).
    send(cmd, timeout = 2500) {
      const run = this.queue.then(() => this.sendRaw(cmd, timeout));
      this.queue = run.catch(() => {});
      return run;
    }

    async init() {
      await this.send('ATZ', 4000).catch(() => {});
      await sleep(800);
      for (const c of ['ATE0', 'ATL0', 'ATS0', 'ATH0', 'ATAT1', 'ATSP0']) await this.send(c, 2000).catch(() => {});
      const r = await this.send('0100', 12000);
      if (!parsePid(r, '00')) throw new Error('Le dongle répond mais pas la voiture. Le contact est-il mis ?');
    }

    async readPid(pid) {
      if (this.unsupported.has(pid)) return null;
      try {
        const b = parsePid(await this.send('01' + pid, 2000), pid);
        if (!b) {
          this.miss[pid] = (this.miss[pid] || 0) + 1;
          if (this.miss[pid] >= 3) this.unsupported.add(pid);
          return null;
        }
        this.miss[pid] = 0;
        const v = DECODERS[pid](b);
        return Number.isFinite(v) ? v : null;
      } catch { return null; }
    }

    async readDTCs() { return parseDTCs(await this.send('03', 6000)); }

    async close() {
      this.closing = true;
      try { this.device && this.device.gatt.connected && this.device.gatt.disconnect(); } catch {}
    }
  }

  // ---------- Simulateur (mode démo) : un 1.0 TSI qui chauffe, roule et s'arrête ----------
  class Simulator {
    constructor() {
      this.coolant = 24; this.speed = 0; this.boost = -0.62; this.t = 0;
      this.driving = false; this.phase = 0; this.phaseT = 0;
      this.plan = [[0, 4], [50, 9], [35, 6], [80, 9], [90, 6], [50, 7], [0, 8]];
    }
    // Couple du 1.0 TSI 110 ch (approximatif) en N·m selon le régime.
    torque(rpm) {
      const pts = [[1000, 120], [1500, 160], [2000, 200], [3500, 200], [4500, 168], [5000, 156], [5500, 141], [6000, 124], [6300, 112]];
      if (rpm <= pts[0][0]) return pts[0][1];
      for (let i = 1; i < pts.length; i++) if (rpm <= pts[i][0]) { const [r0, t0] = pts[i - 1], [r1, t1] = pts[i]; return t0 + (t1 - t0) * (rpm - r0) / (r1 - r0); }
      return pts[pts.length - 1][1];
    }

    // Scénarios scriptés pour le mode démo : 'dyno' (pied au plancher en 3e) ou 'launch' (0 à 100 km/h).
    scripted(dt) {
      const s = this.script, m = this.mass || 1230;
      s.t += dt;
      const KMH = [0, 0.0072, 0.0128, 0.0178, 0.0235, 0.029];   // km/h par tr/min, du 1er au 5e rapport
      const resist = (v) => 0.012 * m * 9.81 + 0.5 * 1.2 * 0.67 * v * v;
      const accel = (rpm, v) => {
        const p = this.torque(rpm) * rpm * 2 * Math.PI / 60 * 0.88;             // puissance aux roues (W)
        return Math.min(4.2, (p / Math.max(v, 4) - resist(v)) / m);             // m/s², limité par l'adhérence
      };
      let throttle = 0, boostTarget = -0.6;
      if (s.kind === 'dyno') {
        const k = KMH[3];
        if (s.phase === 'pre') { this.speed += (32 - this.speed) * Math.min(1, dt * 1.5); throttle = 14; boostTarget = -0.2; if (s.t > 2.5) { s.phase = 'pull'; s.t = 0; } }
        else if (s.phase === 'pull') {
          throttle = 100; boostTarget = 1.05;
          const v = this.speed / 3.6, rpm = this.speed / k;
          this.speed += accel(rpm, v) * dt * 3.6;
          if (this.speed / k >= 6150) { s.phase = 'lift'; s.t = 0; }
        } else { throttle = 0; this.speed = Math.max(0, this.speed - 7 * dt); if (s.t > 3) this.script = null; }
        this.gear = 3;
        this.rpm = Math.max(800, this.speed / k);
      } else {
        if (s.phase === 'pre') { this.speed = 0; this.rpm = 820; if (s.t > 1.5) { s.phase = 'run'; s.t = 0; s.gear = 1; s.shift = 0; } }
        else if (s.phase === 'run') {
          throttle = 100; boostTarget = 1.0;
          let k = KMH[s.gear], rpm = Math.max(2500, this.speed / k);
          if (rpm >= 6000 && s.gear < 5) { s.gear++; s.shift = 0.3; }
          if (s.shift > 0) { s.shift -= dt; throttle = 0; }
          else this.speed += accel(rpm, Math.max(this.speed / 3.6, 0.5)) * dt * 3.6;
          k = KMH[s.gear];
          this.rpm = Math.max(2500, this.speed / k);
          this.gear = s.gear;
          if (this.speed >= 105) { s.phase = 'lift'; s.t = 0; }
        } else { throttle = 0; this.speed = Math.max(0, this.speed - 9 * dt); this.rpm = Math.max(820, this.speed / KMH[3]); if (this.speed <= 0) this.script = null; }
      }
      this.boost += (boostTarget - this.boost) * Math.min(1, dt * 3);
      if (this.coolant < 90) this.coolant += dt * 0.75;
      const jitter = () => (Math.random() - 0.5) * 0.02;
      return {
        speed: Math.round(this.speed), rpm: Math.round(Math.min(6300, this.rpm)), boost: +(this.boost + jitter()).toFixed(2),
        coolant: Math.round(Math.min(91, this.coolant)), intake: Math.round(22 + this.boost * 6),
        load: Math.round(throttle > 90 ? 96 : 20 + throttle * 0.7), throttle: Math.round(throttle),
        voltage: +(14.15 + jitter() * 4).toFixed(2), oil: null, fuel: 38, gear: this.gear,
      };
    }

    step(dt) {
      if (this.script) return this.scripted(dt);
      this.t += dt;
      let target = 0;
      if (this.driving) {
        this.phaseT += dt;
        if (this.phaseT > this.plan[this.phase][1]) { this.phase = (this.phase + 1) % this.plan.length; this.phaseT = 0; }
        target = this.plan[this.phase][0];
      }
      const diff = target - this.speed;
      const acc = Math.max(-9, Math.min(this.speed < 30 ? 7 : 4, diff * 0.9));
      this.speed = Math.max(0, this.speed + acc * dt);
      const throttle = Math.max(0, Math.min(100, acc > 0.3 ? 35 + acc * 9 : this.speed > 1 ? 14 : 0));
      const gear = Math.min(5, 1 + Math.floor(this.speed / 24));
      const inGear = this.speed - (gear - 1) * 24;
      let rpm = this.speed < 2 ? 820 : 1150 + inGear * 105 + gear * 120 + throttle * 6;
      rpm += Math.sin(this.t * 7) * 12;
      const targetBoost = acc > 2 ? 0.55 + acc * 0.08 : this.speed > 2 ? (acc < -0.5 ? -0.7 : 0.05 + throttle / 220) : -0.62;
      this.boost += (Math.min(1.15, targetBoost) - this.boost) * Math.min(1, dt * 3);
      if (this.coolant < 90) this.coolant += dt * (this.speed > 2 ? 0.75 : 0.45);
      const jitter = () => (Math.random() - 0.5) * 0.02;
      return {
        speed: Math.round(this.speed),
        rpm: Math.round(Math.max(780, Math.min(6200, rpm))),
        boost: +(this.boost + jitter()).toFixed(2),
        coolant: Math.round(Math.min(91, this.coolant)),
        intake: Math.round(22 + this.boost * 6),
        load: Math.round(Math.min(100, 20 + throttle * 0.8 + Math.max(0, this.boost) * 20)),
        throttle: Math.round(throttle),
        voltage: +(14.15 + jitter() * 4).toFixed(2),
        oil: null,
        fuel: 38,
      };
    }
  }

  // ---------- Façade utilisée par l'appli ----------
  const listeners = new Set();
  const Car = {
    mode: 'off', // 'off' | 'demo' | 'ble'
    data: {},
    dtcCache: null,
    sim: null,
    elm: null,
    lastUpdate: 0,
    onUpdate(cb) { listeners.add(cb); },
    emit() { this.lastUpdate = Date.now(); for (const cb of listeners) { try { cb(this.data, this.mode); } catch (e) { console.error(e); } } },

    async startDemo() {
      await this.stop();
      this.mode = 'demo';
      this.sim = new Simulator();
      this.data = this.sim.step(0.1);
      let last = performance.now();
      this.timer = setInterval(() => {
        const now = performance.now();
        this.data = this.sim.step(Math.min(1, (now - last) / 1000));
        last = now;
        this.emit();
      }, 250);
      this.emit();
    },

    setSimDriving(on) { if (this.sim) { this.sim.driving = !!on; this.sim.phase = 0; this.sim.phaseT = 0; } },

    // Mode rapide : pendant une mesure au banc, on ne lit que régime, vitesse et papillon (plus de mesures par seconde).
    fast: false,
    setFast(on) { this.fast = !!on; },

    // Mode démo : simule un passage au banc ('dyno') ou un 0-100 ('launch').
    simScript(kind, mass) {
      if (!this.sim) return false;
      this.sim.mass = Number(mass) || 1230;
      this.sim.script = { kind, phase: 'pre', t: 0 };
      return true;
    },

    // Reconnexion sans fenêtre de choix au dongle déjà autorisé (si le navigateur le permet).
    async reconnectKnown(onLost) {
      if (!navigator.bluetooth || !navigator.bluetooth.getDevices) return false;
      try {
        const devices = await navigator.bluetooth.getDevices();
        if (!devices.length) return false;
        // Si le dongle n'est pas à portée, on n'attend pas plus de 8 secondes.
        await Promise.race([this.connectBLE(onLost, devices[0]), sleep(8000).then(() => { throw new Error('timeout'); })]);
        return true;
      } catch { return false; }
    },

    async connectBLE(onLost, knownDevice) {
      await this.stop();
      const elm = new ELM327(() => { this.mode = 'off'; this.elm = null; this.data = {}; this.emit(); onLost && onLost(); });
      await elm.connect(knownDevice);
      this.elm = elm;
      this.mode = 'ble';
      this.data = {};
      this.baro = null;
      this.poll(elm);
      this.emit();
    },

    async poll(elm) {
      let cycle = 0;
      while (this.elm === elm) {
        if (this.baro == null || cycle % 120 === 0) {
          const b = await elm.readPid('33');
          if (b) this.baro = b;
        }
        const d = { ...this.data };
        d.rpm = await elm.readPid('0C');
        d.speed = await elm.readPid('0D');
        if (this.fast) {
          d.throttle = await elm.readPid('11');
          if (this.elm !== elm) break;
          for (const k of ['rpm', 'throttle']) if (d[k] != null) d[k] = Math.round(d[k]);
          this.data = d; this.emit(); cycle++;
          continue;
        }
        const map = await elm.readPid('0B');
        d.boost = map != null ? +((map - (this.baro || 101)) / 100).toFixed(2) : null;
        if (cycle % 4 === 0) {
          d.coolant = await elm.readPid('05');
          d.intake = await elm.readPid('0F');
          d.load = await elm.readPid('04');
          d.throttle = await elm.readPid('11');
          d.voltage = await elm.readPid('42');
          d.oil = await elm.readPid('5C');
          d.fuel = await elm.readPid('2F');
        }
        if (this.elm !== elm) break;
        for (const k of ['rpm', 'load', 'throttle', 'coolant', 'intake', 'oil', 'fuel']) if (d[k] != null) d[k] = Math.round(d[k]);
        if (d.voltage != null) d.voltage = +d.voltage.toFixed(2);
        this.data = d;
        this.emit();
        cycle++;
        await sleep(40);
      }
    },

    async readDTCs() {
      if (this.mode === 'demo') return ['P0031'];
      if (this.mode !== 'ble' || !this.elm) throw new Error('Aucun dongle OBD connecté');
      this.dtcCache = await this.elm.readDTCs();
      return this.dtcCache;
    },

    async stop() {
      clearInterval(this.timer);
      this.timer = null;
      this.sim = null;
      if (this.elm) { const e = this.elm; this.elm = null; await e.close(); }
      this.mode = 'off';
      this.data = {};
      this.emit();
    },
  };

  window.Car = Car;
  window.JarvisOBD = { parsePid, parseDTCs, decodeDTC, describeDTC, DECODERS };
})();
