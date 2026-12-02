import { withPage } from './_cdp.mjs';

const res = await withPage(async (p) => {
  const out = await p.eval(`(async () => {
    const r = await fetch('/api/v4/accounts?per_page=50', { credentials: 'include', headers: { accept: 'application/json' } });
    const j = await r.json();
    return JSON.stringify((j.result || []).map(a => ({ id: a.id, name: a.name })));
  })()`);
  return out;
});

console.log(res);
