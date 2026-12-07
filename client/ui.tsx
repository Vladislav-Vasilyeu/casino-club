import type { Card as CardType } from "../shared/types";
export const suits = ["♣", "♦", "♥", "♠"];
export const rank = (r: number) =>
  r === 14 ? "A" : r === 13 ? "K" : r === 12 ? "Q" : r === 11 ? "J" : String(r);
export function Card({
  card,
  small = false,
  delay = 0,
}: {
  card: CardType | null;
  small?: boolean;
  delay?: number;
}) {
  return (
    <div
      className={`playing-card ${small ? "small" : ""} ${!card ? "back" : card.suit === 1 || card.suit === 2 ? "red" : ""}`}
      style={{ animationDelay: `${delay}ms` }}
      aria-label={
        card ? `${rank(card.rank)} ${suits[card.suit]}` : "Закрытая карта"
      }
    >
      {card ? (
        <>
          <span>
            {rank(card.rank)}
            <i>{suits[card.suit]}</i>
          </span>
          <b>{suits[card.suit]}</b>
          <span className="bottom">
            {rank(card.rank)}
            <i>{suits[card.suit]}</i>
          </span>
        </>
      ) : (
        <span className="back-mark">♠</span>
      )}
    </div>
  );
}
export function Chip({
  value = 100,
  className = "",
}: {
  value?: number;
  className?: string;
}) {
  return (
    <div className={`chip ${className}`}>
      <span>{value}</span>
    </div>
  );
}
export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="empty">{children}</div>;
}
export function Rules({ children }: { children: React.ReactNode }) {
  return (
    <details className="rules">
      <summary>Правила игры и выплаты</summary>
      <div>{children}</div>
    </details>
  );
}
