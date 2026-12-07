import { useEffect, useRef, useState } from "react";
import { ArrowRight, Coins, Spade } from "lucide-react";
import type { BJView, Profile, SlotResult } from "../shared/types";
import { api, fmt, uid, type Update } from "./api";
import { Card, Rules } from "./ui";
type Props = { me: Profile; update: Update; notify: (text: string) => void };
const bets = [10, 20, 50, 100, 200, 500, 1000];
function BetControl({
  value,
  set,
  disabled,
}: {
  value: number;
  set: (n: number) => void;
  disabled: boolean;
}) {
  return (
    <div className="bet-control">
      <label>
        Твоя ставка{" "}
        <span>
          <Coins size={14} />
          {fmt(value)}
        </span>
      </label>
      <div className="bet-options">
        {bets.map((n) => (
          <button
            key={n}
            disabled={disabled}
            className={value === n ? "chosen" : ""}
            onClick={() => set(n)}
          >
            {fmt(n)}
          </button>
        ))}
      </div>
    </div>
  );
}
function Heading({
  tag,
  title,
  children,
}: {
  tag: string;
  title: string;
  children: string;
}) {
  return (
    <div className="page-heading">
      <span className="eyebrow">{tag}</span>
      <h1>{title}</h1>
      <p>{children}</p>
    </div>
  );
}
export function BlackjackPage({
  me,
  update,
  notify,
  brand = "Casino Club",
}: Props & { brand?: string }) {
  const [game, setGame] = useState<BJView | null>(null);
  const [bet, setBet] = useState(100);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const lock = useRef(false);
  useEffect(() => {
    let active = true;
    api<{ game: BJView | null }>("/blackjack")
      .then((d) => {
        if (active) setGame(d.game);
      })
      .catch((e) => notify(e.message))
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [notify]);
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
      setGame(d.game);
      update(d.profile);
    } catch (e) {
      notify((e as Error).message);
      api<{ game: BJView | null }>("/blackjack")
        .then((d) => setGame(d.game))
        .catch(() => {});
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const active = game?.active;
  const unavailable = me.blocked || me.balance < bet;
  return (
    <>
      <Heading tag="КЛАССИКА · ПРОТИВ ДИЛЕРА" title="Blackjack">
        Подойди к 21 ближе, чем дилер. Главное — вовремя остановиться.
      </Heading>
      <section className="felt blackjack-table">
        <div className="felt-brand">♠ {brand.toUpperCase()}</div>
        <div className="hand-label">ДИЛЕР</div>
        <div className="card-hand">
          {game ? (
            game.dealer.map((c, i) => (
              <Card
                key={`${game.id}-${i}-${c?.rank ?? "back"}-${c?.suit ?? ""}`}
                card={c}
              />
            ))
          ) : (
            <>
              <Card card={null} />
              <Card card={null} />
            </>
          )}
        </div>
        <div className="table-center">
          <span>BLACKJACK PAYS 3 TO 2</span>
          <small>Дилер останавливается на 17</small>
          {game && !active ? (
            <div
              className={`result-badge ${game.payout > game.bet ? "win" : ""}`}
              role="status"
            >
              {game.result}
              {game.payout > 0 ? <b>Возврат {fmt(game.payout)} фишек</b> : null}
            </div>
          ) : (
            <div className="table-placeholder">
              {active ? "Твой ход" : "Место для хорошего вечера"}
            </div>
          )}
        </div>
        <div className="card-hand">
          {game ? (
            game.player.map((c, i) => <Card key={`${game.id}-${i}`} card={c} />)
          ) : (
            <>
              <Card card={null} />
              <Card card={null} />
            </>
          )}
        </div>
        <div className="hand-label">
          ТВОЯ РУКА {game ? <b>{game.total}</b> : null}
        </div>
      </section>
      <section className="panel play-controls">
        {active ? (
          <>
            <span className="muted">
              На столе <strong>{fmt(game.bet)}</strong> фишек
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
                disabled={busy || !game.canDouble || me.balance < game.bet}
                onClick={() => play("double")}
              >
                Удвоить
              </button>
            </div>
          </>
        ) : (
          <>
            <BetControl value={bet} set={setBet} disabled={busy} />
            <button
              className="primary play-button"
              disabled={busy || unavailable || !loaded}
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
          Шесть колод перемешиваются перед каждой раздачей. Туз дает 1 или 11,
          картинки — 10. Дилер останавливается на любом 17, включая soft 17.
        </p>
        <p>
          Blackjack из первых двух карт: выигрыш 3:2. Обычная победа: 1:1. При
          ничьей ставка возвращается. Удвоение доступно первым действием: ставка
          удваивается, выдается одна карта и ход завершается. Разделения рук,
          страховки и сдачи нет.
        </p>
        <p>
          Ставки кратны 10, от 10 до 1 000. Незавершенная раздача сохраняется
          при выходе.
        </p>
      </Rules>
    </>
  );
}
const symbols = ["🍒", "🍋", "🔔", "🍀", "💎", "7"];
export function SlotsPage({ me, update, notify }: Props) {
  const [bet, setBet] = useState(100);
  const [result, setResult] = useState<SlotResult>();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  async function spin() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      const d = await api<{ result: SlotResult; profile: Profile }>("/games", {
        requestId: uid(),
        kind: "slots",
        bet,
      });
      await new Promise((r) => setTimeout(r, 1800));
      setResult(d.result);
      update(d.profile);
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  return (
    <>
      <Heading tag="ОДНА ЛИНИЯ · ДО ×100" title="Lucky Seven">
        Иногда все, что нужно, — три одинаковых символа.
      </Heading>
      <section className="slot-machine">
        <div className="slot-marquee">
          <span>✦</span> LUCKY <b>SEVEN</b> <span>✦</span>
        </div>
        <div className="slot-subtitle">THREE REELS. ONE LUCKY MOMENT.</div>
        <div className={`reels ${busy ? "rolling" : ""}`}>
          {[0, 1, 2].map((n) => (
            <div className="reel" key={n}>
              <span>{busy ? "7" : symbols[result?.reels[n] ?? 5]}</span>
            </div>
          ))}
        </div>
        <div className="slot-result" role="status">
          {busy
            ? "Поймай свой момент…"
            : result
              ? result.payout
                ? `Отличное совпадение! Возврат ${fmt(result.payout)}`
                : "В этот раз без совпадений"
              : "Три семерки · возврат ×100"}
        </div>
        <div className="slot-lights">● ● ● ● ● ● ● ● ● ● ● ● ● ● ●</div>
      </section>
      <section className="panel play-controls">
        <BetControl value={bet} set={setBet} disabled={busy} />
        <button
          className="primary play-button"
          disabled={busy || me.balance < bet || me.blocked}
          onClick={spin}
        >
          {busy ? "Барабаны вращаются…" : `Крутить · ${fmt(bet)} фишек`}
          <ArrowRight size={17} />
        </button>
        {me.balance < bet ? (
          <p className="low-balance">
            Недостаточно фишек. Ежедневный бонус доступен в профиле.
          </p>
        ) : null}
      </section>
      <section className="panel">
        <h2>Три в ряд — твой выигрыш</h2>
        <div className="paytable">
          {symbols.map((s, i) => (
            <div key={s}>
              <span>
                {s} {s} {s}
              </span>
              <b>×{[3, 5, 10, 20, 40, 100][i]}</b>
            </div>
          ))}
        </div>
      </section>
      <Rules>
        <p>
          Три независимых барабана, по шесть равновероятных символов. Одна
          линия. Выплата только за три одинаковых символа. Множитель означает
          полный возврат, включая ставку.
        </p>
        <p>
          Шанс каждой тройки — 1 из 216. Теоретический возврат — 82,41% за
          большое число вращений; отдельная игра не гарантирует выигрыш.
          Результат выбирает сервер до анимации.
        </p>
      </Rules>
    </>
  );
}
