import { randomUUID } from "node:crypto";
import type { Card, PokerView } from "../../shared/types.js";
import { compare, deck, evaluate, handNames } from "./cards.js";
export type Player = {
  presenceUntil?: number;
  id: string;
  name: string;
  seat: number;
  stack: number;
  bet: number;
  total: number;
  cards: Card[];
  folded: boolean;
  acted: boolean;
  facedBet: number;
  leaving: boolean;
  status: string;
  initial: number;
};
export type Table = {
  ownerId?: string;
  inviteCode?: string;
  members?: string[];
  id: string;
  name: string;
  small: number;
  big: number;
  version: number;
  phase: string;
  players: Player[];
  board: Card[];
  deck: Card[];
  dealer: number;
  turn: string | null;
  deadline: number | null;
  currentBet: number;
  lastRaise: number;
  result: string;
  handId: string | null;
};
export const live = (t: Table) =>
  ["preflop", "flop", "turn", "river"].includes(t.phase);
export function newTable(id: string, small: number, big: number): Table {
  return {
    id,
    name:
      big === 20
        ? "Зеленый стол"
        : big === 100
          ? "Золотой стол"
          : "Высшая лига",
    small,
    big,
    version: 0,
    phase: "waiting",
    players: [],
    board: [],
    deck: [],
    dealer: -1,
    turn: null,
    deadline: null,
    currentBet: 0,
    lastRaise: big,
    result: "Ожидаем игроков",
    handId: null,
  };
}
function after(
  t: Table,
  seat: number,
  predicate: (p: Player) => boolean,
): Player | undefined {
  return [...t.players]
    .sort(
      (a, b) => ((a.seat - seat + 6) % 6 || 6) - ((b.seat - seat + 6) % 6 || 6),
    )
    .find(predicate);
}
function put(p: Player, amount: number) {
  const n = Math.min(p.stack, amount);
  p.stack -= n;
  p.bet += n;
  p.total += n;
}
function turn(t: Table, p: Player | undefined, now: number) {
  t.turn = p?.id ?? null;
  t.deadline = p ? now + 30_000 : null;
}
export function start(t: Table, now = Date.now()) {
  if (live(t) || t.players.length < 2) throw new Error("Недостаточно игроков");
  if (t.players.some((p) => p.stack < t.big))
    throw new Error("Недостаточно фишек за столом");
  t.phase = "preflop";
  t.handId = randomUUID();
  t.deck = deck();
  t.board = [];
  t.result = "";
  t.currentBet = t.big;
  t.lastRaise = t.big;
  t.dealer = after(t, t.dealer, () => true)!.seat;
  for (const p of t.players)
    Object.assign(p, {
      initial: p.stack,
      bet: 0,
      total: 0,
      cards: [t.deck.pop()!, t.deck.pop()!],
      folded: false,
      acted: false,
      facedBet: 0,
      status: "",
    });
  const sb =
    t.players.length === 2
      ? t.players.find((p) => p.seat === t.dealer)!
      : after(t, t.dealer, () => true)!;
  const bb = after(t, sb.seat, () => true)!;
  put(sb, t.small);
  put(bb, t.big);
  sb.status = "Малый блайнд";
  bb.status = "Большой блайнд";
  turn(
    t,
    after(t, bb.seat, (p) => p.stack > 0),
    now,
  );
  t.version++;
}
export function distribute(t: Table): string {
  const levels = [
    ...new Set(t.players.map((p) => p.total).filter((x) => x > 0)),
  ].sort((a, b) => a - b);
  const gains = new Map<string, number>();
  let previous = 0;
  for (const level of levels) {
    const contributors = t.players.filter((p) => p.total >= level);
    const amount = (level - previous) * contributors.length;
    previous = level;
    const eligible = contributors.filter((p) => !p.folded);
    // A lone contributor receives an uncalled bet back, even if they folded.
    const candidates = eligible.length ? eligible : contributors;
    let winners: Player[] = [];
    let best: number[] = [-1];
    for (const p of candidates) {
      const value =
        candidates.length === 1 ? [0] : evaluate([...p.cards, ...t.board]);
      const c = compare(value, best);
      if (c > 0) {
        best = value;
        winners = [p];
      } else if (c === 0) winners.push(p);
    }
    winners.sort(
      (a, b) =>
        ((a.seat - t.dealer + 6) % 6 || 6) - ((b.seat - t.dealer + 6) % 6 || 6),
    );
    const base = Math.floor(amount / winners.length);
    let remainder = amount % winners.length;
    for (const p of winners) {
      const n = base + (remainder-- > 0 ? 1 : 0);
      p.stack += n;
      gains.set(p.id, (gains.get(p.id) ?? 0) + n);
    }
  }
  return [...gains]
    .map(([id, n]) => `${t.players.find((p) => p.id === id)!.name}: +${n}`)
    .join(" · ");
}
function finish(t: Table, now: number) {
  t.result = distribute(t);
  t.phase = "showdown";
  t.turn = null;
  t.deadline = now + 6000;
  for (const p of t.players) {
    p.status = p.folded
      ? "Пас"
      : t.board.length === 5
        ? handNames[evaluate([...p.cards, ...t.board])[0]]
        : "Победа";
    p.bet = 0;
  }
  t.currentBet = 0;
}
function progress(t: Table, seat: number, now: number) {
  if (t.players.filter((p) => !p.folded).length === 1) {
    finish(t, now);
    return;
  }
  const withChips = t.players.filter((p) => !p.folded && p.stack > 0);
  if (withChips.length <= 1 && withChips.every((p) => p.bet >= t.currentBet)) {
    while (t.board.length < 5) t.board.push(t.deck.pop()!);
    finish(t, now);
    return;
  }
  const pending = t.players.filter(
    (p) => !p.folded && p.stack > 0 && (!p.acted || p.bet < t.currentBet),
  );
  if (pending.length) {
    turn(
      t,
      after(t, seat, (p) => pending.includes(p)),
      now,
    );
    return;
  }
  if (t.phase === "river") {
    finish(t, now);
    return;
  }
  const playing = t.players.filter((p) => !p.folded && p.stack > 0);
  if (playing.length <= 1) {
    while (t.board.length < 5) t.board.push(t.deck.pop()!);
    finish(t, now);
    return;
  }
  t.deck.pop(); // burn
  if (t.phase === "preflop") {
    t.board.push(t.deck.pop()!, t.deck.pop()!, t.deck.pop()!);
    t.phase = "flop";
  } else {
    t.board.push(t.deck.pop()!);
    t.phase = t.phase === "flop" ? "turn" : "river";
  }
  t.currentBet = 0;
  t.lastRaise = t.big;
  for (const p of t.players) {
    p.bet = 0;
    p.acted = false;
    p.facedBet = 0;
  }
  turn(
    t,
    after(t, t.dealer, (p) => !p.folded && p.stack > 0),
    now,
  );
}
export function canRaise(t: Table, p: Player) {
  return !p.acted || t.currentBet - p.facedBet >= t.lastRaise;
}
export function action(
  t: Table,
  id: string,
  kind: "fold" | "check" | "call" | "raise",
  raiseTo?: number,
  now = Date.now(),
) {
  if (!live(t) || t.turn !== id) throw new Error("Сейчас ход другого игрока");
  const p = t.players.find((x) => x.id === id)!;
  if (kind === "fold") {
    p.folded = true;
    p.status = "Пас";
  }
  if (kind === "check") {
    if (p.bet !== t.currentBet) throw new Error("Нужно уравнять ставку");
    p.status = "Чек";
  }
  if (kind === "call") {
    put(p, t.currentBet - p.bet);
    p.status = p.stack === 0 ? "All-in" : "Колл";
  }
  if (kind === "raise") {
    const max = p.bet + p.stack;
    if (
      !Number.isSafeInteger(raiseTo) ||
      raiseTo! <= t.currentBet ||
      raiseTo! > max ||
      !canRaise(t, p)
    )
      throw new Error("Недопустимое повышение");
    if (raiseTo! < t.currentBet + t.lastRaise && raiseTo !== max)
      throw new Error("Повышение меньше минимального");
    const delta = raiseTo! - t.currentBet;
    put(p, raiseTo! - p.bet);
    t.currentBet = raiseTo!;
    if (delta >= t.lastRaise) t.lastRaise = delta;
    p.status = p.stack === 0 ? "All-in" : `Рейз ${raiseTo}`;
  }
  p.acted = true;
  p.facedBet = t.currentBet;
  progress(t, p.seat, now);
  t.version++;
}
export function view(t: Table, id: string): PokerView {
  const me = t.players.find((p) => p.id === id);
  const active = live(t);
  return {
    custom: !!t.ownerId,
    ownerId: t.ownerId ?? null,
    inviteCode: t.inviteCode ?? null,
    inviteUrl: t.inviteCode
      ? `https://t.me/${process.env.BOT_USERNAME || "moneu_casino_bot"}?start=poker_${t.inviteCode}`
      : null,
    id: t.id,
    name: t.name,
    small: t.small,
    big: t.big,
    version: t.version,
    phase: t.phase,
    players: t.players.map((p) => ({
      id: p.id,
      name: p.name,
      seat: p.seat,
      stack: p.stack,
      bet: p.bet,
      total: p.total,
      folded: p.folded,
      leaving: p.leaving,
      status: p.status,
      cards: p.cards.map((c) =>
        p.id === id ||
        (t.phase === "showdown" && !p.folded && t.board.length === 5)
          ? c
          : null,
      ),
    })),
    board: t.board,
    pot: active ? t.players.reduce((s, p) => s + p.total, 0) : 0,
    dealer: t.dealer,
    turn: t.turn,
    deadline: t.deadline,
    currentBet: t.currentBet,
    minRaiseTo: t.currentBet + t.lastRaise,
    maxRaiseTo: me ? me.bet + me.stack : 0,
    canRaise:
      !!me &&
      active &&
      t.turn === id &&
      canRaise(t, me) &&
      me.stack > t.currentBet - me.bet,
    call: me ? Math.max(0, Math.min(me.stack, t.currentBet - me.bet)) : 0,
    result: t.result,
    handId: t.handId,
  };
}
export function recover(t: Table) {
  if (live(t)) {
    for (const p of t.players) {
      p.stack = p.initial;
      p.bet = 0;
      p.total = 0;
      p.cards = [];
    }
    t.phase = "waiting";
    t.turn = null;
    t.deadline = null;
    t.board = [];
    t.result = "Раздача отменена после перезапуска. Стеки восстановлены.";
    t.version++;
  }
}
