/* 桌序 DeskSort — 前端控制器
 * 规则引擎与网格布局都在这里；坐标一律是「主屏工作区相对像素」，与真实桌面 1:1。
 * 后端（Tauri 命令）：scan_desktop / apply_layout / undo_layout
 */
(function () {
  'use strict';

  var TAURI = window.__TAURI__;
  var invoke = TAURI
    ? TAURI.core.invoke
    : (window.__mockInvoke || function () { return Promise.reject(new Error('没有连接到桌序后台')); });

  var GLYPHS = {
    monitor: '<rect x="3.5" y="4.5" width="17" height="11.5" rx="2"/><path d="M9 20h6M12 16v4"/>',
    bin: '<path d="M4.5 7h15M9.5 7V4.8h5V7M6.8 7l.9 12.2h8.6L17.2 7M10 10.8v5M14 10.8v5"/>',
    sliders: '<path d="M4.5 6.5h5.2M13.3 6.5h6.2M4.5 12h11.1M19.5 12h.1M4.5 17.5h3.3M11.7 17.5h7.8"/><circle cx="11.5" cy="6.5" r="1.9"/><circle cx="17.1" cy="12" r="1.9"/><circle cx="9.5" cy="17.5" r="1.9"/>',
    folder: '<path d="M3.5 7.6a2 2 0 0 1 2-2h4.1l2 2.4h6.9a2 2 0 0 1 2 2v7.4a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
    globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.9 2.5 2.9 14.5 0 17M12 3.5c-2.9 2.5-2.9 14.5 0 17"/>',
    apps: '<rect x="4" y="4" width="7" height="7" rx="1.9"/><rect x="13" y="4" width="7" height="7" rx="1.9"/><rect x="4" y="13" width="7" height="7" rx="1.9"/><rect x="13" y="13" width="7" height="7" rx="1.9"/>',
    doc: '<path d="M6.6 3.5H14l4 4V19a1.6 1.6 0 0 1-1.6 1.6H6.6A1.6 1.6 0 0 1 5 19V5.1a1.6 1.6 0 0 1 1.6-1.6z"/><path d="M14 3.5v4.4h4.1M8.6 12h6.8M8.6 15.6h4.6"/>',
    image: '<rect x="3.5" y="5" width="17" height="14" rx="2.2"/><circle cx="9" cy="10" r="1.5"/><path d="M4.6 17.2l4.3-4.3 3.5 3.4 2.5-2.4 4.4 4.2"/>',
    archive: '<rect x="4" y="4.5" width="16" height="15" rx="2.2"/><path d="M12 4.5v4.2M10 8.7h4M10 11.4h4M10 14.1h4"/>',
    note: '<path d="M5.2 5A1.7 1.7 0 0 1 6.9 3.3h6.8L19 8.6V19a1.7 1.7 0 0 1-1.7 1.7H6.9A1.7 1.7 0 0 1 5.2 19z"/><path d="M13.7 3.3v5.3H19M8.7 12.6h6.2M8.7 15.7h4"/>',
    data: '<rect x="3.6" y="4.6" width="16.8" height="14.8" rx="2.2"/><path d="M3.6 9.4h16.8M3.6 14.4h16.8M9.4 4.6v14.8M14.8 4.6v14.8"/>',
    other: '<rect x="4" y="4" width="16" height="16" rx="3" stroke-dasharray="2.6 3.2"/><path d="M9 12h.01M12 12h.01M15 12h.01" stroke-width="2.5"/>',
    pin: '<path d="M9.3 4.2h5.4v1.5l-1 1.1v4.1l2.4 3v1.3H7.9v-1.3l2.4-3V6.8l-1-1.1zM12 15.2v5.6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    chevUp: '<path d="M6.5 14.5 12 9.5l5.5 5"/>',
    chevDown: '<path d="M6.5 9.5 12 14.5l5.5-5"/>',
    check: '<path d="M4.5 12.5 9.8 17.6 19.5 6.8"/>'
  };

  function icon(name, size, sw) {
    return '<svg viewBox="0 0 24 24" width="' + (size || 22) + '" height="' + (size || 22) + '" fill="none" stroke="currentColor" stroke-width="' + (sw || 1.7) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + GLYPHS[name] + '</svg>';
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function errText(err) {
    if (err == null) return '未知错误';
    if (typeof err === 'string') return err;
    return err.message || String(err);
  }

  var RULES = {
    sys: { name: '系统图标', cap: '此电脑、回收站、控制面板' },
    folder: { name: '文件夹', cap: '含指向文件夹的快捷方式' },
    app: { name: '软件快捷方式', cap: '浏览器、微信、办公套件…' },
    doc: { name: '文档', cap: 'Word、Excel、PDF、PPT' },
    media: { name: '图片与音频', cap: 'JPG、PNG、WAV…' },
    pack: { name: '压缩包与安装包', cap: 'ZIP、RAR、EXE、MSI' },
    other: { name: '其他 / 未匹配', short: '其他', cap: '没命中上面规则的图标', catchAll: true },
    note: { name: '文本与笔记', cap: 'TXT、MD · 可随时加入', opt: true },
    data: { name: '表格与数据', cap: 'CSV · 可随时加入', opt: true }
  };
  var RULE_GLYPH = { sys: 'monitor', folder: 'folder', app: 'apps', doc: 'doc', media: 'image', pack: 'archive', other: 'other', note: 'note', data: 'data' };
  var KIND_GLYPH = { sys: 'monitor', folder: 'folder', app: 'apps', doc: 'doc', media: 'image', pack: 'archive', note: 'note', data: 'data', other: 'other' };

  // 规则分类色板：CSS 变量是唯一来源，色带 / 图例 / 左栏图标共用同一份，
  // 形成「颜色即分类」的视觉记忆。这里在 DOM 就绪后读取一次缓存。
  var RULE_KEYS = ['sys', 'folder', 'app', 'doc', 'media', 'pack', 'other', 'note', 'data'];
  var RULE_COLOR = {};
  (function loadRuleColors() {
    var cs = getComputedStyle(document.documentElement);
    RULE_KEYS.forEach(function (k) {
      var v = cs.getPropertyValue('--r-' + k).trim();
      if (v) RULE_COLOR[k] = v;
    });
  })();

  var ADD_TPL = [
    { id: 'note', title: '文本与笔记', desc: '.txt / .md 的零散笔记' },
    { id: 'data', title: '表格与数据', desc: '.csv 表格文件' }
  ];
  var SCENE_NAME = { default: '默认', work: '工作', material: '素材' };

  var state = {
    scene: 'default',
    orders: {
      default: ['sys', 'folder', 'app', 'doc', 'media', 'pack', 'other'],
      work: ['folder', 'doc', 'app', 'pack', 'sys', 'media', 'other'],
      material: ['media', 'folder', 'pack', 'app', 'doc', 'sys', 'other']
    },
    sorts: {},
    gap: 'near',
    showZones: true,
    view: 'after',
    expanded: null,
    applied: false,
    appliedSig: '',
    popOpen: false,
    aboutOpen: false,
    canUndo: false,
    busy: true
  };

  // ── 真实桌面数据 ────────────────────────────────────────────────
  var ITEMS = [];        // {id(=index), index, name, kind, ext, mtime, path, icon, x, y}
  var scan = null;       // 最近一次 scan_desktop 返回
  var beforePos = {};    // id -> {x, y} 整理前的位置（工作区相对像素）

  // ── DOM ────────────────────────────────────────────────────────
  var app = document.getElementById('app');
  var live = document.getElementById('live');
  var ruleList = document.getElementById('ruleList');
  var addBtn = document.getElementById('addBtn');
  var pop = document.getElementById('pop');
  var canvas = document.getElementById('canvas');
  var surface = document.getElementById('surface');
  var legendEl = document.getElementById('legend');
  var legendRows = document.getElementById('legendRows');
  var legendFoot = document.getElementById('legendFoot');
  var stampTime = document.getElementById('stampTime');
  var viewToggle = document.getElementById('viewToggle');
  var tglBefore = document.getElementById('tglBefore');
  var tglAfter = document.getElementById('tglAfter');
  var statsLeft = document.getElementById('statsLeft');
  var zoneSwitch = document.getElementById('zoneSwitch');
  var barNote = document.getElementById('barNote');
  var ctaBtn = document.getElementById('ctaBtn');
  var undoBtn = document.getElementById('undoBtn');

  var iconEls = new Map();
  var blockEl = null;
  var bandsEl = null;
  var chipsEl = null;
  var drag = null;
  var lastW = -1;
  var barFlash = '';
  var stateTip = null;

  // 插画式状态提示：空桌面 / 网格放不下。纯装饰，pointer-events 由 CSS 关闭。
  var TIP_ART_EMPTY = '<svg class="tip-art" viewBox="0 0 76 64" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<rect x="8" y="10" width="60" height="44" rx="4"/>' +
    '<rect x="14" y="16" width="11" height="13" rx="2" stroke-dasharray="3 3"/>' +
    '<rect x="32" y="16" width="11" height="13" rx="2" stroke-dasharray="3 3"/>' +
    '<rect x="50" y="16" width="12" height="13" rx="2" stroke-dasharray="3 3"/>' +
    '<path d="M20 42h36M20 47h24"/>' +
    '<circle cx="38" cy="30" r="9" class="accent" stroke-width="1.4"/>' +
    '<path d="M38 26v8M34 30h8" class="accent" stroke-width="1.4"/>' +
    '</svg>';
  var TIP_ART_OVERFLOW = '<svg class="tip-art" viewBox="0 0 76 64" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<rect x="8" y="12" width="38" height="40" rx="3"/>' +
    '<rect x="13" y="17" width="8" height="8" rx="1.5"/><rect x="24" y="17" width="8" height="8" rx="1.5"/><rect x="35" y="17" width="7" height="8" rx="1.5"/>' +
    '<rect x="13" y="28" width="8" height="8" rx="1.5"/><rect x="24" y="28" width="8" height="8" rx="1.5"/><rect x="35" y="28" width="7" height="8" rx="1.5"/>' +
    '<rect x="13" y="39" width="8" height="8" rx="1.5"/><rect x="24" y="39" width="8" height="8" rx="1.5"/><rect x="35" y="39" width="7" height="8" rx="1.5"/>' +
    '<rect x="53" y="17" width="13" height="11" rx="2" class="accent" stroke-dasharray="3 2"/>' +
    '<path d="M59.5 32v7M56 36l3.5 3 3.5-3" class="accent"/>' +
    '</svg>';

  function ensureStateTip() {
    if (stateTip) return stateTip;
    stateTip = document.createElement('div');
    stateTip.className = 'state-tip';
    stateTip.innerHTML = '<div class="tip-inner"><span class="tip-art-slot"></span><span class="tip-title"></span><span class="tip-sub"></span></div>';
    canvas.appendChild(stateTip);
    return stateTip;
  }
  function showStateTip(kind, title, sub) {
    var t = ensureStateTip();
    t.className = 'state-tip is-on' + (kind === 'overflow' ? ' is-overflow' : '');
    t.querySelector('.tip-art-slot').innerHTML = kind === 'overflow' ? TIP_ART_OVERFLOW : TIP_ART_EMPTY;
    t.querySelector('.tip-title').textContent = title;
    t.querySelector('.tip-sub').textContent = sub;
  }
  function hideStateTip() { if (stateTip) stateTip.classList.remove('is-on'); }
  var lastLayout = null;
  var lastRuleColor = null;
  var applying = false;
  var metricsBusy = false;
  var WATCH_MSG = '检测到桌面图标大小、缩放或分辨率有变化，已按新的网格重新排好预览。';

  function announce(msg) {
    live.textContent = '';
    window.setTimeout(function () { live.textContent = msg; }, 30);
  }

  function activeOrder() { return state.orders[state.scene]; }

  function stateSig() {
    var order = activeOrder();
    return order.map(function (id) {
      var c = sortCfg(id);
      return id + ':' + c.by + ':' + (c.sub === false ? '0' : '1') + ':' + ((c.sub === false ? [] : c.order) || []).join('.');
    }).join(',') + '|' + state.gap;
  }

  function syncToggle() {
    var after = state.view === 'after';
    viewToggle.classList.toggle('before', !after);
    tglAfter.setAttribute('aria-pressed', after ? 'true' : 'false');
    tglBefore.setAttribute('aria-pressed', after ? 'false' : 'true');
  }

  function syncScenes() {
    document.querySelectorAll('.scene').forEach(function (b) {
      b.setAttribute('aria-pressed', b.dataset.scene === state.scene ? 'true' : 'false');
    });
  }

  function syncStrip() {
    if (!scan) {
      statsLeft.innerHTML = '<span>正在读取桌面…</span>';
      return;
    }
    var parts = ['共 ' + ITEMS.length + ' 个图标'];
    parts.push(scan.autoArrange ? '自动排列开启' : '可自由摆放');
    if (scan.skipped > 0) parts.push(scan.skipped + ' 个在别的显示器上，未参与');
    statsLeft.innerHTML = icon('monitor', 12, 1.8) + '<span>' + esc(parts.join(' · ')) + '</span>' +
      '<button class="refresh" id="refreshBtn" type="button"' + (state.busy ? ' disabled' : '') + '>重新扫描</button>';
    var rb = document.getElementById('refreshBtn');
    if (rb) rb.addEventListener('click', doRefresh);
    zoneSwitch.setAttribute('aria-checked', state.showZones ? 'true' : 'false');
    document.querySelectorAll('.spacing button').forEach(function (b) {
      b.setAttribute('aria-pressed', b.dataset.gap === state.gap ? 'true' : 'false');
    });
    canvas.classList.toggle('no-zones', !state.showZones);
  }

  // ── 组内细分：同一规则里再按格式/形态分小段 ────────────────────────
  // 每个小段的键就是扩展名（无扩展名的实体文件夹用空串，lnk 是快捷方式）。
  // 默认先后可被用户在规则设置里上下调整；没列到的格式按内置优先级补在后面。
  var SUB_DEFAULT_ORDER = {
    sys: ['lnk', ''],
    folder: ['lnk', ''],
    app: ['lnk', 'url', 'exe', 'msi', 'bat', 'cmd'],
    doc: ['pdf', 'docx', 'doc', 'xlsx', 'xls', 'pptx', 'ppt', 'wps', 'txt', 'md', 'lnk'],
    media: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'wav', 'mp3', 'flac', 'm4a', 'mp4', 'lnk'],
    pack: ['zip', 'rar', '7z', 'tar', 'gz', 'exe', 'msi', 'lnk'],
    other: [],
    note: ['txt', 'md', 'lnk'],
    data: ['csv', 'xlsx', 'xls', 'json', 'lnk']
  };

  function subKey(it) { return (it.ext || '').toLowerCase(); }

  // 把细分格式键翻译成人话：优先按「形态」（快捷方式 / 文件夹），再按常见格式中文名，
  // 最后才退回大写扩展名。这样细分排序列表里不再是冷冰冰的 PDF、XLSX、LNK。
  var SUB_LABEL_ZH = {
    pdf: 'PDF 文档', doc: 'Word 文档', docx: 'Word 文档', wps: 'WPS 文档',
    xls: 'Excel 表格', xlsx: 'Excel 表格', csv: 'CSV 表格', json: 'JSON 数据',
    ppt: 'PPT 演示', pptx: 'PPT 演示', txt: '文本文档', md: 'Markdown 笔记',
    jpg: 'JPG 图片', jpeg: 'JPG 图片', png: 'PNG 图片', gif: 'GIF 图片',
    webp: 'WebP 图片', bmp: 'BMP 图片', svg: 'SVG 图片',
    wav: 'WAV 音频', mp3: 'MP3 音频', flac: 'FLAC 音频', m4a: 'M4A 音频',
    mp4: 'MP4 视频', mkv: 'MKV 视频', mov: 'MOV 视频',
    zip: 'ZIP 压缩包', rar: 'RAR 压缩包', '7z': '7z 压缩包',
    exe: 'EXE 程序', msi: 'MSI 安装包', bat: 'BAT 脚本', cmd: 'CMD 脚本'
  };
  function subLabel(rid, key) {
    if (key === 'lnk') return rid === 'folder' ? '文件夹快捷方式' : '快捷方式';
    if (key === 'url') return '网址快捷方式';
    if (key === '') return rid === 'folder' ? '实体文件夹' : (rid === 'sys' ? '系统项' : '无扩展名');
    if (SUB_LABEL_ZH[key]) return SUB_LABEL_ZH[key];
    return key.toUpperCase();
  }

  // 细分排序列表的可读小标题：把当前分段顺序念成人话，
  // 例如「文件夹优先：文件夹快捷方式 → 实体文件夹」。
  function subHeadline(rid, buckets) {
    if (!buckets.length) return '';
    var chain = buckets.map(function (b) { return subLabel(rid, b.key); }).join(' → ');
    var lead = { folder: '文件夹优先', app: '启动快捷方式优先', sys: '系统项优先' }[rid];
    return (lead ? lead + '：' : '先后顺序：') + chain;
  }

  function sortCfg(rid) {
    var c = state.sorts[rid];
    if (!c || typeof c !== 'object') {
      c = { by: c === 'time' ? 'time' : 'name', sub: true, order: [] };
      state.sorts[rid] = c;
    }
    if (!Array.isArray(c.order)) c.order = [];
    return c;
  }

  // 按「用户已排的顺序 → 内置默认顺序 → 剩余字母序」给出当前这组实际存在的细分段
  function orderedBuckets(rid, items) {
    var cfg = sortCfg(rid);
    var counts = {};
    items.forEach(function (it) {
      var k = subKey(it);
      counts[k] = (counts[k] || 0) + 1;
    });
    var present = Object.keys(counts);
    var out = [];
    (cfg.order || []).forEach(function (k) { if (counts[k] && out.indexOf(k) < 0) out.push(k); });
    (SUB_DEFAULT_ORDER[rid] || []).forEach(function (k) { if (counts[k] && out.indexOf(k) < 0) out.push(k); });
    present.sort().forEach(function (k) { if (out.indexOf(k) < 0) out.push(k); });
    cfg.order = out.slice();
    return out.map(function (k) { return { key: k, label: subLabel(rid, k), count: counts[k] }; });
  }

  // ── 分组 ────────────────────────────────────────────────────────
  function computeGroups() {
    var order = activeOrder();
    var groups = {};
    order.forEach(function (id) { groups[id] = []; });
    var ruleOf = new Map();
    ITEMS.forEach(function (it) {
      var target = null;
      for (var i = 0; i < order.length; i++) {
        var rid = order[i];
        if (rid === 'other') continue;
        if (it.kind === rid) { target = rid; break; }
      }
      if (!target) target = order.indexOf('other') >= 0 ? 'other' : order[order.length - 1];
      if (!groups[target]) groups[target] = [];
      groups[target].push(it);
      ruleOf.set(it.id, target);
    });
    order.forEach(function (rid) {
      var cfg = sortCfg(rid);
      var arr = groups[rid] || [];
      var cmp = function (a, b) {
        return cfg.by === 'time' ? (b.mtime - a.mtime) : a.name.localeCompare(b.name, 'zh-Hans-CN');
      };
      if (arr.length > 1 && cfg.sub !== false) {
        var buckets = orderedBuckets(rid, arr);
        if (buckets.length > 1) {
          var merged = [];
          buckets.forEach(function (b) {
            var part = arr.filter(function (it) { return subKey(it) === b.key; });
            part.sort(cmp);
            merged = merged.concat(part);
          });
          groups[rid] = merged;
          return;
        }
      }
      arr.sort(cmp);
    });
    return { groups: groups, ruleOf: ruleOf };
  }

  // ── 布局：整块桌面上的自然竖向流 ────────────────────────────────
  // 跟 Windows 桌面本身的排序习惯一致：先从上往下填满一列，再起下一列。
  // 各条规则按顺序首尾相接，中间不留空；全部图标拼成一块整整齐齐的矩形，
  // 「分组」只体现在先后顺序和同一块面板里的浅色带/细分隔线上。
  // 网格容量（列×行）是硬上限：放不下时先收回留白，再放不下则只预览能放下的部分并标记溢出，
  // 绝不把图标排到工作区以外。
  function computeLayout() {
    var g = computeGroups();
    var grid = scan.grid;
    var C = Math.max(1, grid.cols);
    var R = Math.max(1, grid.rows);
    var order = activeOrder();
    var cells = C * R;

    function buildSeq(gapCells) {
      var seq = []; // 每格 {it, rule, gi}；null 表示故意留出的空格
      order.forEach(function (rid, gi) {
        var arr = g.groups[rid] || [];
        if (!arr.length) return;
        if (seq.length && gapCells) {
          for (var k = 0; k < gapCells; k++) seq.push(null);
        }
        arr.forEach(function (it) { seq.push({ it: it, rule: rid, gi: gi }); });
      });
      return seq;
    }

    var seq = buildSeq(state.gap === 'loose' ? 1 : 0);
    if (seq.length > cells && state.gap === 'loose') seq = buildSeq(0);
    var overflow = seq.length > cells;
    if (overflow) seq = seq.slice(0, cells);

    var pos = new Map();
    var first = new Map();
    var alt = {};
    var segments = [];
    var cols = Math.max(1, Math.min(C, Math.ceil(seq.length / R)));

    for (var c = 0; c < cols; c++) {
      var open = null;
      for (var r = 0; r < R; r++) {
        var cell = seq[c * R + r];
        if (!cell) {
          if (open) { segments.push(open); open = null; }
          continue;
        }
        pos.set(cell.it.id, {
          x: grid.ox + c * grid.cw,
          y: grid.oy + r * grid.ch,
          rule: cell.rule, c: c, r: r
        });
        if (!first.has(cell.rule)) first.set(cell.rule, { c: c, r: r, gi: cell.gi });
        alt[cell.rule] = (cell.gi % 2) === 1;
        if (open && open.rule === cell.rule && open.r1 === r - 1) {
          open.r1 = r;
        } else {
          if (open) segments.push(open);
          open = { rule: cell.rule, c: c, r0: r, r1: r };
        }
      }
      if (open) segments.push(open);
    }

    return {
      pos: pos, groups: g.groups, ruleOf: g.ruleOf, segments: segments,
      first: first, alt: alt, order: order, cols: cols,
      rows: Math.min(R, Math.max(1, seq.length)),
      overflow: overflow, count: seq.length,
      gridCols: C, gridRows: R, capacity: cells
    };
  }

  // ── 预览渲染（真实像素坐标 × 缩放）───────────────────────────────
  // 画布 = 整个主屏工作区的等比缩放。图标按「先竖后横」排满一列再起下一列；
  // 全部图标共用一块圆角面板，面板内部用交替的浅色带和细线标出规则的先后。
  function paint() {
    clearFocus();
    if (!scan) return;
    var L = computeLayout();
    lastLayout = L;
    // 用 surface 的宽度作基准：聚焦模式下 canvas 会收缩居中，若用 canvas.clientWidth
    // 会造成"画布越窄→缩放越小→画布更窄"的反馈震荡。
    var surfW = (surface && surface.clientWidth ? surface.clientWidth : 840) - 32;
    var W = surfW;
    var P = 8;
    var before = state.view === 'before';

    // 两种视图：
    //  整理前 = 真实桌面比例（整块工作区等比缩放），保留"桌面到底什么样"的空间感；
    //  整理后 = 聚焦视图，只把图标实际占用的块放大到画布，消除 85% 的空白。
    // 两种模式都只改 scale 与原点的映射，图标/色带/标签统一走 X()/Y()，所见即所得不变。
    lastRuleColor = RULE_COLOR;

    var scale, viewW, viewH, baseX, baseY, focusW;
    if (before) {
      viewW = scan.work.w;
      viewH = scan.work.h;
      scale = (W - 2 * P) / viewW;
      baseX = 0;
      baseY = 0;
      canvas.style.width = '100%';
    } else {
      viewW = Math.max(1, L.cols) * scan.grid.cw;
      viewH = Math.max(1, L.rows) * scan.grid.ch;
      // 聚焦：把图标块放大到接近画布宽度（留一点呼吸空间），但整体高度不超过 620px
      scale = Math.min((W - 2 * P - 8) / viewW, 620 / viewH);
      focusW = viewW * scale + 2 * P;
      canvas.style.width = Math.ceil(focusW) + 'px';
      // 图标块从桌面原点 (ox,oy) 起，聚焦时平移到画布左上角
      baseX = scan.grid.ox;
      baseY = scan.grid.oy;
    }
    var cwPx = scan.grid.cw * scale;
    var chPx = scan.grid.ch * scale;
    var clamp = function (lo, hi, v) { return Math.max(lo, Math.min(hi, v)); };

    var zoneFs = clamp(8, 10, cwPx * 0.22);
    var iconFs = clamp(9.5, 12, cwPx * 0.24);
    var chipH = zoneFs + 3.5;
    var iconLh = iconFs * 1.2;
    var igap = 2;
    var topPad = chipH + 2;                      // 单元格顶部留给分组标签的细带
    var tile = clamp(10, 28, chPx - topPad - igap - iconLh - 1);
    var tileR = clamp(4, 9, tile * 0.28);
    var zdot = clamp(3, 4.5, zoneFs * 0.42);

    var X = function (x) { return P + (x - baseX) * scale; };
    var Y = function (y) { return P + (y - baseY) * scale; };

    canvas.style.height = Math.round(viewH * scale + 2 * P) + 'px';
    canvas.style.setProperty('--cw', cwPx.toFixed(2) + 'px');
    canvas.style.setProperty('--tile', tile.toFixed(2) + 'px');
    canvas.style.setProperty('--tile-r', tileR.toFixed(2) + 'px');
    canvas.style.setProperty('--ifs', iconFs.toFixed(2) + 'px');
    canvas.style.setProperty('--zfs', zoneFs.toFixed(2) + 'px');
    canvas.style.setProperty('--zdot', zdot.toFixed(2) + 'px');
    canvas.style.setProperty('--chip-h', chipH.toFixed(2) + 'px');

    var hasItems = ITEMS.length > 0;

    // 整块面板：刚好包住已用到的列与行
    if (blockEl) {
      blockEl.style.display = hasItems ? '' : 'none';
      if (hasItems) {
        var blockW = L.cols * cwPx;
        var blockH = L.rows * chPx;
        blockEl.style.width = (blockW + 2).toFixed(2) + 'px';
        blockEl.style.height = (blockH + 2).toFixed(2) + 'px';
        blockEl.style.transform = 'translate3d(' + (X(scan.grid.ox) - 1).toFixed(2) + 'px,' + (Y(scan.grid.oy) - 1).toFixed(2) + 'px,0)';
      }
    }

    if (bandsEl) {
      bandsEl.innerHTML = '';
      chipsEl.innerHTML = '';
      if (!before && hasItems) {
        L.segments.forEach(function (seg) {
          var b = document.createElement('div');
          b.className = 'band' + (L.alt[seg.rule] ? ' alt' : '') + (seg.r0 > 0 ? ' sep' : '');
          b.dataset.rule = seg.rule;
          b.style.setProperty('--rc', RULE_COLOR[seg.rule] || '');
          b.style.left = (seg.c * cwPx).toFixed(2) + 'px';
          b.style.top = (seg.r0 * chPx).toFixed(2) + 'px';
          b.style.width = cwPx.toFixed(2) + 'px';
          b.style.height = ((seg.r1 - seg.r0 + 1) * chPx).toFixed(2) + 'px';
          b.addEventListener('mouseenter', function () { if (state.view === 'after' && !drag) focusRule(seg.rule); });
          b.addEventListener('mouseleave', function () { if (!drag) clearFocus(); });
          bandsEl.appendChild(b);
        });

        var chips = [];
        L.order.forEach(function (rid) {
          var f = L.first.get(rid);
          if (!f) return;
          var el = document.createElement('div');
          el.className = 'zone-chip';
          el.dataset.rule = rid;
          el.style.setProperty('--rc', RULE_COLOR[rid] || '');
          el.innerHTML = '<i></i><span>' + (RULES[rid].short || RULES[rid].name) + '</span>';
          var left = f.c * cwPx + 2.5;
          el.style.left = left.toFixed(2) + 'px';
          el.style.top = (f.r * chPx + 1.2).toFixed(2) + 'px';
          var chipRight = (before ? W : (focusW || W)) - 2 - (X(scan.grid.ox) + left);
          el.style.maxWidth = Math.max(18, chipRight).toFixed(2) + 'px';
          el.addEventListener('mouseenter', function () { if (state.view === 'after' && !drag) focusRule(rid); });
          el.addEventListener('mouseleave', function () { if (!drag) clearFocus(); });
          chipsEl.appendChild(el);
          chips.push({ el: el, c: f.c, r: f.r, left: left });
        });
        // 同一行右边还有别的分组标签时，别让名字压过去
        chips.forEach(function (a) {
          chips.forEach(function (b) {
            if (b === a || b.r !== a.r || b.left <= a.left) return;
            a.el.style.maxWidth = Math.min(parseFloat(a.el.style.maxWidth), b.left - a.left - 2).toFixed(2) + 'px';
          });
        });
      }
    }

    ITEMS.forEach(function (it) {
      var el = iconEls.get(it.id);
      if (!el) return;
      var p;
      if (before) {
        p = beforePos[it.id] || it;
        // 「整理前」也夹在工作区内，桌面缩放后旧位置不会画到画布外
        var bx = Math.max(0, Math.min(Math.max(0, scan.work.w - scan.grid.cw), p.x));
        var by = Math.max(0, Math.min(Math.max(0, scan.work.h - scan.grid.ch), p.y));
        el.dataset.rule = '';
        el.style.transform = 'translate3d(' + X(bx).toFixed(2) + 'px,' + Y(by).toFixed(2) + 'px,0)';
      } else {
        var ideal = L.pos.get(it.id) || it;
        // 整理已完成、且顺序没有再改动时，直接画重新扫描回来的真实坐标。
        // 这样预览永远等于桌面实际；即便个别图标因系统原因没能到位，也不会“假装整齐”。
        var settled = state.applied && state.appliedSig === stateSig();
        var px = settled ? it.x : ideal.x;
        var py = settled ? it.y : ideal.y;
        p = ideal; // 分组/配色仍用理想布局的归属，保证色带、标签对得上
        el.dataset.rule = p.rule || '';
        el.style.transform = 'translate3d(' + X(px).toFixed(2) + 'px,' + (Y(py) + topPad).toFixed(2) + 'px,0)';
      }
    });

    if (!hasItems) {
      showStateTip('empty',
        state.busy ? '正在读取桌面…' : '桌面空空如也',
        state.busy ? '正在读取桌面图标，请稍候。' : '桌面上没有可整理的图标。把文件、快捷方式放上桌面，再来试试。');
    } else if (L.overflow) {
      showStateTip('overflow', '网格放不下',
        '当前网格只有 ' + L.gridCols + ' 列 × ' + L.gridRows + ' 行，装不下 ' + ITEMS.length + ' 个图标。把桌面图标调小，或减少图标后再整理。');
    } else {
      hideStateTip();
    }

    app.classList.toggle('view-before', before);
    syncActions();
  }

  function syncActions() {
    renderLegend();
    var isDone = state.applied && state.appliedSig === stateSig();
    var over = !!(lastLayout && lastLayout.overflow);
    app.classList.toggle('is-applied', isDone);
    app.classList.toggle('is-busy', state.busy);
    ctaBtn.classList.toggle('is-done', isDone);
    ctaBtn.disabled = state.busy || isDone || !ITEMS.length || over;
    ctaBtn.innerHTML = state.busy
      ? '<span>正在整理…</span>'
      : isDone
        ? icon('check', 15, 2.3) + '<span>已整理</span>'
        : over
          ? '<span>网格放不下</span>'
          : '<span>就按这样整理</span>';
    undoBtn.disabled = state.busy || !(state.applied || state.canUndo);
    undoBtn.title = undoBtn.disabled
      ? '撤销整理（Ctrl+Z）· 暂无可撤销的整理'
      : '撤销整理，回到整理前的位置（Ctrl+Z）';
    ctaBtn.title = state.busy
      ? '正在整理，请稍候'
      : isDone
        ? '已按当前预览整理完成'
        : over
          ? '图标数超过网格容量，无法整理'
          : '按当前预览把桌面图标排好';
    var note;
    if (!scan) {
      note = '正在读取桌面…';
    } else if (over) {
      note = '当前网格只有 ' + lastLayout.gridCols + ' 列 × ' + lastLayout.gridRows + ' 行，放不下 ' + ITEMS.length + ' 个图标。请把桌面图标调小一些，或减少桌面上的图标。';
    } else if (barFlash) {
      note = barFlash;
    } else if (isDone) {
      note = '桌面已按现在的顺序摆好。';
    } else if (state.applied) {
      note = '顺序有改动，再整理一次才会生效。';
    } else if (state.canUndo && state.view === 'before') {
      note = '这是上次整理前的位置，点「撤销整理」就能还原。';
    } else if (state.view === 'before') {
      note = '这是桌面现在的位置。';
    } else {
      note = '整理前会自动存一份快照，随时能还原。' + (scan.autoArrange ? '「自动排列图标」会在整理时关闭。' : '');
    }
    barNote.textContent = note;
  }

  // ── 图标元素 ────────────────────────────────────────────────────
  function rebuildIcons() {
    iconEls.forEach(function (el) { el.remove(); });
    iconEls.clear();
    ITEMS.forEach(function (it) {
      var el = document.createElement('div');
      el.className = 'icon';
      el.dataset.id = it.id;
      el.dataset.rule = '';
      el.dataset.sub = (it.ext || '').toLowerCase();
      el.title = it.name + (it.ext ? ' · .' + it.ext : '') + '（悬停色带或左侧规则可查看分组）';
      var inner;
      if (it.icon) {
        inner = '<img class="app-icon" alt="" draggable="false" src="' + it.icon + '">';
      } else {
        inner = icon(KIND_GLYPH[it.kind] || 'other', 16, 1.6);
      }
      el.innerHTML = '<span class="tile">' + inner + '</span><span class="icon-label">' + esc(it.name) + '</span>';
      el.addEventListener('mouseenter', function () {
        if (state.view === 'after' && !drag) focusRule(el.dataset.rule);
      });
      el.addEventListener('mouseleave', function () { if (!drag) clearFocus(); });
      canvas.appendChild(el);
      iconEls.set(it.id, el);
    });
  }

  function initStage() {
    blockEl = document.createElement('div');
    blockEl.className = 'desk-block';
    bandsEl = document.createElement('div');
    bandsEl.className = 'desk-bands';
    chipsEl = document.createElement('div');
    chipsEl.className = 'desk-chips';
    blockEl.appendChild(bandsEl);
    blockEl.appendChild(chipsEl);
    canvas.appendChild(blockEl);
  }

  function renderLegend() {
    if (!legendRows) return;
    var order = activeOrder();
    var g = computeGroups();
    legendRows.innerHTML = '';
    order.forEach(function (rid) {
      var meta = RULES[rid];
      if (!meta) return;
      var n = (g.groups[rid] || []).length;
      var color = lastRuleColor && lastRuleColor[rid] || '#7E8479';
      var row = document.createElement('div');
      row.className = 'legend-row';
      row.dataset.rule = rid;
      if (!n) row.dataset.empty = '1';
      row.innerHTML = '<i class="legend-dot" style="background:' + color + '"></i>' +
        '<span class="legend-name">' + esc(meta.short || meta.name) + '</span>' +
        '<span class="legend-num">' + n + '</span>';
      row.addEventListener('mouseenter', function () { if (state.view === 'after' && !drag) focusRule(rid); });
      row.addEventListener('mouseleave', function () { if (!drag) clearFocus(); });
      legendRows.appendChild(row);
    });
    var total = ITEMS.length;
    var cols = lastLayout ? lastLayout.cols : 0;
    var rows = lastLayout ? lastLayout.rows : 0;
    legendFoot.innerHTML = '共 <b>' + total + '</b> 个图标 · <b>' + cols + ' 列 × ' + rows + ' 行</b><br>先竖后横，填满一列再换下一列。';
  }

  function focusRule(rid) {
    if (!rid || state.view === 'before') return;
    canvas.classList.add('focusing');
    if (blockEl) {
      blockEl.querySelectorAll('.band,.zone-chip').forEach(function (el) {
        el.classList.toggle('is-hi', el.dataset.rule === rid);
      });
    }
    iconEls.forEach(function (el) { el.classList.toggle('is-hi', el.dataset.rule === rid); });
    ruleList.querySelectorAll('.rule').forEach(function (r) { r.classList.toggle('is-peer', r.dataset.id === rid); });
    if (legendRows) legendRows.querySelectorAll('.legend-row').forEach(function (r) { r.classList.toggle('is-hi', r.dataset.rule === rid); });
  }

  function clearFocus() {
    canvas.classList.remove('focusing');
    if (blockEl) {
      blockEl.querySelectorAll('.is-hi').forEach(function (el) { el.classList.remove('is-hi'); });
    }
    iconEls.forEach(function (el) { el.classList.remove('is-hi'); });
    ruleList.querySelectorAll('.rule.is-peer').forEach(function (r) { r.classList.remove('is-peer'); });
    if (legendRows) legendRows.querySelectorAll('.legend-row.is-hi').forEach(function (r) { r.classList.remove('is-hi'); });
  }

  // ── 规则面板 ────────────────────────────────────────────────────
  function renderRules() {
    var order = activeOrder();
    var g = computeGroups();
    ruleList.innerHTML = '';
    order.forEach(function (rid, idx) {
      var meta = RULES[rid];
      var items = g.groups[rid] || [];
      var open = state.expanded === rid;
      var cfg = sortCfg(rid);
      var buckets = orderedBuckets(rid, items);
      var el = document.createElement('div');
      el.className = 'rule' + (open ? ' is-open' : '');
      el.dataset.id = rid;
      el.style.setProperty('--rc', RULE_COLOR[rid] || '');
      var listText;
      if (items.length) {
        listText = '包含：' + items.map(function (i) { return i.name; }).join('、');
      } else {
        listText = meta.catchAll ? '现在每个图标都命中了规则，这里空着。' : '还没有图标命中这条规则。';
      }
      el.innerHTML =
        '<div class="rule-row">' +
          '<span class="grip" title="第 ' + (idx + 1) + ' 优先级 · 拖动调整顺序" aria-hidden="true"><span class="grip-num">' + (idx + 1) + '</span></span>' +
          '<button class="rule-toggle" type="button" aria-expanded="' + (open ? 'true' : 'false') + '" aria-label="' + meta.name + '，' + items.length + ' 个图标，' + (open ? '收起设置' : '展开设置') + '">' +
            '<span class="rule-glyph">' + icon(RULE_GLYPH[rid], 18, 1.6) + '</span>' +
            '<span class="rule-text"><span class="rule-name">' + meta.name + '</span><span class="rule-cap">' + meta.cap + '</span></span>' +
            '<span class="rule-count">' + items.length + '</span>' +
          '</button>' +
          '<span class="rule-btns">' +
            '<button class="mini up" type="button" aria-label="上移「' + meta.name + '」" title="提高「' + meta.name + '」优先级"' + (idx === 0 ? ' disabled' : '') + '>' + icon('chevUp', 13, 2) + '</button>' +
            '<button class="mini down" type="button" aria-label="下移「' + meta.name + '」" title="降低「' + meta.name + '」优先级"' + (idx === order.length - 1 ? ' disabled' : '') + '>' + icon('chevDown', 13, 2) + '</button>' +
          '</span>' +
        '</div>' +
        '<div class="rule-extra">' +
          '<div class="extra-line"><span>组内排法</span><span class="seg" role="group" aria-label="' + meta.name + ' 组内排法">' +
            '<button type="button" data-sort="name" aria-pressed="' + (cfg.by === 'name' ? 'true' : 'false') + '">按名称</button>' +
            '<button type="button" data-sort="time" aria-pressed="' + (cfg.by === 'time' ? 'true' : 'false') + '">按修改时间</button>' +
          '</span>' + (meta.opt ? '<button class="link-danger" type="button" data-remove>移除规则</button>' : '') + '</div>' +
          (buckets.length > 1
            ? '<div class="extra-line sub-line"><span>细分顺序</span><button class="switch sub-sw" type="button" role="switch" aria-checked="' + (cfg.sub === false ? 'false' : 'true') + '" aria-label="' + meta.name + ' 先按细分格式排"><i></i></button><span class="sub-tip">' + (cfg.sub === false ? '已关闭，整组直接按上面的排法' : '先按这里的分段，再按名称或时间') + '</span></div>' +
              '<div class="sub-headline' + (cfg.sub === false ? ' is-off' : '') + '">' + esc(subHeadline(rid, buckets)) + '</div>' +
              '<div class="sub-list' + (cfg.sub === false ? ' is-off' : '') + '" role="group" aria-label="' + meta.name + ' 细分顺序">' +
                buckets.map(function (b, bi) {
                  return '<div class="sub-row" data-sub="' + esc(b.key) + '">' +
                    '<span class="sub-name">' + esc(b.label) + '</span>' +
                    '<span class="sub-count">' + b.count + '</span>' +
                    '<span class="sub-btns">' +
                      '<button class="mini sub-up" type="button" aria-label="上移「' + esc(b.label) + '」"' + (bi === 0 ? ' disabled' : '') + '>' + icon('chevUp', 12, 2) + '</button>' +
                      '<button class="mini sub-down" type="button" aria-label="下移「' + esc(b.label) + '」"' + (bi === buckets.length - 1 ? ' disabled' : '') + '>' + icon('chevDown', 12, 2) + '</button>' +
                    '</span>' +
                  '</div>';
                }).join('') +
              '</div>'
            : '') +
          '<div class="extra-line extra-items">' + esc(listText) + '</div>' +
        '</div>';

      el.querySelector('.rule-toggle').addEventListener('click', function () {
        state.expanded = open ? null : rid;
        renderRules();
      });
      var up = el.querySelector('.up');
      if (up) up.addEventListener('click', function () { moveRule(idx, -1); });
      var down = el.querySelector('.down');
      if (down) down.addEventListener('click', function () { moveRule(idx, 1); });
      el.querySelectorAll('[data-sort]').forEach(function (b) {
        b.addEventListener('click', function () {
          var c = sortCfg(rid);
          c.by = b.dataset.sort;
          barFlash = '';
          renderRules();
          paint();
          announce('「' + meta.name + '」改为' + (b.dataset.sort === 'time' ? '按修改时间排。' : '按名称排。'));
        });
      });
      var subSw = el.querySelector('.sub-sw');
      if (subSw) subSw.addEventListener('click', function () {
        var c = sortCfg(rid);
        c.sub = c.sub === false;
        barFlash = '';
        renderRules();
        paint();
        announce(c.sub === false
          ? '「' + meta.name + '」不再按细分格式分段，整组一起排。'
          : '「' + meta.name + '」重新按细分格式分段排。');
      });
      el.querySelectorAll('.sub-row').forEach(function (row, bi) {
        var upB = row.querySelector('.sub-up');
        var downB = row.querySelector('.sub-down');
        if (upB) upB.addEventListener('click', function () { moveSub(rid, bi, -1); });
        if (downB) downB.addEventListener('click', function () { moveSub(rid, bi, 1); });
        row.addEventListener('mouseenter', function () { if (!drag && state.view === 'after') focusSub(rid, row.dataset.sub); });
        row.addEventListener('mouseleave', function () { if (!drag) clearFocus(); });
      });
      var rm = el.querySelector('[data-remove]');
      if (rm) rm.addEventListener('click', function () { removeRule(rid); });
      el.querySelector('.grip').addEventListener('pointerdown', function (e) { startDrag(e, rid, el); });
      el.addEventListener('mouseenter', function () { if (!drag) focusRule(rid); });
      el.addEventListener('mouseleave', function () { if (!drag) clearFocus(); });
      ruleList.appendChild(el);
    });
    syncPop();
  }

  function moveRule(idx, dir) {
    var order = activeOrder();
    var j = idx + dir;
    if (j < 0 || j >= order.length) return;
    var t = order[idx];
    order[idx] = order[j];
    order[j] = t;
    barFlash = '';
    var rid = order[j];
    renderRules();
    paint();
    var nb = ruleList.querySelector('.rule[data-id="' + rid + '"] .' + (dir < 0 ? 'up' : 'down'));
    if (nb && !nb.disabled) nb.focus();
    announce('「' + RULES[rid].name + '」已' + (dir < 0 ? '上移' : '下移') + '到第 ' + (j + 1) + ' 位。');
  }

  function moveSub(rid, idx, dir) {
    var cfg = sortCfg(rid);
    var items = computeGroups().groups[rid] || [];
    var buckets = orderedBuckets(rid, items); // 先把存在的细分段同步进 cfg.order
    var j = idx + dir;
    if (j < 0 || j >= cfg.order.length) return;
    var t = cfg.order[idx];
    cfg.order[idx] = cfg.order[j];
    cfg.order[j] = t;
    barFlash = '';
    renderRules();
    paint();
    var nb = ruleList.querySelector('.rule[data-id="' + rid + '"] .sub-row:nth-child(' + (j + 1) + ') .' + (dir < 0 ? 'sub-up' : 'sub-down'));
    if (nb && !nb.disabled) nb.focus();
    announce('「' + RULES[rid].name + '」的细分顺序已调整，第 ' + (j + 1) + ' 段是「' + subLabel(rid, cfg.order[j]) + '」。');
  }

  function focusSub(rid, key) {
    if (!rid || state.view === 'before') return;
    canvas.classList.add('focusing');
    if (blockEl) {
      blockEl.querySelectorAll('.band,.zone-chip').forEach(function (el) {
        el.classList.toggle('is-hi', el.dataset.rule === rid);
      });
    }
    iconEls.forEach(function (el) {
      el.classList.toggle('is-hi', el.dataset.rule === rid && el.dataset.sub === key);
    });
    ruleList.querySelectorAll('.rule').forEach(function (r) { r.classList.toggle('is-peer', r.dataset.id === rid); });
  }

  function removeRule(rid) {
    Object.keys(state.orders).forEach(function (sc) {
      state.orders[sc] = state.orders[sc].filter(function (id) { return id !== rid; });
    });
    if (state.expanded === rid) state.expanded = null;
    state.popOpen = false;
    barFlash = '';
    renderRules();
    paint();
    announce('已移除「' + RULES[rid].name + '」，它的图标回到了「其他」。');
  }

  function addRule(rid) {
    if (activeOrder().indexOf(rid) >= 0) return;
    Object.keys(state.orders).forEach(function (sc) {
      var arr = state.orders[sc];
      var i = arr.indexOf('other');
      arr.splice(i < 0 ? arr.length : i, 0, rid);
    });
    state.sorts[rid] = { by: 'name', sub: true, order: [] };
    state.popOpen = false;
    barFlash = '';
    renderRules();
    paint();
    announce('已加入「' + RULES[rid].name + '」，排在「其他」前面。');
  }

  function syncPop() {
    addBtn.setAttribute('aria-expanded', state.popOpen ? 'true' : 'false');
    pop.hidden = !state.popOpen;
    if (!state.popOpen) return;
    var order = activeOrder();
    var html = '<div class="pop-cap">新规则会排在「其他」前面</div>';
    ADD_TPL.forEach(function (t) {
      var added = order.indexOf(t.id) >= 0;
      var n = ITEMS.filter(function (it) { return it.kind === t.id; }).length;
      html += '<button class="pop-opt" type="button" data-add="' + t.id + '"' + (added ? ' disabled' : '') + '>' +
        '<span class="g">' + icon(RULE_GLYPH[t.id], 16, 1.6) + '</span>' +
        '<span class="tx"><span class="t1">' + t.title + '</span><span class="t2">' + t.desc + '</span></span>' +
        '<span class="tag">' + (added ? '已加入' : n + ' 个可归入') + '</span></button>';
    });
    pop.innerHTML = html;
    pop.querySelectorAll('[data-add]').forEach(function (b) {
      b.addEventListener('click', function () { if (!b.disabled) addRule(b.dataset.add); });
    });
  }

  // ── 规则拖拽排序 ────────────────────────────────────────────────
  function startDrag(e, rid, rowEl) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    clearFocus();
    var grip = e.currentTarget;
    try { grip.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    var rows = Array.prototype.slice.call(ruleList.children).filter(function (el) { return el.classList.contains('rule'); });
    var from = rows.indexOf(rowEl);
    var line = document.createElement('div');
    line.className = 'drop-line';
    ruleList.appendChild(line);
    drag = { rid: rid, from: from, to: from, rows: rows, line: line, rowEl: rowEl };
    rowEl.classList.add('is-dragging');
    updateDrop(e.clientY);

    function move(ev) { if (drag) updateDrop(ev.clientY); }
    function finish() {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', finish);
      grip.removeEventListener('pointercancel', cancel);
      if (!drag) return;
      var d = drag;
      var to = d.to;
      d.line.remove();
      d.rowEl.classList.remove('is-dragging');
      drag = null;
      var insert = to > from ? to - 1 : to;
      insert = Math.max(0, Math.min(rows.length - 1, insert));
      if (insert !== from) {
        var arr = activeOrder();
        var moved = arr.splice(from, 1)[0];
        arr.splice(insert, 0, moved);
        barFlash = '';
        renderRules();
        paint();
        announce('「' + RULES[moved].name + '」已移到第 ' + (insert + 1) + ' 位。');
      }
    }
    function cancel() {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', finish);
      grip.removeEventListener('pointercancel', cancel);
      if (drag) { drag.line.remove(); drag.rowEl.classList.remove('is-dragging'); drag = null; }
    }
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', finish);
    grip.addEventListener('pointercancel', cancel);
  }

  function updateDrop(clientY) {
    if (!drag) return;
    var rows = drag.rows;
    var to = rows.length;
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i].getBoundingClientRect();
      if (clientY < r.top + r.height / 2) { to = i; break; }
    }
    drag.to = to;
    var listRect = ruleList.getBoundingClientRect();
    var y;
    if (to < rows.length) y = rows[to].getBoundingClientRect().top - listRect.top + ruleList.scrollTop;
    else y = rows[rows.length - 1].getBoundingClientRect().bottom - listRect.top + ruleList.scrollTop;
    drag.line.style.top = (y - 1) + 'px';
  }

  // ── 与桌面同步 ──────────────────────────────────────────────────
  function setScan(data, beforeOverride) {
    scan = data;
    ITEMS = (data.items || []).map(function (it) {
      return {
        id: it.index, index: it.index, name: it.name, kind: it.kind,
        ext: it.ext || '', mtime: it.mtime || 0, path: it.path || null,
        icon: it.icon || null, x: it.x, y: it.y
      };
    });

    // 整理前位置：优先用本次传入的快照，其次是后台留在磁盘上的快照，最后是当前位置
    var snap = beforeOverride || data.undoSnapshot || null;
    beforePos = {};
    if (snap && snap.length) {
      var byIdx = {}, byName = {};
      snap.forEach(function (s) { byIdx[s.index] = s; byName[s.name] = s; });
      ITEMS.forEach(function (it) {
        var s = null;
        if (byIdx[it.id] && byIdx[it.id].name === it.name) s = byIdx[it.id];
        else if (byName[it.name]) s = byName[it.name];
        beforePos[it.id] = s ? { x: s.x, y: s.y } : { x: it.x, y: it.y };
      });
    } else {
      ITEMS.forEach(function (it) { beforePos[it.id] = { x: it.x, y: it.y }; });
    }

    state.canUndo = !!data.canUndo;
    state.busy = false;
  }

  // ── 桌面变化监听：缩放、分辨率、图标大小、自动排列、图标增减 ──────
  function metricSig(m) {
    if (!m || !m.work || !m.grid) return '';
    var g = m.grid, w = m.work;
    return [w.w, w.h, g.cw, g.ch, g.ox, g.oy, g.cols, g.rows, m.total,
      m.autoArrange ? 1 : 0, m.snapToGrid ? 1 : 0].join('|');
  }

  function scanSig(s) {
    if (!s) return '';
    return metricSig({ work: s.work, grid: s.grid, total: s.total, autoArrange: s.autoArrange, snapToGrid: s.snapToGrid });
  }

  async function autoRescan(msg) {
    if (state.busy) return false;
    state.busy = true;
    barFlash = '';
    paint();
    try {
      var data = await invoke('scan_desktop');
      setScan(data);
      state.applied = false;
      state.appliedSig = '';
      rebuildIcons();
      syncStrip();
      renderRules();
      barFlash = msg || WATCH_MSG;
      paint();
      announce(barFlash);
      return true;
    } catch (err) {
      state.busy = false;
      barFlash = '刷新失败：' + errText(err);
      paint();
      return false;
    }
  }

  async function checkDesktop(msg) {
    if (!scan || state.busy || applying || metricsBusy) return false;
    metricsBusy = true;
    try {
      var m = await invoke('desk_metrics');
      metricsBusy = false;
      if (!scan || state.busy || applying) return false;
      if (metricSig(m) === scanSig(scan)) return false;
      return await autoRescan(msg);
    } catch (err) {
      metricsBusy = false;
      return false;
    }
  }

  function startWatch() {
    window.setInterval(function () {
      if (document.hidden || drag) return;
      checkDesktop(WATCH_MSG);
    }, 900);
    ['focus', 'visibilitychange'].forEach(function (ev) {
      window.addEventListener(ev, function () { if (!document.hidden) checkDesktop(WATCH_MSG); });
    });
  }

  async function doRefresh() {
    if (state.busy) return;
    state.busy = true;
    barFlash = '';
    syncStrip();
    paint();
    try {
      var data = await invoke('scan_desktop');
      setScan(data);
      state.applied = false;
      state.appliedSig = '';
      rebuildIcons();
      syncStrip();
      renderRules();
      paint();
      announce('已重新扫描桌面，共 ' + ITEMS.length + ' 个图标。');
    } catch (err) {
      state.busy = false;
      barFlash = '扫描失败：' + errText(err);
      syncStrip();
      paint();
      announce(barFlash);
    }
  }

  async function doApply() {
    if (state.busy || applying || !scan || !ITEMS.length) return;
    applying = true;
    try {
      await doApplyInner();
    } finally {
      applying = false;
    }
  }

  async function doApplyInner() {
    // 桌面网格可能刚变化（缩放 / 分辨率 / 图标大小）：先用最新网格核对一遍，避免拿旧网格把图标摆出屏幕
    try {
      var m = await invoke('desk_metrics');
      if (metricSig(m) !== scanSig(scan)) {
        await autoRescan('桌面网格刚发生变化，已按新的网格刷新预览，请确认后再点整理。');
        return;
      }
    } catch (err) { /* 取不到指标时继续用已有扫描；后端仍会逐项校验是否越界 */ }

    var L = computeLayout();
    lastLayout = L;
    if (L.overflow) {
      barFlash = '当前网格放不下全部图标，请把桌面图标调小一些，或减少桌面上的图标。';
      paint();
      announce(barFlash);
      return;
    }
    var grid = scan.grid, work = scan.work;
    var moves = [];
    var outOfBounds = 0;
    activeOrder().forEach(function (rid) {
      (L.groups[rid] || []).forEach(function (it) {
        var p = L.pos.get(it.id);
        if (!p) return;
        var x = Math.round(p.x), y = Math.round(p.y);
        if (x < 0 || y < 0 || x + grid.cw > work.w || y + grid.ch > work.h) { outOfBounds++; return; }
        moves.push({ index: it.index, name: it.name, x: x, y: y });
      });
    });
    if (!moves.length) return;
    if (outOfBounds > 0) {
      barFlash = '有 ' + outOfBounds + ' 个图标的目标位置会超出屏幕，已取消整理，请重新扫描后再试。';
      paint();
      announce(barFlash);
      return;
    }

    state.busy = true;
    barFlash = '';
    paint();
    try {
      var res = await invoke('apply_layout', { moves: moves });
      // 重新扫描：拿到网格吸附后的真实坐标与可能变化过的网格原点
      var data = await invoke('scan_desktop');
      setScan(data, res.snapshot);
      state.applied = true;
      state.appliedSig = stateSig();
      state.view = 'after';
      var d = new Date();
      var p2 = function (n) { return String(n).length < 2 ? '0' + n : String(n); };
      stampTime.textContent = (d.getMonth() + 1) + '.' + d.getDate() + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes());
      barFlash = '';
      if (res.mismatched > 0) barFlash = '有 ' + res.mismatched + ' 个图标没能摆到预期位置，桌面可能刚发生变化，可以重新扫描后再试。';
      rebuildIcons();
      syncStrip();
      renderRules();
      paint();
      var msg = '已整理 ' + ITEMS.length + ' 个图标，桌面按新顺序排好了。可以随时撤销。';
      if (res.autoArrangeCleared) msg += ' 已关闭桌面的自动排列图标。';
      announce(msg + (barFlash ? ' ' + barFlash : ''));
    } catch (err) {
      state.busy = false;
      barFlash = '整理失败：' + errText(err);
      syncStrip();
      paint();
      announce(barFlash);
    }
  }

  async function doUndo() {
    if (state.busy) return;
    state.busy = true;
    barFlash = '';
    paint();
    try {
      await invoke('undo_layout');
      var data = await invoke('scan_desktop');
      setScan(data);
      state.applied = false;
      state.appliedSig = '';
      state.view = 'before';
      barFlash = '已还原到整理前的样子。';
      rebuildIcons();
      syncStrip();
      renderRules();
      paint();
      announce('已还原到整理前的样子。');
    } catch (err) {
      state.busy = false;
      barFlash = '撤销失败：' + errText(err);
      syncStrip();
      paint();
      announce(barFlash);
    }
  }

  // ── 静态交互绑定 ────────────────────────────────────────────────
  addBtn.addEventListener('click', function (e) {
    e.stopPropagation();
    state.popOpen = !state.popOpen;
    syncPop();
  });
  document.addEventListener('click', function (e) {
    if (state.popOpen && !(e.target instanceof Element ? e.target.closest('.add-wrap') : null)) {
      state.popOpen = false;
      syncPop();
    }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      if (state.aboutOpen) { state.aboutOpen = false; syncAbout(); return; }
      if (state.popOpen) { state.popOpen = false; syncPop(); }
      clearFocus();
      return;
    }
    // Ctrl/⌘+Z：撤销整理（与左下角「撤销整理」按钮等价）。
    // 若焦点在输入控件里则不拦截，交给控件自己处理。
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'z' || e.key === 'Z')) {
      var t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (state.aboutOpen) return;
      if (!undoBtn.disabled) { e.preventDefault(); doUndo(); }
    }
  });
  document.querySelectorAll('.scene').forEach(function (b) {
    b.addEventListener('click', function () {
      var sc = b.dataset.scene;
      if (state.scene === sc) return;
      state.scene = sc;
      state.expanded = null;
      state.popOpen = false;
      barFlash = '';
      syncScenes();
      renderRules();
      paint();
      announce('已切到「' + SCENE_NAME[sc] + '」场景。');
    });
  });
  tglBefore.addEventListener('click', function () {
    if (state.view === 'before') return;
    state.view = 'before';
    barFlash = '';
    syncToggle();
    paint();
  });
  tglAfter.addEventListener('click', function () {
    if (state.view === 'after') return;
    state.view = 'after';
    barFlash = '';
    syncToggle();
    paint();
  });
  zoneSwitch.addEventListener('click', function () {
    state.showZones = !state.showZones;
    syncStrip();
  });
  document.querySelectorAll('.spacing button').forEach(function (b) {
    b.addEventListener('click', function () {
      if (state.gap === b.dataset.gap) return;
      state.gap = b.dataset.gap;
      barFlash = '';
      syncStrip();
      paint();
    });
  });
  ctaBtn.addEventListener('click', function () { if (!ctaBtn.disabled) doApply(); });
  undoBtn.addEventListener('click', function () { if (!undoBtn.disabled) doUndo(); });

  // ── 关于 ────────────────────────────────────────────────────────
  var aboutBtn = document.getElementById('aboutBtn');
  var aboutMask = document.getElementById('aboutMask');
  var aboutClose = document.getElementById('aboutClose');
  var aboutCard = document.getElementById('aboutCard');
  var aboutReturnFocus = null;

  function syncAbout() {
    var open = !!state.aboutOpen;
    aboutMask.hidden = !open;
    aboutBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      aboutReturnFocus = document.activeElement;
      aboutCard.scrollTop = 0;
      var body = aboutCard.querySelector('.about-body');
      if (body) body.scrollTop = 0;
      aboutClose.focus();
    } else if (aboutReturnFocus && aboutReturnFocus.focus) {
      try { aboutReturnFocus.focus(); } catch (err) { /* 忽略 */ }
      aboutReturnFocus = null;
    }
  }

  aboutBtn.addEventListener('click', function () {
    if (state.popOpen) { state.popOpen = false; syncPop(); }
    state.aboutOpen = true;
    syncAbout();
    announce('已打开关于页。');
  });
  aboutClose.addEventListener('click', function () {
    state.aboutOpen = false;
    syncAbout();
  });
  aboutMask.addEventListener('mousedown', function (e) {
    if (e.target === aboutMask) { state.aboutOpen = false; syncAbout(); }
  });

  // 窗口控制（Tauri 内才生效）
  if (TAURI && TAURI.window && TAURI.window.getCurrentWindow) {
    try {
      var win = TAURI.window.getCurrentWindow();
      var minBtn = document.getElementById('minBtn');
      var maxBtn = document.getElementById('maxBtn');
      var closeBtn = document.getElementById('closeBtn');
      if (minBtn) minBtn.addEventListener('click', function () { win.minimize(); });
      if (maxBtn) maxBtn.addEventListener('click', function () { win.toggleMaximize(); });
      if (closeBtn) closeBtn.addEventListener('click', function () { win.close(); });
    } catch (err) { /* 浏览器预览时忽略 */ }
  }

  // ── 启动 ────────────────────────────────────────────────────────
  initStage();
  syncToggle();
  syncScenes();
  renderRules();
  syncStrip();

  (async function boot() {
    try {
      var data = await invoke('scan_desktop');
      setScan(data);
    } catch (err) {
      state.busy = false;
      barFlash = '读取桌面失败：' + errText(err);
    }
    rebuildIcons();
    syncStrip();
    renderRules();
    paint();
    startWatch();
    lastW = surface ? surface.clientWidth : canvas.clientWidth;
    if (window.ResizeObserver) {
      new ResizeObserver(function () {
        var w = surface ? surface.clientWidth : canvas.clientWidth;
        if (Math.abs(w - lastW) > 0.5 && scan) {
          lastW = w;
          paint();
        }
      }).observe(surface || canvas);
    } else {
      window.addEventListener('resize', function () {
        var w = surface ? surface.clientWidth : canvas.clientWidth;
        if (Math.abs(w - lastW) > 0.5 && scan) { lastW = w; paint(); }
      });
    }
  })();
})();
