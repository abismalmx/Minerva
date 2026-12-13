// Attach CDP a un WebView Android ya expuesto por adb:
//   adb -s <serial> forward tcp:9222 localabstract:webview_devtools_remote_<pid>
// Misma interfaz que _cdp.mjs (send/sleep/evaluate/logs/close) pero sin lanzar
// Chrome: las suites de escritorio no pueden attacharse a un dispositivo.
export async function attach(port = 9222) {
  let targets;
  for (let i = 0; i < 40; i++) {
    try {
      targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      if (targets.length) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  if (!targets?.length) throw new Error(`Sin targets CDP en 127.0.0.1:${port}`);
  const page =
    targets.find((t) => t.type === "page" && t.url.startsWith("http://tauri.localhost")) ??
    targets.find((t) => t.type === "page");
  if (!page) throw new Error("Sin página WebView entre los targets CDP");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pending = {};
  const logs = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending[m.id]) pending[m.id](m.result);
    if (m.method === "Runtime.exceptionThrown")
      logs.push("EXC " + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    if (m.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(m.params.type))
      logs.push(`${m.params.type}: ` + m.params.args.map((a) => a.value ?? a.description).join(" "));
    if (m.method === "Log.entryAdded" && ["error", "warning"].includes(m.params.entry.level))
      logs.push(`log ${m.params.entry.level}: ${m.params.entry.text} ${m.params.entry.url ?? ""}`);
  };
  const send = (method, params = {}) =>
    new Promise((r) => {
      pending[++id] = r;
      ws.send(JSON.stringify({ id, method, params }));
    });
  await send("Runtime.enable");
  await send("Log.enable");
  await send("Page.enable");
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const evaluate = async (expression) =>
    (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.value;
  const tap = async (x, y) => {
    const rx = Math.round(x);
    const ry = Math.round(y);
    await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: rx, y: ry }] });
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x: rx, y: ry, button: "left", clickCount: 1 });
    await sleep(60);
    await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: rx, y: ry, button: "left", clickCount: 1 });
  };
  const key = async (key, code, windowsVirtualKeyCode) => {
    await send("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode });
  };
  const close = () => {
    try {
      ws.close();
    } catch {}
  };
  return { send, sleep, evaluate, tap, key, logs, close, url: page.url };
}