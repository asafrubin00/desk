// Squarified treemap (Bruls, Huizing and van Wijk, 2000): boxes sized by value, laid out
// so that each is as close to square as the space allows. Pure geometry.

export interface Box<T> {
  x: number;
  y: number;
  w: number;
  h: number;
  data: T;
}

function worst(row: number[], side: number) {
  const s = row.reduce((a, b) => a + b, 0);
  const max = Math.max(...row);
  const min = Math.min(...row);
  return Math.max((side * side * max) / (s * s), (s * s) / (side * side * min));
}

export function squarify<T>(items: { value: number; data: T }[], x: number, y: number, w: number, h: number): Box<T>[] {
  const list = items.filter((i) => i.value > 0).sort((a, b) => b.value - a.value);
  const total = list.reduce((a, i) => a + i.value, 0);
  if (!list.length || w <= 0 || h <= 0 || total <= 0) return [];
  const scale = (w * h) / total;
  const areas = list.map((i) => i.value * scale);
  const out: Box<T>[] = [];
  const rect = { x, y, w, h };
  let row: number[] = [];
  let start = 0;

  const place = () => {
    const s = row.reduce((a, b) => a + b, 0);
    if (rect.w >= rect.h) {
      const width = s / rect.h;
      let yy = rect.y;
      row.forEach((a, k) => {
        const hh = a / width;
        out.push({ x: rect.x, y: yy, w: width, h: hh, data: list[start + k].data });
        yy += hh;
      });
      rect.x += width;
      rect.w -= width;
    } else {
      const height = s / rect.w;
      let xx = rect.x;
      row.forEach((a, k) => {
        const ww = a / height;
        out.push({ x: xx, y: rect.y, w: ww, h: height, data: list[start + k].data });
        xx += ww;
      });
      rect.y += height;
      rect.h -= height;
    }
    start += row.length;
    row = [];
  };

  for (let i = 0; i < areas.length; i++) {
    const side = Math.min(rect.w, rect.h);
    if (!row.length || worst([...row, areas[i]], side) <= worst(row, side)) row.push(areas[i]);
    else {
      place();
      i--;
    }
  }
  if (row.length) place();
  return out;
}
