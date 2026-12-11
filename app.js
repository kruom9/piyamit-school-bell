/* Piyamit school bell, browser edition. No network, no trackers.
   Break-music timing matches the native app: start 8s after the break bell,
   fade for 8s, fully stopped 15s before the next class bell, and never past
   the end of the break. */
(function () {
  const START_DELAY = 8;
  const STOP_LEAD = 15;
  const FADE = 8;
  const KEY = "piyamit-school-bell-v1";
  const DAYS = [
    { id: 1, name: "จันทร์" },
    { id: 2, name: "อังคาร" },
    { id: 3, name: "พุธ" },
    { id: 4, name: "พฤหัส" },
    { id: 5, name: "ศุกร์" },
    { id: 6, name: "เสาร์" },
    { id: 0, name: "อาทิตย์" }
  ];
  const FULL = ["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์"];

  function lesson(start, end, title) { return { id: rid(), start: start, end: end, title: title, kind: "lesson" }; }
  function brk(start, end, title, kind) { return { id: rid(), start: start, end: end, title: title, kind: kind }; }
  function rid() { return Math.random().toString(36).slice(2, 10); }
  function dayTemplate(subjects) {
    return [
      lesson("08:30", "09:20", subjects[0]),
      lesson("09:20", "10:10", subjects[1]),
      brk("10:10", "10:30", "พักสิบนาที", "otherBreak"),
      lesson("10:30", "11:20", subjects[2]),
      lesson("11:20", "12:10", subjects[3]),
      brk("12:10", "13:00", "พักกลางวัน", "lunch"),
      lesson("13:00", "13:50", subjects[4]),
      lesson("13:50", "14:40", subjects[5]),
      brk("14:40", "14:50", "พักสั้น", "otherBreak"),
      lesson("14:50", "15:40", subjects[6]),
      lesson("15:40", "16:30", subjects[7])
    ];
  }
  function fresh() {
    const subjects = {
      1: ["คณิตศาสตร์", "ภาษาไทย", "วิทยาศาสตร์", "ภาษาอังกฤษ", "สังคมศึกษา", "สุขศึกษาและพลศึกษา", "การงานอาชีพ", "กิจกรรมชุมนุม"],
      2: ["วิทยาศาสตร์", "คณิตศาสตร์", "ภาษาอังกฤษ", "สังคมศึกษา", "ภาษาไทย", "ศิลปะ", "พลศึกษา", "แนะแนว"],
      3: ["ภาษาอังกฤษ", "สังคมศึกษา", "คณิตศาสตร์", "ภาษาไทย", "วิทยาศาสตร์", "คอมพิวเตอร์", "ดนตรีและนาฏศิลป์", "ลูกเสือและเนตรนารี"],
      4: ["ภาษาไทย", "วิทยาศาสตร์", "ภาษาอังกฤษ", "คณิตศาสตร์", "ประวัติศาสตร์", "พลศึกษา", "การงานอาชีพ", "ชุมนุม"],
      5: ["คณิตศาสตร์", "ภาษาอังกฤษ", "ภาษาไทย", "วิทยาศาสตร์", "สังคมศึกษา", "ศิลปะ", "แนะแนว", "สรุปกิจกรรมสัปดาห์"]
    };
    const days = {};
    DAYS.forEach(function (day) {
      days[day.id] = { periods: subjects[day.id] ? dayTemplate(subjects[day.id]) : [], music: false };
    });
    return { days: days, example: true, volume: 1, bellChoice: { end: "builtin", start: "builtin", lunch: "builtin" } };
  }

  let state = load();
  let tab = "home";
  let armed = false;
  let audioCtx = null;
  let wakeLock = null;
  let wakeNote = "";
  let music = [];
  let musicIndex = -1;
  let musicAudio = new Audio();
  let manual = false;
  let autoOn = false;
  let autoKey = "";
  let editDay = new Date().getDay();

  musicAudio.addEventListener("ended", function () {
    if (musicIndex + 1 < music.length) playMusic(musicIndex + 1, false);
    else { autoOn = false; musicAudio.pause(); }
  });

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return fresh();
      const parsed = JSON.parse(raw);
      if (!parsed.days) return fresh();
      DAYS.forEach(function (day) {
        if (!parsed.days[day.id]) parsed.days[day.id] = { periods: [], music: false };
        if (typeof parsed.days[day.id].music !== "boolean") parsed.days[day.id].music = false;
        if (!parsed.days[day.id].periods) parsed.days[day.id].periods = [];
      });
      if (!parsed.bellChoice) parsed.bellChoice = { end: "builtin", start: "builtin", lunch: "builtin" };
      return parsed;
    } catch (error) {
      return fresh();
    }
  }
  function save() { localStorage.setItem(KEY, JSON.stringify(state)); }
  function minutes(hhmm) {
    const bits = hhmm.split(":");
    return Number(bits[0]) * 60 + Number(bits[1]);
  }
  function hhmm(total) {
    const h = Math.floor(total / 60);
    const m = total % 60;
    return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0");
  }
  function pad(n) { return String(n).padStart(2, "0"); }
  function clock(date) { return pad(date.getHours()) + ":" + pad(date.getMinutes()) + ":" + pad(date.getSeconds()); }
  function dateLine(date) {
    return "วัน" + FULL[date.getDay()] + " " + date.getDate() + " " +
      ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."][date.getMonth()] +
      " " + (date.getFullYear() + 543);
  }
  function at(day, mins, extra) {
    const copy = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, 0, 0, 0);
    copy.setMinutes(mins);
    copy.setSeconds(extra || 0);
    return copy;
  }
  function periods(dayId) { return (state.days[dayId] && state.days[dayId].periods) || []; }

  function cues(list) {
    const usable = list.filter(function (p) { return minutes(p.end) > minutes(p.start); });
    const marks = [];
    usable.forEach(function (p) { marks.push(minutes(p.start), minutes(p.end)); });
    const unique = marks.filter(function (v, i) { return marks.indexOf(v) === i; }).sort(function (a, b) { return a - b; });
    const out = [];
    unique.forEach(function (t) {
      const starting = usable.filter(function (p) { return minutes(p.start) === t; });
      const ending = usable.filter(function (p) { return minutes(p.end) === t; });
      const lunch = starting.filter(function (p) { return p.kind === "lunch"; })[0];
      const startLesson = starting.filter(function (p) { return p.kind === "lesson"; })[0];
      const endLesson = ending.filter(function (p) { return p.kind === "lesson"; })[0];
      if (lunch) out.push({ t: t, sounds: ["lunch"], detail: lunch.title });
      else if (startLesson && endLesson) out.push({ t: t, sounds: ["end", "start"], detail: "เลิก " + endLesson.title + " แล้วเริ่ม " + startLesson.title });
      else if (startLesson) out.push({ t: t, sounds: ["start"], detail: startLesson.title });
      else if (endLesson) out.push({ t: t, sounds: ["end"], detail: endLesson.title });
      else if (ending.some(function (p) { return p.kind === "lunch"; })) out.push({ t: t, sounds: ["end"], detail: "สิ้นสุดพักกลางวัน" });
    });
    return out;
  }
  function nextCue(now) {
    for (let offset = 0; offset < 8; offset += 1) {
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
      const found = cues(periods(day.getDay())).map(function (cue) {
        return { when: at(day, cue.t, 0), sounds: cue.sounds, detail: cue.detail };
      }).filter(function (cue) { return cue.when > now; });
      if (found.length) return found[0];
    }
    return null;
  }
  function currentPeriod(now) {
    const nowMin = now.getHours() * 60 + now.getMinutes();
    return periods(now.getDay()).filter(function (p) {
      return nowMin >= minutes(p.start) && nowMin < minutes(p.end);
    })[0] || null;
  }
  function windows(day, list, enabled) {
    if (!enabled) return [];
    const usable = list.filter(function (p) { return minutes(p.end) > minutes(p.start); })
      .slice().sort(function (a, b) { return minutes(a.start) - minutes(b.start); });
    const result = [];
    usable.forEach(function (period) {
      if (period.kind !== "lunch" && period.kind !== "otherBreak") return;
      const began = at(day, minutes(period.start), 0);
      const ended = at(day, minutes(period.end), 0);
      const nextLesson = usable.filter(function (p) {
        return p.kind === "lesson" && minutes(p.start) > minutes(period.start);
      })[0];
      const classBell = nextLesson ? at(day, minutes(nextLesson.start), 0) : null;
      const deadline = classBell || ended;
      const start = new Date(began.getTime() + START_DELAY * 1000);
      const stopMs = Math.min(ended.getTime(), deadline.getTime() - STOP_LEAD * 1000);
      const stop = new Date(stopMs);
      if (stop <= start) return;
      const fade = new Date(Math.max(start.getTime(), stop.getTime() - FADE * 1000));
      result.push({ start: start, fade: fade, stop: stop, title: period.title, key: start.toISOString() });
    });
    return result;
  }
  function activeWindow(now) {
    const dayState = state.days[now.getDay()];
    if (!dayState || !dayState.music) return null;
    return windows(now, dayState.periods, true).filter(function (w) {
      return w.start <= now && now < w.stop;
    })[0] || null;
  }


  /* ---------- เสียงระฆังของครู (เก็บใน IndexedDB บนเครื่องนี้) ---------- */
  const DB_NAME = "piyamit-bell-sounds";
  const STORE = "sounds";
  let customSounds = [];
  let bellNote = "";
  let bellAudio = new Audio();
  const BUILTIN = [
    { kind: "end", name: "เลิกคาบ" },
    { kind: "start", name: "เริ่มคาบ" },
    { kind: "lunch", name: "พักกลางวัน" }
  ];

  function openDB() {
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error("no indexedDB")); return; }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function () {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: "id" });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  function dbAll() {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        const req = db.transaction(STORE, "readonly").objectStore(STORE).getAll();
        req.onsuccess = function () { resolve(req.result || []); };
        req.onerror = function () { reject(req.error); };
      });
    });
  }
  function dbPut(item) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put(item);
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }
  function dbDelete(id) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).delete(id);
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }
  function loadCustomSounds() {
    return dbAll().then(function (items) {
      customSounds.forEach(function (item) { URL.revokeObjectURL(item.url); });
      customSounds = items.sort(function (a, b) { return (a.added || 0) - (b.added || 0); }).map(function (item) {
        item.url = URL.createObjectURL(item.blob);
        return item;
      });
    }).catch(function () {
      bellNote = "เครื่องนี้บันทึกไฟล์เสียงไม่ได้ ไฟล์ที่เพิ่มจะหายเมื่อปิดหน้า";
    });
  }
  function addSoundFiles(files) {
    const list = Array.prototype.slice.call(files);
    if (!list.length) return;
    let chain = Promise.resolve();
    list.forEach(function (file) {
      chain = chain.then(function () {
        const name = file.name.replace(/\.[^.]+$/, "") || "เสียงใหม่";
        const item = { id: "c" + Date.now().toString(36) + rid(), name: name, blob: file, type: file.type || "", added: Date.now() };
        return dbPut(item).catch(function () {
          bellNote = "บันทึกไฟล์ลงเครื่องไม่สำเร็จ ไฟล์นี้จะหายเมื่อปิดหน้า";
        }).then(function () {
          item.url = URL.createObjectURL(file);
          customSounds.push(item);
        });
      });
    });
    chain.then(function () { renderBells(); if (tab === "settings") render(); });
  }
  function removeCustomSound(id) {
    dbDelete(id).catch(function () {}).then(function () {
      customSounds = customSounds.filter(function (item) {
        if (item.id === id) { URL.revokeObjectURL(item.url); return false; }
        return true;
      });
      ["end", "start", "lunch"].forEach(function (kind) {
        if (state.bellChoice[kind] === id) state.bellChoice[kind] = "builtin";
      });
      save();
      renderBells();
      if (tab === "settings") render();
    });
  }
  function findCustom(id) {
    return customSounds.filter(function (item) { return item.id === id; })[0] || null;
  }
  function ensureAudio() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return Promise.resolve();
    audioCtx = audioCtx || new AC();
    if (audioCtx.state === "suspended") return audioCtx.resume().catch(function () {});
    return Promise.resolve();
  }
  function playCustom(item) {
    duck(true);
    try { bellAudio.pause(); } catch (error) {}
    bellAudio = new Audio(item.url);
    bellAudio.volume = state.volume;
    const done = bellAudio.play();
    const release = function () { setTimeout(function () { duck(false); }, 300); };
    bellAudio.onended = release;
    if (done && done.catch) done.catch(function () { bellNote = "เล่นไฟล์เสียงนี้ไม่ได้ ลองใช้ไฟล์ mp3, m4a หรือ wav"; renderBells(); release(); });
  }
  /* เล่นระฆังตามชนิด โดยใช้เสียงที่ครูเลือกไว้ (เสียงในตัว หรือไฟล์ของครู) */
  function playBell(kind) {
    const choice = state.bellChoice && state.bellChoice[kind];
    const item = choice && choice !== "builtin" ? findCustom(choice) : null;
    if (!item) { ring(kind); return kind === "lunch" ? 3400 : kind === "end" ? 2200 : 1600; }
    playCustom(item);
    const d = bellAudio.duration;
    return isFinite(d) && d > 0 ? Math.min(d * 1000 + 300, 60000) : 5000;
  }
  function manualBell(kind) {
    ensureAudio().then(function () { playBell(kind); });
  }
  function manualCustom(id) {
    const item = findCustom(id);
    if (item) playCustom(item);
  }

  function bellsHTML() {
    const builtin = BUILTIN.map(function (b) {
      const choice = state.bellChoice[b.kind];
      const item = choice && choice !== "builtin" ? findCustom(choice) : null;
      return '<button class="big copper bellbtn" type="button" data-bell="' + b.kind + '">🔔 ' + b.name +
        '<small>' + (item ? escapeHTML(item.name) : "เสียงในตัว") + "</small></button>";
    }).join("");
    const custom = customSounds.map(function (item) {
      return '<div class="custombell"><button class="big green bellbtn" type="button" data-custom="' + item.id + '">🔔 ' +
        escapeHTML(item.name) + '<small>เสียงที่เพิ่มเอง</small></button>' +
        '<button class="small" type="button" data-delsound="' + item.id + '">ลบ</button></div>';
    }).join("");
    return '<div class="card grid" id="bells-card"><h2>กดเพื่อเล่นเสียงระฆัง</h2>' +
      '<div class="bellgrid">' + builtin + "</div>" +
      (custom ? '<p class="kicker">เสียงที่เพิ่มเอง</p><div class="bellgrid">' + custom + "</div>" : "") +
      '<label class="filebtn">➕ เพิ่มไฟล์เสียงระฆังจากเครื่อง<input id="bell-file" type="file" accept="audio/*" multiple></label>' +
      '<p class="muted">ไฟล์ที่เพิ่มจะถูกเก็บไว้ใน iPad เครื่องนี้ และใช้ได้แม้เปิดหน้าใหม่ เลือกไฟล์เสียงที่จะใช้กับระฆังอัตโนมัติได้ในแท็บตั้งค่า</p>' +
      (bellNote ? '<p class="banner">' + escapeHTML(bellNote) + "</p>" : "") + "</div>";
  }
  function renderBells() {
    const holder = document.getElementById("bells-holder");
    if (!holder) return;
    holder.innerHTML = bellsHTML();
    const file = document.getElementById("bell-file");
    if (file) file.onchange = function () { addSoundFiles(file.files); file.value = ""; };
  }

  function ring(kind) {
    if (!audioCtx) return;
    const now = audioCtx.currentTime + 0.05;
    if (kind === "end") { tone(392, now, 0.9, 0.25); tone(330, now + 0.55, 1.0, 0.22); }
    else if (kind === "start") { tone(1046, now, 0.45, 0.18); tone(1318, now + 0.22, 0.4, 0.16); tone(1568, now + 0.44, 0.5, 0.15); }
    else { tone(262, now, 1.1, 0.2); tone(330, now + 0.42, 1.0, 0.18); tone(392, now + 0.84, 1.0, 0.16); tone(523, now + 1.28, 1.2, 0.18); }
  }
  function tone(freq, when, dur, peak) {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(peak, when + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(when);
    osc.stop(when + dur + 0.05);
  }
  function playSounds(list, index) {
    if (!list || index >= list.length) { duck(false); return; }
    duck(true);
    const wait = playBell(list[index]);
    setTimeout(function () { playSounds(list, index + 1); }, wait);
  }
  function duck(on) {
    if (!musicAudio) return;
    if (on) musicAudio.dataset.wasPlaying = musicAudio.paused ? "" : "1";
    if (on && !musicAudio.paused) musicAudio.pause();
    if (!on && musicAudio.dataset.wasPlaying === "1") musicAudio.play();
  }

  function playMusic(index, fromUser) {
    if (fromUser) { manual = true; autoOn = false; }
    if (index < 0 || index >= music.length) return;
    musicIndex = index;
    musicAudio.src = music[index].url;
    musicAudio.volume = state.volume;
    musicAudio.play();
    render();
  }
  function syncAuto(now) {
    if (!armed) { if (autoOn) stopAuto(); return; }
    const window = activeWindow(now);
    if (!window) { if (autoOn) stopAuto(); return; }
    if (manual && autoKey === window.key) return;
    if (!musicAudio.paused && !autoOn) return;
    if (!music.length) return;
    if (!autoOn || autoKey !== window.key) {
      autoKey = window.key;
      autoOn = true;
      manual = false;
      playMusic(0, false);
    }
    if (now >= window.fade) {
      const span = (window.stop - window.fade) / 1000;
      const t = span <= 0 ? 1 : Math.min(1, (now - window.fade) / 1000 / span);
      musicAudio.volume = state.volume * (1 - t);
    } else musicAudio.volume = state.volume;
    if (now >= window.stop) stopAuto();
  }
  function stopAuto() {
    if (!autoOn) return;
    autoOn = false;
    musicAudio.pause();
    musicAudio.volume = state.volume;
  }

  async function arm() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { wakeNote = "เบราว์เซอร์นี้เล่นเสียงไม่ได้"; render(); return; }
    audioCtx = audioCtx || new AC();
    await audioCtx.resume();
    const buffer = audioCtx.createBuffer(1, 1, 22050);
    const source = audioCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(audioCtx.destination);
    source.start();
    armed = true;
    try {
      if (navigator.wakeLock) {
        wakeLock = await navigator.wakeLock.request("screen");
        wakeNote = "ล็อกหน้าจอไม่ให้ดับแล้ว ถ้าย้ายออกจากหน้านี้ ต้องกดเริ่มอีกครั้ง";
      } else wakeNote = "เบราว์เซอร์นี้ไม่ล็อกหน้าจอให้ ไปตั้งล็อกอัตโนมัติเป็นไม่เลย";
    } catch (error) {
      wakeNote = "ล็อกหน้าจอไม่สำเร็จ ไปที่การตั้งค่า > จอภาพและความสว่าง > ล็อกอัตโนมัติ แล้วเลือกไม่เลย";
    }
    render();
  }
  function disarm() {
    armed = false;
    stopAuto();
    if (wakeLock) { wakeLock.release(); wakeLock = null; }
    render();
  }
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible" && armed && navigator.wakeLock) {
      navigator.wakeLock.request("screen").then(function (lock) { wakeLock = lock; }).catch(function () {});
    }
  });

  let lastBellKey = "";
  function tick() {
    const now = new Date();
    document.getElementById("date-line").textContent = dateLine(now);
    if (armed) {
      const cue = nextCue(new Date(now.getTime() - 800));
      if (cue && cue.when <= now && now - cue.when < 1500) {
        const key = cue.when.toISOString();
        if (key !== lastBellKey) { lastBellKey = key; playSounds(cue.sounds, 0); }
      }
      syncAuto(now);
    }
    if (tab === "home") paintHome(now);
  }

  function paintHome(now) {
    const root = document.getElementById("app");
    const existing = root.querySelector("[data-live]");
    const cue = nextCue(now);
    const period = currentPeriod(now);
    const remain = cue ? Math.max(0, Math.floor((cue.when - now) / 1000)) : 0;
    const count = cue ? (Math.floor(remain / 3600) > 0
      ? Math.floor(remain / 3600) + ":" + pad(Math.floor(remain / 60) % 60) + ":" + pad(remain % 60)
      : pad(Math.floor(remain / 60)) + ":" + pad(remain % 60)) : "--:--";
    const html = homeHTML(now, period, cue, count);
    if (!existing) { root.innerHTML = html; bindHome(); renderBells(); }
    else {
      /* อัปเดตเฉพาะส่วนที่อยู่ในกรอบ data-live (ส่วนปุ่มเสียงระฆังด้านล่างไม่ถูกวาดใหม่) */
      const box = document.createElement("div");
      box.innerHTML = html;
      const fresh = box.querySelector("[data-live]");
      existing.innerHTML = fresh ? fresh.innerHTML : html;
    }
  }
  function homeHTML(now, period, cue, count) {
    const list = periods(now.getDay()).map(function (p) {
      const on = period && period.id === p.id;
      return '<div class="period' + (on ? " now" : "") + '"><div class="bar"></div><div><div class="time">' +
        p.start + " ถึง " + p.end + '</div><strong>' + escapeHTML(p.title) + "</strong></div></div>";
    }).join("");
    return '<div data-live><div class="home-grid grid"><div class="grid">' +
      (state.example ? '<div class="banner">ตารางนี้เป็นตัวอย่าง แก้ได้ในแท็บตาราง</div>' : "") +
      '<div class="card"><p class="pill">' + (armed ? "ระบบระฆังทำงานอยู่" : "ระบบระฆังยังไม่เริ่ม") + '</p><p class="clock">' + clock(now) + '</p><p class="muted">หน้าเว็บดังได้เฉพาะตอนเปิดหน้านี้ค้างไว้ และหน้าจอไม่ดับ</p>' +
      (wakeNote ? '<p class="muted">' + escapeHTML(wakeNote) + "</p>" : "") + "</div>" +
      '<div class="card"><p class="kicker">ตอนนี้</p><h2>' + (period ? escapeHTML(period.title) : "ไม่มีคาบ") + "</h2>" +
      (period ? '<p class="time">' + period.start + " ถึง " + period.end + "</p>" : "") + "</div>" +
      '<div class="card"><p class="kicker">ระฆังถัดไป</p><p class="count">' + count + "</p><p>" + (cue ? escapeHTML(cue.detail) : "ไม่มีระฆังถัดไป") + "</p></div>" +
      '<button class="big good" type="button" data-act="arm"' + (armed ? " disabled" : "") + ">เริ่มระบบระฆัง</button>" +
      '<button class="big stop" type="button" data-act="disarm"' + (armed ? "" : " disabled") + ">หยุดระบบระฆัง</button>" +
      '</div>' +
      '<div><h2>ตารางวันนี้</h2>' + (list || '<p class="muted">วันนี้ยังไม่มีคาบ</p>') + "</div></div></div>" +
      '<div id="bells-holder"></div>';
  }
  function bindHome() {
    document.getElementById("app").onclick = function (event) {
      const act = event.target.getAttribute("data-act");
      const ringKind = event.target.getAttribute("data-ring");
      if (act === "arm") arm();
      if (act === "disarm") disarm();
      const bellBtn = event.target.closest ? event.target.closest("[data-bell]") : null;
      const bellKind = bellBtn ? bellBtn.getAttribute("data-bell") : null;
      const customBtn = event.target.closest ? event.target.closest("[data-custom]") : null;
      const delBtn = event.target.closest ? event.target.closest("[data-delsound]") : null;
      if (ringKind) manualBell(ringKind);
      if (bellKind) manualBell(bellKind);
      if (customBtn) manualCustom(customBtn.getAttribute("data-custom"));
      if (delBtn && confirm("ลบเสียงนี้หรือไม่")) removeCustomSound(delBtn.getAttribute("data-delsound"));
    };
  }
  function escapeHTML(text) {
    return String(text).replace(/[&<>"]/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch];
    });
  }

  function render() {
    const root = document.getElementById("app");
    if (tab === "home") { paintHome(new Date()); return; }
    if (tab === "edit") root.innerHTML = editHTML();
    if (tab === "music") root.innerHTML = musicHTML();
    if (tab === "settings") root.innerHTML = settingsHTML();
    bindPanel();
  }
  function editHTML() {
    const list = periods(editDay);
    const rows = list.map(function (p, index) {
      return '<div class="period"><div><div class="time">' + p.start + " ถึง " + p.end + " · " + kindName(p.kind) +
        '</div><strong>' + escapeHTML(p.title) + '</strong></div><button class="small" type="button" data-del="' + index + '">ลบ</button></div>';
    }).join("");
    const chips = DAYS.map(function (d) {
      return '<button type="button" class="' + (d.id === editDay ? "on" : "") + '" data-day="' + d.id + '">' + d.name + "</button>";
    }).join("");
    const musicOn = state.days[editDay] && state.days[editDay].music;
    return '<div class="grid"><div class="days">' + chips + '</div>' +
      '<label class="switch"><span>เปิดเพลงอัตโนมัติช่วงพักของวันนี้</span><input type="checkbox" id="day-music"' + (musicOn ? " checked" : "") + "></label>" +
      rows +
      '<div class="card grid"><h2>เพิ่มคาบ</h2><input id="new-title" type="text" placeholder="ชื่อวิชา" value="คาบใหม่">' +
      '<div class="row"><input id="new-start" type="time" value="08:30"><input id="new-end" type="time" value="09:20"></div>' +
      '<select id="new-kind"><option value="lesson">คาบเรียน</option><option value="lunch">พักกลางวัน</option><option value="otherBreak">พักอื่น</option></select>' +
      '<button class="big good" type="button" id="add-period">เพิ่มคาบ</button>' +
      '<button class="mid ink" type="button" id="clear-example">ใช้ตารางนี้เป็นตารางโรงเรียน</button></div></div>';
  }
  function kindName(kind) { return kind === "lunch" ? "พักกลางวัน" : kind === "otherBreak" ? "พักอื่น" : "คาบเรียน"; }
  function musicHTML() {
    const rows = music.map(function (track, index) {
      return '<div class="track"><button type="button" data-play="' + index + '">' + escapeHTML(track.name) +
        '</button><button class="small" type="button" data-remove="' + index + '">ลบ</button></div>';
    }).join("");
    return '<div class="grid"><div class="card"><p class="kicker">กำลังเล่น</p><h2>' +
      (music[musicIndex] ? escapeHTML(music[musicIndex].name) : "ยังไม่ได้เลือกเพลง") + "</h2></div>" +
      '<div class="row"><button class="mid ink" type="button" id="m-prev">ก่อนหน้า</button>' +
      '<button class="mid good" type="button" id="m-toggle">' + (musicAudio.paused ? "เล่น" : "พัก") + "</button>" +
      '<button class="mid stop" type="button" id="m-stop">หยุด</button>' +
      '<button class="mid ink" type="button" id="m-next">ถัดไป</button></div>' +
      '<label>เพิ่มเพลงจากเครื่อง<input id="m-file" type="file" accept="audio/*" multiple></label>' +
      '<p class="muted">เพลงที่กดเล่นเองจะไม่ถูกปิดเมื่อถึงช่วงพัก เพลงอัตโนมัติใช้รายการนี้หลังเสียงระฆังพัก</p>' +
      rows + "</div>";
  }
  function settingsHTML() {
    const toggles = DAYS.map(function (d) {
      const on = state.days[d.id] && state.days[d.id].music;
      return '<label class="switch"><span>วัน' + d.name + '</span><input type="checkbox" data-music-day="' + d.id + '"' + (on ? " checked" : "") + "></label>";
    }).join("");
    return '<div class="grid"><div class="banner">หน้าเว็บดังไม่ได้เมื่อล็อกหน้าจอ หรือเมื่อสลับไปแอปอื่น ต้องเปิดหน้านี้ค้างไว้ และตั้งล็อกอัตโนมัติเป็นไม่เลยถ้าปุ่มล็อกหน้าจอใช้ไม่ได้</div>' +
      "<h2>เสียงระฆังอัตโนมัติ</h2><p class=\"muted\">เลือกเสียงในตัว หรือไฟล์เสียงที่เพิ่มเอง สำหรับระฆังแต่ละแบบ</p>" +
      BUILTIN.map(function (b) {
        const opts = ['<option value="builtin"' + (state.bellChoice[b.kind] === "builtin" ? " selected" : "") + ">เสียงในตัว</option>"].concat(
          customSounds.map(function (item) {
            return '<option value="' + item.id + '"' + (state.bellChoice[b.kind] === item.id ? " selected" : "") + ">" + escapeHTML(item.name) + "</option>";
          })).join("");
        return '<label class="switch"><span>ระฆัง' + b.name + '</span><select data-bell-choice="' + b.kind + '">' + opts + "</select></label>";
      }).join("") +
      '<label class="filebtn">➕ เพิ่มไฟล์เสียงระฆังจากเครื่อง<input id="bell-file-settings" type="file" accept="audio/*" multiple></label>' +
      (customSounds.length ? customSounds.map(function (item) {
        return '<div class="track"><span>' + escapeHTML(item.name) + '</span><span><button class="mid green playbtn" type="button" data-preview="' + item.id + '">เล่น</button> <button class="small" type="button" data-delsound2="' + item.id + '">ลบ</button></span></div>';
      }).join("") : '<p class="muted">ยังไม่มีไฟล์เสียงที่เพิ่มเอง</p>') +
      "<h2>เพลงอัตโนมัติช่วงพัก</h2><p class=\"muted\">เปิดทีละวัน เพลงจะเริ่ม 8 วินาทีหลังระฆังพักหรือพักกลางวัน แล้วค่อยๆ เบาลงและหยุด 15 วินาทีก่อนระฆังเริ่มคาบ</p>" +
      toggles +
      '<p class="muted">ถ้าเปิดไฟล์นี้จากแอปไฟล์โดยตรง การเพิ่มไปที่หน้าจอโฮมและโหมดออฟไลน์จะใช้ไม่ได้ ต้องเปิดผ่านที่อยู่เว็บ จึงจะเพิ่มไปที่หน้าจอโฮมได้</p></div>';
  }
  function bindPanel() {
    const root = document.getElementById("app");
    root.onclick = function (event) {
      const day = event.target.getAttribute("data-day");
      const del = event.target.getAttribute("data-del");
      const play = event.target.getAttribute("data-play");
      const remove = event.target.getAttribute("data-remove");
      if (day !== null) { editDay = Number(day); render(); }
      if (del !== null) { state.days[editDay].periods.splice(Number(del), 1); save(); render(); }
      if (event.target.id === "add-period") addPeriod();
      if (event.target.id === "clear-example") { state.example = false; save(); render(); }
      if (play !== null) playMusic(Number(play), true);
      if (remove !== null) { music.splice(Number(remove), 1); if (musicIndex >= music.length) musicIndex = music.length - 1; render(); }
      if (event.target.id === "m-prev" && musicIndex > 0) playMusic(musicIndex - 1, true);
      if (event.target.id === "m-next" && musicIndex + 1 < music.length) playMusic(musicIndex + 1, true);
      if (event.target.id === "m-stop") { manual = true; autoOn = false; musicAudio.pause(); render(); }
      if (event.target.id === "m-toggle") {
        manual = true; autoOn = false;
        if (musicAudio.paused) { if (musicIndex < 0 && music.length) playMusic(0, true); else musicAudio.play(); }
        else musicAudio.pause();
        render();
      }
    };
    const dayMusic = document.getElementById("day-music");
    if (dayMusic) dayMusic.onchange = function () { state.days[editDay].music = dayMusic.checked; save(); };
    root.querySelectorAll("[data-music-day]").forEach(function (box) {
      box.onchange = function () {
        state.days[box.getAttribute("data-music-day")].music = box.checked;
        save();
      };
    });
    root.querySelectorAll("[data-bell-choice]").forEach(function (sel) {
      sel.onchange = function () { state.bellChoice[sel.getAttribute("data-bell-choice")] = sel.value; save(); };
    });
    root.querySelectorAll("[data-preview]").forEach(function (btn) {
      btn.onclick = function () { manualCustom(btn.getAttribute("data-preview")); };
    });
    root.querySelectorAll("[data-delsound2]").forEach(function (btn) {
      btn.onclick = function () { if (confirm("ลบเสียงนี้หรือไม่")) removeCustomSound(btn.getAttribute("data-delsound2")); };
    });
    const bellFile = document.getElementById("bell-file-settings");
    if (bellFile) bellFile.onchange = function () { addSoundFiles(bellFile.files); bellFile.value = ""; };
    const file = document.getElementById("m-file");
    if (file) file.onchange = function () {
      Array.prototype.forEach.call(file.files, function (item) {
        music.push({ name: item.name, url: URL.createObjectURL(item) });
      });
      render();
    };
  }
  function addPeriod() {
    const title = document.getElementById("new-title").value.trim();
    const start = document.getElementById("new-start").value;
    const end = document.getElementById("new-end").value;
    const kind = document.getElementById("new-kind").value;
    if (!title || !start || !end || minutes(end) <= minutes(start)) return;
    state.days[editDay].periods.push({ id: rid(), start: start, end: end, title: title, kind: kind });
    state.days[editDay].periods.sort(function (a, b) { return minutes(a.start) - minutes(b.start); });
    save();
    render();
  }

  document.querySelectorAll(".tabs button").forEach(function (button) {
    button.onclick = function () {
      tab = button.getAttribute("data-tab");
      document.querySelectorAll(".tabs button").forEach(function (item) { item.classList.toggle("on", item === button); });
      render();
    };
  });

  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    navigator.serviceWorker.register("./sw.js").catch(function () {});
  }
  /* ปลดล็อกเสียงเมื่อแตะหน้าจอครั้งแรก (iPad Safari ต้องมีการแตะก่อนจึงจะเล่นเสียงได้) */
  let unlocked = false;
  function firstTapUnlock() {
    if (unlocked) return;
    ensureAudio().then(function () {
      if (!audioCtx) return;
      try {
        const buffer = audioCtx.createBuffer(1, 1, 22050);
        const source = audioCtx.createBufferSource();
        source.buffer = buffer;
        source.connect(audioCtx.destination);
        source.start();
      } catch (error) {}
      unlocked = audioCtx.state === "running";
    });
    try { bellAudio.play().catch(function () {}); } catch (error) {}
  }
  ["touchend", "pointerdown", "click"].forEach(function (name) {
    document.addEventListener(name, firstTapUnlock, { passive: true, capture: true });
  });

  loadCustomSounds().then(function () { render(); renderBells(); });
  render();
  setInterval(tick, 500);
})();
