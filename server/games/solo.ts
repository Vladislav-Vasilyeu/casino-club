import {
  RED_NUMBERS,
  coveredNumbers,
  betMultiplier,
  rouletteColor,
} from "../../shared/roulette.js";
import { randomInt } from "node:crypto";
import type {
  BJView,
  Card,
  RouletteBet,
  RouletteResult,
} from "../../shared/types.js";
import { deck, score } from "./cards.js";
export type Blackjack = {
  player: Card[];
  dealer: Card[];
  deck: Card[];
  bet: number;
  active: boolean;
  result: string;
  payout: number;
};
export function newBlackjack(bet: number, shoe = deck(6)): Blackjack {
  const g: Blackjack = {
    player: [shoe.pop()!, shoe.pop()!],
    dealer: [shoe.pop()!, shoe.pop()!],
    deck: shoe,
    bet,
    active: true,
    result: "",
    payout: 0,
  };
  const p = score(g.player),
    d = score(g.dealer);
  if (p === 21 || d === 21) {
    g.active = false;
    g.payout = p === 21 ? (d === 21 ? bet : bet * 2.5) : 0;
    g.result =
      p === 21 ? (d === 21 ? "Ничья" : "Blackjack!") : "Blackjack у дилера";
  }
  return g;
}
export function blackjackAction(
  g: Blackjack,
  action: "hit" | "stand" | "double",
): void {
  if (!g.active) throw new Error("Раздача завершена");
  if (action === "double") {
    if (g.player.length !== 2)
      throw new Error("Удвоение доступно только первым действием");
    g.bet *= 2;
  }
  if (action !== "stand") g.player.push(g.deck.pop()!);
  if (score(g.player) > 21) {
    g.active = false;
    g.result = "Перебор";
    return;
  }
  if (action === "hit" && score(g.player) < 21) return;
  while (score(g.dealer) < 17) g.dealer.push(g.deck.pop()!);
  const p = score(g.player),
    d = score(g.dealer);
  g.active = false;
  g.payout = d > 21 || p > d ? g.bet * 2 : p === d ? g.bet : 0;
  g.result =
    g.payout === g.bet * 2
      ? "Вы победили"
      : g.payout === g.bet
        ? "Ничья"
        : "Дилер победил";
}
export function blackjackView(id: string, g: Blackjack): BJView {
  return {
    id,
    player: g.player,
    dealer: g.active ? [g.dealer[0], null] : g.dealer,
    bet: g.bet,
    active: g.active,
    result: g.result,
    payout: g.payout,
    canDouble: g.active && g.player.length === 2,
    total: score(g.player),
  };
}
export const RED = RED_NUMBERS;
export function roulette(
  bets: RouletteBet[],
  number = randomInt(37),
): RouletteResult {
  const payout = bets.reduce(
    (total, bet) =>
      total +
      (coveredNumbers(bet).includes(number)
        ? bet.amount * betMultiplier(bet.type)
        : 0),
    0,
  );
  return {
    number,
    color: rouletteColor(number),
    payout,
    stake: bets.reduce((s, b) => s + b.amount, 0),
  };
}
export const SLOT_MULTIPLIERS = [3, 5, 10, 20, 40, 100];
export function slots(
  stake: number,
  reels = [randomInt(6), randomInt(6), randomInt(6)],
) {
  return {
    reels,
    stake,
    payout: reels.every((x) => x === reels[0])
      ? stake * SLOT_MULTIPLIERS[reels[0]]
      : 0,
  };
}
