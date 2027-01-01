// The logo: one arrowhead leading two others. The app icon and the logo inside the app share this shape.

const points = [[0, -32], [27, 28], [0, 15], [-27, 28]];
const radius = 6;
const arrows = [[100, 72, 1.1], [54, 138, 0.78], [146, 138, 0.78]];

const round = (value) => +value.toFixed(3);

/** An arrowhead grown by `radius`, which rounds its corners. Its notch stays sharp. */
function arrowhead(place, scale) {
  const edges = points.map(([x, y], index) => {
    const [nextX, nextY] = points[(index + 1) % points.length];
    const length = Math.hypot(nextX - x, nextY - y);
    const [dx, dy] = [(nextX - x) / length, (nextY - y) / length];
    return { from: [x + dy * radius, y - dx * radius], to: [nextX + dy * radius, nextY - dx * radius], dx, dy };
  });
  const r = round(radius * scale);
  let path = "";
  edges.forEach((edge, index) => {
    const before = edges.at(index - 1);
    const turn = before.dx * edge.dy - before.dy * edge.dx;
    if (turn > 0) {
      path += `${index ? "L" : "M"}${place(before.to)}A${r} ${r} 0 0 1 ${place(edge.from)}`;
      return;
    }
    const distance = ((edge.from[0] - before.from[0]) * edge.dy - (edge.from[1] - before.from[1]) * edge.dx) / turn;
    path += `L${place([before.from[0] + before.dx * distance, before.from[1] + before.dy * distance])}`;
  });
  return `${path}Z`;
}

/** The leader and its two followers as SVG paths, centered on (x, y) and `width` wide. */
export function markPaths(x, y, width) {
  const follower = 0.78 * (27 + radius);
  const scale = width / (92 + 2 * follower);
  const middle = (72 - 1.1 * (32 + radius) + 138 + 0.78 * (28 + radius)) / 2;
  return arrows.map(([left, top, size]) =>
    arrowhead(
      ([px, py]) => `${round(x + (left + px * size - 100) * scale)} ${round(y + (top + py * size - middle) * scale)}`,
      size * scale,
    ),
  );
}
