import { withPage } from './_cdp.mjs';

const res = await withPage(async (p) => {
  const groups = await p.eval(`(async () => {
    const r = await fetch('/api/v4/user/tokens/permission_groups?per_page=500', { credentials: 'include', headers: { accept: 'application/json' } });
    const j = await r.json();
    return JSON.stringify((j.result || []).map(g => ({ id: g.id, name: g.name, scopes: g.scopes })));
  })()`);
  const list = JSON.parse(groups);
  return list.filter((g) => /worker|d1|dispatch|pages/i.test(g.name) || (g.scopes || []).some((s) => /workers|d1/i.test(s)));
});

for (const g of res) console.log(`${g.name} | ${g.id} | ${(g.scopes || []).join(',')}`);
console.log('всего найдено:', res.length);
