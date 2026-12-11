/** Pembangun argumen VBoxManage. Murni (tanpa menjalankan proses) supaya mudah dites. */

const VM_NAME_RE = /^[\w .-]{1,64}$/;

function assertName(label, value) {
  if (typeof value !== 'string' || !VM_NAME_RE.test(value)) {
    throw new Error(`${label} tidak valid: ${JSON.stringify(value)}`);
  }
  return value;
}

/** Matikan VM seketika (aman dipanggil saat VM sudah mati). */
export function powerOffArgs(vm) {
  return ['controlvm', assertName('Nama VM', vm), 'poweroff'];
}

/** Pulihkan snapshot baseline. VM harus mati. */
export function restoreArgs(vm, snapshot) {
  return ['snapshot', assertName('Nama VM', vm), 'restore', assertName('Nama snapshot', snapshot)];
}

/** Nyalakan VM tanpa jendela. */
export function startArgs(vm) {
  return ['startvm', assertName('Nama VM', vm), '--type', 'headless'];
}

/** Status VM dalam format mesin (dibaca dengan parseVmState). */
export function showInfoArgs(vm) {
  return ['showvminfo', assertName('Nama VM', vm), '--machinereadable'];
}

export function parseVmState(output) {
  const match = /^VMState="([^"]+)"/m.exec(output ?? '');
  return match ? match[1] : 'unknown';
}

/** Urutan perintah reset: poweroff → restore → start. */
export function resetPlan(vm, snapshot) {
  return [powerOffArgs(vm), restoreArgs(vm, snapshot), startArgs(vm)];
}
