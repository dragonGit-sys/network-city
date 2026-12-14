/**
 * Pembungkus localStorage untuk simpanan permainan. Semua akses dibungkus
 * try/catch: mode privat, kuota penuh, atau storage dimatikan tidak boleh
 * menghentikan permainan.
 */
const SAVE_KEY = 'jaringan-warga:save:v1';
const TUTORIAL_KEY = 'jaringan-warga:tutorial-done';

function store() {
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

export function readSave() {
  try {
    const raw = store()?.getItem(SAVE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/** true bila berhasil ditulis. */
export function writeSave(data) {
  try {
    store()?.setItem(SAVE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function clearSave() {
  try {
    store()?.removeItem(SAVE_KEY);
  } catch {
    /* abaikan */
  }
}

export function tutorialDone() {
  try {
    return store()?.getItem(TUTORIAL_KEY) === '1';
  } catch {
    return false;
  }
}

export function setTutorialDone(done = true) {
  try {
    if (done) store()?.setItem(TUTORIAL_KEY, '1');
    else store()?.removeItem(TUTORIAL_KEY);
  } catch {
    /* abaikan */
  }
}

// ---------------------------------------------------------------- POV teknisi

const POV_VIEW_KEY = 'jaringan-warga:pov-view';

/** Sudut pandang POV terakhir: "third" (default) atau "first". */
export function readPovView() {
  try {
    return store()?.getItem(POV_VIEW_KEY) === 'first' ? 'first' : 'third';
  } catch {
    return 'third';
  }
}

export function writePovView(view) {
  try {
    store()?.setItem(POV_VIEW_KEY, view === 'first' ? 'first' : 'third');
  } catch {
    /* abaikan */
  }
}

// ---------------------------------------------------------------- kampanye

const PROGRESS_KEY = 'jaringan-warga:campaign:v1';
const AUTO_KEY = 'jaringan-warga:auto-continue';

/** Progres kampanye mentah (bintang per level); sanitizeProgress yang memvalidasi. */
export function readProgress() {
  try {
    const raw = store()?.getItem(PROGRESS_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function writeProgress(progress) {
  try {
    store()?.setItem(PROGRESS_KEY, JSON.stringify(progress));
    return true;
  } catch {
    return false;
  }
}

/**
 * Transisi yang mengganti seluruh jaringan (ulangi level, dst.) menulis simpanan
 * lalu memuat ulang halaman. Penanda ini membuat halaman baru langsung
 * melanjutkannya tanpa lewat kartu awal. `play` = langsung jalan, `pause` = dijeda.
 */
export function setAutoContinue(mode = 'play') {
  try {
    window.sessionStorage?.setItem(AUTO_KEY, mode);
  } catch {
    /* abaikan */
  }
}

/** Baca lalu hapus penanda; null bila tidak ada. */
export function takeAutoContinue() {
  try {
    const value = window.sessionStorage?.getItem(AUTO_KEY) ?? null;
    window.sessionStorage?.removeItem(AUTO_KEY);
    return value === 'play' || value === 'pause' ? value : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- penasihat

const ADVISOR_KEY = 'jaringan-warga:advisors-off';

/** Saran Pak Antok dan Bu Rina menyala kecuali pemain mematikannya. */
export function advisorsEnabled() {
  try {
    return store()?.getItem(ADVISOR_KEY) !== '1';
  } catch {
    return true;
  }
}

export function setAdvisorsEnabled(on) {
  try {
    if (on) store()?.removeItem(ADVISOR_KEY);
    else store()?.setItem(ADVISOR_KEY, '1');
  } catch {
    /* abaikan */
  }
}

// ---------------------------------------------------------------- mode bebas

const FREE_KEY = 'jaringan-warga:free:v1';

/** Data mode bebas mentah: { records, snapshot }. sanitizeFree yang memvalidasi. */
export function readFree() {
  try {
    const raw = store()?.getItem(FREE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function writeFree(data) {
  try {
    store()?.setItem(FREE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- tantangan harian

const DAILY_KEY = 'jaringan-warga:daily:v1';
const AUTO_CHALLENGE_KEY = 'jaringan-warga:auto-challenge';

/** Bintang terbaik per tanggal mentah; sanitizeDaily yang memvalidasi. */
export function readDaily() {
  try {
    const raw = store()?.getItem(DAILY_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function writeDaily(data) {
  try {
    store()?.setItem(DAILY_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

/** "Coba lagi" memuat ulang halaman; penanda ini membuat halaman baru langsung memulai tantangan hari ini. */
export function setAutoChallenge() {
  try {
    window.sessionStorage?.setItem(AUTO_CHALLENGE_KEY, '1');
  } catch {
    /* abaikan */
  }
}

export function takeAutoChallenge() {
  try {
    const on = window.sessionStorage?.getItem(AUTO_CHALLENGE_KEY) === '1';
    window.sessionStorage?.removeItem(AUTO_CHALLENGE_KEY);
    return on;
  } catch {
    return false;
  }
}
