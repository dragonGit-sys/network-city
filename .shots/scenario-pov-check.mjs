export default async function ({ size, open, shot, evaluate, BASE }) {
  await size(390, 844, true);
  await open(`${BASE}?quality=low&autostart=1&tutorial=0&pov=1&povAt=odp&povView=third&demo=1`);
  console.log(
    'mobile',
    await evaluate(
      `JSON.stringify({
        active: __jw.pov?.isActive(),
        view: __jw.pov?.getView(),
        hud: !document.getElementById('pov-hud')?.hidden,
        touch: getComputedStyle(document.querySelector('.pov-touch')).display,
        panel: Boolean(document.querySelector('.panel:not([hidden])'))
      })`,
    ),
  );
  await shot('pov-390-odp');

  await size(1280, 800, false);
  await open(`${BASE}?quality=low&autostart=1&tutorial=0&pov=1&povAt=pop&povView=third`);
  const before = await evaluate(
    `JSON.stringify({ active: __jw.pov.isActive(), rig: __jw.rig.enabled, cls: document.getElementById('app').className })`,
  );
  await evaluate(`__jw.pov.exit({ instant: true }); true`);
  await evaluate(`__jw.viewport.render(__jw.rig.cur.target, { dist: __jw.rig.cur.dist }); true`);
  const after = await evaluate(
    `JSON.stringify({
      active: __jw.pov.isActive(),
      rig: __jw.rig.enabled,
      cls: document.getElementById('app').className,
      hudHidden: document.getElementById('pov-hud').hidden,
      camera: __jw.viewport.getCameraMode(),
      target: { x: __jw.rig.cur.target.x, z: __jw.rig.cur.target.z }
    })`,
  );
  console.log('exit before', before);
  console.log('exit after', after);
  await shot('pov-exit-topdown');
}
