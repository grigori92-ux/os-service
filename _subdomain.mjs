const TOKEN = (await import('node:fs')).readFileSync('.cf-token', 'utf8').trim();
const ACCOUNT = '4b089c3484eddb3a5263ff2f9b5e2a7d';

const call = async (method, path, body) => {
  const r = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    method,
    headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, j };
};

// что уже есть
const cur = await call('GET', `/accounts/${ACCOUNT}/workers/subdomain`);
console.log('текущий поддомен:', cur.status, JSON.stringify(cur.j.result || cur.j.errors));

if (cur.status !== 200 || !cur.j.result?.subdomain) {
  const candidates = ['grigori92', 'grigori92-os', 'os-service-grigori92', 'grigori92dev'];
  for (const name of candidates) {
    const res = await call('PUT', `/accounts/${ACCOUNT}/workers/subdomain`, { subdomain: name });
    console.log(`пробую "${name}":`, res.status, JSON.stringify(res.j.result || res.j.errors));
    if (res.status === 200 && res.j.result?.subdomain) {
      console.log('занят поддомен:', res.j.result.subdomain);
      break;
    }
  }
}
