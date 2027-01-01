// Installs the test APK on the connected (virtual) phone and checks the things only a real Android can show.
// Talks to the app's web view over Chrome's debugging protocol. Usage: node phone.mjs app-debug.apk
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const PKG = 'com.pixelartgames.boardgamesite';
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 64e6, timeout: 120000 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync('phone-screens', { recursive: true });
const shot = (name) => writeFileSync('phone-screens/' + name + '.png', execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64e6 }));
// colour of the strip behind the clock, straight from the screen
const strip = () => { const b = execFileSync('adb', ['exec-out', 'screencap'], { maxBuffer: 64e6 }); const w = b.readUInt32LE(0), h = b.readUInt32LE(4), o = b.length - w * h * 4 + (w * 12 + (w >> 1)) * 4; return [b[o], b[o + 1], b[o + 2]]; };
let failed = 0;
const check = (name, ok, extra = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== '' ? '  [' + extra + ']' : '')); if (!ok) failed++; };

async function connect() {
  for (let i = 0; i < 40; i++) {
    try {
      const pid = adb('shell', 'pidof', PKG).trim().split(' ')[0];
      adb('forward', 'tcp:9222', 'localabstract:webview_devtools_remote_' + pid);
      const t = (await (await fetch('http://127.0.0.1:9222/json')).json()).find((x) => x.type === 'page');
      if (t) {
        const ws = new WebSocket(t.webSocketDebuggerUrl);
        await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
        let id = 0; const wait = new Map();
        ws.onmessage = (m) => { const d = JSON.parse(m.data); if (wait.has(d.id)) { wait.get(d.id)(d); wait.delete(d.id); } };
        const send = (method, params = {}) => new Promise((r, j) => { const n = ++id; wait.set(n, r); setTimeout(() => j(new Error(method + ' timed out')), 45000); ws.send(JSON.stringify({ id: n, method, params })); });
        return {
          close: () => ws.close(),
          run: async (js) => { const d = await send('Runtime.evaluate', { expression: '(async()=>{' + js + '})()', awaitPromise: true, returnByValue: true, userGesture: true }); if (d.result?.exceptionDetails) throw new Error(d.result.exceptionDetails.exception?.description || 'page error'); return d.result?.result?.value; }
        };
      }
    } catch (e) { /* not up yet */ }
    await sleep(1500);
  }
  throw new Error('The app did not open. ' + adb('logcat', '-d', '-t', '300', '*:E').slice(-4000));
}
let page;
const go = async (path, ms = 5000) => { await page.run(`setTimeout(()=>{location.href=${JSON.stringify(path)}},50)`); await sleep(ms); };
const where = () => page.run('return location.origin+location.pathname');
const back = async (to) => { adb('shell', 'input', 'keyevent', '4'); for (let i = 0; i < 10; i++) { await sleep(1500); if (!to || (await where().catch(() => '')).endsWith(to)) break; } await sleep(1500); };
const front = () => adb('shell', 'dumpsys', 'activity', 'activities').match(/(?:topResumedActivity|mResumedActivity|ResumedActivity)[^\n]*/)?.[0] || '';
const open = () => adb('shell', 'am', 'start', '-n', PKG + '/.MainActivity');

try {
  // the virtual phone's own slow apps must not cover ours with "isn't responding" boxes
  adb('shell', 'settings', 'put', 'global', 'hide_error_dialogs', '1'); adb('shell', 'am', 'broadcast', '-a', 'android.intent.action.CLOSE_SYSTEM_DIALOGS');
  adb('install', '-r', process.argv[2]);
  console.log('permissions: ' + [...new Set(adb('shell', 'dumpsys', 'package', PKG).match(/requested permissions:[\s\S]*?install permissions/)?.[0].match(/[a-zA-Z.]+permission[a-zA-Z._]+/g) || [])].join(', '));
  open();
  await sleep(1200); shot('0-launch');
  page = await connect(); await sleep(6000);
  const info = await page.run('return {url:location.href,app:document.documentElement.className,plugins:Object.keys(Capacitor.Plugins),top:getComputedStyle(document.documentElement).getPropertyValue("--safe-area-inset-top"),env:(()=>{const d=document.createElement("div");d.style.paddingTop="env(safe-area-inset-top)";document.body.append(d);const v=getComputedStyle(d).paddingTop;d.remove();return v})(),h:innerHeight,w:innerWidth,ua:navigator.userAgent}');
  console.log(JSON.stringify(info));
  check('opens as boardgamesite.com in app mode', info.url.startsWith('https://boardgamesite.com/') && info.app.includes('in-app'), info.url);
  for (const p of ['App', 'SplashScreen', 'SystemBars', 'LocalNotifications', 'Share', 'ScreenEdges']) check('has ' + p, info.plugins.includes(p));
  shot('1-welcome');
  await page.run('localStorage.setItem("bgs-onboarded",JSON.stringify("play"));localStorage.setItem("bgs-consent",JSON.stringify("declined"))');
  await go('/'); shot('2-home');
  let px = strip(); check('the strip behind the clock is cream', px[0] > 240 && px[2] < 240, px.join());

  await go('/play/chess');
  const c = await page.run('return {u:location.pathname,sq:document.querySelectorAll("[data-file]").length,bar:document.querySelector(".sidebar").getBoundingClientRect().top,pad:getComputedStyle(document.querySelector(".sidebar")).paddingTop,tab:innerHeight-document.querySelector(".tabbar").getBoundingClientRect().bottom,tabpad:getComputedStyle(document.querySelector(".tabbar")).paddingBottom,wide:document.documentElement.scrollWidth>innerWidth}');
  check('chess opens with its clean address and board', c.u === '/play/chess' && c.sq === 64, JSON.stringify(c)); shot('3-chess');
  check('page fits the screen', !c.wide);
  await page.run('document.getElementById("max-btn").click()'); await sleep(2500); shot('3b-chess-full'); px = strip(); check('the strip is dark in full screen', px[0] < 80, px.join()); await back(); check('back closes full screen', (await page.run('return !document.body.classList.contains("maxed")')) && (await where()).endsWith('/play/chess'));
  await back('.com/'); check('back from chess goes to Play', (await where()) === 'https://boardgamesite.com/', await where());
  await go('/daily'); shot('4-daily'); await back('.com/'); check('back from a tab goes to Play', (await where()) === 'https://boardgamesite.com/', await where());

  await go('/learn/chess/path'); await go('/learn/chess/how-the-knight-moves'); await back('/path'); check('back from a lesson goes to its path', (await where()).endsWith('/learn/chess/path'), await where());

  // the database key accepts the app: a made-up login must be refused as a wrong password, not as a blocked address
  const login = await page.run('const m=await import("/assets/js/firebase.js");try{await m.signInWithEmail("nobody@example.com","not-a-real-login");return "signed in"}catch(e){return String(e.code||e.message)}');
  check('sign-in server answers the app', /invalid-credential|user-not-found|wrong-password|invalid-login/i.test(login), login);

  const google = await page.run('return {plugin:!!Capacitor.Plugins.FirebaseAuthentication,button:document.documentElement.classList.contains("has-google")}');
  check('Google button shows only when Google sign-in is built in', google.plugin === google.button, google.plugin ? 'included' : 'not included');

  // reminders
  adb('shell', 'pm', 'grant', PKG, 'android.permission.POST_NOTIFICATIONS');
  await page.run('localStorage.setItem("bgs-app-reminders",JSON.stringify("on"))'); await go('/account');
  check('the app is still in front', front().includes(PKG), front().trim());
  const pend = await page.run('return (await Capacitor.Plugins.LocalNotifications.getPending()).notifications.map(n=>({id:n.id,t:n.title,at:n.schedule&&n.schedule.at}))');
  check('three reminders are planned', pend.length === 3, JSON.stringify(pend));
  check('the Me tab switch is on', await page.run('const b=document.getElementById("app-reminders");return !!b&&b.checked&&b.getClientRects().length>0')); shot('5-me');
  await page.run('await Capacitor.Plugins.LocalNotifications.schedule({notifications:[{id:999,title:"Your 4-day streak ends tonight",body:"One quick game or puzzle keeps it going.",channelId:"reminders",isExactNotification:false,extra:{url:"/daily"},schedule:{at:new Date(Date.now()+4000),allowWhileIdle:true,isExactNotification:false}}]})');
  adb('shell', 'input', 'keyevent', '3');
  let note = ''; for (let i = 0; i < 60 && !note; i++) { await sleep(3000); const d = adb('shell', 'dumpsys', 'notification', '--noredact'); note = d.includes('pkg=' + PKG) ? (d.match(/icon=Icon\([^)]*\)/)?.[0] || 'shown') : ''; }
  check('a reminder appears while the app is closed', !!note, note);
  adb('shell', 'cmd', 'statusbar', 'expand-notifications'); await sleep(2000); shot('6-reminder'); adb('shell', 'cmd', 'statusbar', 'collapse');

  // outside links leave the app
  open(); await sleep(2500);
  await page.run('const a=document.createElement("a");a.href="https://www.youtube.com/@Pixel-Art-Games-000";a.textContent="x";document.body.append(a);setTimeout(()=>a.click(),50)'); await sleep(5000);
  const f = front(); check('outside links open outside the app', !f.includes(PKG), f.trim()); adb('shell', 'am', 'force-stop', 'com.android.chrome'); open(); await sleep(3000);
  check('the app stays where it was', (await where()).startsWith('https://boardgamesite.com/'), await where());

  // no internet
  adb('shell', 'cmd', 'connectivity', 'airplane-mode', 'enable'); await sleep(3000);
  await go('/play/solitaire'); check('Solitaire works offline', await page.run('return document.querySelectorAll(".pc").length>20')); shot('7-offline');
  await go('/learn/chess/how-the-knight-moves'); check('a lesson works offline', await page.run('return document.querySelectorAll("[data-file], .sq, [data-sq]").length>=60'), await where()); shot('8-lesson');
  adb('shell', 'cmd', 'connectivity', 'airplane-mode', 'disable');

  // dark theme
  await page.run('localStorage.setItem("bgs-theme","dark")'); await go('/'); shot('9-dark'); px = strip(); check('the strip is dark in the dark theme', px[0] < 80, px.join());
  await back(); check('back on Play leaves the app', !front().includes(PKG), front().trim());
  const crash = adb('logcat', '-d', '-b', 'crash'); check('no crashes', !crash.includes(PKG), crash.includes(PKG) ? crash.slice(0, 1500) : '');
} catch (e) { failed++; console.log('FAIL stopped: ' + e.message); try { shot('error'); } catch (x) { /* */ } }
console.log(failed ? failed + ' FAILED' : 'ALL PASSED');
process.exit(failed ? 1 : 0);
