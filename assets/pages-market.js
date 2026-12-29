import { watchMarket } from './market.js';

const { marketMint: mint, marketTest } = document.documentElement.dataset;
const test = marketTest === 'true';
const reading = document.querySelector('.t-read');
const quoteStatus = reading.nextElementSibling;
const tradeStatus = quoteStatus.nextElementSibling;
const chart = document.querySelector('.market-plot');
const table = document.querySelector('.band-q tbody');
const fields = new Map(Array.from(document.querySelectorAll('.fields .r'), row => [
  row.querySelector('.t-head')?.textContent, row.querySelector('.t-mono'),
]));
const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 });
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });

function setField(label, value) {
  if (value != null && value !== '' && fields.get(label)) fields.get(label).textContent = value;
}

function drawPrices(samples) {
  if (!samples.length) return;
  const prices = samples.map(sample => sample.c);
  const min = Math.min(...prices);
  const range = Math.max(...prices) - min;
  const first = samples[0].t;
  const duration = samples.at(-1).t - first;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 400 90');
  svg.setAttribute('width', '100%');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Observed USD prices by minute');
  const line = document.createElementNS(svg.namespaceURI, 'polyline');
  line.setAttribute('fill', 'none');
  line.setAttribute('stroke', 'currentColor');
  line.setAttribute('points', samples.map(({ t, c }) =>
    [4 + 392 * (t - first) / duration, range ? 84 - 78 * (c - min) / range : 45].join(',')
  ).join(' '));
  if (duration > 0) {
    svg.append(line);
  } else {
    const point = document.createElementNS(svg.namespaceURI, 'circle');
    point.setAttribute('cx', '200');
    point.setAttribute('cy', '45');
    point.setAttribute('r', '3');
    point.setAttribute('fill', 'currentColor');
    svg.append(point);
  }
  chart.replaceChildren(svg);
}

document.querySelector('.band-chart .t-small').textContent = 'Observed price by minute · USD';
document.querySelector('.band-q .t-small').textContent = 'Latest sampled trades';
for (const heading of Array.from(table.parentElement.querySelectorAll('th')).slice(3)) heading.remove();
reading.textContent = 'Loading market data…';
quoteStatus.textContent = 'Fetching the Jupiter quote…';
tradeStatus.textContent = 'Checking for recent DEX trades…';

const cacheKey = 'zecmod-market-v1:' + mint;
const maxAge = 15 * 60 * 1000;
let cache = {};
try {
  cache = JSON.parse(localStorage.getItem(cacheKey)) || {};
} catch {}

function render(patch, cached = false) {
  const quote = patch.priceData;
  if (quote) {
    reading.textContent = (test ? 'TEST · ' : '') + (quote.symbol || 'Solana') + ' · ' + dollars.format(quote.price * quote.supply);
    quoteStatus.textContent = 'Price $' + quote.price.toPrecision(6) + ' · price × supply via Jupiter' + (cached ? ' · cached' : '');
    setField('Program:', quote.tokenProgram);
    setField('Mint supply:', number.format(Number(quote.amount)));
    setField('Decimals:', quote.decimals);
    setField('Pin:', number.format(100_000_000));
    if (quote.supply > 0) setField('Zats per unit:', (100_000_000 / quote.supply).toFixed(8));
    setField('Report no.:', mint.slice(0,7) + '...' + mint.slice(-8));
  } else if (patch.quoteError) {
    quoteStatus.textContent = cache.quote ? 'Showing cached quote · Jupiter unavailable, retrying' : 'Jupiter quote unavailable · retrying';
    if (reading.textContent === 'Loading market data…') reading.textContent = test ? 'TEST' : 'Awaiting quote';
  }
  if (patch.zcash?.height) setField('Headers:', number.format(patch.zcash.height));
  if (patch.candles) drawPrices(patch.candles);
  if (patch.fills?.length) {
    table.replaceChildren(...patch.fills.slice(0, 14).map(trade => {
      const row = document.createElement('tr');
      for (const value of [new Date(trade.t).toISOString().slice(11, 19) + ' UTC', trade.side, number.format(trade.amount)]) {
        row.insertCell().textContent = value;
      }
      return row;
    }));
    tradeStatus.textContent = cached ? 'Showing cached DEX trades' : 'Recent DEX trades loaded';
  } else if (patch.historyError) {
    tradeStatus.textContent = cache.trades ? 'Showing previous DEX trades · retrying' : 'Recent DEX trades unavailable · retrying';
  }
}

for (const key of ['quote', 'candles', 'trades']) {
  if (!cache[key] || Date.now() - cache[key].savedAt > maxAge) delete cache[key];
}
render({
  priceData: cache.quote?.data,
  candles: cache.candles?.data,
  fills: cache.trades?.data,
}, true);

watchMarket(mint, patch => {
  render(patch);
  const savedAt = Date.now();
  if (patch.priceData) cache.quote = { savedAt, data: patch.priceData };
  if (patch.candles?.length) cache.candles = { savedAt, data: patch.candles };
  if (patch.fills?.length) cache.trades = { savedAt, data: patch.fills.slice(0, 14) };
  try {
    localStorage.setItem(cacheKey, JSON.stringify(cache));
  } catch {}
});
