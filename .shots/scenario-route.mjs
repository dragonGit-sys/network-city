export default async function ({ size, shot, open, sleep, evaluate, BASE }) {
  await size(1280, 800);
  await open(`${BASE}?quality=low&autostart=1&demo=1`);
  await sleep(1500);
  console.log(await evaluate(`(async () => {
    const b = await import('/src/state/build.js');
    const t = window.__jw.game.topology;
    const old = { ...t, cableGraph: null };
    const out = [];
    for (const [f, to] of [['POP', 'ODC-1'], ['ODC-1', 'ODP-01'], ['ODC-1', 'ODP-02']]) {
      const A = t.nodes.get(f), B = t.nodes.get(to);
      const n = b.roadsideRoute(t, A, A.nodeId, B, B.nodeId);
      const o = b.roadsideRoute(old, A, A.nodeId, B, B.nodeId);
      out.push(f + '>' + to + ': lurus ' + Math.round(Math.hypot(A.x - B.x, A.z - B.z)) + ' m, lama ' + o?.meters + ' m, baru ' + n?.meters + ' m');
    }
    return out.join('\\n');
  })()`));
}
