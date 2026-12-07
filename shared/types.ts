export type Card = { rank: number; suit: number };
export type Profile = {
  id: string;
  name: string;
  username?: string | null;
  photo?: string | null;
  balance: number;
  bonusAt: string | null;
  admin: boolean;
  blocked: boolean;
  tableId: string | null;
};
export type LedgerRow = {
  id: string;
  userId?: string;
  amount: number;
  kind: string;
  detail: string;
  createdAt: string;
};
export type BJView = {
  id: string;
  player: Card[];
  dealer: (Card | null)[];
  bet: number;
  active: boolean;
  result: string;
  payout: number;
  canDouble: boolean;
  canSplit: boolean;
  hands: {
    cards: Card[];
    bet: number;
    done: boolean;
    result: string;
    payout: number;
    total: number;
  }[];
  currentHand: number;
  dealerTotal: number;
  cardsRemaining: number;
  decks: number;
  actionBet: number;
  total: number;
};
export type PokerPlayerView = {
  id: string;
  name: string;
  seat: number;
  stack: number;
  bet: number;
  total: number;
  folded: boolean;
  leaving: boolean;
  cards: (Card | null)[];
  status: string;
};
export type PokerView = {
  custom: boolean;
  ownerId: string | null;
  inviteCode: string | null;
  inviteUrl: string | null;
  id: string;
  name: string;
  small: number;
  big: number;
  version: number;
  phase: string;
  players: PokerPlayerView[];
  board: Card[];
  pot: number;
  dealer: number;
  turn: string | null;
  deadline: number | null;
  currentBet: number;
  minRaiseTo: number;
  maxRaiseTo: number;
  canRaise: boolean;
  call: number;
  result: string;
  handId: string | null;
};
export type RouletteBet = {
  type:
    | "number"
    | "red"
    | "black"
    | "even"
    | "odd"
    | "low"
    | "high"
    | "dozen"
    | "column"
    | "split"
    | "corner";
  value?: number;
  numbers?: number[];
  amount: number;
};
export type RouletteResult = {
  number: number;
  color: string;
  payout: number;
  stake: number;
};
export type SlotResult = { reels: number[]; payout: number; stake: number };
export type RouletteState = {
  serverNow: number;
  round: {
    id: string;
    opensAt: number;
    closesAt: number;
    revealAt: number;
    endsAt: number;
    phase: "betting" | "spinning" | "result";
    landing: number | null;
    result: number | null;
  };
  mine: { bets: RouletteBet[]; stake: number; payout: number | null };
  history: { id: string; number: number; revealAt: number }[];
  previousBets: RouletteBet[];
  profile: Profile;
  maintenance: boolean;
};
