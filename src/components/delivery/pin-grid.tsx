import type { Point } from "./destination";
import styles from "./pin-grid.module.css";

export function validPoint(point: Point) {
  const valid = (value: string, limit: number) =>
    /^-?[0-9]{1,3}(?:\.[0-9]{1,6})?$/.test(value) && Math.abs(Number(value)) <= limit;
  return valid(point.latitude, 90) && valid(point.longitude, 180);
}

// A local north-up coordinate grid. Each of the 10 × 6 squares spans about 20 m.
export function PinGrid({ en, origin, point, onMove }: {
  en: boolean; origin: Point; point: Point; onMove: (point: Point) => void;
}) {
  const latitude = Number(origin.latitude);
  const longitude = Number(origin.longitude);
  const scale = 111320;
  const east = scale * Math.cos(latitude * Math.PI / 180);
  if (east < 1) return null;
  const x = (Number(point.longitude) - longitude) * east;
  const y = (latitude - Number(point.latitude)) * scale;

  function move(horizontal: number, vertical: number) {
    const x = Math.max(-100, Math.min(100, horizontal));
    const y = Math.max(-60, Math.min(60, vertical));
    const point = {
      latitude: (latitude - y / scale).toFixed(6),
      longitude: (longitude + x / east).toFixed(6),
    };
    if (!validPoint(point)) return;
    onMove(point);
  }

  return <figure>
    <button type="button" className={styles.grid} aria-label={en ? "Move pin" : "تحريك الدبوس"}
      onClick={event => {
        if (!event.detail) return move(0, 0);
        const box = event.currentTarget.getBoundingClientRect();
        move(((event.clientX - box.left) / box.width - 0.5) * 200, ((event.clientY - box.top) / box.height - 0.5) * 120);
      }}
      onKeyDown={event => {
        if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
        event.preventDefault();
        move(x + Number(event.key === "ArrowRight") - Number(event.key === "ArrowLeft"),
          y + Number(event.key === "ArrowDown") - Number(event.key === "ArrowUp"));
      }}>
      <span aria-hidden="true">↑ {en ? "N" : "ش"}</span>
      <i aria-hidden="true" style={{ left: (50 + x / 2) + "%", top: (50 + y * 100 / 120) + "%" }} />
    </button>
    <figcaption>{en ? "Tap the grid or use arrow keys to adjust the pin. Each square is about 20 m." :
      "اضغط على الشبكة أو استخدم مفاتيح الأسهم لتحريك الدبوس. طول ضلع المربع نحو ٢٠ مترًا."}</figcaption>
  </figure>;
}
