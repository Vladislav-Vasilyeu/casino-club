import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Clock3,
  LogOut,
  Users,
  Plus,
  Share2,
  Copy,
  LockKeyhole,
} from "lucide-react";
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
  const [creating, setCreating] = useState(false);
  const [roomName, setRoomName] = useState("Вечер с друзьями");
  const [roomBig, setRoomBig] = useState(20);
  const inviteStarted = useRef(false);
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
    const code = new URLSearchParams(location.search).get("room");
    if (!code || !/^[a-f0-9]{24}$/.test(code) || inviteStarted.current) return;
    inviteStarted.current = true;
    pokerCommand<{ table: PokerView; profile: Profile }>({
      requestId: uid(),
      op: "invite",
      code,
    })
      .then((d) => {
        setTables((old) => [
          ...old.filter((t) => t.id !== d.table.id),
          d.table,
        ]);
        setTableId(d.table.id);
        setBuyIn(d.table.big * 50);
        update(d.profile);
        const url = new URL(location.href);
        url.searchParams.delete("room");
        history.replaceState(null, "", url);
      })
      .catch((e) => notify(e.message));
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
      const d = await pokerCommand<{
        table: PokerView;
        profile: Profile;
        closed?: boolean;
      }>({
        requestId: uid(),
        ...body,
      });
      setTables((old) =>
        d.closed
          ? old.filter((t) => t.id !== d.table.id)
          : [
              ...old.filter((t) => t.id !== d.table.id),
              old.find(
                (t) => t.id === d.table.id && t.version > d.table.version,
              ) ?? d.table,
            ],
      );
      if (d.closed) setTableId(null);
      if ((body as { op: string }).op === "create") {
        setTableId(d.table.id);
        setBuyIn(d.table.big * 50);
        setCreating(false);
      }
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
            <span className="table-symbol">
              {t.custom ? <LockKeyhole size={20} /> : "♠"}
            </span>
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
      <div className="room-toolbar">
        <span className="muted">Общие столы и твои комнаты</span>
        <button
          className="secondary"
          onClick={() => setCreating((v) => !v)}
          aria-expanded={creating}
        >
          <Plus size={16} />
          Создать комнату
        </button>
      </div>
      {creating ? (
        <form
          className="panel room-form"
          onSubmit={(e) => {
            e.preventDefault();
            void command({ op: "create", name: roomName, big: roomBig });
          }}
        >
          <label className="field">
            Название комнаты
            <input
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
              minLength={2}
              maxLength={32}
              required
            />
          </label>
          <label className="field">
            Блайнды
            <select
              value={roomBig}
              onChange={(e) => setRoomBig(Number(e.target.value))}
            >
              <option value={20}>10 / 20</option>
              <option value={100}>50 / 100</option>
              <option value={500}>250 / 500</option>
            </select>
          </label>
          <p className="muted">
            До 6 игроков. Вход по ссылке-приглашению. Фишки списываются только
            при посадке за стол.
          </p>
          <button
            className="primary"
            disabled={busy || me.blocked || roomName.trim().length < 2}
          >
            Создать комнату
          </button>
        </form>
      ) : null}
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
          {table.inviteUrl ? (
            <div className="room-invite panel">
              <div>
                <LockKeyhole size={17} />
                <span>
                  Своя компания<small>Пригласи друзей в эту комнату</small>
                </span>
              </div>
              <button
                className="secondary"
                onClick={() => {
                  const share = `https://t.me/share/url?url=${encodeURIComponent(table.inviteUrl!)}&text=${encodeURIComponent(`Заходи в покер: ${table.name}`)}`;
                  if (window.Telegram?.WebApp.openTelegramLink)
                    window.Telegram.WebApp.openTelegramLink(share);
                  else window.open(share, "_blank", "noopener,noreferrer");
                }}
              >
                <Share2 size={16} />
                Пригласить в Telegram
              </button>
              <button
                className="text-button"
                onClick={() =>
                  navigator.clipboard
                    .writeText(table.inviteUrl!)
                    .then(() => notify("Ссылка скопирована"))
                    .catch(() => notify(table.inviteUrl!))
                }
              >
                <Copy size={15} />
                Скопировать ссылку
              </button>
              {table.ownerId === me.id ? (
                <button
                  className="text-button danger"
                  disabled={busy || table.players.length > 0}
                  onClick={() => command({ op: "close", tableId: table.id })}
                >
                  Закрыть пустую комнату
                </button>
              ) : null}
            </div>
          ) : null}
          <section className="felt poker-table">
            <div className="poker-board">
              <div className="poker-table-mark">
                ♠ CLUB TABLE<small>NO LIMIT · TEXAS HOLD’EM</small>
              </div>
              <span className="eyebrow">{phases[table.phase]}</span>
              <div className="community-cards">
                {Array.from({ length: 5 }, (_, i) =>
                  table.board[i] ? (
                    <Card
                      card={table.board[i]}
                      small
                      key={`${table.handId}-${i}`}
                      delay={i < 3 ? i * 180 : 0}
                    />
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
                const actualSeat = (seat + (player?.seat ?? 0)) % 6;
                const p = table.players.find((p) => p.seat === actualSeat);
                return (
                  <div
                    className={`poker-seat seat-${seat} ${p?.id === me.id ? "hero-seat" : ""} ${p?.id === table.turn ? "on-turn" : ""} ${p?.folded ? "folded" : ""}`}
                    key={actualSeat}
                  >
                    {p ? (
                      <>
                        <div className="seat-cards">
                          {p.cards.map((c, i) => (
                            <Card
                              key={`${table.handId}-${p.id}-${i}-${c ? "face" : "back"}`}
                              card={c}
                              small
                              delay={i * 220 + seat * 70}
                            />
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
                          {table.dealer === actualSeat ? (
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
          Создай свою комнату, выбери блайнды и нажми «Пригласить в Telegram».
          Друг откроет бота по ссылке, нажмет «Открыть комнату» и выберет сумму
          входа. У аккаунта может быть до пяти комнат. Создатель может закрыть
          пустую комнату; старая ссылка после этого перестанет работать.
        </p>
        <p>
          No-Limit Texas Hold’em, 2–6 игроков, без комиссии. Две личные и пять
          общих карт: побеждает лучшая комбинация из пяти. Вход — 20–100 больших
          блайндов. Фишки за столом списываются с доступного баланса и
          возвращаются при выходе.
        </p>
        <p>
          При закрытии или сворачивании приложения место освобождается после 8
          секунд отсутствия; краткое возвращение сохраняет место. Если связь
          оборвалась без уведомления, сервер обнаружит отсутствие в течение 45
          секунд. Во время раздачи выход ставится в очередь: в свой ход игрок
          делает пас, all-in остается в игре до расчета, остаток стека
          возвращается после раздачи. Переход в другой раздел открытого
          приложения не считается выходом.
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
