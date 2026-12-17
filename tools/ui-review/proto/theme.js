// 桌序 · 主题切换（原型）
// 模式：system（跟随系统）/ pine（松烟 · 浅色）/ lamp（青灯 · 深色）
// 生效值写到 <html data-theme="pine|lamp">；真正的配色全在 theme.css 的变量里。
(function () {
  var KEY = 'desksort.themeMode';
  var MODES = [
    { id: 'pine', name: '松烟', en: 'PINE', desc: '浅色 · 纸白墨字，朱砂批注' },
    { id: 'lamp', name: '青灯', en: 'LAMP', desc: '深色 · 墨绿夜色，青灯伴读' },
    { id: 'system', name: '跟随系统', en: 'AUTO', desc: '随 Windows 深浅色切换' }
  ];
  var NAMES = { pine: '松烟', lamp: '青灯' };
  var ICON = {
    pine: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="3.9"/><path d="M12 3.2v2.1M12 18.7v2.1M3.2 12h2.1M18.7 12h2.1M5.8 5.8l1.5 1.5M16.7 16.7l1.5 1.5M18.2 5.8l-1.5 1.5M7.3 16.7l-1.5 1.5"/></svg>',
    lamp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="M19.6 14.6A8 8 0 0 1 9.4 4.4 8.2 8.2 0 1 0 19.6 14.6Z"/><path d="M17.2 4.2v2.2M16.1 5.3h2.2" opacity=".85"/></svg>'
  };
  var TICK = '<svg class="tk" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.8 12.6l4.6 4.6 9.8-10.2"/></svg>';
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  var mode = 'system';
  try { mode = localStorage.getItem(KEY) || 'system'; } catch (e) { /* 忽略 */ }
  if (!MODES.some(function (m) { return m.id === mode; })) mode = 'system';

  function effective(m) {
    var mm = m || mode;
    if (mm === 'system') return mq && mq.matches ? 'lamp' : 'pine';
    return mm;
  }

  var btn, pop, icEl, lblEl, wrap, live;
  var firstPaint = true;

  function renderButton() {
    if (!btn) return;
    var eff = effective();
    icEl.innerHTML = ICON[eff];
    lblEl.textContent = NAMES[eff];
    btn.title = '外观主题：' + NAMES[eff] + (mode === 'system' ? '（跟随系统）' : '') + '，点击切换';
    btn.setAttribute('aria-label', '外观主题：' + NAMES[eff] + (mode === 'system' ? '，跟随系统' : ''));
    if (pop && !pop.hidden) syncMenu();
  }

  function syncMenu() {
    if (!pop) return;
    [].forEach.call(pop.querySelectorAll('.theme-opt'), function (el) {
      el.setAttribute('aria-checked', el.getAttribute('data-mode') === mode ? 'true' : 'false');
    });
  }

  function announce(text) {
    if (!live) live = document.getElementById('live');
    if (live) live.textContent = text;
  }

  function apply(next, opts) {
    opts = opts || {};
    if (next) {
      mode = next;
      try { localStorage.setItem(KEY, mode); } catch (e) { /* 忽略 */ }
    }
    var eff = effective();
    var root = document.documentElement;
    var prev = root.getAttribute('data-theme');
    root.setAttribute('data-theme', eff);
    root.setAttribute('data-theme-mode', mode);
    renderButton();

    if (prev !== eff && !firstPaint && !opts.silent) {
      var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!reduce) {
        root.classList.add('theme-anim');
        clearTimeout(apply._t);
        apply._t = setTimeout(function () { root.classList.remove('theme-anim'); }, 280);
      }
      // 让脚本层（规则分类色缓存、色带/图例）同步刷新
      document.dispatchEvent(new CustomEvent('desksort:theme', { detail: { theme: eff } }));
      announce('已切换到' + NAMES[eff] + '主题。');
    }
    firstPaint = false;
  }

  function buildMenu() {
    var html = '<p class="theme-pop-head">外观主题</p><p class="theme-pop-sub">两种纸色，同一张书桌。</p><div role="none">';
    MODES.forEach(function (m) {
      var swCls = m.id === 'system' ? 'sw sw-auto' : ('sw sw-' + m.id);
      html += '<button class="theme-opt" type="button" role="menuitemradio" aria-checked="false" data-mode="' + m.id + '" tabindex="-1">' +
        '<span class="' + swCls + '" aria-hidden="true"><b></b><i></i></span>' +
        '<span class="theme-opt-tx"><strong>' + m.name + ' <em>' + m.en + '</em></strong><small>' + m.desc + '</small></span>' +
        TICK + '</button>';
    });
    html += '</div><p class="theme-pop-foot">选「跟随系统」时，会随 Windows 的深浅色自动切换；选择会随设置一起记住。</p>';
    pop.innerHTML = html;
    [].forEach.call(pop.querySelectorAll('.theme-opt'), function (el) {
      el.addEventListener('click', function () {
        apply(el.getAttribute('data-mode'));
        closeMenu(true);
      });
    });
  }

  function optEls() {
    return [].slice.call(pop.querySelectorAll('.theme-opt'));
  }

  function openMenu() {
    if (!pop || !pop.hidden) return;
    syncMenu();
    pop.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    var cur = optEls().filter(function (el) { return el.getAttribute('aria-checked') === 'true'; })[0] || optEls()[0];
    if (cur) cur.focus();
  }

  function closeMenu(returnFocus) {
    if (!pop || pop.hidden) return;
    pop.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    if (returnFocus) btn.focus();
  }

  function onMenuKey(e) {
    var opts = optEls();
    var i = opts.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); opts[(i + 1) % opts.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); opts[(i - 1 + opts.length) % opts.length].focus(); }
    else if (e.key === 'Home') { e.preventDefault(); opts[0].focus(); }
    else if (e.key === 'End') { e.preventDefault(); opts[opts.length - 1].focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); closeMenu(true); }
    else if (e.key === 'Tab') { closeMenu(false); }
  }

  function init() {
    wrap = document.getElementById('themeWrap');
    btn = document.getElementById('themeBtn');
    pop = document.getElementById('themePop');
    if (!wrap || !btn || !pop) return;
    icEl = document.getElementById('themeIc');
    lblEl = document.getElementById('themeLbl');
    buildMenu();
    renderButton();
    // 首帧主题已由 <head> 内联脚本写定；从这一刻起的切换才需要过渡与播报
    firstPaint = false;

    btn.addEventListener('click', function () {
      if (pop.hidden) openMenu(); else closeMenu(true);
    });
    btn.addEventListener('keydown', function (e) {
      if (!pop.hidden) {
        if (e.key === 'ArrowDown') { e.preventDefault(); optEls()[0].focus(); }
        if (e.key === 'Escape') { e.preventDefault(); closeMenu(true); }
      }
    });
    pop.addEventListener('keydown', onMenuKey);
    document.addEventListener('mousedown', function (e) {
      if (!pop.hidden && !wrap.contains(e.target)) closeMenu(false);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !pop.hidden) { e.preventDefault(); closeMenu(true); }
    });
    if (mq) {
      var onChange = function () { if (mode === 'system') apply(null, { silent: false }); else renderButton(); };
      if (mq.addEventListener) mq.addEventListener('change', onChange); else if (mq.addListener) mq.addListener(onChange);
    }
  }

  window.__desksortTheme = {
    getMode: function () { return mode; },
    effective: function () { return effective(); },
    setMode: function (m) { apply(m); }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
