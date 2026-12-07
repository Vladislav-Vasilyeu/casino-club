import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Clock3, LogOut, Users } from "lucide-react";
import type { PokerView, Profile } from "../shared/types";
import { api, fmt, pokerCommand, socket, uid, type Update } from "./api";
import { Card, Empty, Rules } from "./ui";
type Props = { me: Profile; update: Update; notify: (s: string) => void };
const phases: Record<string, string> = {
  waiting: "Ожидание игроков",
  preflop: "Префлоп",
  flop: "Флоп",
  turn: "Терн",
  river: "Ривер",
  showdown: "Результат раздачи",
};
export function PokerPage({ me, update, notify }: Props) {
  const [tables, setTables] = useState<PokerView[]>([]);
  const [tableId, setTableId] = useState<string | null>(me.tableId);
  const [buyIn, setBuyIn] = useState(1000);
  const [raiseTo, setRaiseTo] = useState(40);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [connected, setConnected] = useState(socket.connected);
  const lock = useRef(false);
  const refresh = useCallback(async () => {
    try {
      const d = await api<{ tables: PokerView[]; profile: Profile }>("/poker");
      setTables((old) =>
        d.tables.map((t) => {
          const prev = old.find((o) => o.id === t.id);
          return prev && prev.version > t.version ? prev : t;
        }),
      );
      if (!lock.current) update(d.profile);
    } catch (e) {
      notify((e as Error).message);
    }
  }, [notify, update]);
  useEffect(() => {
    void refresh();
    const onConnect = () => {
      setConnected(true);
      void refresh();
      api<Profile>("/me")
        .then(update)
        .catch(() => {});
    };
    const onDisconnect = () => setConnected(false);
    socket.on("refresh", refresh);
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 500);
    const poll = setInterval(refresh, 2000);
    return () => {
      socket.off("refresh", refresh);
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      clearInterval(timer);
      clearInterval(poll);
    };
  }, [refresh, update]);
  useEffect(() => {
    if (me.tableId) setTableId(me.tableId);
  }, [me.tableId]);
  const table = tables.find((t) => t.id === tableId);
  const player = table?.players.find((p) => p.id === me.id);
  const myTurn = table?.turn === me.id;
  useEffect(() => {
    if (table)
      setRaiseTo(
        Math.min(table.minRaiseTo, table.maxRaiseTo) || table.minRaiseTo,
      );
  }, [table?.version, table?.id]);
  async function command(body: object) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      const d = await pokerCommand<{ table: PokerView; profile: Profile }>({
        requestId: uid(),
        ...body,
      });
      setTables((old) =>
        old.map((t) =>
          t.id === d.table.id && t.version <= d.table.version ? d.table : t,
        ),
      );
      update(d.profile);
    } catch (e) {
      notify((e as Error).message);
      await refresh();
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  const action = (action: string) =>
    command({
      op: "action",
      tableId: table!.id,
      version: table!.version,
      action,
      ...(action === "raise" ? { raiseTo } : {}),
    });
  return (
    <>
      <div className="page-heading">
        <span className="eyebrow">МУЛЬТИПЛЕЕР · 2–6 ИГРОКОВ</span>
        <h1>Техасский холдем</h1>
        <p>За общим столом решают карты и твоя стратегия. Без комиссии.</p>
      </div>
      <div className="connection-state">
        <span className={`live-dot ${connected ? "" : "offline"}`} />
        {connected
          ? "Соединение установлено"
          : "Переподключение · состояние обновляется каждые 2 секунды"}
      </div>
      <section className="table-list">
        {tables.map((t) => (
          <button
            key={t.id}
            className={`table-choice ${tableId === t.id ? "chosen" : ""}`}
            onClick={() => {
              setTableId(t.id);
              setBuyIn(t.big * 50);
            }}
          >
            <span className="table-symbol">♠</span>
            <div>
              <h3>{t.name}</h3>
              <span>
                Блайнды {fmt(t.small)}/{fmt(t.big)}
              </span>
            </div>
            <b>
              <Users size={15} />
              {t.players.length}/6
            </b>
          </button>
        ))}
      </section>
      {!table ? (
        <Empty>Выбери стол, чтобы присоединиться или посмотреть игру.</Empty>
      ) : (
        <>
          <div className="poker-topline">
            <h2>{table.name}</h2>
            <span>
              {phases[table.phase]} · {table.small}/{table.big}
            </span>
          </div>
          <section className="felt poker-table">
            <div className="poker-board">
              <span className="eyebrow">{phases[table.phase]}</span>
              <div className="community-cards">
                {Array.from({ length: 5 }, (_, i) =>
                  table.board[i] ? (
                    <Card card={table.board[i]} small key={i} />
                  ) : (
                    <div className="card-slot" key={i}>
                      ♠
                    </div>
                  ),
                )}
              </div>
              <div className="pot-label">
                Банк <strong>{fmt(table.pot)}</strong>
              </div>
              {table.result ? (
                <p className="poker-result" role="status">
                  {table.result}
                </p>
              ) : null}
              {table.deadline ? (
                <div className="turn-timer">
                  <Clock3 size={14} />
                  {Math.max(0, Math.ceil((table.deadline - now) / 1000))} сек.
                </div>
              ) : null}
            </div>
            <div className="poker-seats">
              {Array.from({ length: 6 }, (_, seat) => {
                const p = table.players.find((p) => p.seat === seat);
                return (
                  <div
                    className={`poker-seat seat-${seat} ${p?.id === table.turn ? "on-turn" : ""} ${p?.folded ? "folded" : ""}`}
                    key={seat}
                  >
                    {p ? (
                      <>
                        <div className="seat-cards">
                          {p.cards.map((c, i) => (
                            <Card key={i} card={c} small />
                          ))}
                        </div>
                        <div className="seat-body">
                          <span className="seat-avatar">
                            {p.name.charAt(0)}
                          </span>
                          <div>
                            <b>
                              {p.name}
                              {p.id === me.id ? " · Ты" : ""}
                            </b>
                            <strong>{fmt(p.stack)}</strong>
                          </div>
                          {table.dealer === seat ? (
                            <span className="dealer-button" title="Дилер">
                              D
                            </span>
                          ) : null}
                        </div>
                        <small>
                          {p.leaving
                            ? "Выйдет после раздачи"
                            : p.status || "Готов"}
                          {p.bet > 0 ? ` · ${fmt(p.bet)}` : ""}
                        </small>
                      </>
                    ) : (
                      <span className="empty-seat">
                        <Users size={18} />
                        Свободно
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
          <section className="panel play-controls">
            {!player ? (
              <>
                <label className="field">
                  Вход за стол: {fmt(table.big * 20)}–{fmt(table.big * 100)}
                  <input
                    type="number"
                    min={table.big * 20}
                    max={table.big * 100}
                    step={table.big}
                    value={buyIn}
                    onChange={(e) => setBuyIn(Number(e.target.value))}
                  />
                </label>
                <button
                  className="primary"
                  disabled={
                    busy ||
                    me.blocked ||
                    !!me.tableId ||
                    table.phase !== "waiting" ||
                    table.players.length === 6 ||
                    buyIn > me.balance ||
                    buyIn < table.big * 20 ||
                    buyIn > table.big * 100
                  }
                  onClick={() =>
                    command({ op: "join", tableId: table.id, buyIn })
                  }
                >
                  Занять место <ArrowRight size={17} />
                </button>
                {me.tableId && me.tableId !== table.id ? (
                  <p className="muted">Ты уже играешь за другим столом.</p>
                ) : table.phase !== "waiting" ? (
                  <p className="muted">Присоединиться можно между раздачами.</p>
                ) : null}
              </>
            ) : (
              <>
                <div className="poker-control-head">
                  <span>
                    {myTurn
                      ? "Твой ход"
                      : table.turn
                        ? `Ходит ${table.players.find((p) => p.id === table.turn)?.name}`
                        : "Следующая раздача начнется автоматически"}
                  </span>
                  <button
                    className="text-button"
                    disabled={busy || player.leaving}
                    onClick={() => command({ op: "leave", tableId: table.id })}
                  >
                    <LogOut size={15} />
                    {player.leaving
                      ? "Выход запланирован"
                      : "Выйти из-за стола"}
                  </button>
                </div>
                <div className="action-row">
                  <button
                    className="secondary danger"
                    disabled={busy || !myTurn}
                    onClick={() => action("fold")}
                  >
                    Пас
                  </button>
                  <button
                    className="primary"
                    disabled={busy || !myTurn}
                    onClick={() => action(table.call > 0 ? "call" : "check")}
                  >
                    {table.call > 0 ? `Колл ${fmt(table.call)}` : "Чек"}
                  </button>
                </div>
                {myTurn && table.canRaise ? (
                  <div className="raise-control">
                    <label className="field">
                      Общая ставка на этой улице
                      <input
                        type="number"
                        min={Math.min(table.minRaiseTo, table.maxRaiseTo)}
                        max={table.maxRaiseTo}
                        value={raiseTo}
                        onChange={(e) => setRaiseTo(Number(e.target.value))}
                      />
                    </label>
                    <button
                      className="secondary"
                      disabled={
                        busy ||
                        raiseTo > table.maxRaiseTo ||
                        (raiseTo < table.minRaiseTo &&
                          raiseTo !== table.maxRaiseTo) ||
                        raiseTo <= table.currentBet
                      }
                      onClick={() => action("raise")}
                    >
                      {raiseTo === table.maxRaiseTo ? "All-in" : "Повысить"}
                    </button>
                    <button
                      className="text-button"
                      disabled={busy}
                      onClick={() => setRaiseTo(table.maxRaiseTo)}
                    >
                      Весь стек · {fmt(table.maxRaiseTo)}
                    </button>
                  </div>
                ) : null}
              </>
            )}
          </section>
        </>
      )}
      <Rules>
        <p>
          No-Limit Texas Hold’em, 2–6 игроков, без комиссии. Две личные и пять
          общих карт: побеждает лучшая комбинация из пяти. Вход — 20–100 больших
          блайндов. Фишки за столом списываются с доступного баланса и
          возвращаются при выходе.
        </p>
        <p>
          На ход 30 секунд. По истечении — чек, если возможен, иначе пас. Потеря
          связи не останавливает таймер. Выход во время раздачи выполняется
          после ее завершения. Стек меньше большого блайнда автоматически
          возвращается на баланс.
        </p>
        <p>
          Поддерживаются all-in, дополнительные банки и разделение выигрыша.
          Нечетная фишка достается первому победителю слева от дилера. Короткий
          all-in не открывает повторное повышение, пока суммарное повышение не
          достигнет полного минимального рейза.
        </p>
        <p>
          После разрыва соединения состояние стола восстанавливается с сервера.
          Таймер хода продолжает идти. Защита от сговора в первой версии
          ограничена журналом раздач и блокировкой пользователей.
        </p>
      </Rules>
    </>
  );
}
