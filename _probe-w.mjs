const U = 'https://os-service.grigori92.workers.dev';

for (const p of ['/health', '/', '/admin', '/privacy', '/api/services', '/styles.css', '/img/hero.jpg']) {
  const t0 = Date.now();
  try {
    const r = await fetch(U + p, { headers: { 'user-agent': 'check' } });
    const b = await r.arrayBuffer();
    console.log(p.padEnd(16), r.status, String(Date.now() - t0).padStart(4) + 'ms', (b.byteLength / 1024).toFixed(0) + 'КБ', (r.headers.get('content-type') || '').slice(0, 28));
  } catch (e) {
    console.log(p.padEnd(16), 'ERR', String(e.message).slice(0, 50));
  }
}
