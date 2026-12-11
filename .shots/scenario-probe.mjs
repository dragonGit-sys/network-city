export default async function ({ send, evaluate, size, sleep, BASE }) {
  const mode = process.env.PROBE ?? 'plain';
  if (mode.includes('script')) {
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: 'window.__errs=[];const ce=console.error;console.error=(...a)=>{__errs.push("ce "+a.map(String).join(" "));ce(...a)};',
    });
  }
  if (mode.includes('size')) await size(1280, 800, false);
  await send('Page.navigate', { url: `${BASE}?quality=low` });
  for (let i = 0; i < 6; i += 1) {
    await sleep(5000);
    const s = await evaluate(`JSON.stringify({ jw: Boolean(window.__jw?.game), loading: document.getElementById('loading')?.className ?? null, errs: window.__errs })`).catch((e) => `ERR ${e.message}`);
    console.log(`${mode} t${(i + 1) * 5}:`, s);
  }
}
