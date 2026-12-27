import { cleanup, computed, effect, mount, signal } from "nsh";
import { Application, Tray, Window } from "nsh/desktop";
import trayIcon from "./assets/tray.svg";
import { Dashboard, statusText } from "./src/Dashboard";
import { createSession, type State } from "./src/session";

function App() {
  const state = signal<State>({ running: false });
  const session = createSession(state.set);
  const hide = () => Window.get("main")?.hide();
  function show() {
    const win = Window.get("main");
    win?.show();
    win?.focus();
  }
  Application.setQuitMode("explicit");
  cleanup(Application.on("reopen", show));
  cleanup(Application.on("quit", () => session.stop()));
  cleanup(() => { session.stop(); Tray.set(null); });
  const status = computed(() => statusText(state()));
  const running = computed(() => state().running);
  effect(() => {
    Tray.set({
      icon: trayIcon, tooltip: "EasyTier · " + status(), onClick: show,
      menu: [
        { label: "显示主窗口", onSelect: show },
        { label: "断开连接", disabled: !running(), onSelect: () => session.stop() },
        { type: "separator" },
        { label: "退出 EasyTier", onSelect: () => Application.quit() },
      ],
    });
  });
  return (
    <Window id="main" title="EasyTier" defaultSize={{ width: 864, height: 606 }}
      minSize={{ width: 740, height: 550 }} defaultPosition="center"
      closeOnPress={false} onClosePress={hide}
      onModeChange={({ minimized }) => { if (minimized) hide(); }}>
      {() => <Dashboard state={state} session={session} hide={hide} />}
    </Window>
  );
}

mount(App);
