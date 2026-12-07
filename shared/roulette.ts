import type { RouletteBet } from "./types.js";
export const RED_NUMBERS = new Set([
  1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36,
]);
export const WHEEL_ORDER = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24,
  16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
];
export const rouletteColor = (n: number) =>
  n === 0 ? "green" : RED_NUMBERS.has(n) ? "red" : "black";
export function isSplit(numbers: number[]) {
  if (!numbers.every((n) => Number.isInteger(n) && n >= 0 && n <= 36))
    return false;
  if (numbers.length !== 2 || new Set(numbers).size !== 2) return false;
  const [a, b] = [...numbers].sort((a, b) => a - b);
  return a === 0
    ? b >= 1 && b <= 3
    : b - a === 3 ||
        (b - a === 1 && Math.floor((a - 1) / 3) === Math.floor((b - 1) / 3));
}
export function isCorner(numbers: number[]) {
  if (!numbers.every((n) => Number.isInteger(n) && n >= 0 && n <= 36))
    return false;
  if (numbers.length !== 4 || new Set(numbers).size !== 4) return false;
  const [a, b, c, d] = [...numbers].sort((a, b) => a - b);
  if (a === 0) return b === 1 && c === 2 && d === 3;
  return a % 3 !== 0 && b === a + 1 && c === a + 3 && d === a + 4;
}
export function betKey(b: Pick<RouletteBet, "type" | "value" | "numbers">) {
  return `${b.type}:${b.numbers ? [...b.numbers].sort((a, b) => a - b).join("-") : (b.value ?? "")}`;
}
export function betLabel(b: Pick<RouletteBet, "type" | "value" | "numbers">) {
  if (b.type === "split") return `Ребро ${b.numbers?.join(" / ")}`;
  if (b.type === "corner") return `Угол ${b.numbers?.join(" / ")}`;
  return (
    {
      number: `Число ${b.value}`,
      red: "Красное",
      black: "Черное",
      even: "Четное",
      odd: "Нечетное",
      low: "1–18",
      high: "19–36",
      dozen: `Дюжина ${b.value}`,
      column: `Колонка ${b.value}`,
    } as Record<string, string>
  )[b.type];
}
export function betMultiplier(type: RouletteBet["type"]) {
  return type === "number"
    ? 36
    : type === "split"
      ? 18
      : type === "corner"
        ? 9
        : type === "dozen" || type === "column"
          ? 3
          : 2;
}
export function coveredNumbers(
  b: Pick<RouletteBet, "type" | "value" | "numbers">,
): number[] {
  if (b.type === "number") return b.value === undefined ? [] : [b.value];
  if (b.type === "split" || b.type === "corner") return b.numbers ?? [];
  return Array.from({ length: 36 }, (_, i) => i + 1).filter((n) =>
    b.type === "red"
      ? RED_NUMBERS.has(n)
      : b.type === "black"
        ? !RED_NUMBERS.has(n)
        : b.type === "even"
          ? n % 2 === 0
          : b.type === "odd"
            ? n % 2 === 1
            : b.type === "low"
              ? n <= 18
              : b.type === "high"
                ? n >= 19
                : b.type === "dozen"
                  ? Math.ceil(n / 12) === b.value
                  : ((n - 1) % 3) + 1 === b.value,
  );
}
export type InsideSpot = {
  type: "split" | "corner";
  numbers: number[];
  x: number;
  y: number;
  mobileX: number;
  mobileY: number;
  orientation: "h" | "v" | "corner";
};
export const INSIDE_SPOTS: InsideSpot[] = [];
// Coordinates in the number matrix: desktop 12 columns × 3 rows;
// portrait 3 columns × 12 rows, following the physical betting layout.
for (let col = 0; col < 12; col++) {
  for (let row = 0; row < 3; row++) {
    const n = col * 3 + 3 - row;
    if (col < 11)
      INSIDE_SPOTS.push({
        type: "split",
        numbers: [n, n + 3],
        x: ((col + 1) / 12) * 100,
        y: ((row + 0.5) / 3) * 100,
        mobileX: ((2 - row + 0.5) / 3) * 100,
        mobileY: ((col + 1) / 12) * 100,
        orientation: "v",
      });
    if (row < 2)
      INSIDE_SPOTS.push({
        type: "split",
        numbers: [n - 1, n],
        x: ((col + 0.5) / 12) * 100,
        y: ((row + 1) / 3) * 100,
        mobileX: ((2 - row) / 3) * 100,
        mobileY: ((col + 0.5) / 12) * 100,
        orientation: "h",
      });
    if (col < 11 && row < 2)
      INSIDE_SPOTS.push({
        type: "corner",
        numbers: [n - 1, n, n + 2, n + 3],
        x: ((col + 1) / 12) * 100,
        y: ((row + 1) / 3) * 100,
        mobileX: ((2 - row) / 3) * 100,
        mobileY: ((col + 1) / 12) * 100,
        orientation: "corner",
      });
  }
}
for (let n = 1; n <= 3; n++)
  INSIDE_SPOTS.push({
    type: "split",
    numbers: [0, n],
    x: 0,
    y: ((3 - n + 0.5) / 3) * 100,
    mobileX: ((n - 0.5) / 3) * 100,
    mobileY: 0,
    orientation: "v",
  });
INSIDE_SPOTS.push({
  type: "corner",
  numbers: [0, 1, 2, 3],
  x: 0,
  y: 100,
  mobileX: 0,
  mobileY: 0,
  orientation: "corner",
});
