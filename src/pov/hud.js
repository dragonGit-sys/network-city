/**
 * HUD POV: chip mode, crosshair, prompt interaksi, joystick sentuh, dan tombol
 * besar untuk layar kecil. Semua elemen ada di `index.html`; modul ini hanya
 * mengatur isi/visibilitas.
 */
export function createPovHud({ onInspect, onToggleView, onExit, onRide, onSkipRide }) {
  const root = document.getElementById('pov-hud');
  const prompt = document.getElementById('pov-prompt');
  const promptText = document.getElementById('pov-prompt-text');
  const promptDist = document.getElementById('pov-prompt-dist');
  const viewLabel = document.getElementById('pov-view-label');
  const help = document.getElementById('pov-help');
  const stickKnob = document.getElementById('pov-stick-knob');
  const btnE = document.getElementById('pov-btn-e');
  const btnF = document.getElementById('pov-btn-f');
  const btnV = document.getElementById('pov-btn-v');
  const ride = document.getElementById('pov-ride');
  const rideText = document.getElementById('pov-ride-text');
  const rideJoin = document.getElementById('pov-ride-join');
  const cabin = document.getElementById('pov-cabin');
  const cabinLabel = document.getElementById('pov-cabin-label');
  const skip = document.getElementById('pov-skip');
  const eta = document.getElementById('pov-eta');
  let etaText = '';

  let nearby = null;
  let blocked = false;
  let rideTicketId = null;
  let rideMode = null;

  function syncPrompt() {
    if (!nearby || blocked) {
      prompt.hidden = true;
      btnE?.setAttribute('disabled', '');
      return;
    }
    prompt.hidden = false;
    promptText.textContent = `${nearby.verb ?? 'Periksa'} ${nearby.label}`;
    promptDist.textContent = nearby.distance > 1.5 ? `${Math.round(nearby.distance)} m` : 'dekat';
    btnE?.removeAttribute('disabled');
  }

  function setView(view) {
    root.dataset.view = view;
    if (rideMode) {
      setRideMode(rideMode);
      return;
    }
    if (viewLabel) viewLabel.textContent = view === 'first' ? 'Orang ke-1' : 'Orang ke-3';
    if (btnF) btnF.textContent = view === 'first' ? 'Orang ke-3' : 'Orang ke-1';
    if (help) {
      help.textContent =
        view === 'first'
          ? 'WASD jalan · Shift lari · F orang ke-3 · E periksa · V kembali ke atas'
          : 'WASD jalan · Shift lari · F orang ke-1 · E periksa · V kembali ke atas';
    }
  }

  /** Saat ikut van: chase/kabin, bukan orang ke-1/ke-3. */
  function setRideMode(mode) {
    rideMode = mode === 'chase' || mode === 'cabin' ? mode : null;
    if (rideMode) root.dataset.ride = rideMode;
    else delete root.dataset.ride;
    if (cabin) cabin.hidden = rideMode !== 'cabin';
    if (skip) skip.hidden = !rideMode;
    if (!rideMode) {
      if (viewLabel) viewLabel.textContent = root.dataset.view === 'first' ? 'Orang ke-1' : 'Orang ke-3';
      if (help) help.textContent = 'WASD jalan · Shift lari · F ganti sudut · E periksa · V kembali ke atas';
      return;
    }
    const cabinView = rideMode === 'cabin';
    if (viewLabel) viewLabel.textContent = cabinView ? 'Van · Kabin' : 'Van · Kejar';
    if (btnF) btnF.textContent = cabinView ? 'Kejar' : 'Kabin';
    if (help) help.textContent = 'Ikut van · F ganti kejar/kabin · V kembali ke kamera atas';
    if (cabinLabel) cabinLabel.textContent = 'Kabin teknisi · menuju lokasi';
  }

  function setRideOffer(info) {
    rideTicketId = info?.ticketId ?? null;
    if (!ride || !info) {
      if (ride) ride.hidden = true;
      return;
    }
    ride.hidden = false;
    if (rideText) rideText.textContent = info.text ?? 'Van teknisi berangkat';
    if (rideJoin) rideJoin.disabled = false;
  }

  /** ETA di atas layar selama menumpang. Teks hanya ditulis ulang saat berubah. */
  function setRideStatus(text) {
    if (!eta) return;
    if (!text) {
      eta.hidden = true;
      etaText = '';
      return;
    }
    eta.hidden = false;
    if (text !== etaText) {
      eta.textContent = text;
      etaText = text;
    }
  }

  function show() {
    root.hidden = false;
  }

  function hide() {
    root.hidden = true;
    prompt.hidden = true;
    nearby = null;
    rideTicketId = null;
    setRideOffer(null);
    setRideStatus(null);
    setRideMode(null);
  }

  function setNearby(info) {
    nearby = info ?? null;
    syncPrompt();
  }

  function setBlocked(value) {
    blocked = Boolean(value);
    root.dataset.blocked = String(blocked);
    syncPrompt();
  }

  function setStick(x, y) {
    if (!stickKnob) return;
    stickKnob.style.transform = `translate(${Math.round(x * 26)}px, ${Math.round(y * 26)}px)`;
  }

  btnE?.addEventListener('click', () => {
    if (nearby && !blocked) onInspect?.(nearby.id);
  });
  btnF?.addEventListener('click', () => onToggleView?.());
  btnV?.addEventListener('click', () => onExit?.());
  rideJoin?.addEventListener('click', () => {
    if (rideTicketId) onRide?.(rideTicketId);
  });
  skip?.addEventListener('click', () => onSkipRide?.());

  return { show, hide, setView, setNearby, setBlocked, setStick, setRideOffer, setRideStatus, setRideMode };
}
