import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  Clock3,
  Coins,
  CornerDownLeft,
  History,
  Layers3,
  Repeat2,
  Undo2,
  X,
} from "lucide-react";
import type { Profile, RouletteBet, RouletteState } from "../shared/types";
import {
  betKey,
  betLabel,
  coveredNumbers,
  INSIDE_SPOTS,
  rouletteColor,
} from "../shared/roulette";
import { api, fmt, socket, uid, type Update } from "./api";
import { Rules } from "./ui";
import { RouletteWheel } from "./RouletteWheel";
type Props = { me: Profile; update: Update; notify: (text: string) => void };
const amounts = [10, 20, 50, 100, 200, 500, 1000];
type Choice = Pick<RouletteBet, "type" | "value" | "numbers">;
export function RoulettePage({ me, update, notify }: Props) {
  const [state, setState] = useState<RouletteState>();
  const [amount, setAmount] = useState(10);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now());
  const [mode, setMode] = useState<"all" | "split" | "corner">("all");
  const [hover, setHover] = useState<number[]>([]);
  const [hint, setHint] = useState("Выбери фишку и место на столе");
  const lock = useRef(false),
    mounted = useRef(true),
    offset = useRef(0),
    lastStamp = useRef(0);
  const getTime = useCallback(() => Date.now() + offset.current, []);
  const accept = useCallback(
    (next: RouletteState) => {
      if (!mounted.current || next.serverNow < lastStamp.current) return;
      lastStamp.current = next.serverNow;
      offset.current = next.serverNow - Date.now();
      setState(next);
      setNow(next.serverNow);
      update(next.profile);
      setError("");
    },
    [update],
  );
  const refresh = useCallback(async () => {
    try {
      accept(await api<RouletteState>("/roulette"));
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
    }
  }, [accept]);
  useEffect(() => {
    mounted.current = true;
    void refresh();
    socket.on("roulette:refresh", refresh);
    window.addEventListener("focus", refresh);
    const poll = setInterval(refresh, 1500);
    const clock = setInterval(() => setNow(getTime()), 100);
    return () => {
      mounted.current = false;
      clearInterval(poll);
      clearInterval(clock);
      socket.off("roulette:refresh", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh, getTime]);
  const round = state?.round;
  const phase = round
    ? now < round.closesAt
      ? "betting"
      : now < round.revealAt
        ? "spinning"
        : "result"
    : "betting";
  useEffect(() => {
    if (!round) return;
    const boundary =
      phase === "betting"
        ? round.closesAt
        : phase === "spinning"
          ? round.revealAt
          : round.endsAt;
    const timer = setTimeout(
      () => void refresh(),
      Math.max(20, boundary - getTime() + 30),
    );
    return () => clearTimeout(timer);
  }, [
    round?.id,
    phase,
    round?.closesAt,
    round?.revealAt,
    round?.endsAt,
    refresh,
    getTime,
  ]);
  const result =
    phase === "result" ? (round?.result ?? round?.landing ?? null) : null;
  const active =
    !!round &&
    phase === "betting" &&
    !me.blocked &&
    !state?.maintenance &&
    !error;
  const deadline = round
    ? phase === "betting"
      ? round.closesAt
      : phase === "spinning"
        ? round.revealAt
        : round.endsAt
    : now;
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
  const total = state?.mine.stake ?? 0;
  const bets = state?.mine.bets ?? [];
  const grouped = new Map<string, RouletteBet>();
  for (const b of bets) {
    const k = betKey(b);
    const previous = grouped.get(k);
    grouped.set(
      k,
      previous ? { ...previous, amount: previous.amount + b.amount } : b,
    );
  }
  const placed = (choice: Choice) => grouped.get(betKey(choice))?.amount ?? 0;
  async function command(op: "add" | "undo" | "clear", add?: RouletteBet[]) {
    if (lock.current || !round || phase !== "betting") return;
    lock.current = true;
    setBusy(true);
    try {
      const response = await api<RouletteState>("/roulette/bets", {
        requestId: uid(),
        roundId: round.id,
        op,
        ...(op === "add" ? { bets: add } : {}),
      });
      accept(response);
      setHint(
        op === "add"
          ? `${add?.length === 1 ? betLabel(add[0]) : "Набор ставок"} · принято`
          : op === "undo"
            ? "Последняя фишка возвращена"
            : "Все ставки возвращены",
      );
    } catch (e) {
      notify((e as Error).message);
      await refresh();
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  function place(choice: Choice) {
    if (!active || lock.current) return;
    if (total + amount > 1000) {
      notify("Не больше 1 000 фишек за раунд");
      return;
    }
    if (me.balance < amount) {
      notify("Недостаточно фишек. Бонус доступен в профиле");
      return;
    }
    void command("add", [{ ...choice, amount }]);
  }
  function preview(choice: Choice) {
    setHover(coveredNumbers(choice));
    setHint(
      `${betLabel(choice)} · выигрыш ${choice.type === "split" ? "17:1" : choice.type === "corner" ? "8:1" : choice.type === "number" ? "35:1" : choice.type === "dozen" || choice.type === "column" ? "2:1" : "1:1"}`,
    );
  }
  const betChip = (choice: Choice) =>
    placed(choice) ? (
      <span
        className="table-bet-chip"
        key={`${betKey(choice)}-${placed(choice)}`}
      >
        {fmt(placed(choice))}
      </span>
    ) : null;
  const previous = state?.history.find((h) => h.id !== round?.id)?.number ?? 0;
  const progress =
    round && phase === "betting"
      ? Math.max(
          0,
          Math.min(
            1,
            (round.closesAt - now) / (round.closesAt - round.opensAt),
          ),
        )
      : 0;
  const previousTotal =
    state?.previousBets.reduce((s, b) => s + b.amount, 0) ?? 0;
  return (
    <div className="live-roulette">
      <div className="page-heading roulette-page-heading">
        <div>
          <span className="eyebrow">ОБЩИЙ СТОЛ · ЕВРОПЕЙСКАЯ КЛАССИКА</span>
          <h1>Искусство одного оборота.</h1>
          <p>Ставки на числа, ребра и углы. Один раунд для всего клуба.</p>
        </div>
        <span className={`round-status ${phase}`}>
          <i />
          {!round
            ? "Подключаем стол"
            : phase === "betting"
              ? "Ставки открыты"
              : phase === "spinning"
                ? "Шарик в игре"
                : "Результат раунда"}
        </span>
      </div>
      <section className={`roulette-stage phase-${phase}`}>
        <RouletteWheel round={round} previous={previous} getTime={getTime} />
        <div className="round-information">
          <span className="eyebrow">
            {round
              ? `РАУНД ${round.id.slice(0, 6).toUpperCase()}`
              : "CASINO CLUB · LIVE TABLE"}
          </span>
          <h2>
            {!round
              ? "Место для твоей удачи."
              : phase === "betting"
                ? "Делайте ваши ставки."
                : phase === "spinning"
                  ? "Ставки сделаны."
                  : "Момент истины."}
          </h2>
          <p>
            {phase === "betting"
              ? "Нажми на число, линию между двумя числами или пересечение четырех."
              : phase === "spinning"
                ? "Новые ставки закрыты. Следим за шариком."
                : "Следующий раунд начнется автоматически."}
          </p>
          <div className="round-clock">
            <Clock3 size={19} />
            <strong aria-hidden="true">
              {String(seconds).padStart(2, "0")}
            </strong>
            <span>
              {phase === "betting"
                ? "секунд на ставки"
                : phase === "spinning"
                  ? "секунд до результата"
                  : "секунд до нового раунда"}
            </span>
          </div>
          <div className="betting-progress">
            <span style={{ transform: `scaleX(${progress})` }} />
          </div>
          <div
            className={`live-round-outcome ${result !== null ? "revealed" : ""}`}
            aria-live="polite"
          >
            {result !== null ? (
              <>
                <span className={`outcome-number ${rouletteColor(result)}`}>
                  {result}
                </span>
                <div>
                  <b>
                    {result === 0
                      ? "Зеро"
                      : rouletteColor(result) === "red"
                        ? "Красное"
                        : "Черное"}
                  </b>
                  <small>
                    {total > 0
                      ? state?.mine.payout === null
                        ? "Рассчитываем выигрыш…"
                        : `Возврат ${fmt(state?.mine.payout ?? 0)} · Ставка ${fmt(total)}`
                      : "Раунд завершен"}
                  </small>
                </div>
              </>
            ) : (
              <>
                <span className="outcome-symbol">♠</span>
                <div>
                  <b>
                    {phase === "spinning"
                      ? "Колесо решит."
                      : "Играй ради игры."}
                  </b>
                  <small>Без реальных денег · только фишки</small>
                </div>
              </>
            )}
          </div>
        </div>
      </section>
      <section className="roulette-history">
        <div>
          <History size={16} />
          <span>История выпадений</span>
          <small>{state?.history.length ?? 0} / 20</small>
        </div>
        <div
          className="history-numbers"
          aria-label="Последние результаты, новые слева"
        >
          {state?.history.length ? (
            state.history.map((h, i) => (
              <span
                className={`history-number ${rouletteColor(h.number)} ${i === 0 ? "latest" : ""}`}
                key={h.id}
                title={`${new Date(h.revealAt).toLocaleTimeString("ru-RU")} · раунд ${h.id.slice(0, 6)}`}
              >
                {h.number}
              </span>
            ))
          ) : (
            <span className="history-placeholder">
              Здесь появятся результаты завершенных раундов
            </span>
          )}
        </div>
      </section>
      {error ? (
        <div className="notice" role="alert">
          {error}
          <button className="text-button" onClick={refresh}>
            Переподключиться
          </button>
        </div>
      ) : null}
      <section className="roulette-bankroll">
        <div className="chip-picker-label">
          <Coins size={15} />
          <span>Цена фишки</span>
          <strong>{fmt(amount)}</strong>
        </div>
        <div className="premium-chip-picker">
          {amounts.map((n) => (
            <button
              key={n}
              className={`betting-chip chip-${n} ${amount === n ? "chosen" : ""}`}
              aria-label={`Фишка ${n}`}
              aria-pressed={amount === n}
              onClick={() => setAmount(n)}
            >
              <span>{fmt(n)}</span>
            </button>
          ))}
        </div>
        <div className="placed-total">
          <small>На столе</small>
          <strong>
            {fmt(total)} <Coins size={13} />
          </strong>
        </div>
      </section>
      <section
        className={`real-roulette-table ${active ? "accepting" : "closed"} mode-${mode} ${busy ? "bet-pending" : ""}`}
      >
        <div className="table-toolbar">
          <div className="table-mark">
            ♠{" "}
            <span>
              EUROPEAN ROULETTE<small>SINGLE ZERO · PAYS 35 TO 1</small>
            </span>
          </div>
          <div className="precision-switch" aria-label="Зоны ставок">
            {(
              [
                { id: "all", label: "Стол" },
                { id: "split", label: "Ребра" },
                { id: "corner", label: "Углы" },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                aria-pressed={mode === m.id}
                className={mode === m.id ? "chosen" : ""}
                onClick={() => {
                  setMode(m.id);
                  setHover([]);
                }}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
        <div className="roulette-layout">
          <button
            className={`roulette-zero ${hover.includes(0) ? "preview" : ""} ${result === 0 ? "winning-number" : ""}`}
            aria-label="Число 0"
            disabled={!active || busy || mode !== "all"}
            onClick={() => place({ type: "number", value: 0 })}
            onPointerEnter={() => preview({ type: "number", value: 0 })}
            onPointerLeave={() => setHover([])}
          >
            0{betChip({ type: "number", value: 0 })}
          </button>
          <div className="roulette-matrix">
            {Array.from({ length: 36 }, (_, i) => i + 1).map((n) => (
              <button
                key={n}
                className={`roulette-number ${rouletteColor(n)} ${hover.includes(n) ? "preview" : ""} ${result === n ? "winning-number" : ""}`}
                style={
                  {
                    "--col": Math.ceil(n / 3),
                    "--row": 3 - ((n - 1) % 3),
                  } as CSSProperties
                }
                aria-label={`Число ${n}`}
                disabled={!active || busy || mode !== "all"}
                onClick={() => place({ type: "number", value: n })}
                onPointerEnter={() => preview({ type: "number", value: n })}
                onPointerLeave={() => setHover([])}
              >
                <span>{n}</span>
                {betChip({ type: "number", value: n })}
              </button>
            ))}
            {INSIDE_SPOTS.map((spot) => {
              const choice = { type: spot.type, numbers: spot.numbers };
              return (
                <button
                  key={betKey(choice)}
                  className={`inside-spot spot-${spot.type} spot-${spot.orientation} ${placed(choice) ? "has-chip" : ""}`}
                  style={
                    {
                      "--x": `${spot.x}%`,
                      "--y": `${spot.y}%`,
                      "--mobile-x": `${spot.mobileX}%`,
                      "--mobile-y": `${spot.mobileY}%`,
                    } as CSSProperties
                  }
                  aria-label={betLabel(choice)}
                  title={`${betLabel(choice)} · ${spot.type === "split" ? "17:1" : "8:1"}`}
                  disabled={
                    !active || busy || (mode !== "all" && mode !== spot.type)
                  }
                  onClick={() => place(choice)}
                  onPointerEnter={() => preview(choice)}
                  onPointerLeave={() => setHover([])}
                  onFocus={() => preview(choice)}
                  onBlur={() => setHover([])}
                >
                  <i />
                  {betChip(choice)}
                </button>
              );
            })}
          </div>
          <div className="roulette-columns">
            {[3, 2, 1].map((n) => {
              const choice: Choice = { type: "column", value: n };
              return (
                <button
                  key={n}
                  style={{ "--column": n } as CSSProperties}
                  disabled={!active || busy}
                  aria-label={`Колонка ${n}`}
                  onClick={() => place(choice)}
                  onPointerEnter={() => preview(choice)}
                  onPointerLeave={() => setHover([])}
                >
                  2:1{betChip(choice)}
                </button>
              );
            })}
          </div>
          <div className="roulette-dozens">
            {[1, 2, 3].map((n) => {
              const choice: Choice = { type: "dozen", value: n };
              return (
                <button
                  key={n}
                  disabled={!active || busy}
                  onClick={() => place(choice)}
                  onPointerEnter={() => preview(choice)}
                  onPointerLeave={() => setHover([])}
                >
                  {n === 1 ? "1st" : n === 2 ? "2nd" : "3rd"} 12
                  {betChip(choice)}
                </button>
              );
            })}
          </div>
          <div className="roulette-outsides">
            {(["low", "even", "red", "black", "odd", "high"] as const).map(
              (type) => {
                const choice: Choice = { type };
                return (
                  <button
                    key={type}
                    className={`outside-${type}`}
                    disabled={!active || busy}
                    aria-label={betLabel(choice)}
                    onClick={() => place(choice)}
                    onPointerEnter={() => preview(choice)}
                    onPointerLeave={() => setHover([])}
                  >
                    {
                      {
                        low: "1–18",
                        even: "ЧЕТ",
                        red: "◆",
                        black: "◆",
                        odd: "НЕЧЕТ",
                        high: "19–36",
                      }[type]
                    }
                    {betChip(choice)}
                  </button>
                );
              },
            )}
          </div>
        </div>
        <div className="table-caption">
          <span>
            <Layers3 size={13} />
            {phase === "betting"
              ? hint
              : phase === "spinning"
                ? "Прием ставок закрыт. Идет вращение."
                : "Ожидаем следующий раунд."}
          </span>
          <small>
            Ребро 17:1 <i /> Угол 8:1
          </small>
        </div>
      </section>
      <section className="roulette-ticket">
        <div>
          <span className="eyebrow">ТВОИ СТАВКИ</span>
          <h3>
            {total
              ? `${fmt(total)} фишек на столе`
              : "Твой следующий ход — на столе"}
          </h3>
          <p>
            {phase === "betting"
              ? "Ставки принимаются сразу. До закрытия можно отменить последнюю фишку или все ставки."
              : "Принятые ставки участвуют в этом раунде. Фишки сохраняются при выходе из приложения."}
          </p>
        </div>
        <div className="ticket-actions">
          <button
            className="secondary"
            disabled={!active || busy || !bets.length}
            onClick={() => command("undo")}
          >
            <Undo2 size={15} />
            Назад
          </button>
          <button
            className="secondary"
            disabled={!active || busy || !bets.length}
            onClick={() => command("clear")}
          >
            <X size={15} />
            Очистить
          </button>
          <button
            className="secondary"
            disabled={
              !active ||
              busy ||
              !previousTotal ||
              previousTotal + total > 1000 ||
              previousTotal > me.balance
            }
            onClick={() => command("add", state?.previousBets)}
          >
            <Repeat2 size={15} />
            Повторить
          </button>
        </div>
        {grouped.size ? (
          <div className="accepted-bets">
            {[...grouped].map(([key, b]) => (
              <span key={key}>
                {betLabel(b)}
                <b>{fmt(b.amount)}</b>
              </span>
            ))}
          </div>
        ) : null}
      </section>
      <Rules>
        <p>
          Общий европейский стол: 37 равновероятных чисел от 0 до 36. Раунды
          идут автоматически. На ставки отведено{" "}
          {round ? Math.round((round.closesAt - round.opensAt) / 1000) : 20}{" "}
          секунд; после закрытия колесо вращается{" "}
          {round ? Math.round((round.revealAt - round.closesAt) / 1000) : 8}{" "}
          секунд. Таймер синхронизирован с сервером.
        </p>
        <p>
          Число — 35:1; ребро между двумя соседними числами — 17:1; угол четырех
          соседних чисел — 8:1. Угол 0/1/2/3 также оплачивается 8:1. Цвет,
          четность и диапазон — 1:1; дюжина и колонка — 2:1. При победе
          дополнительно возвращается ставка. Зеро проигрывает все внешние
          ставки.
        </p>
        <p>
          Нажми «Ребра» или «Углы», чтобы выделить точные зоны на границах
          клеток. Общая ставка за раунд — до 1 000 фишек, шаг 10. История
          показывает завершенные раунды: новые числа слева. Покупки и вывод
          отсутствуют.
        </p>
      </Rules>
    </div>
  );
}
