import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";
class Boundary extends React.Component<
  { children: React.ReactNode },
  { error: boolean }
> {
  state = { error: false };
  static getDerivedStateFromError() {
    return { error: true };
  }
  render() {
    return this.state.error ? (
      <main className="splash">
        <h1>Не удалось открыть стол</h1>
        <p>Обновите приложение, чтобы восстановить состояние игры.</p>
        <button onClick={() => location.reload()}>Обновить</button>
      </main>
    ) : (
      this.props.children
    );
  }
}
createRoot(document.getElementById("root")!).render(
  <Boundary>
    <App />
  </Boundary>,
);
