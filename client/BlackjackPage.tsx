import { useEffect, useRef, useState } from "react";
import { Layers3, Spade, Split, ArrowDown, Coins } from "lucide-react";
import type { BJView, Card as PlayingCard, Profile } from "../shared/types";
import { api, fmt, uid, type Update } from "./api";
import { Card, Rules } from "./ui";

const bets = [10, 20, 50, 100, 200, 500, 1000];
function total(cards: (PlayingCard | null)[]) {
  let value = cards.reduce(
    (s, c) => s + (c ? (c.rank === 14 ? 11 : Math.min(c.rank, 10)) : 0),
    0,
  );
  let aces = cards.filter((c) => c?.rank === 14).length;
  while (value > 21 && aces-- > 0) value -= 10;
  return value;
}
export function BlackjackPage({
  me,
  update,
  notify,
  brand = "Casino Club",
}: {
  me: Profile;
  update: Update;
  notify: (s: string) => void;
  brand?: string;
}) {
  const [game, setGame] = useState<BJView | null>(null);
  const [bet, setBet] = useState(100);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    api<{ game: BJView | null }>("/blackjack")
      .then((d) => {
        if (mounted.current) setGame(d.game);
      })
      .catch((e) => {
        if (mounted.current) notify(e.message);
      })
      .finally(() => {
        if (mounted.current) setLoaded(true);
      });
    return () => {
      mounted.current = false;
    };
  }, [notify]);

  async function present(next: BJView) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setGame(next);
      return;
    }
    const same = game?.id === next.id;
    const split = same && game.hands.length !== next.hands.length;
    let frame: BJView = {
      ...next,
      active: true,
      result: "",
      payout: 0,
      dealer: same ? [...game.dealer] : [null, null],
      hands: next.hands.map((h, i) => ({
        ...h,
        result: "",
        payout: 0,
        cards: same ? (split ? [h.cards[0]] : [...game.hands[i].cards]) : [],
      })),
    };
    const show = async () => {
      if (!mounted.current) return false;
      setGame(structuredClone(frame));
      await new Promise((r) => setTimeout(r, 480));
      return mounted.current;
    };
    if (!same) {
      if (!(await show())) return;
      frame.hands[0].cards.push(next.hands[0].cards[0]);
      if (!(await show())) return;
      frame.dealer[0] = next.dealer[0];
      if (!(await show())) return;
    } else if (split && !(await show())) return;
    for (let h = 0; h < next.hands.length; h++) {
      for (
        let c = frame.hands[h].cards.length;
        c < next.hands[h].cards.length;
        c++
      ) {
        frame.hands[h].cards.push(next.hands[h].cards[c]);
        if (!(await show())) return;
      }
    }
    for (let c = 1; c < next.dealer.length; c++) {
      if (JSON.stringify(frame.dealer[c]) !== JSON.stringify(next.dealer[c])) {
        frame.dealer[c] = next.dealer[c];
        if (!(await show())) return;
      }
    }
    if (mounted.current) setGame(next);
  }
  async function play(action?: string) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      const d = await api<{ game: BJView; profile: Profile }>(
        action ? `/blackjack/${game!.id}` : "/games",
        action
          ? { requestId: uid(), action }
          : { requestId: uid(), kind: "blackjack", bet },
      );
      if (!mounted.current) return;
      await present(d.game);
      if (mounted.current) update(d.profile);
    } catch (e) {
      if (!mounted.current) return;
      notify((e as Error).message);
      try {
        const d = await api<{ game: BJView | null }>("/blackjack");
        if (mounted.current) setGame(d.game);
      } catch {}
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  const active = game?.active;
  return (
    <>
      <div className="page-heading">
        <span className="eyebrow">PRIVATE TABLE · BLACKJACK</span>
        <h1>Искусство двадцати одного</h1>
        <p>Ты, дилер и точный момент остановиться.</p>
      </div>
      <section
        className="felt blackjack-table blackjack-premium"
        aria-busy={busy}
      >
        <div className="bj-table-top">
          <span className="felt-brand">♠ {brand.toUpperCase()}</span>
          <div className="shoe-info">
            <Layers3 size={15} />
            <span>
              6 колод <b>{game?.cardsRemaining ?? 312} / 312 карт</b>
            </span>
          </div>
        </div>
        <div className="card-shoe" aria-label="Шуз с шестью колодами">
          <i />
          <i />
          <i />
          <span>♠</span>
        </div>
        <div className="hand-label">
          ДИЛЕР{" "}
          <b className="score-pill">
            {game ? total(game.dealer) : "—"}
            {game?.dealer.includes(null) ? " + ?" : ""}
          </b>
        </div>
        <div className="card-hand dealer-hand">
          {(game?.dealer ?? [null, null]).map((c, i) => (
            <Card
              key={`${game?.id}-${i}-${c ? `${c.rank}-${c.suit}` : "back"}`}
              card={c}
            />
          ))}
        </div>
        <div className="table-center">
          <span>BLACKJACK PAYS 3 TO 2</span>
          <small>Dealer stands on all 17 · Split pairs</small>
          {game && !active && !busy ? (
            <div
              className={`result-badge ${game.payout > game.bet ? "win" : ""}`}
              role="status"
            >
              {game.result}
              <b>
                {game.payout
                  ? `Возврат ${fmt(game.payout)} фишек`
                  : "Без возврата"}
              </b>
            </div>
          ) : (
            <div className="table-placeholder" role="status">
              {busy
                ? "Раздаем карты…"
                : active
                  ? game.hands.length > 1
                    ? `Твой ход · рука ${game.currentHand + 1}`
                    : "Твой ход"
                  : "Займи место. Вечер начинается."}
            </div>
          )}
        </div>
        <div
          className={`bj-hands ${game?.hands.length === 2 ? "is-split" : ""}`}
        >
          {(
            game?.hands ?? [
              {
                cards: [null, null],
                bet,
                total: 0,
                done: false,
                result: "",
                payout: 0,
              },
            ]
          ).map((h, i) => (
            <div
              key={`${game?.id}-${i}`}
              className={`bj-hand ${active && i === game?.currentHand ? "current" : ""} ${h.done ? "completed" : ""}`}
            >
              <div className="bj-hand-heading">
                <span>
                  {game?.hands.length === 2 ? `РУКА ${i + 1}` : "ТВОЯ РУКА"}
                </span>
                <b
                  className={`score-pill ${total(h.cards) > 21 ? "bust" : ""}`}
                >
                  {h.cards.some(Boolean) ? total(h.cards) : "—"}
                </b>
              </div>
              <div className="card-hand">
                {h.cards.map((c, n) => (
                  <Card key={`${game?.id}-${i}-${n}`} card={c} />
                ))}
              </div>
              <div className="bj-wager">
                <Coins size={13} />
                {fmt(h.bet)}
                <span>
                  {!busy && h.result ? (
                    h.result
                  ) : active && i === game?.currentHand ? (
                    <>
                      <ArrowDown size={12} /> Твой ход
                    </>
                  ) : h.done ? (
                    "Рука завершена"
                  ) : (
                    ""
                  )}
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>
      <section className="panel play-controls bj-controls">
        {active ? (
          <>
            <span className="muted">
              На столе <strong>{fmt(game.bet)}</strong> фишек
              {game.hands.length > 1
                ? ` · играем руку ${game.currentHand + 1} из 2`
                : ""}
            </span>
            <div className="action-row">
              <button
                className="secondary"
                disabled={busy}
                onClick={() => play("hit")}
              >
                Взять карту
              </button>
              <button
                className="primary"
                disabled={busy}
                onClick={() => play("stand")}
              >
                Остановиться
              </button>
              <button
                className="secondary"
                disabled={
                  busy || !game.canDouble || me.balance < game.actionBet
                }
                onClick={() => play("double")}
              >
                Удвоить
              </button>
              <button
                className={`secondary split-action ${game.canSplit ? "available" : ""}`}
                disabled={busy || !game.canSplit || me.balance < game.actionBet}
                onClick={() => play("split")}
              >
                <Split size={16} />
                Сплит · {fmt(game.actionBet)}
              </button>
            </div>
            {game.canSplit ? (
              <p className="muted">
                Пара равной стоимости: добавь такую же ставку и разыграй две
                руки по очереди.
              </p>
            ) : null}
          </>
        ) : (
          <>
            <div className="bet-control">
              <label>
                Твоя ставка <span>{fmt(bet)} фишек</span>
              </label>
              <div className="bet-options">
                {bets.map((n) => (
                  <button
                    key={n}
                    className={n === bet ? "chosen" : ""}
                    disabled={busy}
                    onClick={() => setBet(n)}
                  >
                    {fmt(n)}
                  </button>
                ))}
              </div>
            </div>
            <button
              className="primary play-button"
              disabled={busy || !loaded || me.blocked || me.balance < bet}
              onClick={() => play()}
            >
              {busy ? "Раздаем…" : "Раздать карты"}
              <Spade size={17} />
            </button>
            {me.balance < bet ? (
              <p className="low-balance">
                Недостаточно фишек. Забери ежедневный бонус в профиле.
              </p>
            ) : null}
          </>
        )}
      </section>
      <Rules>
        <p>
          Шесть колод перемешиваются перед каждой раздачей. Счетчик показывает
          оставшиеся карты в текущем шузе. Туз — 1 или 11, картинки — 10. Пока
          карта дилера закрыта, показаны только открытые очки. Дилер
          останавливается на любом 17.
        </p>
        <p>
          Начальный Blackjack оплачивается 3:2, обычная победа — 1:1, ничья
          возвращает ставку. Удвоение на первых двух картах руки: еще одна
          ставка, одна карта и завершение хода.
        </p>
        <p>
          Сплит доступен для двух начальных карт равной стоимости, включая
          разные картинки. Доплачивается исходная ставка. Две руки играются по
          очереди против одного дилера; каждую можно удвоить. Только один сплит
          за раздачу. При сплите тузов — одна дополнительная карта на руку и
          остановка. 21 после сплита считается обычной победой, без надбавки
          3:2.
        </p>
        <p>
          Начальная ставка — 10–1 000, кратно 10. Дополнительные ставки
          списываются отдельно, общий возврат начисляется один раз после обеих
          рук. Незавершенная раздача сохраняется.
        </p>
      </Rules>
    </>
  );
}
