import { withPage } from './_cdp.mjs';

const res = await withPage(async (p) => {
  await p.goto('https://dash.cloudflare.com/profile/api-tokens', 6000);
  const title = await p.eval('document.title');
  const text = await p.eval('document.body.innerText.slice(0, 600)');
  const cookies = await p.eval('document.cookie.slice(0, 300)');
  const url = await p.eval('location.href');
  return { title, url, loggedIn: !/log in|sign in|Вход/i.test(text), text, cookies };
});

console.log('URL:', res.url);
console.log('title:', res.title);
console.log('похоже, вход выполнен:', res.loggedIn);
console.log('--- текст страницы ---');
console.log(res.text);
console.log('--- cookies (видимые) ---');
console.log(res.cookies || '(пусто — HttpOnly)');
