// SVG gauge rings for the panel; widgets hand over their values and these return the ring markup.

export function ringSvg(pct, elapsed) {
  const r = 42, c = 2 * Math.PI * r;
  const off = c * (1 - Math.max(0, Math.min(100, pct)) / 100);
  let tick = '';
  if (elapsed != null) {
    const a = elapsed * 2 * Math.PI;
    const p = (rad) => [50 + Math.cos(a) * rad, 50 + Math.sin(a) * rad].map((v) => v.toFixed(1));
    const [x1, y1] = p(35), [x2, y2] = p(49);
    const points = `x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"`;
    tick = `<line class="pace-outline" ${points}/><line class="pace" ${points}/>`;
  }
  return `<svg viewBox="0 0 100 100"><circle class="bg" cx="50" cy="50" r="${r}"/>` +
    `<circle class="fg" cx="50" cy="50" r="${r}" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}"/>${tick}</svg>`;
}

// Concentric outer/inner rings with individual pace markers; SVG is rotated -90deg by CSS so 0 is 12 o'clock.
export function dualRingSvg(pct1, el1, col1, pct2, el2, col2) {
  const layer = (r, pct, el, cls, style, t1, t2) => {
    const c = 2 * Math.PI * r;
    const off = c * (1 - Math.max(0, Math.min(100, pct)) / 100);
    let tick = '';
    if (el != null) {
      const a = el * 2 * Math.PI;
      const pt = (rad) => [50 + Math.cos(a) * rad, 50 + Math.sin(a) * rad].map((v) => v.toFixed(1));
      const [x1, y1] = pt(t1), [x2, y2] = pt(t2);
      const pts = `x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"`;
      tick = `<line class="pace-outline" ${pts}/><line class="pace" ${pts}/>`;
    }
    return `<circle class="bg ${cls}" cx="50" cy="50" r="${r}"/>` +
      `<circle class="fg ${cls}" cx="50" cy="50" r="${r}" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}" style="${style}"/>${tick}`;
  };
  // Each pace marker stays on its own ring's track (stroke 7: outer 39.5-46.5, inner 27.5-34.5).
  return `<svg viewBox="0 0 100 100">${layer(43, pct1, el1, 'qr-out', `stroke:${col1}`, 39.5, 47)}${layer(31, pct2, el2, 'qr-in', `stroke:${col2}`, 27.5, 35)}</svg>`;
}
