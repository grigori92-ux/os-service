import { withPage } from './_cdp.mjs';
import fs from 'node:fs';

const ACCOUNT = '4b089c3484eddb3a5263ff2f9b5e2a7d';
const PERMS = [
  'e086da7e2179491d91ee5f35b3ca210a', // Workers Scripts Write
  '09b2857d1c31407795e75e3fed8617a1', // D1 Write
  'c1fde68c7bcc44588cbb6ddbc16d6480'  // Account Settings Read
];

const payload = {
  name: 'os-service-deploy',
  policies: [{
    effect: 'allow',
    resources: { ['com.cloudflare.api.account.' + ACCOUNT]: '*' },
    permission_groups: PERMS.map((id) => ({ id }))
  }]
};

const res = await withPage(async (p) => {
  return p.eval(`(async () => {
    const r = await fetch('/api/v4/user/tokens', {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: ${JSON.stringify(JSON.stringify(payload))}
    });
    const t = await r.text();
    return r.status + '::' + t.slice(0, 500);
  })()`);
});

const [status, text] = res.split('::');
console.log('HTTP', status);
console.log(text);

if (status === '200') {
  const j = JSON.parse(text);
  if (j.result?.value) {
    fs.writeFileSync('.cf-token', j.result.value, 'utf8');
    console.log('\nтокен сохранён, длина', j.result.value.length);
  }
}
