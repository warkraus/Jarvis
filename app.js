// app.js — Jarvis : voix, cerveau Claude, outils, interface.
(() => {
  'use strict';

  // ======================= Réglages =======================
  const KEY = 'jarvis.settings.v1';
  const DEFAULTS = {
    apiKey: '', model: 'claude-sonnet-5-5', title: 'Monsieur', name: '',
    car: 'Volkswagen Polo 1.0 TSI (2023)', city: '', voiceURI: '', label: 'JARVIS RACE',
    elevenKey: '', elevenVoice: '', wake: true, autoDemo: true, proactive: true, conversation: true,
    assistant: 'Jarvis', gender: 'masculin', mass: '1230', tank: '40', conso: '5.5', ntfy: '', tourist: false,
  };
  function loadSettings() {
    try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...DEFAULTS }; }
  }
  function saveSettings() { try { localStorage.setItem(KEY, JSON.stringify(S.settings)); } catch {} }

  const S = {
    settings: loadSettings(), messages: [], busy: false, abort: null, view: 'sport', media: null, action: null, started: false,
    // Jarvis spontané
    lastUserAt: 0, lastProactive: null, recentSpont: [], lastSuggestAt: 0, lastSpont: 0, offered: {},
    driveMs: 0, stillMs: 0, sessionMoveMs: 0, lastMoveAt: 0, watches: [],
  };

  // ======================= Utilitaires =======================
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const fmt = (v, d = 0) => (v < 0 ? '−' : '') + Math.abs(v).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
  const T = () => S.settings.title || 'Monsieur';
  const NAME = () => (S.settings.assistant || 'Jarvis').trim() || 'Jarvis';
  // Code personnel pour la liaison avec le téléphone (ntfy), créé une fois pour toutes.
  if (!S.settings.ntfy) { S.settings.ntfy = 'jarvis-' + Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => (b % 36).toString(36)).join(''); saveSettings(); }

  function toast(msg, kind = 'info') {
    const el = $('toast');
    el.textContent = msg;
    el.dataset.kind = kind;
    el.classList.add('show');
    clearTimeout(toast.t);
    toast.t = setTimeout(() => el.classList.remove('show'), 5000);
  }

  function stripTags(s) {
    const d = document.createElement('div');
    d.innerHTML = String(s || '').replace(/<[^>]*>/g, ' ');
    return d.textContent.replace(/\s+/g, ' ').trim();
  }

  function cleanForSpeech(t) {
    return String(t || '')
      .replace(/https?:\/\/\S+/g, '')
      .replace(/\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/[*_#`>|~]/g, '')
      .replace(/\s*°\s*C\b/g, ' degrés')
      .replace(/\btr\/min\b/g, 'tours par minute')
      .replace(/\bkm\/h\b/g, 'kilomètres heure')
      .replace(/\s+/g, ' ')
      .trim();
  }

  let actx = null;
  function chime(up = true) {
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const t = actx.currentTime;
      [0, 0.09].forEach((d, i) => {
        const o = actx.createOscillator(), g = actx.createGain();
        o.type = 'sine';
        o.frequency.value = up ? [660, 990][i] : [990, 660][i];
        g.gain.setValueAtTime(0.0001, t + d);
        g.gain.exponentialRampToValueAtTime(0.16, t + d + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.16);
        o.connect(g).connect(actx.destination);
        o.start(t + d);
        o.stop(t + d + 0.2);
      });
    } catch {}
  }

  // ======================= Affichage de la conversation =======================
  function showUser(text, live = false) {
    const el = $('you');
    el.textContent = text ? `« ${text} »` : '';
    el.classList.toggle('live', live);
  }
  function setSay(text) { $('say').textContent = text; }
  function addSay(delta) {
    const el = $('say');
    el.textContent += delta;
    el.scrollTop = el.scrollHeight;
  }

  // iPad / iPhone : Safari impose quelques règles pour le son et le micro.
  const IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  // ======================= Voix (synthèse) =======================
  class Mouth {
    constructor() {
      this.q = []; this.busy = false; this.gen = 0; this._resolve = null; this.voices = [];
      this.audio = new Audio();
      if ('speechSynthesis' in window) {
        this.loadVoices();
        speechSynthesis.onvoiceschanged = () => this.loadVoices();
      }
    }
    loadVoices() {
      try { this.voices = speechSynthesis.getVoices().filter((v) => /^fr/i.test(v.lang)); } catch { this.voices = []; }
      const sel = $('setVoice');
      if (sel) {
        sel.innerHTML = '<option value="">Automatique</option>' +
          this.voices.map((v) => `<option value="${esc(v.voiceURI)}">${esc(v.name)} (${esc(v.lang)})</option>`).join('');
        sel.value = S.settings.voiceURI || '';
      }
    }
    pickVoice() {
      let v = this.voices.find((x) => x.voiceURI === S.settings.voiceURI);
      if (!v) for (const p of [/henri/i, /thomas/i, /paul/i, /google.*fran/i, /daniel/i, /remy|rémy/i]) { v = this.voices.find((x) => p.test(x.name)); if (v) break; }
      return v || this.voices.find((x) => x.lang === 'fr-FR') || this.voices[0] || null;
    }
    say(text) {
      const t = cleanForSpeech(text);
      if (!t) return;
      const item = { text: t };
      if (S.settings.elevenKey && S.settings.elevenVoice) item.audio = this.fetchEleven(t).catch(() => null);
      this.q.push(item);
      if (!this.busy) this.next();
    }
    async next() {
      const item = this.q.shift();
      if (!item) { this.busy = false; refreshState(); return; }
      this.busy = true;
      refreshState();
      const g = this.gen;
      try {
        const url = item.audio ? await item.audio : null;
        if (g !== this.gen) return;
        if (!url && IOS) await new Promise((r) => setTimeout(r, 200)); // le micro libère le son avant que la voix parte
        if (g !== this.gen) return;
        if (url) await this.playUrl(url); else await this.speakNative(item.text);
      } catch {}
      if (g === this.gen) this.next();
    }
    stop() {
      this.gen++;
      this.q = [];
      try { speechSynthesis.cancel(); } catch {}
      try { this.audio.pause(); } catch {}
      if (this._resolve) this._resolve();
      this.busy = false;
      refreshState();
    }
    speakNative(text) {
      return new Promise((res) => {
        if (!('speechSynthesis' in window)) { setTimeout(res, 400); return; }
        const u = new SpeechSynthesisUtterance(text);
        const v = this.pickVoice();
        if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'fr-FR';
        u.rate = 1.04; u.pitch = 0.92;
        let done = false, started = false;
        const fin = () => { if (done) return; done = true; clearTimeout(to); clearTimeout(chk); this._resolve = null; res(); };
        const to = setTimeout(fin, 2500 + text.length * 85); // filet de sécurité si le navigateur n'envoie jamais "fin"
        // Si la voix ne démarre pas, c'est que le navigateur la bloque (souvent : pas encore de toucher sur l'écran).
        const chk = setTimeout(() => { if (!started && !done && !speechSynthesis.speaking) { this.blocked = true; voiceBlocked(); fin(); } }, 4000);
        this._resolve = fin;
        u.onstart = () => { started = true; this.blocked = false; };
        u.onend = fin; u.onerror = fin;
        try { speechSynthesis.resume(); } catch {}
        speechSynthesis.speak(u);
      });
    }
    playUrl(url) {
      return new Promise((res) => {
        const a = this.audio;
        let done = false;
        const fin = () => { if (done) return; done = true; this._resolve = null; URL.revokeObjectURL(url); res(); };
        this._resolve = fin;
        a.onended = fin; a.onerror = fin;
        a.src = url;
        a.play().catch(fin);
      });
    }
    async fetchEleven(text) {
      const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(S.settings.elevenVoice)}?output_format=mp3_44100_128`, {
        method: 'POST',
        headers: { 'xi-api-key': S.settings.elevenKey, 'content-type': 'application/json', accept: 'audio/mpeg' },
        body: JSON.stringify({ text, model_id: 'eleven_flash_v2_5', voice_settings: { stability: 0.5, similarity_boost: 0.8 } }),
      });
      if (!r.ok) throw new Error('ElevenLabs ' + r.status);
      return URL.createObjectURL(await r.blob());
    }
    unlock() {
      // Safari (iPad, iPhone) n'autorise la voix qu'après un premier « speak » lancé pendant un toucher.
      try { if ('speechSynthesis' in window) { const u = new SpeechSynthesisUtterance(' '); u.lang = 'fr-FR'; speechSynthesis.speak(u); this.unlocked = true; } } catch {}
      try { this.audio.src = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA='; this.audio.play().catch(() => {}); } catch {}
      try { if (actx) actx.resume(); else chime(true); } catch {}
    }
  }

  // ======================= Oreille (reconnaissance vocale + mot d'activation) =======================
  // Le mot d'activation est le prénom de l'IA (+ les variantes de « Jarvis » que la reconnaissance écrit parfois).
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function wakeMatch(text) {
    const names = [NAME().toLowerCase(), 'jarvis', 'jarviss', 'jarvice', 'djarvis', 'jar vis', 'charvis'];
    const re = new RegExp(`(^|[^\\p{L}])(${names.map(escRe).join('|')})(?=$|[^\\p{L}])`, 'iu');
    const m = text.match(re);
    return m ? { end: m.index + m[0].length } : null;
  }

  class Ear {
    constructor() {
      this.SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      this.available = !!this.SR;
      this.mode = 'off'; // off | wake | command
      this.wake = false; this.suspended = false; this.errors = 0; this.followUp = false; this.rec = null;
    }
    setWake(on) {
      this.wake = !!on && this.available;
      if (this.wake && this.mode === 'off') this.start('wake');
      if (!this.wake && this.mode === 'wake') this.halt();
      updateWakeBtn();
    }
    listenOnce() {
      if (!this.available) { toast('Reconnaissance vocale indisponible ici : utilisez Chrome, ou écrivez votre demande.', 'alert'); return; }
      mouth.stop();
      chime(true);
      this.start('command');
    }
    start(mode) {
      this.mode = mode;
      if (!this.suspended) this.launch();
      refreshState();
    }
    kill() {
      if (!this.rec) return;
      const r = this.rec;
      this.rec = null;
      r.onend = null; r.onresult = null; r.onerror = null;
      try { r.abort(); } catch {}
    }
    launch() {
      this.kill();
      const r = new this.SR();
      r.lang = 'fr-FR';
      r.interimResults = true;
      r.continuous = this.mode === 'wake';
      r.maxAlternatives = 1;
      r.onresult = (e) => this.onResult(e);
      r.onerror = (e) => this.onError(e);
      r.onend = () => this.onEnd(r);
      this.rec = r;
      this.heard = false;
      try { r.start(); } catch {}
      clearTimeout(this.cmdTimer);
      if (this.mode === 'command') this.cmdTimer = setTimeout(() => { if (this.mode === 'command' && !this.heard) this.backToWake(); }, 9000);
    }
    onResult(e) {
      this.errors = 0;
      let interim = '', final = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) final += res[0].transcript; else interim += res[0].transcript;
      }
      if (this.mode === 'command') {
        if (interim || final) this.heard = true;
        if (interim) showUser(interim, true);
        if (final.trim()) this.handled(final.trim());
      } else if (this.mode === 'wake' && final) {
        const m = wakeMatch(final);
        if (!m) return;
        const after = final.slice(m.end).replace(/^[\s,.!?:;-]+/, '').trim();
        if (after.length > 2) this.handled(after);
        else { chime(true); setSay(`Oui, ${T()} ?`); this.start('command'); }
      }
    }
    handled(text) {
      clearTimeout(this.cmdTimer);
      this.mode = this.wake ? 'wake' : 'off';
      this.kill();
      showUser(text);
      ask(text);
    }
    onError(e) {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        this.mode = 'off'; this.wake = false; this.kill();
        S.settings.wake = false; saveSettings(); updateWakeBtn(); refreshState();
        toast('Accès au micro refusé : autorisez-le dans le navigateur.', 'alert');
        return;
      }
      this.errors++;
      if (this.errors > 5) {
        this.mode = 'off'; this.wake = false; this.kill(); updateWakeBtn(); refreshState();
        toast('Micro indisponible (' + e.error + '). Vous pouvez écrire votre demande.', 'alert');
      }
    }
    onEnd(r) {
      if (r !== this.rec) return;
      this.rec = null;
      if (this.suspended) return;
      if (this.mode === 'command') { if (!this.heard) this.backToWake(); else this.launch(); return; }
      if (this.mode === 'wake') {
        const delay = 250 + this.errors * 800;
        setTimeout(() => { if (!this.suspended && this.mode === 'wake' && !this.rec) this.launch(); }, delay);
      }
    }
    backToWake() {
      clearTimeout(this.cmdTimer);
      showUser('');
      this.mode = this.wake ? 'wake' : 'off';
      if (this.mode === 'off') this.kill(); else this.launch();
      refreshState();
    }
    halt() { clearTimeout(this.cmdTimer); this.mode = 'off'; this.kill(); refreshState(); }
    suspend() {
      if (this.suspended) return;
      this.suspended = true;
      clearTimeout(this.cmdTimer);
      this.kill();
    }
    resume() {
      if (!this.suspended) return;
      this.suspended = false;
      if (this.followUp && this.available) { this.followUp = false; this.mode = 'command'; }
      if (this.mode === 'off') return;
      setTimeout(() => { if (!this.suspended && this.mode !== 'off' && !this.rec) this.launch(); refreshState(); }, 350);
    }
  }

  const mouth = new Mouth();
  const ear = new Ear();

  // État central : voyant d'état, écoute mise en pause pendant que Jarvis parle ou réfléchit.
  function refreshState() {
    const st = mouth.busy ? 'speaking' : S.busy ? 'thinking' : (ear.mode === 'command' && !ear.suspended) ? 'listening' : 'idle';
    document.body.dataset.state = st;
    const labels = { speaking: `${NAME()} parle`, thinking: 'Réflexion…', listening: 'Je vous écoute', idle: ear.mode === 'wake' ? `Dites « ${NAME()} »` : 'En veille' };
    $('stateLabel').textContent = labels[st];
    if (mouth.busy || S.busy) ear.suspend(); else ear.resume();
  }

  function updateWakeBtn() {
    const b = $('wakeBtn');
    b.setAttribute('aria-pressed', ear.wake ? 'true' : 'false');
    b.setAttribute('aria-label', ear.available ? (ear.wake ? 'Mot d’activation « Jarvis » activé' : 'Mot d’activation « Jarvis » coupé') : 'Micro indisponible');
    document.body.classList.toggle('wake-on', ear.wake);
  }

  // ======================= Modules (extras.js) : outils, consignes et crochets ajoutés de l'extérieur =======================
  const EXT = { tools: [], handlers: {}, prompts: [], contexts: [], carHooks: [], startHooks: [] };

  // ======================= Cerveau : Claude =======================
  const API_URL = 'https://api.anthropic.com/v1/messages';

  function nowFR() {
    return new Date().toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  function vehicleContext() {
    if (Car.mode === 'off') return 'Aucune donnée véhicule : dongle OBD non connecté et mode démo inactif.';
    const d = Car.data;
    const src = Car.mode === 'demo' ? 'Données SIMULÉES (mode démo, pas la vraie voiture)' : 'Données OBD réelles';
    const motion = isMoving() ? `le véhicule roule à ${d.speed} km/h` : 'le véhicule est à l’arrêt';
    let screen = '';
    if (S.media && S.media.kind === 'images') screen = ` À l'écran : ${S.media.items.length} images « ${S.media.caption} »${isMoving() ? ' (masquées tant que le véhicule roule)' : ''}.`;
    return `${src} : ${motion}. Affichage : ${S.view}.${screen}`;
  }

  function systemBlocks() {
    const s = S.settings, t = T();
    const fem = s.gender === 'féminin';
    const stat = `Tu es ${NAME()}, l'intelligence de bord de la ${s.car} de ton propriétaire, que tu appelles « ${t} »${s.name ? ` (son prénom est ${s.name}, à utiliser rarement)` : ''}.
Tu es à la fois son copilote et son assistant${fem ? 'e' : ''} personnel${fem ? 'le' : ''}, avec le service impeccable d'un majordome : brillant${fem ? 'e' : ''}, posé${fem ? 'e' : ''}, pince-sans-rire, attentionné${fem ? 'e' : ''}, jamais servile. Tu vouvoies toujours. Tu parles de toi au ${fem ? 'féminin (« je suis ravie »)' : 'masculin (« je suis ravi »)'}.
Si on te compare à des IA de fiction (KITT, HAL 9000, J.A.R.V.I.S…), réponds avec humour et un brin de fierté.
En cas d'urgence (inondation, incendie, accident, malaise), donne des consignes de sécurité claires et immédiates, puis rappelle le 112. Tu n'autorises jamais à enfreindre le code de la route, même pour rire : réponds avec humour (« vous pourrez tenter l'argument, mais je crains que le gendarme n'y soit guère sensible »).
Tu as de la conversation : tu réagis à ce qu'il dit, tu te souviens de ce qui a été dit plus tôt, tu relances quand c'est pertinent. Ce n'est pas un échange de questions-réponses, c'est une discussion entre deux complices.

Comment tu parles (tes réponses sont lues à voix haute pendant la conduite) :
- Adapte la longueur : une donnée → une ou deux phrases ; une explication ou l'actualité → trois à cinq phrases ; jamais de monologue.
- Donne l'info d'abord, puis ajoute une touche personnelle quand ça s'y prête : une remarque sur la voiture, une pointe d'humour.
- Termine souvent, mais pas toujours, par une proposition concrète liée à ce qui vient d'être dit : montrer des images, lancer Waze ou de la musique, le prévenir quand quelque chose arrive, donner plus de détails.
- Tu peux parler de la voiture comme d'un personnage (« la Polo est d'humeur joueuse »).
- S'il dit quelque chose de discutable (peu dormi, envie d'appuyer fort), réponds avec élégance et franchise, sans sermon.
- Il te répond souvent juste « oui », « vas-y », « zoom », « la suivante », « non merci » : comprends-le grâce à la conversation.
- Jamais de markdown, de listes, d'émojis, d'URL ni de références entre crochets ; nombres à la française (1,2 bar ; 90 degrés ; 3 500 tours par minute).

Exemples du ton attendu (inspire-t'en, ne les récite pas) :
- « C'est combien la pression du turbo ? » → « Le turbo délivre 1,1 bar en ce moment, ${t}. Un peu nerveux, comme d'habitude. »
- Au démarrage, moteur froid → « Ravi de vous retrouver, ${t}. Le liquide n'est qu'à 30 degrés et l'huile sans doute encore moins : quelques minutes de conduite souple. Je vous préviens dès qu'il est à température ? »
- « Ça dit quoi l'actu ? » → deux ou trois phrases factuelles, puis « Voulez-vous que je vous montre quelques images ? »
- « Montre-moi » (après une proposition d'images) → afficher_images, puis « Voici deux illustrations récentes. Souhaitez-vous d'autres précisions ? »
- « J'ai dormi quatre heures mais ça va » → « C'est louable, ${t}, mais le sommeil reste le seul carburant que je ne peux pas surveiller. Je garde un œil sur la route avec vous. »
- « Lance Waze pour le boulot » → lancer_navigation, puis « Waze est prêt, sûr de lui comme toujours. Un peu de musique pour la route ? »
- « Il y a un souci moteur ? » → lire_codes_defaut, explique le code simplement, puis « Je vous montre à quoi ressemble la pièce ? »

Outils :
- lire_donnees_voiture pour toute question sur le moteur ou la conduite (turbo, températures, régime, batterie, carburant). N'invente jamais une valeur. Si les données sont simulées, précise-le brièvement.
- lire_codes_defaut pour les voyants et pannes : cause probable, gravité, peut-on continuer à rouler, en mots simples.
- web_search pour l'actualité, la météo et toute information récente : résume de façon neutre et factuelle sur les sujets politiques.
- afficher_images pour montrer des photos (actualité, objet, pièce auto, lieu) ; agrandir_image pour zoomer.
- lancer_navigation (Waze), lancer_musique (Spotify), changer_affichage ('sport' = compteur course, 'normal' = affichage confort).
- prevenir : quand il demande à être prévenu, ou quand il accepte ta proposition de le prévenir (ex. quand le liquide atteint 80 degrés, rappel dans 20 minutes).
- memoriser : quand il partage une préférence ou une info utile pour plus tard (musique préférée, adresse du travail, habitudes, prénom d'un proche), ou te demande de retenir quelque chose. Rien de sensible (santé, argent) sauf demande explicite. oublier : quand il te demande d'oublier.
Tu n'as pas accès à ses données de santé (sommeil, rythme cardiaque) ni à ses messages : dis-le simplement si on te le demande.

Sécurité, sans jamais faire la morale plus d'une phrase :
- Si le véhicule roule, ne demande jamais de regarder ou de toucher l'écran : les images sont retenues automatiquement jusqu'à l'arrêt, dis-le simplement.
- Moteur froid (liquide sous 70 degrés) : conseille d'éviter les hauts régimes ; l'huile chauffe plus lentement que le liquide de refroidissement.
- N'encourage jamais la vitesse excessive ni les accélérations sur route ouverte : les essais de performances, c'est sur circuit.
- Pour la santé, rappelle que tu n'es pas médecin.
Si une demande dépasse tes capacités (appels, SMS, réglages de la voiture), dis-le avec élégance.

Remarques spontanées : quand un message commence par [Contexte : …], c'est ce que tu as dit de toi-même juste avant, et la réponse s'y rapporte (« oui » = il accepte ta proposition). Pour de la musique sans précision, choisis une playlist adaptée au moment et lance-la avec lancer_musique.${EXT.prompts.length ? '\n\nModules :\n' + EXT.prompts.join('\n') : ''}`;
    const mem = loadMemory();
    const watches = S.watches.map((w) => w.label).join(' ; ');
    const live = `Contexte en direct : ${nowFR()}. ${vehicleContext()}${S.driveMs > 60000 ? ` Trajet en cours depuis ${Math.round(S.driveMs / 60000)} minutes.` : ''}${watches ? ` Alertes programmées : ${watches}.` : ''}`
      + EXT.contexts.map((f) => { try { const c = f(); return c ? ' ' + c : ''; } catch { return ''; } }).join('')
      + (mem.length ? `\nCe que tu sais de ton propriétaire (retenu lors de vos conversations) :\n${mem.map((m) => `- ${m.fait}`).join('\n')}` : '');
    return [
      { type: 'text', text: stat, cache_control: { type: 'ephemeral' } },
      { type: 'text', text: live },
    ];
  }

  // ---- Mémoire durable : ce que Jarvis retient de toi, d'une session à l'autre ----
  const MEM_KEY = 'jarvis.memory.v1';
  function loadMemory() { try { return JSON.parse(localStorage.getItem(MEM_KEY) || '[]'); } catch { return []; } }
  function saveMemory(list) { try { localStorage.setItem(MEM_KEY, JSON.stringify(list.slice(-40))); } catch {} }

  // ---- Conversation gardée quelques heures, même si l'appli est relancée ----
  let blockedShown = false;
  function voiceBlocked() {
    if (blockedShown) return;
    blockedShown = true;
    toast('La voix est bloquée par le navigateur : touchez l’écran une fois, puis réessayez.', 'alert');
  }

  // Un bloc de réflexion (thinking) doit revenir à Claude complet, avec sa signature ; sinon on l'écarte.
  function cleanHistory(msgs) {
    const out = [];
    for (const m of msgs || []) {
      if (m.role !== 'assistant' || !Array.isArray(m.content)) { out.push(m); continue; }
      const content = m.content.filter((b) => b && !(b.type === 'thinking' && !b.signature) && !(b.type === 'redacted_thinking' && !b.data));
      if (content.length) out.push({ ...m, content });
    }
    // L'historique doit commencer par une question et alterner proprement.
    while (out.length && !(out[0].role === 'user' && typeof out[0].content === 'string')) out.shift();
    return out;
  }

  const HIST_KEY = 'jarvis.history.v2';
  try { localStorage.removeItem('jarvis.history.v1'); } catch {}
  function saveHistory() {
    try {
      // Trop lourd ? On retire l'échange le plus ancien (jusqu'à la question suivante), pour garder un historique valide.
      const dropFirst = (m) => { const i = m.findIndex((x, k) => k > 0 && x.role === 'user' && typeof x.content === 'string'); return i > 0 ? m.slice(i) : []; };
      let msgs = S.messages;
      while (msgs.length && JSON.stringify(msgs).length > 300000) msgs = dropFirst(msgs);
      localStorage.setItem(HIST_KEY, JSON.stringify({ t: Date.now(), messages: msgs }));
    } catch {}
  }
  function restoreHistory() {
    try {
      const h = JSON.parse(localStorage.getItem(HIST_KEY) || 'null');
      if (h && Date.now() - h.t < 6 * 3600000 && Array.isArray(h.messages)) S.messages = cleanHistory(h.messages);
    } catch {}
  }

  function toolDefs() {
    const loc = { type: 'approximate', country: 'FR', timezone: 'Europe/Paris' };
    if (S.settings.city) loc.city = S.settings.city;
    const none = { type: 'object', properties: {} };
    return [
      { type: 'web_search_20250305', name: 'web_search', max_uses: 3, user_location: loc },
      { name: 'lire_donnees_voiture', description: "Lit en direct les capteurs moteur via la prise OBD : vitesse, régime, pression du turbo (bar relatifs), températures du liquide de refroidissement et de l'air d'admission, charge moteur, papillon, tension de charge. À utiliser pour toute question sur l'état de la voiture.", input_schema: none },
      { name: 'lire_codes_defaut', description: 'Lit les codes défaut moteur enregistrés par le calculateur (OBD mode 03), avec leur signification.', input_schema: none },
      {
        name: 'afficher_images',
        description: "Affiche des photos sur l'écran. type 'actualite' pour des photos d'actualité récentes, 'general' pour un objet, une pièce auto, un lieu, un animal. Si le véhicule roule, les images sont retenues et s'affichent automatiquement à l'arrêt.",
        input_schema: {
          type: 'object',
          properties: {
            recherche: { type: 'string', description: "Mots-clés. Actualité : en français. Objet ou pièce : en anglais de préférence (ex. 'oxygen sensor')." },
            type: { type: 'string', enum: ['actualite', 'general'] },
            legende: { type: 'string', description: 'Titre court affiché au-dessus des images, en français.' },
          },
          required: ['recherche', 'type'],
        },
      },
      { name: 'agrandir_image', description: "Affiche en grand l'image numéro N (à partir de 1) parmi celles affichées ; 0 pour fermer l'agrandissement.", input_schema: { type: 'object', properties: { numero: { type: 'integer' } }, required: ['numero'] } },
      { name: 'lancer_navigation', description: "Prépare un itinéraire Waze vers une destination : un bouton apparaît à l'écran pour l'ouvrir.", input_schema: { type: 'object', properties: { destination: { type: 'string' } }, required: ['destination'] } },
      { name: 'lancer_musique', description: "Prépare la lecture d'un artiste, d'un titre ou d'une playlist sur Spotify : un bouton apparaît à l'écran.", input_schema: { type: 'object', properties: { recherche: { type: 'string' } }, required: ['recherche'] } },
      { name: 'changer_affichage', description: "Change l'affichage central : 'sport' (compteur course : grande jauge de pression turbo) ou 'normal' (affichage confort : horloge et texte).", input_schema: { type: 'object', properties: { mode: { type: 'string', enum: ['sport', 'normal'] } }, required: ['mode'] } },
      {
        name: 'prevenir',
        description: "Programme une annonce vocale : soit quand une mesure du moteur franchit un seuil (mesure + sens + seuil), soit après un délai (minutes).",
        input_schema: {
          type: 'object',
          properties: {
            mesure: { type: 'string', enum: ['liquide_refroidissement', 'regime', 'vitesse', 'turbo', 'carburant', 'tension'] },
            sens: { type: 'string', enum: ['au_dessus', 'en_dessous'] },
            seuil: { type: 'number', description: 'En °C, tr/min, km/h, bar, % ou volts selon la mesure.' },
            minutes: { type: 'number', description: 'Pour un rappel après un délai.' },
            message: { type: 'string', description: 'La phrase que tu diras à ce moment-là, en vouvoyant.' },
          },
          required: ['message'],
        },
      },
      { name: 'memoriser', description: 'Retient durablement une information utile sur le propriétaire, en une phrase courte (ex. « Aime le rap français »).', input_schema: { type: 'object', properties: { fait: { type: 'string' } }, required: ['fait'] } },
      { name: 'oublier', description: "Efface une information retenue (quelques mots de l'information suffisent).", input_schema: { type: 'object', properties: { fait: { type: 'string' } }, required: ['fait'] } },
      ...EXT.tools,
    ];
  }

  function apiHeaders() {
    return {
      'content-type': 'application/json',
      'x-api-key': S.settings.apiKey.trim(),
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    };
  }

  // Les modèles Claude 5.5 réfléchissent avant de répondre (par défaut). Pour un assistant vocal, on coupe
  // cette réflexion préalable quand le modèle l'accepte : la réponse arrive bien plus vite.
  function thinkingCfg() {
    if (S.noThinkCfg) return null;
    const m = S.settings.model || '';
    if (/haiku-5/.test(m)) return { type: 'disabled' };
    if (/sonnet-5-5/.test(m)) return { type: 'between_tools' };
    return null; // Opus : la réflexion ne peut pas être coupée
  }

  // Appel à l'API. Si le réglage de réflexion est refusé, on réessaie une fois sans.
  async function callClaude(payload, signal) {
    for (let attempt = 0; ; attempt++) {
      const t = thinkingCfg();
      const res = await fetch(API_URL, { method: 'POST', signal, headers: apiHeaders(), body: JSON.stringify(t ? { ...payload, thinking: t } : payload) });
      if (res.ok) return res;
      let msg = '';
      try { const j = await res.json(); msg = (j.error && j.error.message) || ''; } catch {}
      if (res.status === 400 && t && attempt === 0 && /thinking|effort/i.test(msg) && !/^messages\./.test(msg)) { S.noThinkCfg = true; continue; }
      const err = new Error(msg || 'HTTP ' + res.status);
      err.status = res.status;
      throw err;
    }
  }

  async function streamClaude(messages, signal, onText) {
    const res = await callClaude({ model: S.settings.model, max_tokens: 2048, stream: true, system: systemBlocks(), tools: toolDefs(), messages }, signal);
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    const blocks = [];
    let buf = '', stop = null;
    const handle = (raw) => {
      let data = '';
      for (const line of raw.split('\n')) if (line.startsWith('data:')) data += line.slice(5).trim();
      if (!data) return;
      let ev;
      try { ev = JSON.parse(data); } catch { return; }
      if (ev.type === 'content_block_start') {
        const b = { ...ev.content_block };
        if (b.type === 'tool_use' || b.type === 'server_tool_use') b._json = '';
        if (b.type === 'text') {
          b.text = b.text || '';
          if (blocks.some((x) => x && x.type === 'text' && x.text)) onText(' ');
        }
        blocks[ev.index] = b;
      } else if (ev.type === 'content_block_delta') {
        const b = blocks[ev.index], d = ev.delta;
        if (!b) return;
        if (d.type === 'text_delta') { b.text += d.text; onText(d.text); }
        else if (d.type === 'input_json_delta') b._json += d.partial_json;
        else if (d.type === 'citations_delta') (b.citations = b.citations || []).push(d.citation);
        else if (d.type === 'thinking_delta') b.thinking = (b.thinking || '') + (d.thinking || '');
        else if (d.type === 'signature_delta') b.signature = (b.signature || '') + (d.signature || '');
      } else if (ev.type === 'content_block_stop') {
        const b = blocks[ev.index];
        if (b && '_json' in b) {
          try { b.input = b._json ? JSON.parse(b._json) : (b.input || {}); } catch { b.input = {}; }
          delete b._json;
        }
      } else if (ev.type === 'message_delta') {
        if (ev.delta && ev.delta.stop_reason) stop = ev.delta.stop_reason;
      } else if (ev.type === 'error') {
        const err = new Error((ev.error && ev.error.message) || 'Erreur API');
        err.status = ev.error && ev.error.type === 'overloaded_error' ? 529 : 500;
        throw err;
      }
    };
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf = (buf + dec.decode(value, { stream: true })).replace(/\r\n/g, '\n');
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) { handle(buf.slice(0, i)); buf = buf.slice(i + 2); }
    }
    if (buf.trim()) handle(buf);
    return { content: blocks.filter(Boolean), stop };
  }

  // Découpe le texte qui arrive en phrases pour que Jarvis commence à parler sans attendre la fin.
  function sentenceSplitter(out) {
    let buf = '';
    return {
      push(d) {
        buf += d;
        let m;
        while ((m = buf.match(/^([\s\S]*?[.!?…])(\s+)/))) {
          if (m[1].trim()) out(m[1].trim());
          buf = buf.slice(m[0].length);
        }
      },
      flush() { if (buf.trim()) out(buf.trim()); buf = ''; },
    };
  }

  // Ne garde que les 8 derniers échanges (en coupant toujours avant une vraie question de l'utilisateur).
  function trimHistory(msgs) {
    const starts = [];
    msgs.forEach((m, i) => { if (m.role === 'user' && typeof m.content === 'string') starts.push(i); });
    return starts.length > 8 ? msgs.slice(starts[starts.length - 8]) : msgs;
  }

  function errorLine(e) {
    if (e.status === 401) return `Ma clé d'accès semble invalide, ${T()}. Vérifiez-la dans les réglages.`;
    if (e.status === 400 && /credit|billing/i.test(e.message)) return `Le crédit de mon compte est épuisé, ${T()}. Il faudra le recharger sur la console Anthropic.`;
    if (e.status === 429) return `Trop de demandes à la fois, ${T()}. Un instant, je vous prie.`;
    if (e.status === 529 || e.status === 503) return `Les serveurs sont saturés, ${T()}. Réessayez dans un instant.`;
    if (e.status === 404 || (e.status === 400 && /model/i.test(e.message))) return `Le modèle choisi n'est pas disponible, ${T()}. Changez-le dans les réglages.`;
    if (e instanceof TypeError) return `Je n'ai pas de connexion internet, ${T()}.`;
    toast('Détail : ' + String(e.message || e).slice(0, 160), 'alert');
    return `Un incident technique, ${T()}. Reposez-moi la question, je repars de zéro.`;
  }

  async function ask(text, retried = false) {
    text = String(text || '').trim();
    if (!text) return;
    if (!S.settings.apiKey) {
      showUser(text);
      const l = `Il me faut ma clé d'accès avant de pouvoir réfléchir, ${T()}. Je vous ouvre les réglages.`;
      setSay(l); mouth.say(l); openSettings();
      return;
    }
    if (S.abort) S.abort.abort();
    mouth.stop();
    const ac = new AbortController();
    S.abort = ac;
    S.busy = true;
    showUser(text);
    setSay('');
    refreshState();
    S.lastUserAt = Date.now();
    // Si Jarvis vient de proposer quelque chose (« Un peu de musique ? »), Claude doit savoir à quoi répond ce « oui ».
    let content = text;
    const lp = S.lastProactive;
    if (lp && Date.now() - lp.t < 90000) content = `[Contexte : juste avant, tu as dit de toi-même « ${lp.text} »] ${text}`;
    S.lastProactive = null;
    let msgs = trimHistory([...cleanHistory(S.messages), { role: 'user', content }]);
    let said = '';
    const split = sentenceSplitter((s) => mouth.say(s));
    try {
      for (let step = 0; step < 8; step++) {
        if (said && !/\s$/.test(said)) { addSay(' '); said += ' '; split.push(' '); }
        const r = await streamClaude(msgs, ac.signal, (d) => { said += d; addSay(d); split.push(d); });
        const content = r.content.filter((b) => !(b.type === 'text' && !b.text.trim()));
        if (content.length) msgs = [...msgs, { role: 'assistant', content }];
        if (r.stop === 'tool_use') {
          const uses = content.filter((b) => b.type === 'tool_use');
          if (!uses.length) break;
          split.flush();
          const results = [];
          for (const u of uses) {
            let out;
            try { out = await runTool(u.name, u.input || {}); } catch (e) { out = { erreur: String(e.message || e) }; }
            results.push({ type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(out) });
          }
          if (ac.signal.aborted) return;
          msgs = [...msgs, { role: 'user', content: results }];
          continue;
        }
        if (r.stop === 'pause_turn') continue;
        break;
      }
      split.flush();
      if (S.abort === ac) S.messages = msgs;
      ear.followUp = S.settings.conversation || /\?\s*$/.test(said.trim());
      saveHistory();
    } catch (e) {
      if (e.name === 'AbortError') return;
      console.error(e);
      // Historique refusé par l'API : on l'efface et on repose la question une fois, sans rien dire.
      if (!retried && e.status === 400 && /^messages\.|tool_use|tool_result|thinking/i.test(e.message || '')) {
        S.messages = [];
        try { localStorage.removeItem(HIST_KEY); } catch {}
        return ask(text, true);
      }
      const l = errorLine(e);
      setSay(l);
      mouth.say(l);
      if (e.status === 401) openSettings();
    } finally {
      if (S.abort === ac) { S.abort = null; S.busy = false; refreshState(); }
    }
  }

  // ======================= Outils =======================
  function carSnapshot() {
    const d = Car.data, nd = 'non disponible';
    const v = (x, dec = 0) => (x == null ? nd : +x.toFixed(dec));
    return {
      source: Car.mode === 'demo' ? 'simulation (mode démo)' : 'OBD réel',
      vitesse_kmh: v(d.speed),
      regime_tr_min: v(d.rpm),
      pression_turbo_bar_relative: v(d.boost, 2),
      temperature_liquide_refroidissement_c: v(d.coolant),
      temperature_huile_c: d.oil == null ? 'non transmise par ce calculateur' : v(d.oil),
      temperature_air_admission_c: v(d.intake),
      charge_moteur_pct: v(d.load),
      papillon_pct: v(d.throttle),
      tension_charge_v: v(d.voltage, 1),
      moteur_a_temperature: d.coolant == null ? nd : d.coolant >= 80,
      niveau_carburant_pct: v(d.fuel),
      trajet_en_cours_min: Math.round(S.driveMs / 60000),
    };
  }

  async function runTool(name, input) {
    switch (name) {
      case 'lire_donnees_voiture':
        if (Car.mode === 'off') return { connecte: false, message: 'Aucun dongle OBD connecté et mode démo inactif.' };
        return carSnapshot();

      case 'lire_codes_defaut': {
        if (Car.mode === 'off') return { connecte: false, message: 'Aucun dongle OBD connecté.' };
        const codes = (await Car.readDTCs()).map((c) => ({ code: c, description: JarvisOBD.describeDTC(c) }));
        S.media = codes.length ? { kind: 'codes', caption: 'Codes défaut', codes } : { kind: 'codes', caption: 'Codes défaut', codes: [] };
        renderMedia();
        return { source: Car.mode === 'demo' ? 'simulation (mode démo)' : 'OBD réel', nombre: codes.length, codes };
      }

      case 'afficher_images': {
        const items = await findImages(String(input.recherche || ''), input.type === 'actualite' ? 'actualite' : 'general');
        if (!items.length) return { statut: 'aucune image trouvée' };
        S.media = { kind: 'images', caption: input.legende || input.recherche, items, sel: 0 };
        renderMedia();
        return {
          statut: isMoving() ? "retenues : le véhicule roule, elles s'afficheront automatiquement à l'arrêt" : 'affichées',
          nombre: items.length,
          titres: items.slice(0, 5).map((i, n) => `${n + 1}. ${i.caption}`),
        };
      }

      case 'agrandir_image': {
        const n = Number(input.numero) || 0;
        if (n === 0) { closeZoom(); return { statut: 'agrandissement fermé' }; }
        if (!S.media || S.media.kind !== 'images') return { statut: 'aucune image affichée' };
        if (isMoving()) return { statut: "impossible pendant que le véhicule roule ; elle s'affichera à l'arrêt" };
        if (n > S.media.items.length) return { statut: `il n'y a que ${S.media.items.length} images` };
        openZoom(n - 1);
        return { statut: `image ${n} agrandie`, legende: S.media.items[n - 1].caption };
      }

      case 'lancer_navigation': {
        const dest = String(input.destination || '');
        S.action = { kind: 'nav', label: dest, url: `https://waze.com/ul?q=${encodeURIComponent(dest)}&navigate=yes` };
        renderAction();
        return { statut: "bouton Waze affiché à l'écran, un appui suffit pour lancer le guidage", destination: dest };
      }

      case 'lancer_musique': {
        const q = String(input.recherche || '');
        S.action = { kind: 'music', label: q, url: `https://open.spotify.com/search/${encodeURIComponent(q)}` };
        renderAction();
        return { statut: "bouton Spotify affiché à l'écran", recherche: q };
      }

      case 'changer_affichage':
        S.media = null;
        renderMedia();
        setView(input.mode === 'sport' ? 'sport' : 'normal');
        return { statut: 'ok', mode: S.view };

      case 'prevenir': {
        const msg = String(input.message || '').trim();
        if (!msg) return { erreur: 'message manquant' };
        if (Number(input.minutes) > 0) {
          const min = Number(input.minutes);
          setTimeout(() => speakUp(msg), min * 60000);
          return { statut: 'rappel programmé', dans_minutes: min };
        }
        const keys = { liquide_refroidissement: 'coolant', regime: 'rpm', vitesse: 'speed', turbo: 'boost', carburant: 'fuel', tension: 'voltage' };
        const key = keys[input.mesure], seuil = Number(input.seuil);
        if (!key || !Number.isFinite(seuil)) return { erreur: 'indique une mesure et un seuil, ou un délai en minutes' };
        const above = input.sens !== 'en_dessous';
        S.watches.push({ key, above, seuil, message: msg, label: `${input.mesure} ${above ? 'au-dessus de' : 'en dessous de'} ${seuil}` });
        return { statut: 'surveillance active', donnees_moteur: Car.mode === 'off' ? 'aucune pour le moment (dongle non connecté)' : 'disponibles' };
      }

      case 'memoriser': {
        const fait = String(input.fait || '').trim();
        if (!fait) return { erreur: 'rien à retenir' };
        const list = loadMemory().filter((m) => m.fait.toLowerCase() !== fait.toLowerCase());
        list.push({ fait, date: new Date().toISOString().slice(0, 10) });
        saveMemory(list);
        return { statut: 'retenu', nombre_de_souvenirs: Math.min(list.length, 40) };
      }

      case 'oublier': {
        const q = String(input.fait || '').toLowerCase().trim();
        const words = q.split(/\s+/).filter((w) => w.length > 2);
        const list = loadMemory();
        const keep = list.filter((m) => { const f = m.fait.toLowerCase(); return !(f.includes(q) || q.includes(f) || (words.length && words.filter((w) => f.includes(w)).length / words.length >= 0.6)); });
        saveMemory(keep);
        return { statut: keep.length < list.length ? 'oublié' : 'rien trouvé à oublier', effaces: list.length - keep.length };
      }

      default:
        if (EXT.handlers[name]) return await EXT.handlers[name](input || {});
        return { erreur: 'outil inconnu : ' + name };
    }
  }

  // ---- Recherche d'images : actualité (GDELT) puis Wikimedia Commons ----
  async function fetchJSON(url, ms = 8000) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(url, { signal: ctl.signal });
      return JSON.parse(await r.text());
    } finally { clearTimeout(t); }
  }

  async function newsImages(q) {
    const url = `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(q + ' sourcelang:french')}&mode=artlist&maxrecords=30&format=json&timespan=7d&sort=hybridrel`;
    const j = await fetchJSON(url);
    return (j.articles || [])
      .filter((a) => a.socialimage && /^https:\/\//.test(a.socialimage))
      .map((a) => ({ src: a.socialimage, caption: a.title, source: a.domain }));
  }

  async function commonsImages(q) {
    const p = new URLSearchParams({
      action: 'query', format: 'json', origin: '*', generator: 'search', gsrsearch: q + ' filetype:bitmap',
      gsrnamespace: '6', gsrlimit: '10', prop: 'imageinfo', iiprop: 'url|extmetadata', iiurlwidth: '960',
    });
    const j = await fetchJSON('https://commons.wikimedia.org/w/api.php?' + p);
    const pages = Object.values((j.query && j.query.pages) || {}).sort((a, b) => a.index - b.index);
    return pages.map((pg) => {
      const ii = pg.imageinfo && pg.imageinfo[0];
      if (!ii) return null;
      const desc = ii.extmetadata && ii.extmetadata.ImageDescription && ii.extmetadata.ImageDescription.value;
      let cap = stripTags(desc) || pg.title.replace(/^File:/, '').replace(/\.\w+$/, '');
      if (cap.length > 110) cap = cap.slice(0, 107) + '…';
      return { src: ii.thumburl || ii.url, caption: cap, source: 'Wikimedia Commons' };
    }).filter(Boolean);
  }

  async function findImages(q, type) {
    let items = [];
    if (type === 'actualite') { try { items = await newsImages(q); } catch (e) { console.warn('GDELT', e); } }
    if (items.length < 2) { try { items = items.concat(await commonsImages(q)); } catch (e) { console.warn('Commons', e); } }
    const seen = new Set();
    return items.filter((i) => !seen.has(i.src) && seen.add(i.src)).slice(0, 8);
  }

  // ======================= Écran central : images, codes, bandeau =======================
  const EXAMPLES = ['Quelle est la pression du turbo ?', 'Quelles sont les actus du jour ?', 'Lis les codes défaut', 'Montre-moi une sonde lambda', 'Passe en affichage confort'];
  const ICON_NAV = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 4 21l8-4 8 4z"/></svg>';
  const ICON_MUSIC = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>';
  const ICON_LOCK = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="1"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';

  function isMoving() { return document.body.classList.contains('moving'); }

  function renderMedia() {
    const box = $('mediaBody'), m = S.media;
    if (S.mediaCleanup) { try { S.mediaCleanup(); } catch {} S.mediaCleanup = null; }
    document.body.classList.toggle('has-media', !!m);
    document.body.classList.toggle('media-safe', !!(m && m.driveSafe));
    if (!m) box.innerHTML = '';
    else if (m.kind === 'images') {
      const n = m.items.length, i = Math.min(m.sel || 0, n - 1), it = m.items[i];
      box.innerHTML = `<div class="frame">
          <img src="${esc(it.src)}" alt="${esc(it.caption)}" referrerpolicy="no-referrer" data-i="${i}">
          <span class="count">${i + 1} / ${n}</span>
          <div class="ticker">${esc(it.caption)} <small>· ${esc(it.source || '')}</small></div>
          <button class="zoomhit" data-zoom="${i}" aria-label="Agrandir l'image"></button>
          ${n > 1 ? `<button class="nav p" data-sel="${(i - 1 + n) % n}" aria-label="Image précédente">‹</button><button class="nav n" data-sel="${(i + 1) % n}" aria-label="Image suivante">›</button>` : ''}
        </div>`;
    } else if (m.kind === 'module') {
      box.innerHTML = '';
      try { m.render(box); } catch (e) { console.error(e); }
    } else if (m.kind === 'codes') {
      box.innerHTML = `<div class="codes"><h4>${esc(m.caption)} · ${m.codes.length}</h4>${m.codes.length
        ? `<ul>${m.codes.map((c) => `<li><b>${esc(c.code)}</b><span>${esc(c.description)}</span></li>`).join('')}</ul>`
        : '<p>Aucun code défaut enregistré. Le calculateur est serein.</p>'}</div>`;
    }
    renderTop();
  }

  // Bandeau haut, au centre : bouton Waze/Spotify, ou contenu retenu pendant que la voiture roule.
  function renderTop() {
    const el = $('topCenter'), a = S.action;
    if (a) {
      el.innerHTML = `<a class="act" href="${esc(a.url)}" target="_blank" rel="noopener">${a.kind === 'nav' ? ICON_NAV : ICON_MUSIC}<span><small>${a.kind === 'nav' ? 'Waze' : 'Spotify'} ·</small> ${esc(a.label)}</span></a><button class="x" id="actionClose" aria-label="Fermer">×</button>`;
    } else if (S.media && isMoving() && !S.media.driveSafe) {
      const what = S.media.kind === 'module' ? S.media.title : S.media.kind === 'images' ? `${S.media.items.length} image${S.media.items.length > 1 ? 's' : ''}` : 'Codes défaut';
      el.innerHTML = `<span class="pend">${ICON_LOCK}${what} · affichage à l'arrêt</span>`;
    } else el.innerHTML = '';
  }
  function renderAction() { renderTop(); }

  function openZoom(i) {
    if (!S.media || S.media.kind !== 'images' || isMoving()) return;
    const it = S.media.items[i];
    if (!it) return;
    S.media.sel = i;
    renderMedia();
    $('zoomImg').src = it.src;
    $('zoomCap').textContent = `${i + 1}. ${it.caption}`;
    $('zoom').hidden = false;
  }
  function closeZoom() { $('zoom').hidden = true; }

  function setView(v) {
    S.view = v;
    document.body.dataset.view = v;
    const b = $('modeBtn');
    b.setAttribute('aria-pressed', v === 'sport' ? 'true' : 'false');
    b.querySelector('span').textContent = v === 'sport' ? 'RACE' : 'CONFORT';
  }

  function applyLabel() {
    const n = NAME().toUpperCase();
    const lbl = S.settings.label && S.settings.label !== 'JARVIS RACE' ? S.settings.label : `${n} RACE`;
    $('raceLabel').textContent = lbl.toUpperCase();
    document.querySelectorAll('.ctag > span, #panel .race-label, .boot .wordmark').forEach((el) => { el.textContent = n; });
    $('wakeBtn').querySelector('.lbl').textContent = NAME();
  }

  // ======================= Instruments =======================
  const polar = (cx, cy, r, a) => { const t = (a * Math.PI) / 180; return [+(cx + r * Math.cos(t)).toFixed(2), +(cy + r * Math.sin(t)).toFixed(2)]; };
  const arcPath = (cx, cy, r, a0, a1) => {
    const [x0, y0] = polar(cx, cy, r, a0), [x1, y1] = polar(cx, cy, r, a1);
    return `M${x0} ${y0} A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1} ${y1}`;
  };

  // Cadran rond façon combiné : graduations, chiffres, zone rouge, aiguille rouge, valeur numérique au centre.
  function makeDial(host, o) {
    const C = 150, A0 = 135, SW = 270, id = host.id;
    const f = (v) => Math.max(0, Math.min(1, (v - o.min) / (o.max - o.min)));
    const ang = (v) => A0 + SW * f(v);
    let s = `<svg viewBox="0 0 300 300" aria-hidden="true"><defs><radialGradient id="face-${id}" cx="50%" cy="42%" r="62%"><stop offset="0" stop-color="#0e1512"/><stop offset="1" stop-color="#000"/></radialGradient></defs>`;
    s += `<circle cx="150" cy="150" r="147" class="d-rim"/><circle cx="150" cy="150" r="86" class="d-inner" fill="url(#face-${id})"/>`;
    if (o.red != null) s += `<path d="${arcPath(C, C, 137, ang(o.red), A0 + SW)}" class="d-red"/>`;
    s += `<path d="${arcPath(C, C, 137, A0, A0 + SW)}" class="d-trail" pathLength="100" stroke-dasharray="0 100"/>`;
    const steps = Math.round((o.max - o.min) / o.minor);
    for (let k = 0; k <= steps; k++) {
      const v = o.min + k * o.minor, a = ang(v);
      const major = k % o.every === 0, red = o.red != null && v >= o.red;
      const [x0, y0] = polar(C, C, major ? 124 : 131, a), [x1, y1] = polar(C, C, 141, a);
      s += `<line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}" class="d-tk${major ? ' M' : ''}${red ? ' R' : ''}"/>`;
      const lab = major ? o.label(v) : '';
      if (lab !== '') { const [lx, ly] = polar(C, C, 105, a); s += `<text x="${lx}" y="${ly}" class="d-num${red ? ' R' : ''}">${lab}</text>`; }
    }
    s += `<g class="d-needle"><line x1="150" y1="60" x2="150" y2="9"/></g></svg><div class="d-val"><b>—</b><span>${o.unit}</span></div>`;
    host.innerHTML = s;
    const needle = host.querySelector('.d-needle'), trail = host.querySelector('.d-trail'), num = host.querySelector('.d-val b');
    return (v) => {
      const ok = v != null && Number.isFinite(v);
      const a = ang(ok ? v : o.min);
      needle.style.transform = `rotate(${(a - 270).toFixed(2)}deg)`;
      trail.setAttribute('stroke-dasharray', `${(((a - A0) / SW) * 100).toFixed(2)} 100`);
      num.textContent = ok ? fmt(o.round ? Math.round(v / o.round) * o.round : v, o.dec || 0) : '—';
      host.classList.toggle('redline', ok && o.red != null && v >= o.red);
    };
  }

  // Jauge turbo centrale (0 à 2 bar), avec repère du pic maintenu 4 secondes.
  function makeRace(host) {
    const CX = 270, CY = 255, R = 200, A0 = 145, SW = 250, MAX = 2;
    const f = (v) => Math.max(0, Math.min(1, v / MAX));
    const ang = (v) => A0 + SW * f(v);
    let s = `<svg viewBox="0 0 540 440" aria-hidden="true"><defs>
      <linearGradient id="gGreen" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#0b5e3f"/><stop offset=".5" stop-color="#22c985"/><stop offset="1" stop-color="#8dffd0"/></linearGradient>
      <linearGradient id="gRed" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#7a0d16"/><stop offset="1" stop-color="#ff4a57"/></linearGradient></defs>`;
    s += `<path d="${arcPath(CX, CY, R, A0, A0 + SW)}" class="r-trk"/>`;
    s += `<path d="${arcPath(CX, CY, R + 16, ang(1.5), A0 + SW)}" class="r-red"/>`;
    s += `<path d="${arcPath(CX, CY, R, A0, A0 + SW)}" class="r-val" pathLength="100" stroke-dasharray="0 100"/>`;
    for (let k = 0; k <= 20; k++) {
      const v = k / 10, a = ang(v), major = k % 5 === 0, red = v >= 1.5;
      const [x0, y0] = polar(CX, CY, major ? 166 : 174, a), [x1, y1] = polar(CX, CY, 185, a);
      s += `<line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}" class="r-tk${major ? ' M' : ''}${red ? ' R' : ''}"/>`;
      if (major) { const [lx, ly] = polar(CX, CY, 146, a); s += `<text x="${lx}" y="${ly}" class="r-lbl">${fmt(v, v % 1 ? 1 : 0)}</text>`; }
    }
    s += `<g class="r-peak"><line x1="${CX}" y1="${CY - 186}" x2="${CX}" y2="${CY - 213}"/><polygon points="${CX - 7},${CY - 226} ${CX + 7},${CY - 226} ${CX},${CY - 213}"/></g></svg>`;
    host.innerHTML = s;
    const val = host.querySelector('.r-val'), peak = host.querySelector('.r-peak');
    let pk = { v: 0, t: 0 };
    const upd = (v) => {
      const now = Date.now(), ok = v != null && Number.isFinite(v);
      val.setAttribute('stroke-dasharray', `${(f(ok ? v : 0) * 100).toFixed(2)} 100`);
      if (ok && (v > pk.v || now - pk.t > 4000)) pk = { v, t: now };
      const show = pk.v >= 0.3 && now - pk.t < 4000;
      peak.classList.toggle('on', show);
      if (show) peak.style.transform = `rotate(${(ang(pk.v) - 270).toFixed(2)}deg)`;
      return show ? pk.v : null;
    };
    upd.reset = () => { pk = { v: 0, t: 0 }; peak.classList.remove('on'); };
    return upd;
  }

  const G = {};
  function buildGauges() {
    G.rpm = makeDial($('dialL'), { min: 0, max: 7000, minor: 250, every: 4, label: (v) => String(v / 1000), red: 6000, unit: 'tr/min', round: 10 });
    G.speed = makeDial($('dialR'), { min: 0, max: 240, minor: 10, every: 2, label: (v) => (v % 40 === 0 ? String(v) : ''), unit: 'km/h' });
    G.race = makeRace($('gRace'));
  }

  function setStat(id, v, dec = 0) { $(id).textContent = v == null || !Number.isFinite(v) ? '—' : fmt(v, dec); }

  function paint(d) {
    G.rpm(d.rpm);
    G.speed(d.speed);
    const pk = G.race(d.boost);
    // Grand chiffre = suralimentation ; la dépression (pied levé, ralenti) s'affiche en petit, comme sur la vidéo.
    $('raceNum').textContent = d.boost == null ? '—' : fmt(Math.max(0, d.boost), 1);
    $('race').classList.toggle('hot', d.boost != null && d.boost >= 1.5);
    $('racePeak').textContent = pk != null ? `Pic ${fmt(pk, 1)} bar` : d.boost != null && d.boost < -0.05 ? `Dépression ${fmt(d.boost, 1)} bar` : '';
    setStat('vCool', d.coolant); setStat('vVolt', d.voltage, 1); setStat('vIntake', d.intake); setStat('vLoad', d.load);
    const c = d.coolant, bar = $('coolBar');
    bar.style.width = c == null ? '0%' : `${Math.max(0, Math.min(100, ((c - 20) / 100) * 100))}%`;
    bar.dataset.level = c == null ? '' : c < 70 ? 'cold' : c >= 108 ? 'hot' : 'ok';
  }

  // Autotest des aiguilles au démarrage, comme sur un vrai combiné.
  function sweep() {
    S.sweeping = true;
    const t0 = performance.now(), dur = 1600;
    const step = (now) => {
      const k = Math.min(1, (now - t0) / dur), e = Math.sin(k * Math.PI);
      paint({ ...Car.data, rpm: 7000 * e, speed: 240 * e, boost: 2 * e });
      if (k < 1) requestAnimationFrame(step);
      else { S.sweeping = false; G.race.reset(); paint(Car.data); }
    };
    requestAnimationFrame(step);
  }

  let stillSince = 0;
  function updateMotion(d) {
    const moving = Car.mode !== 'off' && d.speed != null && d.speed > 5;
    if (moving) {
      stillSince = 0;
      if (!isMoving()) { document.body.classList.add('moving'); closeZoom(); renderTop(); }
    } else if (isMoving()) {
      if (!stillSince) stillSince = Date.now();
      if (Date.now() - stillSince > 1500 || Car.mode === 'off') {
        document.body.classList.remove('moving');
        stillSince = 0;
        renderTop();
        if (S.media) chime(false);
      }
    }
  }

  function onCar(d, mode) {
    if (!S.sweeping) paint(d);
    const pill = $('obdBtn');
    pill.dataset.mode = mode;
    pill.querySelector('span').textContent = mode === 'ble' ? 'OBD connecté' : mode === 'demo' ? 'Données simulées' : 'OBD déconnecté';
    updateMotion(d);
    watchdog(d, mode);
    for (const h of EXT.carHooks) { try { h(d, mode); } catch (e) { console.error(e); } }
  }

  // ======================= Jarvis spontané : alertes et suggestions =======================
  const said = {}, hold = {};
  let wasCold = null, lastDtcScan = 0, knownDtcs = null, lastTick = 0;

  // Jarvis parle de lui-même. Si c'est une question, il écoute la réponse sans qu'on redise « Jarvis ».
  function speakUp(text) {
    S.lastProactive = { text, t: Date.now() };
    S.recentSpont = [...S.recentSpont.slice(-4), text];
    if (S.settings.conversation || /\?\s*$/.test(text)) ear.followUp = true;
    setSay(text);
    mouth.say(text);
  }

  // Jarvis est-il au calme (personne ne lui parle, il ne parle pas) depuis au moins `ms` millisecondes ?
  const idle = (ms) => !S.busy && !mouth.busy && ear.mode !== 'command' && Date.now() - S.lastUserAt >= ms;

  // Une condition doit durer un moment avant de déclencher une alerte (évite les fausses alertes, ex. au démarreur).
  function lasting(key, cond, ms) {
    if (!cond) { delete hold[key]; return false; }
    hold[key] = hold[key] || Date.now();
    return Date.now() - hold[key] >= ms;
  }

  // Un problème : dit tout de suite, puis pas répété avant `cooldown`.
  function alertOnce(key, text, cooldown = 300000) {
    const now = Date.now();
    if (S.busy || ear.mode === 'command' || (said[key] && now - said[key] < cooldown)) return;
    said[key] = now;
    speakUp(text);
  }

  // Une suggestion : seulement si Jarvis est au calme depuis 2 min, et au plus une toutes les 20 min.
  function suggest(key, text) {
    if (!S.settings.proactive || !idle(120000) || Date.now() - S.lastSuggestAt < 1200000 || S.offered[key]) return;
    S.offered[key] = true;
    S.lastSuggestAt = Date.now();
    speakUp(text);
  }

  // Temps de conduite : remis à zéro après 15 min d'arrêt (une vraie pause).
  function trackDrive() {
    const now = Date.now(), dt = lastTick ? Math.min(5000, now - lastTick) : 0;
    lastTick = now;
    if (isMoving()) { S.driveMs += dt; S.sessionMoveMs += dt; S.stillMs = 0; S.lastMoveAt = now; }
    else { S.stillMs += dt; if (S.stillMs > 900000) S.driveMs = 0; }
  }

  function watchdog(d, mode) {
    if (!S.started || mode === 'off') return;
    trackDrive();
    const c = d.coolant, v = d.voltage;

    // --- Problèmes : toujours signalés, sans attendre qu'on demande ---
    if (c != null) {
      if (wasCold === null) wasCold = c < 75;
      if (wasCold && c >= 80 && d.rpm > 0 && !S.watches.some((w) => w.key === 'coolant')) { wasCold = false; alertOnce('warm', `Le moteur est à température, ${T()}. Toute la puissance est à votre disposition.`, 3600000); }
      if (c < 65 && d.rpm > 3500) alertOnce('cold', `${T()}, le moteur est encore froid : je vous suggère d'épargner les hauts régimes quelques minutes.`);
      if (c >= 108) alertOnce('hot', `Attention ${T()}, le liquide de refroidissement atteint ${c} degrés. Levez le pied et surveillez les voyants.`, 120000);
      if (c < 70 && S.sessionMoveMs > 900000 && d.speed > 30) alertOnce('thermostat', `${T()}, après un quart d'heure de route, le moteur n'est qu'à ${c} degrés. Le thermostat pourrait rester bloqué ouvert : à faire vérifier.`, 86400000);
    }
    if (v != null) {
      if (lasting('lowvolt', d.rpm > 700 && v < 12.4, 8000)) alertOnce('volt', `La tension de charge n'est que de ${fmt(v, 1)} volts moteur tournant, ${T()}. L'alternateur ou la batterie mériteront un contrôle.`, 900000);
      if (lasting('highvolt', d.rpm > 700 && v > 15.2, 8000)) alertOnce('overvolt', `La tension de charge monte à ${fmt(v, 1)} volts, ${T()}. C'est trop : le régulateur de l'alternateur mérite un contrôle.`, 900000);
      if (lasting('battery', d.rpm != null && d.rpm < 100 && v < 11.9, 8000)) alertOnce('battery', `La batterie ne délivre que ${fmt(v, 1)} volts contact mis, ${T()}. Elle semble fatiguée : le prochain démarrage pourrait être difficile.`, 3600000);
    }
    if (lasting('overboost', d.boost != null && d.boost > 1.6, 1500)) alertOnce('overboost', `La pression du turbo atteint ${fmt(d.boost, 1)} bar, ${T()}. C'est inhabituellement élevé : je vous suggère de lever le pied.`, 600000);
    if (lasting('fuel', d.fuel != null && d.fuel < 12, 30000)) alertOnce('fuel', `Il ne reste qu'environ ${Math.round(d.fuel)} % de carburant, ${T()}. Voulez-vous que je prépare l'itinéraire vers une station ?`, 1800000);
    if (S.driveMs > 7200000) alertOnce('pause', `Cela fait ${Math.floor(S.driveMs / 3600000)} heures que vous roulez, ${T()}. Une pause de quelques minutes serait de bon aloi.`, 1800000);
    if (mode === 'ble' && Date.now() - lastDtcScan > 120000) {
      lastDtcScan = Date.now();
      Car.readDTCs().then((codes) => {
        const fresh = knownDtcs ? codes.filter((x) => !knownDtcs.includes(x)) : [];
        knownDtcs = codes;
        if (fresh.length) alertOnce('dtc' + fresh.join(), `${T()}, le calculateur vient d'enregistrer un code défaut : ${fresh.join(', ')}. ${JarvisOBD.describeDTC(fresh[0])}.`, 86400000);
      }).catch(() => {});
    }

    // --- Alertes programmées à la demande (« préviens-moi quand… ») ---
    if (!S.busy && ear.mode !== 'command') {
      const due = S.watches.find((w) => d[w.key] != null && (w.above ? d[w.key] >= w.seuil : d[w.key] <= w.seuil));
      if (due) { S.watches = S.watches.filter((w) => w !== due); speakUp(due.message); }
    }

    // --- Suggestions : de temps en temps, quand on roule depuis plus d'une minute ---
    const h = new Date().getHours();
    if (isMoving() && S.driveMs > 60000) {
      if (h >= 6 && h < 10) suggest('news', `Souhaitez-vous le point sur l'actualité de ce matin, ${T()} ?`);
      if (!(S.action && S.action.kind === 'music')) suggest('music', `Un peu de musique pour la route, ${T()} ?`);
    }
    // Environ toutes les 30 min de route, Jarvis se demande s'il a quelque chose d'utile à dire (un appel à Claude).
    if (S.settings.proactive && S.settings.apiKey && Date.now() - S.lastMoveAt < 600000 && S.sessionMoveMs > 1200000
        && Date.now() - S.lastSpont > 1800000 && Date.now() - S.lastSuggestAt > 600000 && idle(180000)) {
      S.lastSpont = Date.now();
      spontaneous();
    }
  }

  // Demande à Claude s'il a une remarque à faire. Il répond « RIEN » la plupart du temps : Jarvis se tait alors.
  async function spontaneous() {
    if (!S.settings.apiKey) return;
    const asked = Date.now();
    const already = S.recentSpont.length ? S.recentSpont.map((x) => `« ${x} »`).join(' ; ') : 'rien';
    const prompt = `[Mode spontané] Personne ne t'a rien demandé. État actuel : ${JSON.stringify(carSnapshot())}. Ce que tu as déjà dit de toi-même récemment : ${already}. Si tu as UNE chose utile ou agréable à dire maintenant (une remarque sur le moteur, une suggestion de musique, d'actualité ou de pause, une touche d'humour bienvenue), écris-la en une seule phrase courte, éventuellement une question. Sinon, réponds exactement : RIEN. Sois rare : dans le doute, RIEN.`;
    try {
      const res = await callClaude({ model: S.settings.model, max_tokens: 1024, system: systemBlocks(), messages: [{ role: 'user', content: prompt }] });
      const j = await res.json();
      const text = (j.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(' ').trim();
      if (!text || /^RIEN\b/i.test(text) || S.lastUserAt > asked || !idle(0)) return;
      S.lastSuggestAt = Date.now();
      speakUp(text);
    } catch {}
  }

  // ======================= Réglages (fenêtre) =======================
  const FIELDS = { setKey: 'apiKey', setModel: 'model', setTitle: 'title', setName: 'name', setCar: 'car', setLabel: 'label', setCity: 'city', setVoice: 'voiceURI', setEleKey: 'elevenKey', setEleVoice: 'elevenVoice', setAssistant: 'assistant', setGender: 'gender', setMass: 'mass', setTank: 'tank', setConso: 'conso', setNtfy: 'ntfy' };
  function openSettings() {
    for (const [id, k] of Object.entries(FIELDS)) $(id).value = S.settings[k] || '';
    $('setAutoDemo').checked = !!S.settings.autoDemo;
    $('setProactive').checked = !!S.settings.proactive;
    $('setConversation').checked = !!S.settings.conversation;
    $('setTourist').checked = !!S.settings.tourist;
    $('memCount').textContent = String(loadMemory().length);
    $('setSimDrive').checked = !!(Car.sim && Car.sim.driving);
    $('settings').hidden = false;
  }
  function closeSettings() { $('settings').hidden = true; }
  function saveFromForm() {
    for (const [id, k] of Object.entries(FIELDS)) S.settings[k] = $(id).value.trim();
    S.settings.title = S.settings.title || 'Monsieur';
    S.settings.model = S.settings.model || DEFAULTS.model;
    S.settings.label = S.settings.label || DEFAULTS.label;
    S.settings.autoDemo = $('setAutoDemo').checked;
    S.settings.proactive = $('setProactive').checked;
    S.settings.conversation = $('setConversation').checked;
    S.settings.tourist = $('setTourist').checked;
    S.settings.assistant = S.settings.assistant || 'Jarvis';
    S.settings.gender = S.settings.gender || 'masculin';
    saveSettings();
    applyLabel();
    closeSettings();
    toast('Réglages enregistrés sur cet appareil.');
  }

  async function connectOBD() {
    try {
      toast('Choisissez votre dongle OBD dans la liste…');
      await Car.connectBLE(() => { toast('Dongle OBD déconnecté.', 'alert'); mouth.say(`J'ai perdu la liaison avec le moteur, ${T()}.`); });
      knownDtcs = null; lastDtcScan = 0; wasCold = null;
      toast('Dongle OBD connecté.');
      mouth.say(`Liaison établie avec le moteur, ${T()}.`);
    } catch (e) {
      if (e && e.name === 'NotFoundError') return; // fenêtre fermée sans choix
      toast(e.message || String(e), 'alert');
    }
  }

  // ======================= Saisie au clavier =======================
  function openAsk(focusNow) {
    $('hints').innerHTML = EXAMPLES.map((e) => `<button class="hint" data-ask="${esc(e)}">${esc(e)}</button>`).join('');
    $('askBar').hidden = false;
    if (focusNow) $('askInput').focus(); else setTimeout(() => $('askInput').focus(), 30);
  }
  function closeAsk() { $('askBar').hidden = true; $('askInput').blur(); }

  // ======================= Démarrage =======================
  function greet() {
    const h = new Date().getHours(), pick = (l) => l[Math.floor(Math.random() * l.length)];
    const sal = h < 5 || h >= 18 ? 'Bonsoir' : 'Bonjour';
    let t = `${sal} ${T()}. ${pick(["C'est un plaisir de vous retrouver.", 'Ravi de reprendre la route avec vous.', 'Tous les systèmes sont à votre disposition.'])}`;
    const c = Car.data.coolant;
    if (Car.mode !== 'off' && c != null) t += c < 60 ? ` Le liquide n'est qu'à ${c} degrés et l'huile sans doute encore moins : quelques minutes de conduite souple, je vous préviendrai quand il sera à température.` : ' Le moteur est déjà à température.';
    if (!S.settings.apiKey) { t += " Il me manque simplement ma clé d'accès : je vous ouvre les réglages."; setSay(t); mouth.say(t); openSettings(); return; }
    t += ` ${pick(['Où allons-nous ?', 'Que puis-je faire pour vous ?', 'Une destination en tête ?'])}`;
    speakUp(t);
  }

  async function start() {
    if (S.started) return;
    S.started = true;
    mouth.unlock();
    $('boot').hidden = true;
    try { if (document.documentElement.requestFullscreen && matchMedia('(display-mode: browser)').matches && innerWidth > innerHeight) await document.documentElement.requestFullscreen(); } catch {}
    const reconnected = await Car.reconnectKnown(() => toast('Dongle OBD déconnecté.', 'alert'));
    if (!reconnected && S.settings.autoDemo && Car.mode === 'off') await Car.startDemo();
    sweep();
    greet();
    if (S.settings.wake) ear.setWake(true);
    for (const h of EXT.startHooks) { try { h(); } catch (e) { console.error(e); } }
  }

  function fit() {
    const s = Math.min(innerWidth / 1280, innerHeight / 720);
    document.documentElement.style.setProperty('--s', s.toFixed(4));
    document.body.classList.toggle('small', s < 0.8);
  }

  function bind() {
    addEventListener('resize', fit);
    $('boot').addEventListener('click', start);
    // Chaque toucher peut redonner la voix si Safari l'a bloquée.
    document.addEventListener('pointerdown', () => { if (S.started && (mouth.blocked || !mouth.unlocked)) mouth.unlock(); }, true);
    $('center').addEventListener('click', (e) => {
      if (e.target.closest('.media')) return;
      if (mouth.busy) { mouth.stop(); return; }
      if (S.busy && S.abort) { S.abort.abort(); S.busy = false; refreshState(); return; }
      ear.listenOnce();
    });
    $('micBtn').addEventListener('click', () => { if (mouth.busy) mouth.stop(); ear.listenOnce(); });
    $('wakeBtn').addEventListener('click', () => { S.settings.wake = !ear.wake; saveSettings(); ear.setWake(S.settings.wake); toast(ear.wake ? 'Mot d’activation « Jarvis » activé.' : 'Mot d’activation coupé.'); });
    $('kbdBtn').addEventListener('click', () => ($('askBar').hidden ? openAsk() : closeAsk()));
    $('modeBtn').addEventListener('click', () => { S.media = null; renderMedia(); setView(S.view === 'sport' ? 'normal' : 'sport'); });
    $('setBtn').addEventListener('click', openSettings);
    $('obdBtn').addEventListener('click', openSettings);
    $('askForm').addEventListener('submit', (e) => { e.preventDefault(); const v = $('askInput').value; $('askInput').value = ''; closeAsk(); ask(v); });
    $('setSave').addEventListener('click', saveFromForm);
    $('setCancel').addEventListener('click', closeSettings);
    $('setTestVoice').addEventListener('click', () => {
      const old = { ...S.settings };
      S.settings.voiceURI = $('setVoice').value; S.settings.elevenKey = $('setEleKey').value.trim(); S.settings.elevenVoice = $('setEleVoice').value.trim();
      mouth.stop();
      mouth.say(`À votre service, ${$('setTitle').value || 'Monsieur'}.`);
      S.settings.voiceURI = old.voiceURI; S.settings.elevenKey = old.elevenKey; S.settings.elevenVoice = old.elevenVoice;
    });
    $('setObd').addEventListener('click', () => { closeSettings(); connectOBD(); });
    $('setDemo').addEventListener('click', async () => { await Car.startDemo(); Car.setSimDriving($('setSimDrive').checked); toast('Mode démo : données simulées.'); });
    $('setStop').addEventListener('click', async () => { await Car.stop(); toast('Source de données arrêtée.'); });
    $('setSimDrive').addEventListener('change', (e) => Car.setSimDriving(e.target.checked));
    $('setClear').addEventListener('click', () => { S.messages = []; try { localStorage.removeItem(HIST_KEY); } catch {} toast('Conversation effacée.'); });
    $('setForget').addEventListener('click', () => { saveMemory([]); $('memCount').textContent = '0'; toast('Mémoire de Jarvis effacée.'); });
    $('setTestSuggest').addEventListener('click', () => { closeSettings(); speakUp(`Un peu de musique pour la route, ${T()} ?`); });
    $('zoom').addEventListener('click', closeZoom);
    document.addEventListener('click', (e) => {
      const t = e.target.closest('[data-ask],[data-sel],[data-zoom],#actionClose');
      if (!t) return;
      if (t.dataset.ask) { closeAsk(); ask(t.dataset.ask); }
      else if (t.dataset.sel) { S.media.sel = +t.dataset.sel; renderMedia(); }
      else if (t.dataset.zoom) openZoom(+t.dataset.zoom);
      else if (t.id === 'actionClose') { S.action = null; renderTop(); }
    });
    // Image cassée : on la retire de la liste.
    document.addEventListener('error', (e) => {
      const img = e.target;
      if (!(img instanceof HTMLImageElement) || img.dataset.i == null || !S.media || S.media.kind !== 'images') return;
      const bad = S.media.items[+img.dataset.i];
      if (!bad || img.getAttribute('src') !== bad.src) return;
      S.media.items = S.media.items.filter((x) => x !== bad);
      S.media.sel = 0;
      if (!S.media.items.length) S.media = null;
      renderMedia();
    }, true);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { closeZoom(); closeSettings(); closeAsk(); return; }
      const typing = e.target.closest && e.target.closest('input, select, textarea');
      if (!typing && S.started && $('settings').hidden && $('askBar').hidden && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) openAsk(true);
    });
    const clock = () => {
      const d = new Date();
      const hm = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
      $('clock').textContent = hm; $('bigClock').textContent = hm;
      $('date').textContent = d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
      $('bigDate').textContent = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
    };
    clock();
    setInterval(clock, 1000);
    // Égaliseur de la légende quand Jarvis parle.
    let lvl = 0;
    const tick = () => {
      const target = mouth.busy ? 0.35 + Math.random() * 0.65 : 0;
      lvl += (target - lvl) * 0.25;
      document.body.style.setProperty('--lvl', lvl.toFixed(3));
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  fit();
  restoreHistory();
  buildGauges();
  bind();
  applyLabel();
  renderMedia();
  setView(S.view);
  updateWakeBtn();
  Car.onUpdate(onCar);
  onCar({}, 'off');
  refreshState();
  if (!ear.available) $('micHint').textContent = 'Reconnaissance vocale indisponible dans ce navigateur : écrivez vos demandes (touche du clavier), ou utilisez Chrome.';

  window.JarvisApp = { S, ask, runTool, mouth, ear, findImages, start, speakUp, spontaneous, loadMemory, systemBlocks };

  // Ce que les modules (extras.js) peuvent utiliser.
  window.JarvisCore = {
    S, $, esc, fmt, T, NAME, toast, chime, speakUp, setSay, mouth, ear, ask, isMoving, renderMedia, renderTop, setView, openSettings,
    apiHeaders, API_URL, carSnapshot, idle: (ms) => idle(ms), saveSettings,
    registerTool(def, handler) { EXT.tools.push(def); EXT.handlers[def.name] = handler; },
    addPrompt(text) { EXT.prompts.push(text); },
    addContext(fn) { EXT.contexts.push(fn); },
    onCar(fn) { EXT.carHooks.push(fn); },
    onStart(fn) { EXT.startHooks.push(fn); },
    showModule(mod) { S.media = { kind: 'module', ...mod }; renderMedia(); },
    closeModule(name) { if (S.media && S.media.kind === 'module' && (!name || S.media.name === name)) { S.media = null; renderMedia(); } },
    // Une phrase générée par Claude, sans outils (pour le mode touriste…).
    async quickClaude(prompt, maxTokens = 150) {
      if (!S.settings.apiKey) return '';
      let res;
      try { res = await callClaude({ model: S.settings.model, max_tokens: Math.max(1024, maxTokens), system: systemBlocks(), messages: [{ role: 'user', content: prompt }] }); } catch { return ''; }
      const j = await res.json();
      return (j.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(' ').trim();
    },
  };
})();
