/**
 * Input POV: keyboard, mouse/pointer-lock, dan sentuh (joystick kiri + lihat
 * kanan). Hanya mendengarkan saat POV aktif; kamera kota memakai listener
 * sendiri dan tidak terganggu karena `CameraRig.enabled` dimatikan.
 */
export function createPovInput({ canvas, onLook, onInteract, onToggleView, isBlocked }) {
  let attached = false;
  const keys = new Set();
  const joy = { x: 0, y: 0 };
  let dragging = false;
  let locked = false;
  let lastX = 0;
  let lastY = 0;
  let joyId = null;
  let joyOX = 0;
  let joyOY = 0;
  let lookId = null;
  let lookLX = 0;
  let lookLY = 0;
  let joyVisible = { x: 0, y: 0 };
  let onStick = null;

  const blocked = () => Boolean(isBlocked?.());

  function typing() {
    const el = document.activeElement;
    return Boolean(el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable));
  }

  function onKeyDown(e) {
    if (!attached || blocked() || typing()) return;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    keys.add(e.code);
    if (e.repeat) return;
    if (e.code === 'KeyE') onInteract?.();
    else if (e.code === 'KeyF') onToggleView?.();
  }

  function onKeyUp(e) {
    keys.delete(e.code);
  }

  function onBlur() {
    keys.clear();
    dragging = false;
    joy.x = 0;
    joy.y = 0;
  }

  function applyLook(dx, dy, sensitivity) {
    if (blocked()) return;
    onLook?.(dx * sensitivity, dy * sensitivity);
  }

  function onMouseMove(e) {
    if (!attached || blocked()) return;
    if (locked) applyLook(e.movementX, e.movementY, 0.0026);
    else if (dragging) {
      applyLook(e.clientX - lastX, e.clientY - lastY, 0.0042);
      lastX = e.clientX;
      lastY = e.clientY;
    }
  }

  function onPointerDown(e) {
    if (!attached || e.pointerType === 'touch' || blocked()) return;
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    if (!locked) {
      try {
        const req = canvas.requestPointerLock?.();
        if (req && typeof req.catch === 'function') req.catch(() => {});
      } catch {
        /* pointer lock bisa ditolak; drag tetap bekerja */
      }
    }
  }

  function onPointerUp() {
    dragging = false;
  }

  function onLockChange() {
    locked = document.pointerLockElement === canvas;
    if (!locked) dragging = false;
  }

  function onContextMenu(e) {
    if (attached) e.preventDefault();
  }

  function localEligible(touch) {
    const rect = canvas.getBoundingClientRect();
    const x = touch.clientX - rect.left;
    return x < rect.width * 0.42;
  }

  function onTouchStart(e) {
    if (!attached || blocked()) return;
    for (const t of Array.from(e.changedTouches)) {
      if (localEligible(t) && joyId === null) {
        joyId = t.identifier;
        joyOX = t.clientX;
        joyOY = t.clientY;
      } else if (lookId === null) {
        lookId = t.identifier;
        lookLX = t.clientX;
        lookLY = t.clientY;
      }
    }
  }

  function onTouchMove(e) {
    if (!attached || blocked()) return;
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === joyId) {
        joy.x = Math.max(-1, Math.min(1, (t.clientX - joyOX) / 55));
        joy.y = Math.max(-1, Math.min(1, (t.clientY - joyOY) / 55));
        joyVisible = { x: joy.x, y: joy.y };
        onStick?.(joyVisible);
      } else if (t.identifier === lookId) {
        applyLook(t.clientX - lookLX, t.clientY - lookLY, 0.0052);
        lookLX = t.clientX;
        lookLY = t.clientY;
      }
    }
    if (e.cancelable) e.preventDefault();
  }

  function onTouchEnd(e) {
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === joyId) {
        joyId = null;
        joy.x = 0;
        joy.y = 0;
        joyVisible = { x: 0, y: 0 };
        onStick?.(joyVisible);
      }
      if (t.identifier === lookId) lookId = null;
    }
  }

  function attach() {
    if (attached) return;
    attached = true;
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('touchstart', onTouchStart, { passive: true });
    canvas.addEventListener('touchmove', onTouchMove, { passive: false });
    canvas.addEventListener('touchend', onTouchEnd);
    canvas.addEventListener('touchcancel', onTouchEnd);
    canvas.addEventListener('contextmenu', onContextMenu);
    document.addEventListener('pointerlockchange', onLockChange);
  }

  function detach() {
    if (!attached) return;
    attached = false;
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('touchstart', onTouchStart);
    canvas.removeEventListener('touchmove', onTouchMove);
    canvas.removeEventListener('touchend', onTouchEnd);
    canvas.removeEventListener('touchcancel', onTouchEnd);
    canvas.removeEventListener('contextmenu', onContextMenu);
    document.removeEventListener('pointerlockchange', onLockChange);
    keys.clear();
    dragging = false;
    joy.x = 0;
    joy.y = 0;
    joyVisible = { x: 0, y: 0 };
    if (document.pointerLockElement === canvas) document.exitPointerLock?.();
  }

  return {
    attach,
    detach,
    getMove() {
      if (blocked()) return { forward: 0, strafe: 0, run: false };
      let forward = 0;
      let strafe = 0;
      if (keys.has('KeyW') || keys.has('ArrowUp')) forward += 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) forward -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) strafe += 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) strafe -= 1;
      forward -= joy.y;
      strafe += joy.x;
      return {
        forward,
        strafe,
        run: keys.has('ShiftLeft') || keys.has('ShiftRight'),
      };
    },
    setOnStick(fn) {
      onStick = fn;
    },
    isLocked: () => locked,
  };
}
