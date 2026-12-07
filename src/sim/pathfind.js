class MinHeap {
  constructor() {
    this.items = [];
  }

  get size() {
    return this.items.length;
  }

  push(id, priority) {
    const items = this.items;
    items.push({ id, priority });
    let i = items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (items[parent].priority <= items[i].priority) break;
      [items[parent], items[i]] = [items[i], items[parent]];
      i = parent;
    }
  }

  pop() {
    const items = this.items;
    const top = items[0];
    const last = items.pop();
    if (items.length && last) {
      items[0] = last;
      let i = 0;
      for (;;) {
        const left = i * 2 + 1;
        const right = left + 1;
        let smallest = i;
        if (left < items.length && items[left].priority < items[smallest].priority) smallest = left;
        if (right < items.length && items[right].priority < items[smallest].priority) smallest = right;
        if (smallest === i) break;
        [items[smallest], items[i]] = [items[i], items[smallest]];
        i = smallest;
      }
    }
    return top.id;
  }
}

export function findPath(graph, startId, goalId) {
  if (startId === goalId) return [startId];
  const nodes = graph.nodes;
  const goal = nodes[goalId];
  if (!goal) return null;

  const heuristic = (id) => Math.hypot(nodes[id].x - goal.x, nodes[id].z - goal.z);

  const open = new MinHeap();
  const gScore = new Map([[startId, 0]]);
  const cameFrom = new Map();
  const closed = new Set();
  open.push(startId, heuristic(startId));

  while (open.size) {
    const current = open.pop();
    if (current === goalId) {
      const path = [current];
      let cursor = current;
      while (cameFrom.has(cursor)) {
        cursor = cameFrom.get(cursor);
        path.push(cursor);
      }
      return path.reverse();
    }
    if (closed.has(current)) continue;
    closed.add(current);

    const currentScore = gScore.get(current) ?? Infinity;
    for (const edge of nodes[current].adj) {
      if (closed.has(edge.to)) continue;
      const tentative = currentScore + edge.cost;
      if (tentative < (gScore.get(edge.to) ?? Infinity)) {
        gScore.set(edge.to, tentative);
        cameFrom.set(edge.to, current);
        open.push(edge.to, tentative + heuristic(edge.to));
      }
    }
  }
  return null;
}

/** Ubah id node jadi titik world, buang titik yang praktis segaris. */
export function pathToPoints(graph, ids) {
  const raw = ids.map((id) => ({ x: graph.nodes[id].x, z: graph.nodes[id].z }));
  if (raw.length <= 2) return raw;
  const out = [raw[0]];
  for (let i = 1; i < raw.length - 1; i += 1) {
    const a = out[out.length - 1];
    const b = raw[i];
    const c = raw[i + 1];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const bcx = c.x - b.x;
    const bcz = c.z - b.z;
    const cross = abx * bcz - abz * bcx;
    const len = Math.hypot(abx, abz) * Math.hypot(bcx, bcz) || 1;
    if (Math.abs(cross / len) > 0.12) out.push(b);
  }
  out.push(raw[raw.length - 1]);
  return out;
}
