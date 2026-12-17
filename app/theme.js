/* 桌序 · 主题切换
 * 模式：system（跟随系统）/ pine（松烟 · 浅色）/ lamp（青灯 · 深色）/ gallant（果敢 · 蓝白红）
 * 生效值写到 <html data-theme="pine|lamp|gallant">，真正的配色在 theme.css 的变量里。
 *
 * 本文件在 <head> 同步加载：顶部先按 localStorage 镜像定下首帧主题，避免闪一下浅色；
 * 后端配置（DeskConfig.theme）加载后再由 syncFromConfig 校准，配置才是最终依据。
 */
(function () {
  'use strict';

  var KEY = 'desksort.themeMode';
  var MODES = [
    { id: 'pine', name: '松烟', en: 'PINE', desc: '浅色 · 纸白墨字，朱砂批注' },
    { id: 'lamp', name: '青灯', en: 'LAMP', desc: '深色 · 墨绿夜色，青灯伴读' },
    { id: 'gallant', name: '果敢', en: 'GALLANT', desc: '浅色 · 白为主，蓝红点缀' },
    { id: 'system', name: '跟随系统', en: 'AUTO', desc: '随 Windows 深浅色切换' }
  ];
  var NAMES = { pine: '松烟', lamp: '青灯', gallant: '果敢' };
  var ICON = {
    pine: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="3.9"/><path d="M12 3.2v2.1M12 18.7v2.1M3.2 12h2.1M18.7 12h2.1M5.8 5.8l1.5 1.5M16.7 16.7l1.5 1.5M18.2 5.8l-1.5 1.5M7.3 16.7l-1.5 1.5"/></svg>',
    lamp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="M19.6 14.6A8 8 0 0 1 9.4 4.4 8.2 8.2 0 1 0 19.6 14.6Z"/><path d="M17.2 4.2v2.2M16.1 5.3h2.2" opacity=".85"/></svg>',
    gallant: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="M12 3.4l7 2.9v5.3c0 4.2-2.9 7.5-7 9-4.1-1.5-7-4.8-7-9V6.3Z"/><path d="M8.5 9.5l3.5 3.7 3.5-3.7"/></svg>'
  };
  var TICK = '<svg class="tk" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.8 12.6l4.6 4.6 9.8-10.2"/></svg>';
  var root = document.documentElement;
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function normalize(m) {
    return MODES.some(function (x) { return x.id === m; }) ? m : 'system';
  }

  var mode = 'system';
  try { mode = normalize(localStorage.getItem(KEY)); } catch (e) { /* 忽略 */ }

  function effective(m) {
    var mm = typeof m === 'string' ? m : mode;
    if (mm === 'system') return mq && mq.matches ? 'lamp' : 'pine';
    return mm;
  }

  // 首帧前写入生效主题：打开窗口到脚本初始化之间不会先亮一下浅色
  root.setAttribute('data-theme', effective());
  root.setAttribute('data-theme-mode', mode);
  root.setAttribute('data-theme-ready', '1');

  var btn, pop, icEl, lblEl, wrap, live;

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

  /**
   * 应用主题。
   * opts.silent  静默切换：不做过渡、不播报（加载配置时用）
   * opts.notify  通知应用层保存配置（用户主动选择时用）
   */
  function apply(next, opts) {
    opts = opts || {};
    if (next) {
      mode = normalize(next);
      try { localStorage.setItem(KEY, mode); } catch (e) { /* 忽略 */ }
    }
    var eff = effective();
    var prev = root.getAttribute('data-theme');
    root.setAttribute('data-theme', eff);
    root.setAttribute('data-theme-mode', mode);
    renderButton();

    if (prev !== eff) {
      if (!opts.silent) {
        var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (!reduce) {
          root.classList.add('theme-anim');
          clearTimeout(apply._t);
          apply._t = setTimeout(function () { root.classList.remove('theme-anim'); }, 280);
        }
        announce('已切换到' + NAMES[eff] + '主题。');
      }
      // 让 app.js 重读分类色缓存、重绘规则列表与预览（色带 / 图例同步换色）
      document.dispatchEvent(new CustomEvent('desksort:theme', { detail: { theme: eff } }));
    }
    if (opts.notify) {
      document.dispatchEvent(new CustomEvent('desksort:themechange', { detail: { mode: mode } }));
    }
  }

  function buildMenu() {
    var html = '<p class="theme-pop-head">外观主题</p><p class="theme-pop-sub">三种纸色，同一张书桌。</p><div role="none">';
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
        apply(el.getAttribute('data-mode'), { notify: true });
        closeMenu(true);
      });
    });
  }

  function optEls() {
    return [].slice.call(pop.querySelectorAll('.theme-opt'));
  }

  function openMenu() {
    if (!pop || !pop.hidden) return;
    // 弹层互斥：打开主题菜单时收起自建规则弹层与关于页（由 app.js 提供钩子）
    if (window.__desksortUI && window.__desksortUI.closeOverlays) window.__desksortUI.closeOverlays('theme');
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
      var onChange = function () {
        // 仅「跟随系统」时联动；用户手动选定的主题不受系统深浅影响
        if (mode === 'system') apply(null);
        else renderButton();
      };
      if (mq.addEventListener) mq.addEventListener('change', onChange);
      else if (mq.addListener) mq.addListener(onChange);
    }
  }

  window.__desksortTheme = {
    getMode: function () { return mode; },
    effective: function () { return effective(); },
    /** 供其它弹层收起主题菜单；不抢焦点 */
    closeMenu: function () { closeMenu(false); },
    isMenuOpen: function () { return !!(pop && !pop.hidden); },
    /** 用户主动切换（菜单点击 / 测试调用）：镜像 + 通知保存 */
    setMode: function (m) { apply(m, { notify: true }); },
    /** 从后端配置校准：配置是依据；不播报、不触发再次保存 */
    syncFromConfig: function (m) {
      if (!MODES.some(function (x) { return x.id === m; })) return;
      if (m === mode) { renderButton(); return; }
      apply(m, { silent: true });
    }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
