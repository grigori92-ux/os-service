import { withPage } from './_cdp.mjs';

const res = await withPage(async (p) => {
  const metas = await p.eval(`JSON.stringify([...document.querySelectorAll('meta')].map(m => [m.name||m.getAttribute('property'), m.content]).filter(x => x[0]))`);
  const getProbe = await p.eval(`(async () => {
    const r = await fetch('/api/v4/user/tokens', { credentials: 'include', headers: { accept: 'application/json' } });
    const t = await r.text();
    return r.status + ' | ' + t.slice(0, 200);
  })()`);
  const cookiesAll = await p.eval(`document.cookie`);
  const globals = await p.eval(`JSON.stringify(Object.keys(window).filter(k => /csrf|cf_|token/i.test(k)).slice(0, 20))`);
  return { metas, getProbe, cookiesAll, globals };
});

console.log('meta:', res.metas);
console.log('\nGET /api/v4/user/tokens →', res.getProbe);
console.log('\ncookies:', res.cookiesAll.slice(0, 400));
console.log('\nглобалы:', res.globals);
