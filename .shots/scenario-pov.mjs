// Uji tampilan POV Teknisi (Fase 1). Satu tangkapan per muat halaman karena
// loop render otomatis berhenti setelah frame pertama di Chrome headless.
export default async function ({ size, open, shot, evaluate, BASE }) {
  const inspect = () =>
    evaluate(
      `JSON.stringify({ active: __jw.pov?.isActive(), phase: __jw.pov?.getPhase(), view: __jw.pov?.getView(), pos: __jw.pov?.position })`,
    );

  await size(1280, 800, false);
  await open(`${BASE}?quality=low&autostart=1&tutorial=0&pov=1&povAt=pop&povView=third`);
  console.log('POP third', await inspect());
  await shot('pov-1280-pop-third');

  await open(`${BASE}?quality=low&autostart=1&tutorial=0&pov=1&povAt=pop&povView=first`);
  console.log('POP first', await inspect());
  await shot('pov-1280-pop-first');

  await open(`${BASE}?quality=low&autostart=1&tutorial=0&pov=1&povAt=odp&povView=third&demo=1`);
  console.log('ODP third', await inspect());
  await shot('pov-1280-odp-third');

  await open(`${BASE}?quality=low&autostart=1&tutorial=0&pov=1&povAt=odp&povView=first&demo=1`);
  console.log('ODP first', await inspect());
  await shot('pov-1280-odp-first');

  await size(390, 844, true);
  await open(`${BASE}?quality=low&autostart=1&tutorial=0&pov=1&povAt=pop&povView=third`);
  console.log('mobile third', await inspect());
  await shot('pov-390-pop-third');
}
