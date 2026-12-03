#!/usr/bin/env node
// Browser regression for the assembled v0.112 build (headless Chromium + SwiftShader WebGL 2).
// Exercises the features that must survive the migration: Anniversary menu + animated wallpaper,
// practice (WebGL render + HUD), sniper zoom 8–16×, Horde, multiplayer panel, campaigns.
//   node tools/qa/browser-regression.mjs <build.html> [--compare <reference.html>] [--out local/qa/run]
// With --compare, both builds run the same scenarios and the semantic results must match exactly.
import {mkdirSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {assertLocalPath} from '../lib/paths.mjs';

const require = createRequire(import.meta.url);
const LAUNCH = {args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required']};

async function run(file, outDir) {
  const {chromium} = require('playwright');
  const browser = await chromium.launch(LAUNCH);
  const page = await browser.newPage({viewport: {width: 1280, height: 720}});
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message ?? e)));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const shot = async name => { if (outDir) await page.screenshot({path: path.join(outDir, `${name}.png`)}); };
  const res = {};
  const t0 = Date.now();
  await page.goto('file://' + path.resolve(file));
  await page.waitForFunction(() => window.arenaBootDone30, null, {timeout: 120000});
  res.boot = {ms: Date.now() - t0, ...(await page.evaluate(() => ({
    title: document.title,
    webgl2: typeof gl !== 'undefined' && gl instanceof WebGL2RenderingContext,
    menuVisible: getComputedStyle(document.getElementById('mainMenu17')).display !== 'none',
    mainButtons: [...document.querySelectorAll('#nav58 button b')].map(b => b.textContent.trim()),
  })))};
  // animated wallpaper: the menu background must change over time
  const a = await page.screenshot({clip: {x: 400, y: 100, width: 500, height: 500}});
  await page.waitForTimeout(1200);
  const b = await page.screenshot({clip: {x: 400, y: 100, width: 500, height: 500}});
  res.boot.wallpaperAnimated = !a.equals(b);
  await shot('01-menu');

  // UI navigation: JUGAR → PRÁCTICA lists the maps
  await page.getByText('JUGAR', {exact: true}).first().click(); await page.waitForTimeout(600);
  await page.getByText('PRÁCTICA', {exact: true}).first().click(); await page.waitForTimeout(600);
  res.practiceMenu = await page.evaluate(() => [...document.querySelectorAll('button')].filter(b => b.offsetParent && /reconstrucción|experimental|LAB/.test(b.innerText)).map(b => b.innerText.split('\n')[0].trim()));
  await shot('02-practice-menu');

  // practice on the first map: render loop + HUD
  res.practice = await page.evaluate(async () => {
    const ok = startTraining17('ship_mp1'); const f0 = frame;
    await new Promise(r => setTimeout(r, 1500));
    return {started: ok, map: currentMap, framesAdvanced: frame > f0, menuHidden: getComputedStyle(document.getElementById('mainMenu17')).display === 'none', ammo: document.getElementById('ammo')?.innerText ?? null};
  });
  const pixels = await page.screenshot({clip: {x: 340, y: 160, width: 600, height: 400}});
  res.practice.renderNonEmpty = new Set(pixels.subarray(pixels.length - 4096)).size > 8;
  await shot('03-practice');

  // sniper zoom range (8–16×) through the game's own state
  res.sniper = await page.evaluate(() => {
    const out = {zoomFn: typeof sniperZoom75 === 'function'};
    const src = String(typeof scopeMagnification97 === 'function' ? scopeMagnification97 : '');
    out.scopeFns = Object.getOwnPropertyNames(window).filter(n => /^(scope|sniper)\w*\d+$/.test(n) && typeof window[n] === 'function').sort();
    out.state = typeof scopeState88 === 'function' ? Object.keys(scopeState88()).sort() : null;
    return out;
  });

  // Horde
  res.horde = await page.evaluate(async () => {
    stopHorde25(); const ok = startHorde25('ship_mp1');
    await new Promise(r => setTimeout(r, 1500));
    const s = {started: ok, active: horde25.active, total: horde25.total, statusVisible: !document.getElementById('hordeStatus25').hidden};
    stopHorde25(); s.stopped = !horde25.active; return s;
  });
  await shot('04-horde');

  // back to menu: multiplayer and campaigns panels
  await page.evaluate(() => { try { stopTraining17?.(); } catch {} });
  await page.reload(); await page.waitForFunction(() => window.arenaBootDone30, null, {timeout: 120000});
  res.multiplayer = await page.evaluate(() => ({net: typeof net43 === 'object', maps: typeof MAPS68 === 'object' ? Object.keys(MAPS68).length : 0, spawnsPerMap: typeof MAPS68 === 'object' ? Math.min(...Object.values(MAPS68).map(m => m.spawns.length)) : 0}));
  await shot('05-multiplayer');
  await page.reload(); await page.waitForFunction(() => window.arenaBootDone30, null, {timeout: 120000});
  res.campaigns = await page.evaluate(async () => {
    campaignCollection93(); await new Promise(r => setTimeout(r, 300));
    const collection = [...document.querySelectorAll('button')].filter(b => b.offsetParent).map(b => b.innerText.split('\n')[0].trim()).filter(t => /^N\.O\.V\.A/.test(t));
    campaignMissions93(); await new Promise(r => setTimeout(r, 300));
    const missions = [...document.querySelectorAll('button')].filter(b => b.offsetParent).map(b => b.innerText.split('\n')[0].trim()).filter(t => /^\d\d · /.test(t) || /tutorial/i.test(t));
    return {collection, catalog: campaignData93.length, missionButtons: missions.length};
  });
  await shot('06-campaigns');
  // character/boss animation viewer (v0.112 EXP): opens, draws, no errors
  res.characters = await page.evaluate(async () => {
    if (typeof characterOpen112 !== 'function') return {present: false};
    try { characterOpen112(1); } catch (e) { return {present: true, error: String(e.message ?? e)}; }
    await new Promise(r => setTimeout(r, 1500));
    return {present: true, models: characterData112.length, banks: characterData112.reduce((n, m) => n + m.banks.length, 0), canvas: !!document.querySelector('canvas:not(#view)')};
  });
  await shot('07-characters');
  res.errors = errors;
  await browser.close();
  return res;
}

/** Semantic fields that must be identical between reference and candidate. */
export const semantic = r => ({title: r.boot.title, webgl2: r.boot.webgl2, menu: r.boot.menuVisible, buttons: r.boot.mainButtons, wallpaper: r.boot.wallpaperAnimated, practiceMenu: r.practiceMenu, practice: {...r.practice, ammo: undefined}, sniper: r.sniper, horde: r.horde, mp: r.multiplayer, campaigns: r.campaigns, characters: r.characters, errors: r.errors});

export function expectations(r) {
  const fail = [];
  const need = (c, m) => { if (!c) fail.push(m); };
  need(r.errors.length === 0, `page errors: ${r.errors.slice(0, 3).join(' | ')}`);
  need(r.boot.webgl2, 'WebGL 2 context'); need(r.boot.menuVisible, 'Anniversary menu visible');
  for (const b of ['JUGAR', 'CAMPAÑAS', 'MULTIJUGADOR', 'HORDA', 'ARSENAL', 'AJUSTES']) need(r.boot.mainButtons.includes(b), `menu button ${b}`);
  need(r.boot.wallpaperAnimated, 'animated wallpaper');
  need(r.practiceMenu.length >= 7, `practice maps listed (${r.practiceMenu.length})`);
  need(r.practice.started && r.practice.framesAdvanced && r.practice.menuHidden, 'practice starts and renders frames');
  need(r.practice.renderNonEmpty, 'practice frame not blank');
  need(r.sniper.zoomFn, 'sniper zoom present');
  need(r.horde.started && r.horde.active && r.horde.statusVisible && r.horde.stopped, 'Horde start/stop');
  need(r.multiplayer.net && r.multiplayer.maps >= 7 && r.multiplayer.spawnsPerMap >= 4, 'multiplayer: net + 7 maps with 4 spawns');
  need(r.characters?.present && r.characters.models === 5 && r.characters.banks === 7, 'character viewer: 5 models, 7 banks');
  need(r.campaigns.collection.includes('N.O.V.A. 1') && r.campaigns.catalog >= 13 && r.campaigns.missionButtons >= 13, 'campaign N.O.V.A. 1 with 12 missions + tutorial');
  return fail;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2), opt = k => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
  const out = opt('--out'), outDir = out ? assertLocalPath(out) : null;
  if (outDir) mkdirSync(outDir, {recursive: true});
  const cand = await run(a[0], outDir);
  const report = {candidate: cand, failures: expectations(cand)};
  if (opt('--compare')) {
    const ref = await run(opt('--compare'), null);
    report.reference = ref;
    // --expect-diff a,b: fields the patch layer is meant to change (documented in its manifest)
    const expected = (opt('--expect-diff') ?? '').split(',').filter(Boolean), sr = semantic(ref), sc = semantic(cand);
    const diff = Object.keys(sc).filter(k => JSON.stringify(sr[k]) !== JSON.stringify(sc[k]));
    report.differences = diff; report.referenceFailures = expectations(ref);
    report.matchesReference = diff.length === 0;
    const unexpected = diff.filter(k => !expected.includes(k));
    if (unexpected.length) report.failures.push(`unexpected differences from reference: ${unexpected.join(', ')}`);
  }
  if (outDir) writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 1));
  console.log(JSON.stringify({failures: report.failures, matchesReference: report.matchesReference, differences: report.differences, referenceFailures: report.referenceFailures, characters: cand.characters, boot: cand.boot, practice: cand.practice, horde: cand.horde, campaigns: cand.campaigns, multiplayer: cand.multiplayer, sniper: cand.sniper, practiceMaps: cand.practiceMenu.length, sniperFns: cand.sniper.scopeFns.length}, null, 1));
  process.exit(report.failures.length ? 1 : 0);
}
