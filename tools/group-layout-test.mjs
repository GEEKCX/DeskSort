// 布局改造回归：每组一列竖排 · 各组左右并排 · 整块居中
// 覆盖：
//  a) 各组的列区间互不重叠、按规则顺序从左到右；
//  b) 同组图标列优先：填满一列再折下一列；
//  c) 整块外接矩形在网格里水平、垂直居中（c0、r0 与公式一致）；
//  d) 留白模式组间空 1 列，紧凑模式 0 列；
//  e) 组大于 H 时折列正确，全部坐标不越界；
//  f) W > C 时 overflow = true；固定图标占格时整块避让，避不开则 overflow；
//  g) 所有未固定图标都有坐标，且坐标互不重复。
// 另外检查 after 视图的整块面板 / 色带 / 分组标签 / 悬停联动与整理前视图不受影响。
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { existsSync, rmSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import net from 'node:net';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const appHtml = join(repoRoot, 'app', 'index.html');

function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe') : '',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Microsoft/Edge/Application/msedge.exe') : ''
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p)) || '';
}

const CHROME = findBrowser();
if (!CHROME) {
  console.error('找不到 Chrome / Edge，可用环境变量 CHROME_PATH 指定浏览器路径');
  process.exit(1);
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
  });
}

const port = await freePort();
const profile = join(tmpdir(), 'desksort_group_layout_' + Date.now());
const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
  `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`,
  '--window-size=1480,930', '--force-device-scale-factor=1',
  pathToFileURL(appHtml).href
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getPage() {
  for (let i = 0; i < 120; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
      if (page) return page;
    } catch { /* retry */ }
    await sleep(200);
  }
  throw new Error('devtools page not found');
}

let pass = 0;
let fail = 0;
const failedNames = [];
function check(name, ok, extra = '') {
  if (ok) { pass++; console.log('PASS ' + name + (extra ? ' :: ' + extra : '')); }
  else { fail++; failedNames.push(name); console.log('FAIL ' + name + (extra ? ' :: ' + extra : '')); }
}

const DEFAULT_GRID = { cw: 93, ch: 125, ox: 0, oy: 5, cols: 28, rows: 11 };

function mkItems(specs, grid) {
  return specs.map((s, i) => ({
    index: i,
    name: s.name,
    kind: s.kind,
    ext: s.ext || '',
    mtime: 1740000000 + i * 3600,
    path: null,
    icon: null,
    x: grid.ox + (s.col || 0) * grid.cw,
    y: grid.oy + (s.row || 0) * grid.ch
  }));
}

const LAYOUT_JS = `(function () {
  var L = window.__desksortLayout();
  var pos = {};
  L.pos.forEach(function (p, id) { pos[id] = { x: p.x, y: p.y, rule: p.rule, c: p.c, r: p.r }; });
  var first = {};
  L.first.forEach(function (f, rid) { first[rid] = { c: f.c, r: f.r, gi: f.gi }; });
  var groups = {};
  Object.keys(L.groups).forEach(function (rid) {
    groups[rid] = L.groups[rid].map(function (it) { return { id: it.id, name: it.name, kind: it.kind, ext: it.ext }; });
  });
  return {
    pos: pos, first: first, groups: groups, segments: L.segments, alt: L.alt,
    order: L.order, cols: L.cols, rows: L.rows, c0: L.c0, r0: L.r0, c1: L.c1, r1: L.r1,
    overflow: L.overflow, count: L.count, gridCols: L.gridCols, gridRows: L.gridRows, gapCells: L.gapCells
  };
})()`;

function nonEmptyGroups(L) {
  return L.order.map((rid) => ({ rid, items: L.groups[rid] || [] })).filter((g) => g.items.length > 0);
}

function expectedGeometry(L, gapCells) {
  const R = L.gridRows;
  const C = L.gridCols;
  const groups = nonEmptyGroups(L);
  const H = groups.length ? Math.max(...groups.map((g) => Math.min(g.items.length, R))) : 0;
  const ks = groups.map((g) => Math.ceil(g.items.length / H));
  const W = ks.reduce((a, b) => a + b, 0) + gapCells * Math.max(0, groups.length - 1);
  return { C, R, groups, H, ks, W, c0: Math.floor((C - W) / 2), r0: Math.floor((R - H) / 2) };
}

function groupIntervals(L) {
  return nonEmptyGroups(L).map((g) => {
    const cols = [...new Set(g.items.map((it) => L.pos[it.id]).filter(Boolean).map((p) => p.c))].sort((a, b) => a - b);
    return { rid: g.rid, start: cols[0], end: cols[cols.length - 1], cols, n: g.items.length };
  });
}

let ws;
let chromeAlive = true;
try {
  const page = await getPage();
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', reject);
  });

  let seq = 0;
  const pending = new Map();
  const exceptions = [];
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      exceptions.push((d.exception?.description || d.text) + ' @ ' +
        (d.stackTrace?.callFrames || []).slice(0, 4).map((f) => (f.functionName || '?') + ':' + f.lineNumber).join(','));
    }
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  });
  function cmd(method, params = {}) {
    return new Promise((resolve) => {
      const id = ++seq;
      pending.set(id, resolve);
      ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async function ev(expression) {
    const r = await cmd('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) {
      throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
    }
    return r.result?.result?.value;
  }
  async function waitFor(expr, timeout = 9000) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      try {
        if (await ev(expr)) return true;
      } catch { /* 页面刷新瞬间上下文可能切换，继续轮询 */ }
      await sleep(120);
    }
    throw new Error('waitFor 超时: ' + expr);
  }

  await cmd('Runtime.enable');
  await cmd('Page.enable');
  await cmd('Emulation.setDeviceMetricsOverride', { width: 1480, height: 930, deviceScaleFactor: 1, mobile: false });

  const readyExpr = `!!window.__desksortLayout && document.querySelectorAll('.icon').length > 0 && !document.getElementById('app').classList.contains('is-busy')`;
  await waitFor(readyExpr);

  async function resetApp() {
    await ev(`(function () { try { localStorage.clear(); } catch (e) {} return 1; })()`);
    await cmd('Page.reload', { ignoreCache: true });
    await sleep(350);
    await waitFor(readyExpr, 10000);
    await sleep(120);
  }

  async function getLayout() {
    return ev(LAYOUT_JS);
  }

  async function clickGap(mode) {
    await ev(`document.querySelector('.spacing button[data-gap="${mode}"]').click()`);
    await sleep(140);
  }

  async function setDesktop(items, grid) {
    const patch = { items, total: items.length };
    if (grid) patch.grid = grid;
    await ev(`window.__mockSetDesktop(${JSON.stringify(patch)})`);
    await ev(`document.getElementById('refreshBtn').click()`);
    await waitFor(`!document.getElementById('app').classList.contains('is-busy') && document.querySelectorAll('.icon').length === ${items.length}`, 9000);
    await sleep(140);
  }

  async function pinByName(name) {
    const ok = await ev(`(function () {
      var el = [].slice.call(document.querySelectorAll('.icon')).filter(function (x) {
        return x.querySelector('.icon-label').textContent === ${JSON.stringify(name)};
      })[0];
      if (!el) return false;
      el.querySelector('.pin').click();
      return true;
    })()`);
    await sleep(220);
    return ok;
  }

  function checkLayoutAgainstGeometry(label, L, grid, gapCells) {
    const geo = expectedGeometry(L, gapCells);
    check(`${label}：块高 H = max(min(n_g, R))`, L.rows === geo.H, `H=${L.rows} 期望=${geo.H}`);
    check(`${label}：块宽 W = Σk_g + 组间空列`, L.cols === geo.W, `W=${L.cols} 期望=${geo.W}`);
    check(`${label}：c0 = floor((C - W) / 2)`, L.c0 === geo.c0, `c0=${L.c0} 期望=${geo.c0}`);
    check(`${label}：r0 = floor((R - H) / 2)`, L.r0 === geo.r0, `r0=${L.r0} 期望=${geo.r0}`);
    check(`${label}：c1/r1 与块外接范围一致`, L.c1 === L.c0 + L.cols - 1 && L.r1 === L.r0 + L.rows - 1,
      `c1=${L.c1} r1=${L.r1}`);
    check(`${label}：gapCells = ${gapCells}`, L.gapCells === gapCells, `gapCells=${L.gapCells}`);
    return geo;
  }

  // ── 场景 1：默认演示桌面（28×11，35 个图标，folder 组 13 个 > H 会折列） ──
  let L = await getLayout();
  let geo = checkLayoutAgainstGeometry('默认紧凑', L, DEFAULT_GRID, 0);

  // a) 组列区间、顺序；b) 列优先；c) 居中（已由 checkLayoutAgainstGeometry 覆盖）；e) 折列与越界；g) 坐标完整唯一
  let cursor = L.c0;
  let intervalOk = true;
  let colMajorOk = true;
  let firstOk = true;
  let boundsOk = true;
  let pixelOk = true;
  const intervals = [];
  for (let gi = 0; gi < geo.groups.length; gi++) {
    const grp = geo.groups[gi];
    const k = geo.ks[gi];
    const cols = new Set();
    grp.items.forEach((it, i) => {
      const p = L.pos[it.id];
      if (!p) { colMajorOk = false; return; }
      const ec = cursor + Math.floor(i / geo.H);
      const er = L.r0 + (i % geo.H);
      if (p.c !== ec || p.r !== er) colMajorOk = false;
      if (p.rule !== grp.rid) colMajorOk = false;
      if (p.c < 0 || p.c >= L.gridCols || p.r < 0 || p.r >= L.gridRows) boundsOk = false;
      if (p.x !== DEFAULT_GRID.ox + p.c * DEFAULT_GRID.cw || p.y !== DEFAULT_GRID.oy + p.r * DEFAULT_GRID.ch) pixelOk = false;
      cols.add(p.c);
    });
    const sortedCols = [...cols].sort((a, b) => a - b);
    const expectedCols = Array.from({ length: k }, (_, j) => cursor + j);
    if (sortedCols.join(',') !== expectedCols.join(',')) intervalOk = false;
    intervals.push({ rid: grp.rid, start: sortedCols[0], end: sortedCols[sortedCols.length - 1], k: sortedCols.length });
    const f = L.first[grp.rid];
    if (!f || f.c !== cursor || f.r !== L.r0) firstOk = false;
    cursor += k + L.gapCells;
  }
  check('a) 各组列区间互不重叠、按规则顺序从左到右',
    intervalOk && intervals.every((it, i) => i === 0 || it.start > intervals[i - 1].end),
    JSON.stringify(intervals));
  check('b) 同组图标列优先：填满 H 行再折下一列', colMajorOk, `H=${geo.H}`);
  check('d) 紧凑模式组间空 0 列',
    intervals.every((it, i) => i === 0 || it.start - intervals[i - 1].end - 1 === 0),
    intervals.map((it) => `${it.rid}[${it.start}-${it.end}]`).join(' '));
  check('分组标签 first 跟随每组新位置（首列首行）', firstOk, JSON.stringify(L.first));
  check('坐标不越界，且等于网格原点 + 行列 × 格宽高', boundsOk && pixelOk, `C=${L.gridCols} R=${L.gridRows}`);
  const folderGrp = geo.groups.find((g) => g.rid === 'folder');
  const folderPos = folderGrp.items.map((it) => L.pos[it.id]);
  const folderCols = [...new Set(folderPos.map((p) => p.c))].sort((a, b) => a - b);
  check('e) folder 组（13 个 > H）折成连续两列，每列不超过 H 且不越界',
    folderGrp.items.length === 13 && folderCols.length === 2 &&
    folderCols[1] === folderCols[0] + 1 &&
    folderPos.every((p, i) => p.c === folderCols[Math.floor(i / geo.H)] && p.r === L.r0 + (i % geo.H)) &&
    folderPos.every((p) => p.r < L.gridRows && p.c < L.gridCols),
    `cols=${folderCols.join(',')} H=${geo.H}`);
  const totalIcons = await ev(`document.querySelectorAll('.icon').length`);
  const posEntries = Object.values(L.pos);
  check('g) 所有未固定图标都有坐标（默认 35 个）',
    posEntries.length === totalIcons && totalIcons === 35 && L.count === totalIcons,
    `pos=${posEntries.length} icons=${totalIcons} count=${L.count}`);
  const cellKeys = posEntries.map((p) => `${p.c},${p.r}`);
  const pixelKeys = posEntries.map((p) => `${p.x},${p.y}`);
  check('g) 图标坐标互不重复（格坐标与像素坐标）',
    new Set(cellKeys).size === cellKeys.length && new Set(pixelKeys).size === pixelKeys.length,
    `${new Set(cellKeys).size}/${cellKeys.length}`);

  // 预览层联动：整块面板尺寸、跨列色带、标签位置、悬停高亮
  const dom = await ev(`(function () {
    var canvas = document.getElementById('canvas');
    var block = document.querySelector('.desk-block');
    var bands = [].slice.call(document.querySelectorAll('.band'));
    var chips = [].slice.call(document.querySelectorAll('.zone-chip'));
    var folderBands = bands.filter(function (b) { return b.dataset.rule === 'folder'; }).map(function (b) {
      return { left: parseFloat(b.style.left), top: parseFloat(b.style.top), width: parseFloat(b.style.width), height: parseFloat(b.style.height) };
    });
    var chip = document.querySelector('.zone-chip[data-rule="folder"]');
    return {
      blockDisplay: block ? block.style.display : 'missing',
      blockWidth: block ? parseFloat(block.style.width) : 0,
      blockHeight: block ? parseFloat(block.style.height) : 0,
      cw: parseFloat(getComputedStyle(canvas).getPropertyValue('--cw')),
      bandCount: bands.length,
      chipCount: chips.length,
      folderBands: folderBands,
      folderChip: chip ? { left: parseFloat(chip.style.left), top: parseFloat(chip.style.top) } : null
    };
  })()`);
  const cwPx = dom.cw;
  const chPx = cwPx * DEFAULT_GRID.ch / DEFAULT_GRID.cw;
  check('预览：整块面板可见且尺寸为 W×H 网格',
    dom.blockDisplay !== 'none' && Math.abs(dom.blockWidth - (L.cols * cwPx + 2)) < 0.15 && Math.abs(dom.blockHeight - (L.rows * chPx + 2)) < 0.15,
    `block=${dom.blockWidth}x${dom.blockHeight} 期望=${(L.cols * cwPx + 2).toFixed(1)}x${(L.rows * chPx + 2).toFixed(1)}`);
  check('预览：色带数量等于各列段数（folder 跨两列出两段）',
    dom.bandCount === L.segments.length && dom.folderBands.length === 2,
    `bands=${dom.bandCount} segments=${L.segments.length} folder=${dom.folderBands.length}`);
  const fb0 = dom.folderBands[0] || { left: 0, top: 0, height: 0 };
  const fb1 = dom.folderBands[1] || { left: 0, top: 0, height: 0 };
  check('预览：跨列色带每段从块顶行开始、到该列实际用到的行结束',
    Math.abs(fb0.top) < 0.15 && Math.abs(fb1.top) < 0.15 &&
    Math.abs(fb0.height - geo.H * chPx) < 0.2 &&
    Math.abs(fb1.height - (13 - geo.H) * chPx) < 0.2 &&
    Math.abs(fb1.left - fb0.left - cwPx) < 0.2,
    JSON.stringify(dom.folderBands));
  const folderFirst = L.first.folder;
  check('预览：分组标签跟随组的新位置（首列首行）',
    dom.folderChip && Math.abs(dom.folderChip.left - ((folderFirst.c - L.c0) * cwPx + 2.5)) < 0.2 &&
    Math.abs(dom.folderChip.top - ((folderFirst.r - L.r0) * chPx + 1.2)) < 0.2 &&
    dom.chipCount === geo.groups.length,
    JSON.stringify(dom.folderChip) + ` chips=${dom.chipCount}`);

  await ev(`(function () {
    var b = document.querySelector('.band[data-rule="folder"]');
    b.dispatchEvent(new MouseEvent('mouseenter'));
    return 1;
  })()`);
  await sleep(100);
  const hover = await ev(`(function () {
    return {
      focusing: document.getElementById('canvas').classList.contains('focusing'),
      icons: document.querySelectorAll('.icon.is-hi').length,
      hiBands: document.querySelectorAll('.band.is-hi[data-rule="folder"]').length,
      hiChips: document.querySelectorAll('.zone-chip.is-hi[data-rule="folder"]').length
    };
  })()`);
  check('预览联动：悬停色带高亮整组图标与两列色带',
    hover.focusing && hover.icons === folderGrp.items.length && hover.hiBands === 2 && hover.hiChips === 1,
    JSON.stringify(hover));
  await ev(`(function () {
    var b = document.querySelector('.band[data-rule="folder"]');
    b.dispatchEvent(new MouseEvent('mouseleave'));
    return 1;
  })()`);

  // d) 留白模式
  await clickGap('loose');
  L = await getLayout();
  geo = checkLayoutAgainstGeometry('默认留白', L, DEFAULT_GRID, 1);
  const looseIntervals = groupIntervals(L);
  check('d) 留白模式组间空 1 列',
    looseIntervals.every((it, i) => i === 0 || it.start - looseIntervals[i - 1].end - 1 === 1),
    looseIntervals.map((it) => `${it.rid}[${it.start}-${it.end}]`).join(' '));
  check('d) 留白模式块宽增加 组数-1 列',
    L.cols === 7 + (geo.groups.length - 1),
    `W=${L.cols} G=${geo.groups.length}`);
  await clickGap('near');
  L = await getLayout();
  check('d) 切回紧凑模式后组间恢复 0 列', L.gapCells === 0 && L.cols === 7, `W=${L.cols} gap=${L.gapCells}`);

  // 整理前视图不受影响
  await ev(`document.getElementById('tglBefore').click()`);
  await sleep(160);
  const beforeState = await ev(`({
    viewBefore: document.getElementById('app').classList.contains('view-before'),
    icons: document.querySelectorAll('.icon').length,
    bands: document.querySelectorAll('.band').length
  })`);
  check('整理前视图不受影响（图标保留、不画色带）',
    beforeState.viewBefore && beforeState.icons === 35 && beforeState.bands === 0,
    JSON.stringify(beforeState));
  await ev(`document.getElementById('tglAfter').click()`);
  await sleep(160);

  // ── 场景 2：小网格 + 不同组大小，验证 H < R 时的垂直居中与顶部对齐 ──
  await resetApp();
  const grid2 = { cw: 90, ch: 120, ox: 10, oy: 20, cols: 10, rows: 8 };
  const specs2 = [
    { name: '回收站', kind: 'sys', ext: '', col: 0, row: 0 },
    { name: '此电脑', kind: 'sys', ext: 'lnk', col: 1, row: 0 },
    { name: '项目归档', kind: 'folder', ext: '', col: 2, row: 0 },
    { name: '浏览器', kind: 'app', ext: 'lnk', col: 3, row: 0 },
    { name: '即时通讯', kind: 'app', ext: 'lnk', col: 4, row: 0 },
    { name: '音乐', kind: 'app', ext: 'lnk', col: 5, row: 0 },
    { name: '小工具.py', kind: 'other', ext: 'py', col: 6, row: 0 }
  ];
  await setDesktop(mkItems(specs2, grid2), grid2);
  L = await getLayout();
  geo = checkLayoutAgainstGeometry('小网格紧凑', L, grid2, 0);
  check('小网格：H < R 时所有组顶部对齐到同一行 r0',
    geo.H === 3 && geo.R === 8 && L.rows === 3 && L.r0 === 2 &&
    nonEmptyGroups(L).every((g) => g.items.every((it) => L.pos[it.id] && L.pos[it.id].r >= L.r0 && L.pos[it.id].r < L.r0 + L.rows)),
    `H=${L.rows} r0=${L.r0}`);
  check('小网格：坐标使用网格原点偏移 (ox/oy) 且在界内',
    Object.values(L.pos).every((p) => p.x === grid2.ox + p.c * grid2.cw && p.y === grid2.oy + p.r * grid2.ch &&
      p.c >= 0 && p.c < grid2.cols && p.r >= 0 && p.r < grid2.rows),
    JSON.stringify(Object.values(L.pos)[0]));
  const pos2 = Object.values(L.pos);
  check('小网格：g) 全部 7 个未固定图标有唯一坐标',
    pos2.length === 7 && new Set(pos2.map((p) => `${p.c},${p.r}`)).size === 7 && L.count === 7,
    `count=${pos2.length}`);
  await clickGap('loose');
  L = await getLayout();
  geo = checkLayoutAgainstGeometry('小网格留白', L, grid2, 1);
  const intervals2 = groupIntervals(L);
  check('小网格留白：组间空 1 列且各组仍顶部对齐',
    intervals2.every((it, i) => i === 0 || it.start - intervals2[i - 1].end - 1 === 1) &&
    nonEmptyGroups(L).every((g) => g.items.every((it) => L.pos[it.id].r >= L.r0)),
    intervals2.map((it) => `${it.rid}[${it.start}-${it.end}]`).join(' '));

  // e) 单组 7 个图标在 3 行网格里折成 3 列
  await clickGap('near');
  const grid2b = { cw: 90, ch: 120, ox: 10, oy: 20, cols: 10, rows: 3 };
  const specs2b = Array.from({ length: 7 }, (_, i) => ({ name: `工具${i + 1}`, kind: 'app', ext: 'lnk', col: i % 10, row: 0 }));
  await setDesktop(mkItems(specs2b, grid2b), grid2b);
  L = await getLayout();
  geo = checkLayoutAgainstGeometry('单组折列', L, grid2b, 0);
  const appGrp = geo.groups[0];
  const appPos = appGrp.items.map((it) => L.pos[it.id]);
  check('e) 组大于 H 时按 H 连续向右折列，全部坐标不越界',
    L.rows === 3 && L.cols === 3 &&
    appPos.every((p, i) => p.c === L.c0 + Math.floor(i / 3) && p.r === L.r0 + (i % 3)) &&
    appPos.every((p) => p.c >= 0 && p.c < grid2b.cols && p.r >= 0 && p.r < grid2b.rows),
    `cols=${[...new Set(appPos.map((p) => p.c))].join(',')} rows=${L.rows}`);

  // ── 场景 3：溢出（W > C / 留白先收回间距重算） ──
  await resetApp();
  const grid3 = { cw: 90, ch: 120, ox: 0, oy: 0, cols: 2, rows: 8 };
  await setDesktop(mkItems(specs2, grid3), grid3);
  L = await getLayout();
  check('f) W > C 时 overflow = true，且不裁剪半个组（无坐标输出）',
    L.overflow === true && L.count === 0 && Object.keys(L.pos).length === 0 && L.segments.length === 0,
    `overflow=${L.overflow} W=${L.cols} C=${L.gridCols} count=${L.count}`);
  const overflowDom = await ev(`({
    disabled: document.getElementById('ctaBtn').disabled,
    text: document.getElementById('ctaBtn').textContent.trim(),
    tip: document.querySelector('.state-tip.is-on .tip-title') ? document.querySelector('.state-tip.is-on .tip-title').textContent : ''
  })`);
  check('f) 溢出沿用「网格放不下」提示并禁用整理',
    overflowDom.disabled === true && overflowDom.text === '网格放不下' && overflowDom.tip === '网格放不下',
    JSON.stringify(overflowDom));

  await resetApp();
  await clickGap('loose');
  const grid3b = { cw: 90, ch: 120, ox: 0, oy: 0, cols: 4, rows: 8 };
  await setDesktop(mkItems(specs2, grid3b), grid3b);
  L = await getLayout();
  check('f) 留白超宽时先收回间距重算一次：紧凑能放下则不溢出',
    L.overflow === false && L.gapCells === 0 && L.cols === 4 && L.c0 === 0,
    `overflow=${L.overflow} gap=${L.gapCells} W=${L.cols} c0=${L.c0}`);
  const grid3c = { cw: 90, ch: 120, ox: 0, oy: 0, cols: 3, rows: 8 };
  await setDesktop(mkItems(specs2, grid3c), grid3c);
  L = await getLayout();
  check('f) 收回间距后仍 W > C 则 overflow = true',
    L.overflow === true && L.count === 0,
    `overflow=${L.overflow} W=${L.cols} C=${L.gridCols}`);

  // ── 场景 4：固定图标避让（可避让 / 避不开） ──
  await resetApp();
  const grid4 = { cw: 80, ch: 100, ox: 0, oy: 0, cols: 8, rows: 6 };
  const specs4 = [
    { name: '回收站', kind: 'sys', ext: '', col: 0, row: 0 },
    { name: '此电脑', kind: 'sys', ext: 'lnk', col: 1, row: 0 },
    { name: '项目归档', kind: 'folder', ext: '', col: 2, row: 0 },
    { name: '影像素材', kind: 'folder', ext: '', col: 3, row: 0 },
    { name: '浏览器', kind: 'app', ext: 'lnk', col: 4, row: 0 },
    { name: '即时通讯', kind: 'app', ext: 'lnk', col: 5, row: 0 }
  ];
  await setDesktop(mkItems(specs4, grid4), grid4);
  const pinOk1 = await pinByName('回收站');
  L = await getLayout();
  geo = checkLayoutAgainstGeometry('固定图标在块外', L, grid4, 0);
  check('f) 固定图标不在居中块内时，整块保持居中且排除固定图标',
    pinOk1 && L.overflow === false && L.c0 === 2 && L.r0 === 2 && L.count === 5 && L.pos[0] === undefined,
    `c0=${L.c0} r0=${L.r0} count=${L.count}`);

  // 把固定图标挪到居中块内部 (3,2)：整块需要避让
  const specs4b = specs4.map((s) => s.name === '回收站' ? { ...s, col: 3, row: 2 } : s);
  await setDesktop(mkItems(specs4b, grid4), grid4);
  L = await getLayout();
  const center4 = { c: 2, r: 2 };
  const pinnedCell = { c: 3, r: 2 };
  let minDist = Infinity;
  for (let c0 = 0; c0 <= grid4.cols - L.cols; c0++) {
    for (let r0 = 0; r0 <= grid4.rows - L.rows; r0++) {
      const coversPinned = pinnedCell.c >= c0 && pinnedCell.c < c0 + L.cols && pinnedCell.r >= r0 && pinnedCell.r < r0 + L.rows;
      if (coversPinned) continue;
      const d = (c0 - center4.c) ** 2 + (r0 - center4.r) ** 2;
      if (d < minDist) minDist = d;
    }
  }
  const chosenDist = (L.c0 - center4.c) ** 2 + (L.r0 - center4.r) ** 2;
  const blockCoversPinned = pinnedCell.c >= L.c0 && pinnedCell.c < L.c0 + L.cols &&
    pinnedCell.r >= L.r0 && pinnedCell.r < L.r0 + L.rows;
  check('f) 固定图标占住居中位置时，整块避让到离中心最近的可用起点',
    L.overflow === false && !blockCoversPinned && chosenDist === minDist &&
    L.pos[0] === undefined && L.count === 5 &&
    Object.values(L.pos).every((p) => p.c >= 0 && p.c < grid4.cols && p.r >= 0 && p.r < grid4.rows) &&
    new Set(Object.values(L.pos).map((p) => `${p.c},${p.r}`)).size === 5,
    `c0=${L.c0} r0=${L.r0} dist=${chosenDist} min=${minDist} pinnedCovered=${blockCoversPinned}`);

  // 避不开：3×2 网格，块本身占满 3×2，固定图标占住任意格都会挡住唯一候选起点
  await resetApp();
  const grid4c = { cw: 80, ch: 100, ox: 0, oy: 0, cols: 3, rows: 2 };
  const specs4c = [
    { name: '回收站', kind: 'sys', ext: '', col: 0, row: 0 },
    { name: '此电脑', kind: 'sys', ext: 'lnk', col: 1, row: 0 },
    { name: '项目归档', kind: 'folder', ext: '', col: 2, row: 0 },
    { name: '影像素材', kind: 'folder', ext: '', col: 0, row: 1 },
    { name: '浏览器', kind: 'app', ext: 'lnk', col: 1, row: 1 },
    { name: '即时通讯', kind: 'app', ext: 'lnk', col: 2, row: 1 }
  ];
  await setDesktop(mkItems(specs4c, grid4c), grid4c);
  const fitBeforePin = await getLayout();
  check('f) 避让场景准备：固定前 6 个图标正好放进 3×2 网格',
    fitBeforePin.overflow === false && fitBeforePin.cols === 3 && fitBeforePin.rows === 2 && fitBeforePin.count === 6,
    `W=${fitBeforePin.cols} H=${fitBeforePin.rows} count=${fitBeforePin.count}`);
  const pinOk2 = await pinByName('回收站');
  L = await getLayout();
  const overDom2 = await ev(`({
    disabled: document.getElementById('ctaBtn').disabled,
    tip: document.querySelector('.state-tip.is-on .tip-title') ? document.querySelector('.state-tip.is-on .tip-title').textContent : ''
  })`);
  check('f) 固定图标挡住所有候选起点时 overflow = true 并禁用整理',
    pinOk2 && L.overflow === true && L.count === 0 && Object.keys(L.pos).length === 0 &&
    overDom2.disabled === true && overDom2.tip === '网格放不下',
    `overflow=${L.overflow} count=${L.count} cta=${JSON.stringify(overDom2)}`);

  // ── 场景 5：默认桌面按新布局整理，落位流程不回归 ──
  await resetApp();
  const beforeApply = await getLayout();
  await ev(`document.getElementById('ctaBtn').click()`);
  await waitFor(`document.getElementById('ctaBtn').classList.contains('is-done') && !document.getElementById('app').classList.contains('is-busy')`, 9000);
  const afterApply = await getLayout();
  const applyDom = await ev(`({
    text: document.getElementById('ctaBtn').textContent.trim(),
    icons: document.querySelectorAll('.icon').length,
    blockDisplay: document.querySelector('.desk-block') ? document.querySelector('.desk-block').style.display : 'missing'
  })`);
  check('整理流程：按新布局落位后显示已整理，布局几何不变',
    applyDom.text === '已整理' && applyDom.icons === 35 && applyDom.blockDisplay !== 'none' &&
    afterApply.c0 === beforeApply.c0 && afterApply.r0 === beforeApply.r0 &&
    afterApply.cols === beforeApply.cols && afterApply.rows === beforeApply.rows,
    JSON.stringify({ text: applyDom.text, icons: applyDom.icons, c0: afterApply.c0, r0: afterApply.r0 }));

  check('运行期间无 JS 异常', exceptions.length === 0, exceptions.join(' | '));
} catch (err) {
  fail++;
  failedNames.push('runtime');
  console.log('FAIL runtime :: ' + (err && err.stack || err));
} finally {
  try { if (ws) ws.close(); } catch { /* ignore */ }
  try { if (chromeAlive) chrome.kill(); } catch { /* ignore */ }
  await sleep(300);
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
}

console.log(`\n${pass} PASS / ${fail} FAIL` + (fail ? ' — 失败：' + failedNames.join('；') : ' — ALL PASS'));
process.exit(fail ? 1 : 0);
