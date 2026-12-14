export default async function ({ size, open, shot, evaluate, BASE }) {
  await size(1280, 800, false);
  await open(`${BASE}?quality=low&autostart=1&tutorial=0&pov=1&povAt=odp&povView=third&demo=1`);
  console.log('desktop', await evaluate(`JSON.stringify(__jw.pov.position)`));
  await shot('pov-final-1280-odp-third');

  await open(`${BASE}?quality=low&autostart=1&tutorial=0&pov=1&povAt=odp&povView=first&demo=1`);
  console.log('first', await evaluate(`JSON.stringify(__jw.pov.position)`));
  await shot('pov-final-1280-odp-first');

  await size(390, 844, true);
  await open(`${BASE}?quality=low&autostart=1&tutorial=0&pov=1&povAt=odp&povView=third&demo=1`);
  await shot('pov-final-390-odp');
}
