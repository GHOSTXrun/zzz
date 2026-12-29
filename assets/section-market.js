import { watchMarket } from './market.js';

const { marketMint: mint, marketTest } = document.documentElement.dataset;
const pin = 100_000_000;
const feeRate = 0.0005;
const route = location.pathname.split('/').pop().replace('.html', '') || 'index';
const tables = Array.from(document.querySelectorAll('main tbody, .main tbody, tbody'));
const format = new Intl.NumberFormat('en-US', { maximumFractionDigits: 8 });
const time = t => t == null ? null : new Date(t).toISOString().replace('T',' ').slice(0,19) + ' UTC';
const dash = String.fromCharCode(8212);
const value = x => typeof x === 'number' ? (Number.isFinite(x) ? format.format(x) : dash) : (x ?? dash);
const reading = document.querySelector('.t-read');
const state = { fills: [] };
let lastRender = 0;

function cells(body, data, column = 1) {
  for (const row of body?.rows ?? []) {
    const label = row.cells[0]?.textContent.trim().toLowerCase();
    if (Object.hasOwn(data, label) && data[label] != null && row.cells[column]) {
      row.cells[column].textContent = value(data[label]);
    }
  }
}

function rows(body, source) {
  if (!body || !source.length) return;
  const out = document.createDocumentFragment();
  for (const values of source) {
    const row = document.createElement('tr');
    for (const v of values) row.insertCell().textContent = value(v);
    out.append(row);
  }
  body.replaceChildren(out);
}

function num(x) { return Number.isFinite(x) ? x : null; }

async function model(data) {
  const q = data.priceData;
  const rate = q?.supply > 0 ? pin / q.supply : null;
  const fills = data.fills.map(f => {
    const raw = rate == null ? null : f.amount * rate;
    const zats = raw == null ? null : Math.floor(raw);
    return { ...f, zats, dust: raw == null ? null : raw - zats, fee: num(f.volumeUsd * feeRate) };
  });
  // Match the original project's sampled-trade model.
  const total = fills.length ? fills.reduce((sum, f) => sum + (f.fee ?? 0), 0) : null;
  const dust = fills.length && rate != null ? fills.reduce((sum, f) => sum + f.dust, 0) : null;
  const reserve = total != null && q?.price > 0 && rate != null ? total / q.price * rate : null;
  const floor = total != null && q?.supply > 0 ? total / q.supply : null;
  const cap = q ? q.price * q.supply : null;
  const buys = fills.filter(f => f.side === 'buy');
  const sells = fills.filter(f => f.side === 'sell');
  if (route === 'fills' || route === 'tree' || route === 'fill') {
    await Promise.all(fills.map(async f => {
      if (f.side === 'buy' && f.zats == null) return;
      const input = f.tx + ':' + (f.side === 'buy' ? f.zats : 'nullifier');
      try {
        const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
        f.digest = Array.from(new Uint8Array(bytes).subarray(0, 8), byte => byte.toString(16).padStart(2, '0')).join('');
      } catch {}
    }));
  }
  return { q, rate, fills, total, dust, reserve, floor, cap, buys, sells };
}

async function render() {
  const revision = ++lastRender;
  const current = {...state};
  const { q, rate, fills, total, dust, reserve, floor, cap, buys, sells } = await model(current);
  if (revision !== lastRender) return;
  const z = current.zcash;
  const o = current.overview;
  const modelCount = fills.length || null;
  const depth = modelCount == null ? null : buys.length > 1 ? Math.ceil(Math.log2(buys.length)) : buys.length;

  if (reading && route !== 'index' && cap != null) {
    reading.textContent = (marketTest === 'true' ? 'TEST | ' : '') + ';
    const tick = reading.parentElement.querySelector('.slot');
    if (tick && current.lastTick) tick.textContent = time(current.lastTick);
  }

  if (route === 'index') {
    const fields = new Map(Array.from(document.querySelectorAll('.fields .r'), row =>
      [row.querySelector('.t-head')?.textContent, row.querySelector('.t-mono')]));
    for (const [label, n] of Object.entries({'Pin:':pin, 'Zats per unit:':rate, 'Floor:':floor, 'Headers:':z?.height, 'Report no.:':mint.slice(0,7) + '...' + mint.slice(-8)})) {
      const target = fields.get(label);
      if (target && n != null) target.textContent = value(n);
    }
    const submitted = document.querySelector('.submitted .mono');
    if (submitted && q?.createdAt) {
      submitted.textContent = time(q.createdAt);
      submitted.title = 'Test mint creation time';
    }
    const tradeTable = document.querySelector('.band-q tbody');
    if (tradeTable && rate != null) {
      const modeled = [document.createElement('th'), document.createElement('th')];
      const header = tradeTable.parentElement.querySelector('thead tr');
      if (header.cells.length === 3) {
        modeled[0].textContent = 'zats';
        modeled[1].textContent = 'dust';
        header.append(...modeled);
      }
      rows(tradeTable, fills.slice(0,14).map(f => [time(f.t), f.side, f.amount, f.zats, f.dust]));
      tradeTable.title = 'Zats and dust are modeled from sampled test trades';
    }
  }
  if (route === 'state') {
    cells(tables[0], {mint, pin, supply:q?.supply, decimals:q?.decimals, 'zats per unit':rate,
      price:q?.price, reading:cap, 'dust burned':dust, 'fee total usd':total, 'reserve zats':reserve, 'floor usd':floor,
      'note count':modelCount == null ? null : buys.length, 'nullifier count':modelCount == null ? null : sells.length,
      'tree depth':depth, 'fills seen':modelCount, holders:o?.holders, 'liquidity usd':o?.liquidity,
      'volume 24h usd':o?.volume24h, 'trades 24h':o?.trades24h, 'zcash height':z?.height, 'zcash tip hash':z?.hash, 'solana slot':null});
    rows(tables[1], fills.slice(0, 50).map(f => [time(f.t), f.tx, f.side, f.amount, f.zats, f.dust, f.fee]));
  }
  if (route === 'fills') rows(tables[0], fills.map(f => [time(f.t),f.tx,f.side,f.owner,f.amount,f.priceUsd,f.volumeUsd,f.zats,f.dust,f.fee,f.digest]));
  if (route === 'zats') rows(tables[0], fills.map(f => [time(f.t),f.side,f.amount,rate,f.zats,f.dust]));
  if (route === 'headers') cells(tables[0], {height:z?.height, 'tip hash':z?.hash, 'tip time utc':z?.time});
  if (route === 'reserve') {
    let running = 0;
    rows(tables[0], [...fills].reverse().map(f => {
      running += f.fee ?? 0;
      return [time(f.t),f.volumeUsd,f.fee,running, q?.price > 0 && rate != null ? running / q.price * rate : null];
    }));
    cells(tables[1], {'fee total usd':total,'reserve zats':reserve,'floor usd':floor,'reading usd':cap,'reading over floor':floor > 0 ? q.price / floor : null});
  }
  if (route === 'account') cells(tables[0], {mint}, 4);
  if (route === 'tree') {
    cells(tables[0], {leaves:modelCount == null ? null : buys.length,nullifiers:modelCount == null ? null : sells.length,depth});
    for (const [i, side] of [buys, sells].entries()) {
      rows(tables[i+1], [...side].reverse().map((f,n) => [n,time(f.t),f.tx,f.zats,f.digest]));
    }
  }
  if (route === 'fill' && fills.length) {
    const f = fills[0];
    cells(tables[0], {1:f.tx,2:f.side,3:f.amount,4:q?.supply,5:rate,6:f.zats,7:f.dust,8:f.fee,9:f.digest},2);
  }
  if (route === 'files') {
    const blocks = Array.from(document.querySelectorAll('pre'));
    for (const block of blocks) {
      let obj;
      try { obj = JSON.parse(block.textContent); } catch { continue; }
      if (Array.isArray(obj) && fills.length) block.textContent = JSON.stringify(fills,null,2);
      if (obj && Object.hasOwn(obj,'mint')) block.textContent = JSON.stringify({...obj,mint,pin,supply:q?.supply??null,decimals:q?.decimals??null},null,2);
      if (z && obj && Object.hasOwn(obj,'height') && Object.hasOwn(obj,'hash')) block.textContent = JSON.stringify(z,null,2);
    }
  }
}

const cacheKey = 'zecmod-market-v1:' + mint;
try {
  const data = JSON.parse(localStorage.getItem(cacheKey));
  const recent = item => item && Date.now() - item.savedAt < 15 * 60_000 ? item.data : undefined;
  state.priceData = recent(data?.quote);
  state.fills = recent(data?.trades) ?? [];
} catch {}
render();

watchMarket(mint, patch => {
  Object.assign(state, patch);
  render();
});
 + format.format(cap);
    const tick = reading.parentElement.querySelector('.slot');
    if (tick && current.lastTick) tick.textContent = time(current.lastTick);
  }

  if (route === 'index') {
    const fields = new Map(Array.from(document.querySelectorAll('.fields .r'), row =>
      [row.querySelector('.t-head')?.textContent, row.querySelector('.t-mono')]));
    for (const [label, n] of Object.entries({'Pin:':pin, 'Zats per unit:':rate, 'Floor:':floor, 'Headers:':z?.height, 'Report no.:':mint.slice(0,7) + '...' + mint.slice(-8)})) {
      const target = fields.get(label);
      if (target && n != null) target.textContent = value(n);
    }
    const submitted = document.querySelector('.submitted .mono');
    if (submitted && q?.createdAt) {
      submitted.textContent = time(q.createdAt);
      submitted.title = 'Test mint creation time';
    }
    const tradeTable = document.querySelector('.band-q tbody');
    if (tradeTable && rate != null) {
      const modeled = [document.createElement('th'), document.createElement('th')];
      const header = tradeTable.parentElement.querySelector('thead tr');
      if (header.cells.length === 3) {
        modeled[0].textContent = 'zats';
        modeled[1].textContent = 'dust';
        header.append(...modeled);
      }
      rows(tradeTable, fills.slice(0,14).map(f => [time(f.t), f.side, f.amount, f.zats, f.dust]));
      tradeTable.title = 'Zats and dust are modeled from sampled test trades';
    }
  }
  if (route === 'state') {
    cells(tables[0], {mint, pin, supply:q?.supply, decimals:q?.decimals, 'zats per unit':rate,
      price:q?.price, reading:cap, 'dust burned':dust, 'fee total usd':total, 'reserve zats':reserve, 'floor usd':floor,
      'note count':modelCount == null ? null : buys.length, 'nullifier count':modelCount == null ? null : sells.length,
      'tree depth':depth, 'fills seen':modelCount, holders:o?.holders, 'liquidity usd':o?.liquidity,
      'volume 24h usd':o?.volume24h, 'trades 24h':o?.trades24h, 'zcash height':z?.height, 'zcash tip hash':z?.hash, 'solana slot':null});
    rows(tables[1], fills.slice(0, 50).map(f => [time(f.t), f.tx, f.side, f.amount, f.zats, f.dust, f.fee]));
  }
  if (route === 'fills') rows(tables[0], fills.map(f => [time(f.t),f.tx,f.side,f.owner,f.amount,f.priceUsd,f.volumeUsd,f.zats,f.dust,f.fee,f.digest]));
  if (route === 'zats') rows(tables[0], fills.map(f => [time(f.t),f.side,f.amount,rate,f.zats,f.dust]));
  if (route === 'headers') cells(tables[0], {height:z?.height, 'tip hash':z?.hash, 'tip time utc':z?.time});
  if (route === 'reserve') {
    let running = 0;
    rows(tables[0], [...fills].reverse().map(f => {
      running += f.fee ?? 0;
      return [time(f.t),f.volumeUsd,f.fee,running, q?.price > 0 && rate != null ? running / q.price * rate : null];
    }));
    cells(tables[1], {'fee total usd':total,'reserve zats':reserve,'floor usd':floor,'reading usd':cap,'reading over floor':floor > 0 ? q.price / floor : null});
  }
  if (route === 'account') cells(tables[0], {mint}, 4);
  if (route === 'tree') {
    cells(tables[0], {leaves:modelCount == null ? null : buys.length,nullifiers:modelCount == null ? null : sells.length,depth});
    for (const [i, side] of [buys, sells].entries()) {
      rows(tables[i+1], [...side].reverse().map((f,n) => [n,time(f.t),f.tx,f.zats,f.digest]));
    }
  }
  if (route === 'fill' && fills.length) {
    const f = fills[0];
    cells(tables[0], {1:f.tx,2:f.side,3:f.amount,4:q?.supply,5:rate,6:f.zats,7:f.dust,8:f.fee,9:f.digest},2);
  }
  if (route === 'files') {
    const blocks = Array.from(document.querySelectorAll('pre'));
    for (const block of blocks) {
      let obj;
      try { obj = JSON.parse(block.textContent); } catch { continue; }
      if (Array.isArray(obj) && fills.length) block.textContent = JSON.stringify(fills,null,2);
      if (obj && Object.hasOwn(obj,'mint')) block.textContent = JSON.stringify({...obj,mint,pin,supply:q?.supply??null,decimals:q?.decimals??null},null,2);
      if (z && obj && Object.hasOwn(obj,'height') && Object.hasOwn(obj,'hash')) block.textContent = JSON.stringify(z,null,2);
    }
  }
}

const cacheKey = 'zecmod-market-v1:' + mint;
try {
  const data = JSON.parse(localStorage.getItem(cacheKey));
  const recent = item => item && Date.now() - item.savedAt < 15 * 60_000 ? item.data : undefined;
  state.priceData = recent(data?.quote);
  state.fills = recent(data?.trades) ?? [];
} catch {}
render();

watchMarket(mint, patch => {
  Object.assign(state, patch);
  render();
});
