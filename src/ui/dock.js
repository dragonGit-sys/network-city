import { phaseLabel, hourLabel } from './geo-format.js';
import { WEATHER_NAME } from '../state/weather.js';

const $ = (id) => document.getElementById(id);

const WEATHER_NOTE = {
  cerah: { text: 'Cuaca normal. Tidak ada efek ke jaringan.', tone: '' },
  berawan: { text: 'Berawan. Tidak ada efek ke jaringan.', tone: '' },
  hujan: { text: 'Hujan: gangguan NOC +15%, LOS lebih sering, van 80%.', tone: 'warn' },
  badai: { text: 'Badai: gangguan NOC +30%, LOS jauh lebih sering, van 60%.', tone: 'bad' },
};

/**
 * Dock kiri bawah: jam shift, slider pratinjau langit, jeda/kecepatan
 * (tombolnya tetap ditangani hud.js lewat id yang sama), cuaca, kamera, kualitas.
 */
export function createDock({ onPreview, onWeather, onCamera, onStyle, onSound, onBlueprint }) {
  const dock = $('dock');
  const slider = $('dock-hour');
  const phase = $('dock-phase');
  const live = $('btn-live');
  const fold = $('dock-fold');
  const note = $('dock-weather-note');
  const weatherBtns = [...dock.querySelectorAll('[data-weather]')];
  const camBtns = [...dock.querySelectorAll('[data-cam]')];
  const styleBtns = [...dock.querySelectorAll('[data-style]')];
  const soundBtns = [...dock.querySelectorAll('[data-sound]')];
  const blueprintBtn = dock.querySelector('[data-blueprint]');

  let dragging = false;

  slider.addEventListener('input', () => {
    dragging = true;
    onPreview(Number(slider.value));
  });
  slider.addEventListener('change', () => {
    dragging = false;
  });
  live.addEventListener('click', () => onPreview(null));
  fold.addEventListener('click', () => setFolded(dock.dataset.folded !== 'true'));
  weatherBtns.forEach((b) => b.addEventListener('click', () => onWeather(b.dataset.weather)));
  camBtns.forEach((b) => b.addEventListener('click', () => onCamera(b.dataset.cam)));
  styleBtns.forEach((b) => b.addEventListener('click', () => onStyle(b.dataset.style)));
  soundBtns.forEach((b) => b.addEventListener('click', () => onSound?.(b.dataset.sound)));
  blueprintBtn?.addEventListener('click', () => onBlueprint?.());

  function setFolded(folded) {
    dock.dataset.folded = String(folded);
    fold.setAttribute('aria-expanded', String(!folded));
    fold.setAttribute('aria-label', folded ? 'Buka panel tampilan' : 'Lipat panel tampilan');
  }

  // Layar sempit: dock terlipat supaya peta tidak tertutup.
  setFolded(window.matchMedia('(max-width: 900px)').matches);

  const press = (list, attr, value) =>
    list.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset[attr] === value)));

  /**
   * @param {object} s
   * @param {number} s.skyHour jam langit saat ini
   * @param {number|null} s.preview jam pratinjau atau null (live)
   * @param {string} s.weatherMode auto|cerah|hujan|badai
   * @param {string} s.weatherKind cuaca yang berlaku
   * @param {string} s.camera persp|ortho
   * @param {string} s.quality high|mid|low
   * @param {string} [s.sound] all|sfx|off
   * @param {boolean} [s.blueprint] blueprint dikunci menyala
   */
  function update(s) {
    const previewing = s.preview != null;
    phase.textContent = previewing
      ? `${phaseLabel(s.skyHour)} · langit ${hourLabel(s.skyHour)}`
      : `${phaseLabel(s.skyHour)} · live`;
    // Baris jam + label harus muat di dock 300px: label dipotong, tooltip penuh.
    phase.title = phase.textContent;
    if (!dragging) slider.value = String(s.skyHour);
    slider.setAttribute('aria-valuetext', `Langit ${hourLabel(s.skyHour)}`);
    live.setAttribute('aria-pressed', String(!previewing));
    press(weatherBtns, 'weather', s.weatherMode);
    press(camBtns, 'cam', s.camera);
    document.getElementById('btn-pov')?.setAttribute('aria-pressed', String(s.camera === 'pov'));
    press(styleBtns, 'style', s.quality === 'low' ? 'low' : 'realism');
    if (s.sound) press(soundBtns, 'sound', s.sound);
    blueprintBtn?.setAttribute('aria-pressed', String(Boolean(s.blueprint)));
    const info = WEATHER_NOTE[s.weatherKind] ?? WEATHER_NOTE.cerah;
    const prefix = s.weatherMode === 'auto' ? `Auto · ${WEATHER_NAME[s.weatherKind] ?? 'Cerah'}. ` : '';
    note.textContent = prefix + info.text;
    note.dataset.tone = info.tone;
  }

  return { update, setFolded };
}
