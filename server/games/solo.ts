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
export type BlackjackHand = {
  cards: Card[];
  bet: number;
  done: boolean;
  result: string;
  payout: number;
};
export type Blackjack = {
  player: Card[];
  dealer: Card[];
  deck: Card[];
  bet: number;
  active: boolean;
  result: string;
  payout: number;
  hands?: BlackjackHand[];
  currentHand?: number;
  split?: boolean;
};
function hands(g: Blackjack): BlackjackHand[] {
  return (g.hands ??= [
    {
      cards: g.player,
      bet: g.bet,
      done: !g.active,
      result: g.result,
      payout: g.payout,
    },
  ]);
}
function current(g: Blackjack) {
  return hands(g)[g.currentHand ?? 0];
}
const value = (c: Card) => (c.rank === 14 ? 11 : Math.min(10, c.rank));
function sync(g: Blackjack) {
  g.player = current(g).cards;
  g.bet = hands(g).reduce((sum, h) => sum + h.bet, 0);
}
export function canSplit(g: Blackjack) {
  const h = current(g);
  return (
    g.active &&
    !g.split &&
    h.cards.length === 2 &&
    value(h.cards[0]) === value(h.cards[1])
  );
}
export function blackjackCost(
  g: Blackjack,
  action: "hit" | "stand" | "double" | "split",
) {
  if (!g.active) throw new Error("Раздача завершена");
  const h = current(g);
  if (action === "split" && !canSplit(g))
    throw new Error("Разделить можно только начальную пару равной стоимости");
  if (action === "double" && h.cards.length !== 2)
    throw new Error("Удвоение доступно только первым действием руки");
  return action === "double" || action === "split" ? h.bet : 0;
}
function finish(g: Blackjack) {
  if (hands(g).some((h) => score(h.cards) <= 21))
    while (score(g.dealer) < 17) g.dealer.push(g.deck.pop()!);
  const d = score(g.dealer);
  for (const h of hands(g)) {
    const p = score(h.cards);
    h.done = true;
    h.payout = p > 21 ? 0 : d > 21 || p > d ? h.bet * 2 : p === d ? h.bet : 0;
    h.result =
      p > 21
        ? "Перебор"
        : h.payout > h.bet
          ? "Победа"
          : h.payout === h.bet
            ? "Ничья"
            : "Дилер победил";
  }
  g.active = false;
  g.payout = hands(g).reduce((s, h) => s + h.payout, 0);
  g.result = g.split ? "Обе руки разыграны" : current(g).result;
  sync(g);
}
function advance(g: Blackjack) {
  const next = hands(g).findIndex((h) => !h.done);
  if (next === -1) finish(g);
  else {
    g.currentHand = next;
    sync(g);
  }
}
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
  hands(g);
  return g;
}
export function blackjackAction(
  g: Blackjack,
  action: "hit" | "stand" | "double" | "split",
): void {
  blackjackCost(g, action);
  const h = current(g);
  if (action === "split") {
    g.split = true;
    const aces = h.cards[0].rank === 14;
    g.hands = h.cards.map((c) => ({
      cards: [c, g.deck.pop()!],
      bet: h.bet,
      done: false,
      result: "",
      payout: 0,
    }));
    for (const hand of g.hands) hand.done = aces || score(hand.cards) === 21;
    advance(g);
    return;
  }
  if (action === "double") h.bet *= 2;
  if (action !== "stand") h.cards.push(g.deck.pop()!);
  h.done = action !== "hit" || score(h.cards) >= 21;
  if (score(h.cards) > 21) h.result = "Перебор";
  sync(g);
  if (h.done) advance(g);
}
export function blackjackView(id: string, g: Blackjack): BJView {
  const hs = hands(g);
  return {
    id,
    player: current(g).cards,
    dealer: g.active ? [g.dealer[0], null] : g.dealer,
    bet: g.bet,
    active: g.active,
    result: g.result,
    payout: g.payout,
    canDouble: g.active && current(g).cards.length === 2,
    canSplit: canSplit(g),
    total: score(current(g).cards),
    hands: hs.map((h) => ({ ...h, total: score(h.cards) })),
    currentHand: g.currentHand ?? 0,
    dealerTotal: score(g.active ? [g.dealer[0]] : g.dealer),
    cardsRemaining: g.deck.length,
    decks: 6,
    actionBet: current(g).bet,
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
