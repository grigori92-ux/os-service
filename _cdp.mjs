/** Мини-клиент Chrome DevTools Protocol: навигация и выполнение JS в реальном Chrome. */
import fs from 'node:fs';

const CDP = 'http://127.0.0.1:9222';

async function target() {
  const list = await (await fetch(CDP + '/json/list')).json();
  const page = list.find((t) => t.type === 'page');
  if (!page) throw new Error('нет открытой вкладки');
  return page.webSocketDebuggerUrl;
}

export async function withPage(fn) {
  const ws = new WebSocket(await target());
  let id = 0;
  const pending = new Map();

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const msgId = ++id;
    pending.set(msgId, { resolve, reject });
    ws.send(JSON.stringify({ id: msgId, method, params }));
  });

  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });

  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      const { resolve, reject } = pending.get(m.id);
      pending.delete(m.id);
      m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
    }
  };

  await send('Page.enable');
  await send('Runtime.enable');

  const api = {
    send,
    async goto(url, waitMs = 3500) {
      await send('Page.navigate', { url });
      await new Promise((r) => setTimeout(r, waitMs));
    },
    async eval(expression, awaitPromise = true) {
      const r = await send('Runtime.evaluate', {
        expression, awaitPromise, returnByValue: true, userGesture: true
      });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + JSON.stringify(r.exceptionDetails.exception?.description || ''));
      return r.result?.value;
    },
  };

  try { return await fn(api); }
  finally { ws.close(); }
}
