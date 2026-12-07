import { RoulettePage } from "./RoulettePage";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronRight,
  Coins,
  Gift,
  Grid2X2,
  History,
  ShieldCheck,
  Spade,
  Sparkles,
  UserRound,
  X,
} from "lucide-react";
import type { LedgerRow, Profile } from "../shared/types";
import { api, fmt, setSession, socket, uid, reportPresence } from "./api";
import { SlotsPage } from "./SoloPages";
import { BlackjackPage } from "./BlackjackPage";
import { PokerPage } from "./PokerPage";
import { Card, Chip, Empty } from "./ui";
declare global {
  interface Window {
    Telegram?: {
      WebApp: {
        initData: string;
        ready: () => void;
        expand: () => void;
        setHeaderColor: (c: string) => void;
        setBackgroundColor: (c: string) => void;
        openTelegramLink?: (url: string) => void;
        isActive?: boolean;
        onEvent?: (event: string, handler: () => void) => void;
        offEvent?: (event: string, handler: () => void) => void;
      };
    };
  }
}
type Page =
  | "lobby"
  | "blackjack"
  | "roulette"
  | "slots"
  | "poker"
  | "profile"
  | "admin";
type Config = { name: string; devAuth: boolean; maintenance: boolean };
const games = [
  {
    id: "blackjack",
    name: "Blackjack",
    desc: "Ты, дилер и заветные 21",
    tag: "КЛАССИКА",
    label: "Против дилера",
  },
  {
    id: "poker",
    name: "Техасский холдем",
    desc: "Твой ход. Твоя стратегия.",
    tag: "МУЛЬТИПЛЕЕР",
    label: "2–6 игроков",
  },
  {
    id: "roulette",
    name: "Рулетка",
    desc: "Один шарик. 37 возможностей.",
    tag: "ЕВРОПЕЙСКАЯ",
    label: "Быстрая игра",
  },
  {
    id: "slots",
    name: "Lucky Seven",
    desc: "Три символа до большой удачи",
    tag: "СЛОТЫ",
    label: "До ×100",
  },
] as const;
export function App() {
  const [config, setConfig] = useState<Config>();
  const [me, setMe] = useState<Profile>();
  const [page, setPage] = useState<Page>(() =>
    /^[a-f0-9]{24}$/.test(
      new URLSearchParams(location.search).get("room") ?? "",
    ) || new URLSearchParams(location.search).get("game") === "poker"
      ? "poker"
      : "lobby",
  );
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState("");
  const [now, setNow] = useState(Date.now());
  const [bonusBusy, setBonusBusy] = useState(false);
  const notify = useCallback((text: string) => setToast(text), []);
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const c = await api<Config>("/config");
        if (!active) return;
        setConfig(c);
        document.title = `${c.name} · Играй ради игры`;
        const tg = window.Telegram?.WebApp;
        if (tg?.initData) {
          tg.ready();
          tg.expand();
          tg.setHeaderColor("#0c1716");
          tg.setBackgroundColor("#0c1716");
        }
        if (tg?.initData) {
          const auth = await api<{ token: string }>("/auth/telegram", {
            initData: tg.initData,
          });
          setSession(auth.token);
        } else if (c.devAuth) {
          const auth = await api<{ token: string }>("/auth/dev", {
            id: new URLSearchParams(location.search).get("devUser") ?? "1001",
          });
          setSession(auth.token);
        }
        const p = await api<Profile>("/me");
        if (active) {
          setMe(p);
          socket.connect();
        }
      } catch (e) {
        if (active) setError((e as Error).message);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
      socket.disconnect();
    };
  }, []);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 4500);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (!me) return;
    const refresh = () => {
      api<Profile>("/me")
        .then(setMe)
        .catch(() => {});
      api<Config>("/config")
        .then(setConfig)
        .catch(() => {});
    };
    socket.on("refresh", refresh);
    socket.on("roulette:refresh", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      socket.off("refresh", refresh);
      socket.off("roulette:refresh", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [me?.id]);
  useEffect(() => {
    if (!me?.id) return;
    const tg = window.Telegram?.WebApp;
    let telegramActive = tg?.isActive !== false;
    let closing = false;
    const isHere = () =>
      !closing && telegramActive && document.visibilityState === "visible";
    const report = () => {
      void reportPresence(isHere() ? "active" : "away").catch(() => {});
    };
    const onHide = () => {
      closing = true;
      void reportPresence("close").catch(() => {});
    };
    const onShow = () => {
      closing = false;
      report();
    };
    const onActivate = () => {
      telegramActive = true;
      report();
    };
    const onDeactivate = () => {
      telegramActive = false;
      report();
    };
    report();
    const timer = setInterval(() => {
      if (isHere()) report();
    }, 10_000);
    document.addEventListener("visibilitychange", report);
    window.addEventListener("pagehide", onHide);
    window.addEventListener("pageshow", onShow);
    tg?.onEvent?.("activated", onActivate);
    tg?.onEvent?.("deactivated", onDeactivate);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", report);
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("pageshow", onShow);
      tg?.offEvent?.("activated", onActivate);
      tg?.offEvent?.("deactivated", onDeactivate);
    };
  }, [me?.id]);
  const go = (next: Page) => {
    setPage(next);
    api<Profile>("/me")
      .then(setMe)
      .catch(() => {});
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  if (loading)
    return (
      <div className="splash">
        <div className="brand-icon">♠</div>
        <h1>Casino Club</h1>
        <p>Раскладываем карты…</p>
        <div className="loader" />
      </div>
    );
  if (!me || !config)
    return (
      <div className="splash">
        <div className="brand-icon">♠</div>
        <h1>Добро пожаловать в клуб</h1>
        <p>{error || "Откройте приложение через Telegram"}</p>
        <button onClick={() => location.reload()}>Попробовать снова</button>
      </div>
    );
  const remaining = Math.max(
    0,
    (me.bonusAt ? Date.parse(me.bonusAt) + 86400000 : 0) - now,
  );
  const countdown = `${String(Math.floor(remaining / 3600000)).padStart(2, "0")}:${String(Math.floor(remaining / 60000) % 60).padStart(2, "0")}:${String(Math.floor(remaining / 1000) % 60).padStart(2, "0")}`;
  async function claim() {
    if (!me) return;
    setBonusBusy(true);
    try {
      const d = await api<{ profile: Profile }>("/bonus", { requestId: uid() });
      setMe(d.profile);
      notify("+1 000 фишек. Хорошей игры!");
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBonusBusy(false);
    }
  }
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <button
          className="brand"
          onClick={() => go("lobby")}
          aria-label="Главная"
        >
          <span className="brand-icon">♠</span>
          <span>
            {config.name}
            <small>PLAY FOR THE MOMENT</small>
          </span>
        </button>
        <div className="nav-caption">ТВОЙ КЛУБ</div>
        <nav>
          <button
            className={page === "lobby" ? "selected" : ""}
            onClick={() => go("lobby")}
          >
            <Grid2X2 size={19} />
            Лобби
          </button>
          <button
            className={page === "profile" ? "selected" : ""}
            onClick={() => go("profile")}
          >
            <UserRound size={19} />
            Мой профиль
          </button>
        </nav>
        <div className="nav-caption games-caption">ИГРЫ</div>
        <nav className="game-nav">
          {games.map((g) => (
            <button
              key={g.id}
              className={page === g.id ? "selected" : ""}
              onClick={() => go(g.id)}
            >
              <span className="suit-nav">
                {g.id === "blackjack"
                  ? "♠"
                  : g.id === "poker"
                    ? "♣"
                    : g.id === "roulette"
                      ? "◉"
                      : "7"}
              </span>
              {g.id === "poker" ? "Покер" : g.name}
              {g.id === "poker" ? <span className="live-dot" /> : null}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="virtual-note">
            <ShieldCheck size={21} />
            <p>
              Только виртуальные фишки<small>Без покупок и вывода</small>
            </p>
          </div>
          {me.admin ? (
            <button className="admin-nav" onClick={() => go("admin")}>
              <ShieldCheck size={16} />
              Администрирование
            </button>
          ) : null}
          <span className="copyright">
            {config.name.toUpperCase()} © {new Date().getFullYear()}
          </span>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumb">
            <span className="mobile-logo">♠</span>
            <span>Клуб</span>
            <ChevronRight size={14} />
            <b>
              {page === "lobby"
                ? "Лобби"
                : page === "profile"
                  ? "Мой профиль"
                  : page === "admin"
                    ? "Управление"
                    : games.find((g) => g.id === page)?.name}
            </b>
          </div>
          <div className="top-actions">
            <div className="balance-pill">
              <Coins size={18} />
              <strong>{fmt(me.balance)}</strong>
              <span>фишек</span>
            </div>
            <button
              className="avatar"
              onClick={() => go("profile")}
              aria-label="Мой профиль"
            >
              {me.photo ? (
                <img src={me.photo} alt="" referrerPolicy="no-referrer" />
              ) : (
                me.name.charAt(0)
              )}
            </button>
          </div>
        </header>
        <main className="content">
          {config.devAuth ? (
            <div className="dev-banner">
              <span>Локальный режим · тестовые фишки</span>
              <label>
                Игрок{" "}
                <select
                  aria-label="Тестовый игрок"
                  value={me.id}
                  onChange={(e) => {
                    location.href = `/?devUser=${e.target.value}`;
                  }}
                >
                  {[
                    "Александр",
                    "Мария",
                    "Дмитрий",
                    "Анна",
                    "Максим",
                    "Виктория",
                  ].map((n, i) => (
                    <option key={i} value={String(1001 + i)}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          ) : null}
          {me.blocked ? (
            <div className="notice">
              Аккаунт заблокирован. Начатые раздачи можно завершить.
            </div>
          ) : config.maintenance ? (
            <div className="notice">
              Техническое обслуживание. Новые игры временно недоступны.
            </div>
          ) : null}
          {page === "lobby" ? (
            <>
              <section className="hero">
                <div className="hero-copy">
                  <span className="eyebrow">
                    <span />
                    ТВОЙ ВЕЧЕР. ТВОИ ПРАВИЛА.
                  </span>
                  <h1>
                    Играй ради <em>игры.</em>
                  </h1>
                  <p>
                    Классика казино в новом клубе.
                    <br />
                    Без реальных денег. С настоящими эмоциями.
                  </p>
                  <button className="primary" onClick={() => go("blackjack")}>
                    За игровой стол <ArrowRight size={18} />
                  </button>
                  <div className="hero-foot">
                    <ShieldCheck size={15} />
                    Все ставки — виртуальные фишки
                  </div>
                </div>
                <div className="hero-art" aria-hidden="true">
                  <div className="orbit o1" />
                  <div className="orbit o2" />
                  <div className="hero-card c1">
                    <Card card={{ rank: 14, suit: 3 }} />
                  </div>
                  <div className="hero-card c2">
                    <Card card={{ rank: 13, suit: 1 }} />
                  </div>
                  <Chip value={1000} className="hero-chip hc1" />
                  <Chip value={500} className="hero-chip hc2" />
                  <Chip value={100} className="hero-chip hc3" />
                  <span className="art-star st1">✦</span>
                  <span className="art-star st2">✧</span>
                </div>
              </section>
              <section className="daily-banner">
                <div className="gift-icon">
                  <Gift size={27} />
                </div>
                <div>
                  <h3>Маленький бонус. Большие возможности.</h3>
                  <p>
                    {remaining > 0
                      ? `Следующие фишки через ${countdown}`
                      : "Твои ежедневные 1 000 фишек уже ждут"}
                  </p>
                </div>
                <button
                  className="bonus-button"
                  disabled={remaining > 0 || bonusBusy || me.blocked}
                  onClick={claim}
                >
                  {remaining > 0 ? (
                    <>
                      <Check size={16} />
                      Получено
                    </>
                  ) : (
                    <>
                      Забрать <span>+1 000</span>
                      <Coins size={16} />
                    </>
                  )}
                </button>
              </section>
              <div className="section-heading">
                <div>
                  <span className="eyebrow subtle">НАЙДИ СВОЮ ИГРУ</span>
                  <h2>За каким столом встретимся?</h2>
                </div>
                <span className="game-count">
                  4 игры <span>•</span> Один клуб
                </span>
              </div>
              <section className="game-grid">
                {games.map((g) => (
                  <button
                    className={`game-tile tile-${g.id}`}
                    key={g.id}
                    onClick={() => go(g.id)}
                  >
                    <div className="tile-top">
                      <span className="tag">{g.tag}</span>
                      <span className="tile-arrow">
                        <ArrowUpRight size={19} />
                      </span>
                    </div>
                    <div className="tile-art" aria-hidden="true">
                      {g.id === "blackjack" ? (
                        <div className="mini-cards">
                          <Card card={{ rank: 14, suit: 3 }} small />
                          <Card card={{ rank: 11, suit: 2 }} small />
                          <span className="twenty-one">21</span>
                        </div>
                      ) : g.id === "poker" ? (
                        <div className="poker-art">
                          <span className="art-suit">♠</span>
                          <Chip value={100} />
                          <Chip value={500} />
                          <span className="art-suit s2">♣</span>
                        </div>
                      ) : g.id === "roulette" ? (
                        <div className="roulette-art">
                          <div className="wheel-core">♛</div>
                          <i />
                        </div>
                      ) : (
                        <div className="slot-art">
                          <span>7</span>
                          <span>7</span>
                          <span>7</span>
                        </div>
                      )}
                    </div>
                    <div className="tile-bottom">
                      <h3>{g.name}</h3>
                      <p>{g.desc}</p>
                      <span className="tile-label">
                        {g.id === "poker" ? (
                          <span className="live-dot" />
                        ) : (
                          <Sparkles size={12} />
                        )}{" "}
                        {g.label}
                      </span>
                    </div>
                  </button>
                ))}
              </section>
              <div className="lobby-note">
                <Spade size={18} />
                <span>
                  Удача приходит и уходит. Удовольствие от игры остается.
                </span>
              </div>
            </>
          ) : null}
          {page === "blackjack" ? (
            <BlackjackPage
              brand={config.name}
              me={me}
              update={setMe}
              notify={notify}
            />
          ) : null}
          {page === "roulette" ? (
            <RoulettePage me={me} update={setMe} notify={notify} />
          ) : null}
          {page === "slots" ? (
            <SlotsPage me={me} update={setMe} notify={notify} />
          ) : null}
          {page === "poker" ? (
            <PokerPage me={me} update={setMe} notify={notify} />
          ) : null}
          {page === "profile" ? (
            <ProfilePage
              me={me}
              remaining={remaining}
              countdown={countdown}
              claim={claim}
              bonusBusy={bonusBusy}
              onAdmin={() => go("admin")}
            />
          ) : null}
          {page === "admin" && me.admin ? <AdminPage notify={notify} /> : null}
          <footer>
            <span>♠ {config.name}</span>
            <span>Фишки не имеют денежной стоимости</span>
          </footer>
        </main>
      </div>
      <nav className="mobile-nav">
        <button
          className={page === "lobby" ? "active" : ""}
          onClick={() => go("lobby")}
        >
          <Grid2X2 size={20} />
          Лобби
        </button>
        <button
          className={page === "poker" ? "active" : ""}
          onClick={() => go("poker")}
        >
          <Spade size={20} />
          Покер
        </button>
        <button
          className={page === "profile" ? "active" : ""}
          onClick={() => go("profile")}
        >
          <UserRound size={20} />
          Профиль
        </button>
      </nav>
      {toast ? (
        <div className="toast" role="status">
          {toast}
          <button onClick={() => setToast("")} aria-label="Закрыть уведомление">
            <X size={15} />
          </button>
        </div>
      ) : null}
    </div>
  );
}
function ProfilePage({
  me,
  remaining,
  countdown,
  claim,
  bonusBusy,
  onAdmin,
}: {
  me: Profile;
  remaining: number;
  countdown: string;
  claim: () => void;
  bonusBusy: boolean;
  onAdmin: () => void;
}) {
  const [rows, setRows] = useState<LedgerRow[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async (next?: string) => {
    setBusy(true);
    try {
      const d = await api<{ rows: LedgerRow[]; nextCursor: string | null }>(
        `/history${next ? `?cursor=${next}` : ""}`,
      );
      setRows((old) => (next ? [...old, ...d.rows] : d.rows));
      setCursor(d.nextCursor);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <>
      <div className="page-heading">
        <span className="eyebrow">ТВОЙ КЛУБ</span>
        <h1>Привет, {me.name.split(" ")[0]}.</h1>
        <p>Каждая игра — часть твоей истории.</p>
      </div>
      <div>
        {me.admin ? (
          <button className="secondary" onClick={onAdmin}>
            Администрирование
          </button>
        ) : null}
      </div>
      <div className="profile-grid">
        <section className="panel wallet">
          <Coins size={30} />
          <span>Доступный баланс</span>
          <strong>
            {fmt(me.balance)} <small>фишек</small>
          </strong>
          <p>
            {me.tableId
              ? "Часть фишек находится за покерным столом."
              : "Фишки предназначены только для игры."}
          </p>
        </section>
        <section className="panel wallet">
          <Gift size={30} />
          <span>Ежедневный бонус</span>
          <strong>
            1 000 <small>фишек</small>
          </strong>
          <button
            className="primary"
            onClick={claim}
            disabled={remaining > 0 || bonusBusy || me.blocked}
          >
            {remaining > 0 ? `Через ${countdown}` : "Забрать бонус"}
          </button>
        </section>
      </div>
      <section className="panel history-panel">
        <h2>
          <History size={21} />
          История фишек
        </h2>
        {error ? <p role="alert">{error}</p> : null}
        {!rows.length && !busy ? (
          <Empty>Здесь появятся ставки и начисления.</Empty>
        ) : null}
        {rows.map((r) => (
          <div className="history-row" key={r.id}>
            <span className={`history-icon ${r.amount >= 0 ? "positive" : ""}`}>
              {r.amount >= 0 ? (
                <ArrowDownLeft size={17} />
              ) : (
                <ArrowUpRight size={17} />
              )}
            </span>
            <div>
              <b>{r.detail}</b>
              <small>{new Date(r.createdAt).toLocaleString("ru-RU")}</small>
            </div>
            <strong className={r.amount > 0 ? "positive-text" : ""}>
              {r.amount > 0 ? "+" : ""}
              {fmt(r.amount)}
            </strong>
          </div>
        ))}
        {cursor ? (
          <button
            disabled={busy}
            className="secondary"
            onClick={() => load(cursor)}
          >
            Загрузить еще
          </button>
        ) : null}
        {busy ? <p>Загружаем историю…</p> : null}
      </section>
    </>
  );
}
type AdminData = {
  users: { id: string; name: string; balance: number; blocked: boolean }[];
  logs: LedgerRow[];
  audit: { id: string; actor: string; action: string; createdAt: string }[];
  maintenance: boolean;
};
function AdminPage({ notify }: { notify: (s: string) => void }) {
  const [data, setData] = useState<AdminData>();
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(
    () =>
      api<AdminData>(`/admin?search=${encodeURIComponent(search)}`)
        .then(setData)
        .catch((e) => notify(e.message)),
    [search, notify],
  );
  useEffect(() => {
    const timer = setTimeout(load, 250);
    return () => clearTimeout(timer);
  }, [load]);
  async function change(body: unknown) {
    setBusy(true);
    try {
      await api("/admin", { requestId: uid(), ...(body as object) });
      await load();
      notify("Изменения сохранены");
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="page-heading">
        <span className="eyebrow">УПРАВЛЕНИЕ</span>
        <h1>Панель администратора</h1>
      </div>
      <section className="panel">
        <button
          className="secondary"
          disabled={busy || !data}
          onClick={() =>
            change({ action: "maintenance", value: !data?.maintenance })
          }
        >
          {data?.maintenance
            ? "Завершить обслуживание"
            : "Включить обслуживание"}
        </button>
        <label className="field">
          Имя или Telegram ID
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Поиск пользователей"
          />
        </label>
        {data?.users.map((u) => (
          <div className="history-row" key={u.id}>
            <div>
              <b>{u.name}</b>
              <small>
                ID {u.id} · {fmt(u.balance)} фишек
              </small>
            </div>
            <button
              disabled={busy}
              className="secondary"
              onClick={() =>
                change({ action: "block", userId: u.id, value: !u.blocked })
              }
            >
              {u.blocked ? "Разблокировать" : "Заблокировать"}
            </button>
          </div>
        ))}
      </section>
      <section className="panel">
        <h2>Последние операции</h2>
        <p className="muted">
          Для операций конкретного пользователя введите его точный ID.
        </p>
        {data?.logs.map((r) => (
          <div className="history-row" key={r.id}>
            <div>
              <b>{r.detail}</b>
              <small>
                ID {r.userId} · {new Date(r.createdAt).toLocaleString("ru-RU")}
              </small>
            </div>
            <strong>
              {r.amount > 0 ? "+" : ""}
              {fmt(r.amount)}
            </strong>
          </div>
        ))}
      </section>
      <section className="panel">
        <h2>Журнал администрирования</h2>
        {data?.audit.map((a) => (
          <p className="audit-row" key={a.id}>
            {new Date(a.createdAt).toLocaleString("ru-RU")} · {a.actor} ·{" "}
            {a.action}
          </p>
        ))}
      </section>
    </>
  );
}
