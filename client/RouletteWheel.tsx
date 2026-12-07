import { memo, useEffect, useRef } from "react";
import type { RouletteState } from "../shared/types";
import { rouletteColor, WHEEL_ORDER } from "../shared/roulette";
const STEP = 360 / 37;
function point(radius: number, angle: number) {
  const a = ((angle - 90) * Math.PI) / 180;
  return [170 + radius * Math.cos(a), 170 + radius * Math.sin(a)];
}
function sector(index: number) {
  const a = point(141, index * STEP - STEP / 2),
    b = point(141, index * STEP + STEP / 2),
    c = point(100, index * STEP + STEP / 2),
    d = point(100, index * STEP - STEP / 2);
  return `M ${a[0]} ${a[1]} A 141 141 0 0 1 ${b[0]} ${b[1]} L ${c[0]} ${c[1]} A 100 100 0 0 0 ${d[0]} ${d[1]} Z`;
}
const angleFor = (n: number) => -WHEEL_ORDER.indexOf(n) * STEP;
type Props = {
  round: RouletteState["round"] | undefined;
  previous: number;
  getTime: () => number;
};
export const RouletteWheel = memo(function RouletteWheel({
  round,
  previous,
  getTime,
}: Props) {
  const wheel = useRef<HTMLDivElement>(null),
    orbit = useRef<HTMLDivElement>(null),
    ball = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const disc = wheel.current,
      ring = orbit.current,
      dot = ball.current;
    if (!disc || !ring || !dot) return;
    const animations: Animation[] = [];
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (round && round.landing !== null && round.phase !== "betting") {
      const start = angleFor(previous),
        target = angleFor(round.landing),
        final = start - 360 * 5 - ((start - target + 360) % 360);
      disc.style.transform = `rotate(${target}deg)`;
      ring.style.transform = "rotate(0deg)";
      dot.style.top = "14.8%";
      if (!reduced && getTime() < round.revealAt) {
        const duration = round.revealAt - round.closesAt;
        const elapsed = Math.max(0, getTime() - round.closesAt);
        const motion = disc.animate(
          [
            { transform: `rotate(${start}deg)` },
            { transform: `rotate(${final}deg)` },
          ],
          { duration, easing: "cubic-bezier(.16,.54,.12,1)", fill: "forwards" },
        );
        const ballMotion = ring.animate(
          [{ transform: "rotate(-35deg)" }, { transform: "rotate(2160deg)" }],
          { duration, easing: "cubic-bezier(.1,.45,.12,1)", fill: "forwards" },
        );
        const drop = dot.animate(
          [
            { top: "5.4%" },
            { offset: 0.65, top: "5.4%" },
            { offset: 0.86, top: "12.3%" },
            { top: "14.8%" },
          ],
          { duration, easing: "ease-in-out", fill: "forwards" },
        );
        for (const animation of [motion, ballMotion, drop]) {
          animation.currentTime = elapsed;
          animations.push(animation);
        }
      }
    } else {
      disc.style.transform = `rotate(${angleFor(previous)}deg)`;
      ring.style.transform = "rotate(0deg)";
      dot.style.top = "14.8%";
    }
    return () => animations.forEach((a) => a.cancel());
  }, [
    round?.id,
    round?.phase,
    round?.landing,
    round?.closesAt,
    round?.revealAt,
    previous,
    getTime,
  ]);
  return (
    <div className="premium-wheel" aria-hidden="true">
      <div className="wheel-shadow" />
      <div className="wheel-pointer" />
      <div className="wheel-disc" ref={wheel}>
        <svg viewBox="0 0 340 340">
          <defs>
            <radialGradient id="wood">
              <stop stopColor="#60472e" />
              <stop offset=".7" stopColor="#352b21" />
              <stop offset="1" stopColor="#171916" />
            </radialGradient>
            <radialGradient id="bowl">
              <stop stopColor="#577555" />
              <stop offset=".25" stopColor="#273e31" />
              <stop offset=".9" stopColor="#152820" />
              <stop offset="1" stopColor="#b69b61" />
            </radialGradient>
            <linearGradient id="brass" x2="1" y2="1">
              <stop stopColor="#f0d7a1" />
              <stop offset=".45" stopColor="#9b7b45" />
              <stop offset=".7" stopColor="#d9bd7a" />
              <stop offset="1" stopColor="#6b5130" />
            </linearGradient>
          </defs>
          <circle
            cx="170"
            cy="170"
            r="166"
            fill="url(#wood)"
            stroke="#866b43"
            strokeWidth="2"
          />
          <circle
            cx="170"
            cy="170"
            r="158"
            fill="none"
            stroke="url(#brass)"
            strokeWidth="3"
          />
          <circle
            cx="170"
            cy="170"
            r="149"
            fill="#17201b"
            stroke="#887248"
            strokeWidth="1"
          />
          {WHEEL_ORDER.map((n, i) => {
            const [x, y] = point(124, i * STEP);
            return (
              <g key={n}>
                <path
                  d={sector(i)}
                  fill={
                    n === 0
                      ? "#37775a"
                      : rouletteColor(n) === "red"
                        ? "#9b3b3e"
                        : "#19251f"
                  }
                  stroke="#b59d65"
                  strokeWidth=".65"
                />
                <text
                  x={x}
                  y={y}
                  textAnchor="middle"
                  dominantBaseline="central"
                  transform={`rotate(${i * STEP},${x},${y})`}
                  fill="#eee5c9"
                  fontSize="10"
                  fontFamily="Georgia,serif"
                >
                  {n}
                </text>
              </g>
            );
          })}
          <circle
            cx="170"
            cy="170"
            r="99"
            fill="url(#bowl)"
            stroke="url(#brass)"
            strokeWidth="2"
          />
          <circle cx="170" cy="170" r="87" fill="none" stroke="#bb9f6540" />
          <circle cx="170" cy="170" r="64" fill="none" stroke="#bb9f6528" />
          <path
            d="M170 100V240M100 170H240"
            stroke="url(#brass)"
            strokeWidth="7"
            strokeLinecap="round"
          />
          <circle
            cx="170"
            cy="170"
            r="23"
            fill="url(#wood)"
            stroke="url(#brass)"
            strokeWidth="3"
          />
          <circle cx="170" cy="170" r="9" fill="url(#brass)" />
          {[0, 90, 180, 270].map((a) => {
            const [x, y] = point(70, a);
            return (
              <circle
                key={a}
                cx={x}
                cy={y}
                r="8"
                fill="url(#brass)"
                stroke="#e9d29b"
                strokeWidth=".6"
              />
            );
          })}
        </svg>
      </div>
      <div className="ball-orbit" ref={orbit}>
        <div className="roulette-ball" ref={ball} />
      </div>
      <div className="wheel-caption">SINGLE ZERO · EUROPEAN</div>
    </div>
  );
});
