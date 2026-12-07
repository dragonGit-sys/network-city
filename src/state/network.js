/**
 * Model redaman fiber GPON sederhana. Angka mengikuti praktik lapangan:
 * OLT +3 dBm, splitter 1:8 = 10.5 dB, dua konektor = 2 dB, splice 0.3 dB
 * tiap 50 m, redaman serat 0.35 dB/km. ONT valid antara -8 dan -27 dBm.
 */
export const OLT_TX = 3;
export const SPLITTER_LOSS = 10.5;
export const CONNECTOR_LOSS = 2;
export const SPLICE_EVERY_M = 50;
export const SPLICE_LOSS = 0.3;
export const FIBER_DB_PER_KM = 0.35;
export const ONT_MIN = -27;
export const ONT_MAX = -8;

export const FIBER_COST_PER_M = 2500;
export const ACTIVATION_COST = 90_000;
export const INSTALL_FEE = 300_000;

export function linkBudget(meters) {
  const fiber = (meters / 1000) * FIBER_DB_PER_KM;
  const splices = Math.ceil(meters / SPLICE_EVERY_M) * SPLICE_LOSS;
  const loss = fiber + SPLITTER_LOSS + CONNECTOR_LOSS + splices;
  return { loss, ont: OLT_TX - loss, ok: OLT_TX - loss >= ONT_MIN && OLT_TX - loss <= ONT_MAX };
}

export function installCost(meters) {
  return Math.round(FIBER_COST_PER_M * meters + ACTIVATION_COST);
}

/**
 * Backbone feeder ODC/POP → ODP. Kabel udara cepat dipasang tetapi harus
 * ditopang tiang; galian tanah lebih mahal dan lambat, tetapi tidak
 * terpengaruh pohon atau kendaraan.
 */
export const BACKBONE_COST = { udara: 4_200, galian: 7_600 };
export const BACKBONE_SPEED = { udara: 12, galian: 7 }; // meter per detik simulasi

/** Server cabang (reseller) menempel di sebuah ODP dan menjadi feeder tetangganya. */
export const SERVER_EXTEND_EQUIPMENT = 2_200_000;
export const SERVER_EXTEND_SECONDS = 45;
export const SERVER_EXTEND_PORTS = 8;

export function backboneCost(meters, mode) {
  return Math.round(meters * BACKBONE_COST[mode]);
}

export function backboneSeconds(meters, mode) {
  return Math.max(8, Math.round(meters / BACKBONE_SPEED[mode]));
}

export function serverExtendCost(meters) {
  return Math.round(SERVER_EXTEND_EQUIPMENT + meters * BACKBONE_COST.udara);
}
