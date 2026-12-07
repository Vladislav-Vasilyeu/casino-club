import { useRef, useState } from "react";
import { ArrowRight, Coins } from "lucide-react";
import type { Profile, SlotResult } from "../shared/types";
import { api, fmt, uid, type Update } from "./api";
import { Rules } from "./ui";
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
