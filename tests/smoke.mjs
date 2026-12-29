// Parcours de l'app publiée (public/) dans Chromium, en mode démo.
// Un serveur local reproduit Cloudflare : /index.html est redirigé vers /.
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
let chromium;
try { ({ chromium } = createRequire(import.meta.url)('playwright')); }
catch { console.log('IGNORÉ : Playwright n’est pas installé, parcours non testés.'); process.exit(0); }

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const server = createServer((req, res) => {
  const path = decodeURIComponent(req.url.split('?')[0]);
  if (path === '/index.html') { res.writeHead(301, { Location: '/' }); return res.end(); }
  const file = join(ROOT, path === '/' ? 'index.html' : path.slice(1));
  if (!file.startsWith(ROOT) || !existsSync(file)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' }); res.end(readFileSync(file));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const URL = `http://127.0.0.1:${server.address().port}/`;

let failed = 0;
const ok = (cond, label, extra = '') => { console.log(`${cond ? '  ok ' : '  ÉCHEC'} ${label}${!cond && extra ? ' · ' + extra : ''}`); if (!cond) failed++; };

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 393, height: 852 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });

// Données de démo avec un foyer à deux, budget du mois équilibré au centime
const DEMO_FOYER = () => {
  const k = monthKey();
  S.household = { on: true, members: [{ id: 'moi', name: 'Moi', income: 2600 }, { id: 'm2', name: 'Léa', income: 2100 }], split: { mode: 'revenus', shares: {} } };
  S.settings.plaisir = 200; for (const a of S.accounts) a.owner = 'moi';
  const it = (n, a, by, pt = true) => ({ id: uid(), n, a, by, r: true, ...(pt ? { pt: true } : {}) });
  S.pot[k] = { items: [it('Loyer', 1150, 'moi'), it('Électricité', 84.37, 'm2'), it('Courses', 520.12, 'm2'), it('Internet', 29.99, 'moi')],
    perso: [{ id: uid(), n: 'Perso', a: 500, r: true, pt: true }], transfers: [], inc: { moi: 2600, m2: 2100 }, seeded: true, persoSeeded: true };
  const c = controlOf(k); S.pot[k].perso[0].a = Math.round((500 + c.ecart) * 100) / 100;
  potMonth = k; render();
};
const skipIntro = async () => { if (await page.$('#intro')) await page.click('#intro [data-act="introDone"]'); };
const fresh = async () => {
  await page.goto(URL); await page.waitForSelector('#f-setup, #f-unlock'); await skipIntro();
  await page.click('[data-act="demo"]'); await page.waitForSelector('.tabs');
  await page.evaluate(DEMO_FOYER);
};

console.log('Démarrage');
await page.goto(URL); await page.waitForSelector('#f-setup');
ok(errors.length === 0, 'page chargée sans erreur (empreinte CSP valide)', errors.join(' | '));

console.log('Présentation');
ok(await page.isVisible('#intro') && /Bienvenue/.test(await page.textContent('#intro h2')), 'première ouverture : la présentation s’affiche');
let screens = 1; while (await page.isEnabled('#intro [data-act="introNext"]')) { await page.click('#intro [data-act="introNext"]'); screens++; }
ok(screens === 6 && await page.isVisible('#intro [data-act="introCreate"]') && await page.isVisible('#intro [data-act="introDemo"]'), '6 écrans, puis « Créer mon coffre » et « Essayer avec des données fictives »', String(screens));
ok(/écran d’accueil/.test(await page.textContent('#intro')), 'dans Safari : consigne d’installation sur l’écran d’accueil avant de créer le coffre');
await page.click('#intro [data-act="introCreate"]');
ok(!(await page.$('#intro')) && await page.evaluate(() => document.activeElement?.id === 'p1'), '« Créer mon coffre » : présentation fermée, mot de passe prêt à saisir');
ok(/12 caractères minimum/.test(await page.textContent('#f-setup')), 'création du coffre : la vraie règle (12 caractères)');
await page.click('[data-act="pwshow"]');
ok(await page.getAttribute('#p1', 'type') === 'text', '« Afficher le mot de passe »');
await page.goto(URL); await page.waitForSelector('#f-setup');
ok(!(await page.$('#intro')), 'présentation vue : elle ne revient pas toute seule');
await page.click('[data-act="introReplay"]');
ok(await page.isVisible('#intro'), '« Revoir la présentation » depuis l’écran de création'); await page.click('#intro [data-act="introDone"]');
ok(await page.evaluate(() => typeof APP_VERSION === 'string' && APP_VERSION !== 'dev' && CHANGELOG.length > 0), 'version et historique injectés par le build');
ok(await page.evaluate(() => !gdConfigured() && !document.querySelector('[data-act=gdRestoreStart]')), 'sauvegarde automatique non configurée : aucun lien Google Drive');

console.log('Service worker et hors ligne');
await page.evaluate(() => navigator.serviceWorker.ready); await page.waitForTimeout(500);
await page.context().setOffline(true);
for (const u of ['', 'index.html', 'autre?x=1']) { await page.goto(URL + u); ok(await page.title() === 'Patrimoine', `hors ligne : /${u} s’ouvre`); }
await page.context().setOffline(false);

console.log('Navigation');
await fresh();
ok(await page.evaluate(() => [...document.querySelectorAll('.tab span')].map(s => s.textContent).join(',')) === 'Accueil,Foyer,Ce mois,Comptes,Résumé', 'onglets avec le foyer activé');
await page.evaluate(() => { S.pot[monthKey()].items[3].pt = false; render(); });
await page.click('.tab[data-view="foyer"]');
ok(await page.textContent('h1') === 'Foyer', 'onglet Foyer');
const before = await page.evaluate(() => document.querySelectorAll('.ptlist li.done').length);
await page.click('.ptlist li:not(.done) [data-act="point"]');
ok(await page.evaluate(() => document.querySelectorAll('.ptlist li.done').length) === before + 1, 'pointer une charge');
for (const v of ['communes', 'perso', 'virements', 'revenus']) {
  await page.click(`[data-act="foyersub"][data-v="${v}"]`); ok(await page.isVisible('[data-act="back"]'), `section ${v}`); await page.click('[data-act="back"]');
}
for (const [act, sel] of [['quickperso', '#f-perso'], ['quickrefund', '#f-refund'], ['quicktransfer', '#f-transfer'], ['quickcharge', '#f-charge']]) {
  await page.click('[data-act="quick"]'); await page.click(`[data-act="${act}"]`);
  ok(await page.isVisible(sel), `bouton + : ${act}`); await page.click('.sheet button[data-act="close"]');
}
for (const v of ['saisie', 'comptes', 'resume', 'home']) { await page.click(`.tab[data-view="${v}"]`); ok(await page.isVisible('main'), `onglet ${v}`); }

console.log('Foyer : tri et recherche');
await fresh();
await page.evaluate(() => { const it = S.pot[monthKey()].items; it[0].d = 5; it[1].d = 20; it[2].d = 12; delete it[3].d; it.forEach(i => delete i.pt); go('foyer'); });
const order = async key => page.evaluate(k => [...document.querySelectorAll(`[data-list="${k}"] > li`)].filter(li => !li.hidden).map(li => li.querySelector('span span')?.childNodes[0]?.textContent || li.innerText.split('\n')[0]), key);
const names = async key => page.evaluate(k => [...document.querySelectorAll(`[data-list="${k}"] > li`)].filter(li => !li.hidden).map(li => li.innerText.split('\n')[0].trim()), key);
await page.click('[data-act="fsort"][data-v="date"]');
let ord = await names('pt');
ok(ord.slice(0, 3).join('|') === 'Électricité|Courses|Loyer' && ord.indexOf('Internet') > ord.indexOf('Loyer'), 'tri par date : la plus récente d’abord, sans date à la fin', ord.join('|'));
await page.click('[data-act="fsort"][data-v="amount"]');
const amts = await page.evaluate(() => [...document.querySelectorAll('[data-list="pt"] > li')].map(li => +li.dataset.a));
ok(amts.length === 5 && amts.every((v, i) => !i || amts[i - 1] >= v), 'tri par montant : le plus élevé d’abord', amts.join('|'));
await page.click('[data-act="fsort"][data-v="name"]');
ord = await names('pt');
ok(ord.join('|') === [...ord].sort((a, b) => a.localeCompare(b, 'fr')).join('|'), 'tri par nom', ord.join('|'));
ok(await page.evaluate(() => ui.fsort) === 'name', 'tri mémorisé');
await page.fill('[data-flt="pt"]', 'electricite');
ord = await names('pt');
ok(ord.length === 1 && ord[0] === 'Électricité' && /1 résultat · total 84/.test(await page.textContent('[data-cnt="pt"]')), 'recherche sans accent ni majuscule : résultat, nombre et total', ord.join('|'));
await page.fill('[data-flt="pt"]', 'zzz');
ok((await names('pt')).length === 0 && /Aucune dépense/.test(await page.textContent('[data-cnt="pt"]')), 'recherche sans résultat');
await page.fill('[data-flt="pt"]', '');
ok((await names('pt')).length === 5, 'recherche effacée : toute la liste revient');
await page.click('[data-act="foyersub"][data-v="communes"]');
await page.fill('[data-flt="com"]', 'COUR');
ok((await names('com')).join('|') === 'Courses', 'Dépenses communes : recherche par objet');
await page.click('[data-act="back"]');
await page.click('[data-act="quick"]'); await page.click('[data-act="quickcharge"]');
ok(await page.inputValue('#c-d') === String(new Date().getDate()), 'nouvelle dépense : jour prérempli avec la date du jour');
await page.fill('#c-n', 'Pharmacie'); await page.fill('#c-a', '12,5'); await page.fill('#c-d', '40'); await page.click('#f-charge [type=submit]');
ok(await page.isVisible('#f-charge'), 'jour invalide refusé');
await page.fill('#c-d', '3'); await page.click('#f-charge [type=submit]');
ok(await page.evaluate(() => S.pot[monthKey()].items.find(i => i.n === 'Pharmacie')?.d) === 3, 'jour enregistré avec la dépense');
ok(await page.evaluate(() => { const k = monthKey(), n = addMonths(k, 1); S.pot[k].items.find(i => i.n === 'Pharmacie').r = true; delete S.pot[n]; return seedMonth(n).then(() => S.pot[n].items.find(i => i.n === 'Pharmacie')?.d); }) === 3, 'charge fixe reprise le mois suivant avec son jour');

console.log('Solde calculé');
const sol = await page.evaluate(() => { const a = S.accounts.find(x => !isCash(x)), k = monthKey(), prev = addMonths(k, -1);
  S.entries[prev][a.id] = { value: 2554.28 }; S.entries[k][a.id] = { auto: true, value: 0, moves: [{ d: 2, a: -839 }] }; refreshAuto(); return { v: S.entries[k][a.id].value, s: numStr(1715.2800000000002), s2: numStr(0.1 + 0.2) }; });
ok(sol.v === 1715.28 && sol.s === '1715,28' && sol.s2 === '0,3', 'solde calculé arrondi au centime, champs sans décimales parasites', JSON.stringify(sol));

console.log('Contrôle du mois');
const ctrl = async setup => { await fresh(); return page.evaluate(src => { const k = monthKey(), prev = addMonths(k, -1); eval(src); const c = controlOf(k); return { e: Math.round(c.ecart * 100) / 100, f: Math.round(c.ecartFin * 100) / 100, a: Math.round(c.attente * 100) / 100 }; }, setup); };
let r = await ctrl('');
ok(r.e === 0 && r.f === 0, 'budget équilibré : écart nul', JSON.stringify(r));
ok(Math.abs(r.a) > 1, 'régularisation en attente comptée', JSON.stringify(r));
r = await ctrl(`S.pot[k].transfers.push({ id: uid(), from: 'm2', to: 'moi', a: 100, reg: true });`);
ok(r.e === 0, 'remboursement partiel du conjoint : écart inchangé', JSON.stringify(r));
r = await ctrl(`S.pot[k].perso.push({ id: uid(), n: 'À venir', a: 300, r: true });`);
ok(r.e === 0 && r.f === -300, 'charge non pointée : hors écart, comptée dans l’écart prévu', JSON.stringify(r));
r = await ctrl(`S.pot[k].items[0].pt = false;`);
ok(r.f === 0, 'charge commune non pointée : écart prévu nul', JSON.stringify(r));
r = await ctrl(`S.pot[prev] = { items: [], perso: [{ id: 'c1', n: 'Pharmacie', a: 30, r: false, pt: true }], transfers: [] }; S.pot[k].perso.push({ id: uid(), n: 'Remb.', a: -30, r: false, rb: true, of: { k: prev, id: 'c1', n: 'Pharmacie' } });`);
ok(r.e === 30, 'remboursement reçu : compté comme une entrée', JSON.stringify(r));

console.log('Aide et mises à jour');
await fresh();
await page.click('[data-act="settings"]');
ok(/Aide/.test(await page.textContent('.sheet .menu li:first-child')), 'Réglages : l’Aide en tête');
await page.click('[data-act="setpage"][data-p="aide"]');
ok(await page.evaluate(() => document.querySelectorAll('.sheet details.faq').length) >= 8 && await page.isVisible('.sheet a[href="./confidentialite"]'), 'Aide : questions fréquentes et liens confidentialité, conditions');
await page.click('.sheet [data-act="introReplay"]');
ok(await page.isVisible('#intro') && !(await page.$('#intro [data-act="introCreate"]')), 'Aide › Revoir la présentation (sans bouton de création)');
while (await page.isEnabled('#intro [data-act="introNext"]')) await page.click('#intro [data-act="introNext"]');
await page.click('#intro [data-act="introDone"]');
const upd = await page.evaluate(async () => { await loadNext(); const fetched = Array.isArray(code.next); code.status = 'update'; code.next = [{ version: '9.9', date: '2030-01-01', titre: 'Essai', nouveautes: ['Une nouveauté'] }]; paintCode(); const bar = document.querySelector('#codebar')?.innerText || ''; sheetCode(); return { fetched, bar, sheet: document.querySelector('.sheet')?.innerText || '' }; });
ok(upd.fetched, 'historique publié lu avant une mise à jour (changelog.json)');
ok(/Nouvelle version disponible : 9\.9 · Essai/.test(upd.bar) && !/ne l’installe pas/.test(upd.bar), 'bandeau de mise à jour : version et titre, sans « ne l’installe pas »', upd.bar);
ok(/Une nouveauté/.test(upd.sheet), '« Nouveautés » : ce qu’apporte la version proposée');
await page.evaluate(() => { closeSheet(); code.status = 'ok'; paintCode(); });

console.log('Analyse par IA');
await fresh();
let aiMode = 'ok';
await page.route('https://api.anthropic.com/**', r => {
  const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json' };
  if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: h });
  if (aiMode === 'down') return r.abort('internetdisconnected');
  if (aiMode === 'key') return r.fulfill({ status: 401, headers: h, body: JSON.stringify({ error: { type: 'authentication_error', message: 'invalid x-api-key' } }) });
  return r.fulfill({ status: 200, headers: h, body: JSON.stringify({ content: [{ type: 'text', text: '## Tendance\nStable.' }] }) });
});
const ana = async setup => page.evaluate(async src => { S.settings.ai = { provider: 'anthropic', key: 'sk-test', model: '' }; resumeMonth = monthKey(); go('resume'); delete S.analyses[monthKey()];
  eval(src); await runAnalysis(monthKey()); return { done: !!S.analyses[monthKey()], sheet: document.querySelector('.sheet')?.innerText || '' }; }, setup);
let a1 = await ana('');
ok(a1.done && !a1.sheet, 'analyse réussie', a1.sheet);
a1 = await ana(`const s0 = summary, bad = addMonths(monthKey(), -1); window.__s0 = s0; summary = k => { if (k === bad) throw new Error('mois cassé'); return s0(k); };`);
await page.evaluate(() => { summary = window.__s0; });
ok(a1.done && /mis de côté/.test(a1.sheet) && /mois cassé/.test(a1.sheet), 'un mois au résumé illisible : analyse faite sans lui, mois et détail signalés', a1.sheet);
await page.evaluate(() => closeSheet()); aiMode = 'down';
a1 = await ana('');
ok(!a1.done && /Impossible de joindre/.test(a1.sheet) && /Détail technique/.test(a1.sheet), 'service injoignable : fiche avec le détail technique', a1.sheet);
await page.evaluate(() => closeSheet()); aiMode = 'key';
a1 = await ana('');
ok(!a1.done && /Analyse impossible/.test(a1.sheet) && /401|clé/i.test(a1.sheet), 'clé refusée : fiche avec la raison', a1.sheet);
await page.evaluate(() => closeSheet()); aiMode = 'ok';
await page.route('https://api.mistral.ai/**', r => {
  const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json' };
  if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: h });
  return r.fulfill({ status: 200, headers: h, body: JSON.stringify({ choices: [{ message: { role: 'assistant', content: [{ type: 'thinking', thinking: [{ type: 'text', text: 'brouillon' }] }, { type: 'text', text: '## Tendance\nRéponse en morceaux.' }] } }] }) });
});
const mi = await page.evaluate(async () => { S.settings.ai = { provider: 'mistral', key: 'k', model: '' }; delete S.analyses[monthKey()]; await runAnalysis(monthKey()); return { t: S.analyses[monthKey()]?.t, sheet: document.querySelector('.sheet')?.innerText || '' }; });
ok(mi.t === '## Tendance\nRéponse en morceaux.' && !mi.sheet, 'Mistral : réponse en plusieurs morceaux lue (réflexion ignorée)', JSON.stringify(mi));
await page.evaluate(() => closeSheet());
await page.unroute('https://api.mistral.ai/**');
await page.route('https://api.mistral.ai/**', r => {
  const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json' };
  if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: h });
  const max = JSON.parse(r.request().postData()).max_tokens;
  return r.fulfill({ status: 200, headers: h, body: JSON.stringify({ choices: [{ finish_reason: 'length', message: { content: [{ type: 'thinking', thinking: [{ type: 'text', text: 'x'.repeat(10) }] }] } }], _max: max }) });
});
const cut = await page.evaluate(async () => { delete S.analyses[monthKey()]; await runAnalysis(monthKey()); return { done: !!S.analyses[monthKey()], sheet: document.querySelector('.sheet')?.innerText || '' }; });
ok(!cut.done && /coupée avant la fin/.test(cut.sheet) && /sans raisonnement/.test(cut.sheet), 'réponse coupée pendant la réflexion : message explicite', cut.sheet);
ok(await page.evaluate(() => AI.mistral.body('m', 's', 't').max_tokens >= 4000 && AI.anthropic.body('m', 's', 't').max_tokens >= 4000), 'longueur de réponse permise relevée (4 000 jetons)');
await page.evaluate(() => { closeSheet(); S.settings.ai = null; });

console.log('v1.20');
await fresh();
await page.click('.tab[data-view="foyer"]');
await page.click('[data-act="ptkind"][data-v="c"]');
let kinds = await page.evaluate(() => [...document.querySelectorAll('[data-list="pt"] > li')].filter(li => !li.hidden).map(li => li.dataset.kind));
ok(kinds.length === 4 && kinds.every(k => k === 'c') && /4 résultats/.test(await page.textContent('[data-cnt="pt"]')), 'À pointer › Communes : seulement les dépenses communes, nombre et total', kinds.join());
await page.click('[data-act="ptkind"][data-v="p"]');
kinds = await page.evaluate(() => [...document.querySelectorAll('[data-list="pt"] > li')].filter(li => !li.hidden).map(li => li.dataset.kind));
ok(kinds.length === 1 && kinds[0] === 'p' && await page.evaluate(() => ui.ptKind) === 'p', 'À pointer › Perso, choix mémorisé');
await page.click('[data-act="ptkind"][data-v="all"]');
const ref = await page.evaluate(() => { const k = monthKey(), prev = addMonths(k, -1);
  S.pot[prev] ||= { items: [], transfers: [] }; S.pot[prev].perso = [{ id: 'o1', n: 'Ancienne', a: 10, r: false, d: 28 }];
  S.pot[k].perso = [{ id: 'a1', n: 'Sans jour', a: 5, r: false }, { id: 'a2', n: 'Le 3', a: 5, r: false, d: 3 }, { id: 'a3', n: 'Le 20', a: 5, r: false, d: 20 }];
  return refundableCharges().map(x => x.c.n); });
ok(ref.join('|') === 'Le 20|Le 3|Sans jour|Ancienne', 'remboursement : charges triées par date (mois, puis jour ; sans jour en fin de mois)', ref.join('|'));
await page.click('.tab[data-view="home"]');
ok(!(await page.$('.statsec')), 'Accueil : plus de statistiques');
await page.click('.tab[data-view="resume"]');
const rs = await page.evaluate(() => { const st = document.querySelector('.statsec'), ct = document.querySelector('.ctrlsec'); return { st: !!st, ct: !!ct, order: st && ct ? !!(st.compareDocumentPosition(ct) & Node.DOCUMENT_POSITION_FOLLOWING) : null, why: !!document.querySelector('.why-h, .ctrl-det') }; });
ok(rs.st && rs.ct && rs.order, 'Résumé : statistiques, puis contrôle juste en dessous', JSON.stringify(rs));
ok(!rs.why, 'Contrôle : détail des calculs masqué par défaut');
await page.click('[data-act="ctrldetail"]');
ok(await page.evaluate(() => !!document.querySelector('.ctrlsec .why-h, .ctrlsec .ctrl-det') && ui.ctrlDetail === true), '« Afficher le détail des calculs » : détail visible, choix mémorisé');
await page.click('[data-act="ctrldetail"]');
// Consommation de l'API
let sent = 0;
await page.route('https://api.anthropic.com/**', r => {
  const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json' };
  if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: h });
  sent++; return r.fulfill({ status: 200, headers: h, body: JSON.stringify({ content: [{ type: 'text', text: '## Tendance\nok' }], usage: { input_tokens: 10000, output_tokens: 500 } }) });
});
const use = await page.evaluate(async () => { S.settings.ai = { provider: 'anthropic', key: 'k', model: 'claude-sonnet-5' }; S.settings.aiCost = {}; S.settings.aiUse = {};
  await runAnalysis(monthKey()); const m = aiMonth(); return { n: m.n, cost: m.cost, inT: m.inT, line: aiUseLine() }; });
// 10 000 × 3 $ + 500 × 15 $ par million = 0,0375 $ × 0,9 = 0,03375 €
ok(use.n === 1 && use.inT === 10000 && Math.abs(use.cost - 0.03375) < 1e-6 && /1 appel · environ 0,03/.test(use.line), 'consommation : jetons et coût estimé notés pour le mois', JSON.stringify(use));
ok(/Ce mois-ci : 1 appel/.test(await page.evaluate(() => { go('resume'); return document.querySelector('main').innerText; })), 'Résumé › Analyse : consommation du mois et coût estimé');
const sentBefore = sent;
const capd = await page.evaluate(async () => { S.settings.aiCost = { cap: 0.01 }; delete S.analyses[monthKey()]; await runAnalysis(monthKey()); return !!S.analyses[monthKey()]; });
ok(!capd && sent === sentBefore, 'plafond dépassé : confirmation demandée, rien n’est envoyé si refusé');
await page.evaluate(() => { S.settings.aiCost = {}; sheetAI(); });
ok(/Consommation/.test(await page.textContent('.sheet')) && await page.isVisible('#ai-cap'), 'Réglages › Analyse par IA : consommation, tarifs et plafond');
await page.evaluate(() => { closeSheet(); S.settings.ai = null; });
await page.unroute('https://api.anthropic.com/**');

console.log('v1.21');
await fresh();
await page.evaluate(() => { potMonth = monthKey(); sheetPerso(null); });
ok(await page.isChecked('#p-pt') && await page.isVisible('#f-perso [data-again]'), 'charge perso : « Déjà payée » cochée par défaut, bouton « Enregistrer et ajouter une autre »');
await page.fill('#p-n', 'Cinéma'); await page.fill('#p-a', '12');
await page.click('#f-perso [data-again]'); await page.waitForTimeout(150);
let r21 = await page.evaluate(() => ({ it: persoOf(potMonth).find(i => i.n === 'Cinéma'), form: !!document.querySelector('#f-perso'), n: document.querySelector('#p-n')?.value }));
ok(r21.it?.pt === true && r21.form && r21.n === '', 'ajouter une autre : la charge est pointée, une fiche vierge s’ouvre', JSON.stringify(r21));
await page.fill('#p-n', 'Livre'); await page.fill('#p-a', '20'); await page.uncheck('#p-pt');
await page.click('#f-perso [type=submit]:not([data-again])'); await page.waitForTimeout(150);
r21 = await page.evaluate(() => ({ it: persoOf(potMonth).find(i => i.n === 'Livre'), sheet: !!document.querySelector('.sheet #f-perso') }));
ok(r21.it && !r21.it.pt && !r21.sheet, '« Déjà payée » décochée : charge à pointer, fiche fermée', JSON.stringify(r21));
await page.evaluate(() => sheetCharge(null));
ok(await page.isChecked('#c-pt') && await page.isVisible('#f-charge [data-again]') && await page.inputValue('#c-sp') === '', 'dépense commune : « Déjà payée » cochée, répartition par défaut au départ');
await page.fill('#c-n', 'Resto'); await page.fill('#c-a', '60'); await page.selectOption('#c-sp', 'moitie');
await page.click('#f-charge [data-again]'); await page.waitForTimeout(150);
r21 = await page.evaluate(() => ({ it: potOf(potMonth).items.find(i => i.n === 'Resto'), last: S.household.split.lastSp, sp: document.querySelector('#c-sp')?.value }));
ok(r21.it?.pt === true && r21.it.sp === 'moitie' && r21.last === 'moitie' && r21.sp === 'moitie', 'nouvelle dépense : la dernière répartition utilisée est proposée', JSON.stringify(r21));
await page.evaluate(() => { closeSheet(); sheetSetPage('foyer'); });
await page.selectOption('#s-newsp', ''); await page.click('#f-members [type=submit]'); await page.waitForTimeout(150);
r21 = await page.evaluate(() => { const v = S.household.split.newSp; closeSheet(); sheetCharge(null); return { v, sp: document.querySelector('#c-sp').value }; });
ok(r21.v === '' && r21.sp === '', 'Réglages › Foyer : répartition proposée = celle du foyer', JSON.stringify(r21));
r21 = await page.evaluate(() => { S.household.split.newSp = 'moitie'; closeSheet(); sheetCharge(null); const a = document.querySelector('#c-sp').value; delete S.household.split.newSp; closeSheet(); return a; });
ok(r21 === 'moitie', 'Réglages › Foyer : répartition proposée = parts égales');
await page.evaluate(() => sheetRefund(null));
await page.fill('#r-a', '5'); await page.click('#f-refund [data-again]'); await page.waitForTimeout(150);
ok(await page.evaluate(() => !!document.querySelector('#f-refund') && document.querySelector('#r-a').value === '' && persoOf(potMonth).some(i => i.rb && i.a === -5)), 'remboursement : « Enregistrer et ajouter une autre »');
await page.evaluate(() => closeSheet());
// Bouton + : mouvements directs sur les deux comptes les plus utilisés
const accs = await page.evaluate(() => { const k = monthKey(), pl = S.accounts.filter(a => !a.closed && !isCash(a)).slice(0, 3);
  S.entries[k] ||= {}; pl.forEach((a, n) => { S.entries[k][a.id] = { ...(S.entries[k][a.id] || {}), moves: Array.from({ length: [1, 3, 2][n] }, (_, i) => ({ d: i + 1, a: 10 })) }; });
  return pl.map(a => a.name); });
await page.evaluate(() => ACT.quick());
const qm = await page.evaluate(() => [...document.querySelectorAll('[data-act="quickmove"]')].map(b => b.innerText.trim()));
ok(accs.length === 3 && qm.length === 2 && qm[0].includes(accs[1]) && qm[1].includes(accs[2]), 'bouton + : « Mouvement · compte » pour les 2 comptes les plus utilisés', JSON.stringify({ accs, qm }));
await page.click('[data-act="quickmove"]');
ok((await page.textContent('.sheet h2')).trim() === accs[1], 'mouvement direct : fiche des mouvements du compte en 2 gestes');
await page.evaluate(() => closeSheet());
// Appui long sur une charge perso
await page.click('.tab[data-view="foyer"]');
const cine = await page.evaluate(() => persoOf(potMonth).find(i => i.n === 'Cinéma').id);
await page.dispatchEvent(`[data-act="point"][data-id="${cine}"]`, 'contextmenu');
const lp = await page.evaluate(() => { const b = document.querySelector('.sheet [data-act="refundfor"]'), f = document.querySelector('#f-perso'); return !!b && !!f && !!(b.compareDocumentPosition(f) & Node.DOCUMENT_POSITION_FOLLOWING); });
ok(lp, 'appui long sur une charge perso : « Enregistrer un remboursement » en tête');
await page.click('.sheet [data-act="refundfor"]');
ok((await page.inputValue('#r-of')).endsWith('|' + cine), 'remboursement : la dépense est déjà choisie');
await page.evaluate(() => closeSheet());
// Écran d'ouverture
await page.evaluate(() => sheetSetPage('apparence'));
await page.click('[data-act="setstart"][data-v="foyer"]');
r21 = await page.evaluate(() => { const s = ui.startView; closeSheet(); enterApp(); const v = view; ui.startView = 'home'; enterApp(); return { s, v, back: view }; });
ok(r21.s === 'foyer' && r21.v === 'foyer' && r21.back === 'home', 'Réglages › Apparence : écran d’ouverture Foyer ou Accueil', JSON.stringify(r21));
r21 = await page.evaluate(() => { ui.startView = 'foyer'; S.household.on = false; enterApp(); const v = view; S.household.on = true; ui.startView = 'home'; return v; });
ok(r21 === 'home', 'foyer désactivé : l’app s’ouvre sur l’Accueil');
// Suivi d'utilisation
r21 = await page.evaluate(() => { const b = document.createElement('button'); b.dataset.act = 'quickact'; b.dataset.k = 'move'; const d = uDetail(b);
  const logs = [], o = uLog; uLog = (...x) => logs.push(x); sheetCharge(null); const sel = document.querySelector('#c-sp'); sel.value = 'revenus'; sel.dispatchEvent(new Event('change', { bubbles: true }));
  const a = document.querySelector('#c-a'); a.value = '123'; a.dispatchEvent(new Event('change', { bubbles: true })); uLog = o; closeSheet(); return { d, logs }; });
ok(r21.d === 'move' && r21.logs.some(l => l[1] === 'c-sp' && l[2] === 'revenus') && r21.logs.some(l => l[1] === 'c-a' && l[2] === undefined),
  'suivi : action choisie et répartition notées, jamais le montant', JSON.stringify(r21));

console.log('v1.21.1');
await fresh();
const swc = await page.evaluate(async () => ({ ctl: swHadController, fp: SW_FP, same: await swSame() }));
ok(swc.fp === 'b190f12a74af39ddf67efeb5b43587d0794b9a1dd79aafdcaa60a7bb235a3532' && swc.same, 'sw.js en ligne identique à l’empreinte attendue', JSON.stringify(swc));
const swStatus = async () => page.evaluate(async () => { swAlarm(); await swCheck; return code.status; });
ok(swc.ctl && await swStatus() !== 'sw', 'réinstallation d’un sw.js identique par iOS : pas d’alerte');
await page.route(/\/sw\.js\?fresh=/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '// remplacé' }));
ok(await swStatus() === 'sw' && /remplacé en ligne/.test(await page.textContent('#codebar')), 'sw.js réellement remplacé : alerte');
await page.unroute(/\/sw\.js\?fresh=/);

console.log('v1.22');
await fresh();
const evo = await page.evaluate(() => {
  const t = (v, p) => { const d = document.createElement('div'); d.innerHTML = evoPct(v, p); const e = d.firstChild; return e ? [e.textContent.replace(/\s/g, ' '), e.classList.contains('up') ? 'up' : e.classList.contains('down') ? 'down' : ''].join('|') : ''; };
  return [t(1012, 1000), t(992, 1000), t(1000.2, 1000), t(500, 0)];
});
ok(evo.join(';') === '+1,2 %|up;−0,8 %|down;0 %|;', 'évolution : hausse en vert, baisse en rouge, stable neutre, rien sans mois précédent', evo.join(';'));
const evoHome = await page.evaluate(() => {
  view = 'home'; scope = 'moi'; render();
  const f = scopeF(), F = focusMonth(), P = addMonths(F, -1), txt = e => e?.textContent || '';
  const lis = [...document.querySelectorAll('.rep li')];
  const want = Object.keys(CATS).map(c => [totalAt(F, a => f(a) && TYPES[a.type].cat === c), totalAt(P, a => f(a) && TYPES[a.type].cat === c)]).filter(x => x[0] > 0);
  const strip = h => { const d = document.createElement('div'); d.innerHTML = h; return d.textContent; };
  return { hero: txt(document.querySelector('.hero-line .evo')), heroW: strip(evoPct(totalAt(F, f), totalAt(P, f))), n: lis.length,
    cats: lis.map(l => txt(l.querySelector('.evo'))).join('|'), catsW: want.map(x => strip(evoPct(...x))).join('|') };
});
ok(evoHome.hero && evoHome.hero === evoHome.heroW && evoHome.n > 1 && evoHome.cats === evoHome.catsW, 'Accueil : évolution du total et de chaque catégorie', JSON.stringify(evoHome));
for (const w of [320, 393]) {
  await page.setViewportSize({ width: w, height: 852 });
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.rep li, .hero-line')].every(e => e.scrollWidth <= e.clientWidth + 1)), `Accueil : rien ne déborde en ${w} px`);
  if (process.env.PT_SHOT) await page.screenshot({ path: `${process.env.PT_SHOT}/home-${w}.png`, fullPage: true });
}
ok(await page.evaluate(() => { const k = months()[0]; for (const m of months().slice(1)) delete S.entries[m]; render(); return focusMonth() === k && [...document.querySelectorAll('.evo')].every(e => !e.textContent); }), 'premier mois de suivi : aucun pourcentage');

console.log('Versions');
await fresh();
await page.click('[data-act="settings"]'); await page.click('[data-act="setpage"][data-p="versions"]');
ok(await page.evaluate(() => document.querySelectorAll('.sheet .news').length === CHANGELOG.length), 'Réglages › Versions liste tout l’historique');
await page.click('.sheet button[data-act="close"], .sheet [data-act="settings"]').catch(() => {});
const news = await page.evaluate(async () => { closeSheet(); ui.seenVersion = CHANGELOG[2].version; await checkNews('f-unlock'); return { n: document.querySelectorAll('.sheet .news').length, seen: ui.seenVersion }; });
ok(news.n === 2 && news.seen === (await page.evaluate(() => APP_VERSION)), 'Nouveautés : versions plus récentes que la dernière vue', JSON.stringify(news));
const again = await page.evaluate(async () => { closeSheet(); await checkNews('f-unlock'); return !!document.querySelector('.sheet'); });
ok(!again, 'Nouveautés : une seule fois par version');

ok(errors.length === 0, 'aucune erreur pendant les parcours', errors.join(' | '));
await browser.close(); server.close();
if (failed) { console.error(`${failed} test(s) en échec`); process.exit(1); }
console.log('Parcours : tout est bon');
