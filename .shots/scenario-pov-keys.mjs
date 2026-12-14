export default async function ({ size, open, evaluate, shot, BASE }) {
  await size(1280, 800, false);
  await open(`${BASE}?quality=low&autostart=1&tutorial=0`);
  const key = (k, code) =>
    evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, code: ${JSON.stringify(code)}, bubbles: true })); true`);

  await evaluate(`document.querySelector('.panel-close')?.click(); true`);
  await key('v', 'KeyV');
  console.log(
    'enter V',
    await evaluate(
      `JSON.stringify({ active: __jw.pov.isActive(), rig: __jw.rig.enabled, cls: document.getElementById('app').className, btn: document.getElementById('btn-pov').getAttribute('aria-pressed'), hud: !document.getElementById('pov-hud').hidden })`,
    ),
  );
  await evaluate(`__jw.viewport.render(__jw.pov.focus, { dist: 90 }); true`);
  await shot('pov-enter-v');

  await key('f', 'KeyF');
  console.log('F view', await evaluate(`__jw.pov.getView()`));

  await key('v', 'KeyV');
  console.log(
    'exit V',
    await evaluate(
      `JSON.stringify({ active: __jw.pov.isActive(), rig: __jw.rig.enabled, cls: document.getElementById('app').className, hud: document.getElementById('pov-hud').hidden })`,
    ),
  );

  await size(390, 844, true);
  await open(`${BASE}?quality=low&autostart=1&tutorial=0&pov=1&povAt=odp&demo=1`);
  console.log(
    'mobile hud',
    await evaluate(
      `JSON.stringify({ touch: getComputedStyle(document.querySelector('.pov-touch')).display, stick: getComputedStyle(document.querySelector('.pov-stick')).display })`,
    ),
  );
  await shot('pov-390-odp-touch');
}
