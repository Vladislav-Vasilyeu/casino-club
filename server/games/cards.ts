import { randomInt } from "node:crypto";
import type { Card } from "../../shared/types.js";
export function deck(copies = 1): Card[] {
  const cards: Card[] = [];
  for (let c = 0; c < copies; c++)
    for (let suit = 0; suit < 4; suit++)
      for (let rank = 2; rank <= 14; rank++) cards.push({ rank, suit });
  for (let i = cards.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}
export function score(cards: Card[]): number {
  let total = cards.reduce(
    (s, c) => s + (c.rank === 14 ? 11 : Math.min(c.rank, 10)),
    0,
  );
  let aces = cards.filter((c) => c.rank === 14).length;
  while (total > 21 && aces-- > 0) total -= 10;
  return total;
}
function five(cards: Card[]): number[] {
  const ranks = cards.map((c) => c.rank).sort((a, b) => b - a);
  const counts = [...new Set(ranks)]
    .map((r) => [ranks.filter((x) => x === r).length, r])
    .sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  const flush = cards.every((c) => c.suit === cards[0].suit);
  const straight =
    new Set(ranks).size === 5
      ? ranks[0] - ranks[4] === 4
        ? ranks[0]
        : ranks.join(",") === "14,5,4,3,2"
          ? 5
          : 0
      : 0;
  if (straight && flush) return [8, straight];
  if (counts[0][0] === 4) return [7, counts[0][1], counts[1][1]];
  if (counts[0][0] === 3 && counts[1][0] === 2)
    return [6, counts[0][1], counts[1][1]];
  if (flush) return [5, ...ranks];
  if (straight) return [4, straight];
  if (counts[0][0] === 3) return [3, ...counts.map((c) => c[1])];
  if (counts[0][0] === 2 && counts[1][0] === 2)
    return [2, ...counts.map((c) => c[1])];
  if (counts[0][0] === 2) return [1, ...counts.map((c) => c[1])];
  return [0, ...ranks];
}
export function compare(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++)
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0);
  return 0;
}
export function evaluate(cards: Card[]): number[] {
  if (cards.length < 5 || cards.length > 7)
    throw new Error("Для оценки нужно 5–7 карт");
  let best: number[] = [-1];
  for (let a = 0; a < cards.length - 4; a++)
    for (let b = a + 1; b < cards.length - 3; b++)
      for (let c = b + 1; c < cards.length - 2; c++)
        for (let d = c + 1; d < cards.length - 1; d++)
          for (let e = d + 1; e < cards.length; e++) {
            const value = five([
              cards[a],
              cards[b],
              cards[c],
              cards[d],
              cards[e],
            ]);
            if (compare(value, best) > 0) best = value;
          }
  return best;
}
export const handNames = [
  "Старшая карта",
  "Пара",
  "Две пары",
  "Тройка",
  "Стрит",
  "Флеш",
  "Фулл-хаус",
  "Каре",
  "Стрит-флеш",
];
