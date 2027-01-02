// Apply the saved theme before first paint to avoid a flash.
// (A separate file so the page's security policy can forbid inline scripts.)
//
// Light/dark is `data-theme` on <html>. On top of that, someone can pick their own theme color
// on a color wheel: a hue and how strong it is. Everything else (backgrounds, lines, the accent)
// is worked out from that, separately for light and dark, so text always stays readable.

(() => {
  const hsl = (h, s, l, a) => (a == null ? `hsl(${h} ${s}% ${l}%)` : `hsl(${h} ${s}% ${l}% / ${a})`);

  /** How bright a color is to the eye (WCAG's relative luminance). */
  function luminance(h, s, l) {
    const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
    const part = (n) => {
      const k = (n + h / 30) % 12;
      const c = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * part(0) + 0.7152 * part(8) + 0.0722 * part(4);
  }
  /** `l`, or as far from the background's lightness as it takes to read there: blues look darker than yellows. */
  function readable(h, s, l, [bh, bs, bl], ratio = 4.6) {
    const back = luminance(bh, bs, bl);
    const contrast = (x) => { const y = luminance(h, s, x); return (Math.max(y, back) + 0.05) / (Math.min(y, back) + 0.05); };
    const step = l > bl ? 1 : -1;
    while (contrast(l) < ratio && l > 0 && l < 100) l += step;
    return l;
  }

  function palette({ h, s }, dark) {
    const tint = s * 0.22; // how colored the backgrounds get
    const acc = Math.min(100, s * 0.9 + 8);
    // The lightest place dark mode puts the accent is a chosen row: a surface with the accent over it.
    const bright = readable(h, acc * 0.7, 64, [h, tint, 24]);
    const deep = readable(h, acc * 0.6, 30, [h, tint * 1.2, 86]);
    return dark
      ? {
          bg: hsl(h, tint, 11), sidebar: hsl(h, tint, 8), topbar: hsl(h, tint, 6), surface: hsl(h, tint, 14), 'surface-2': hsl(h, tint, 18),
          line: hsl(h, tint, 21), 'field-line': hsl(h, tint, 45), hover: hsl(h, 30, 75, 0.06), 'code-bg': hsl(h, tint, 9),
          text: hsl(h, tint * 0.5, 86), 'text-strong': hsl(h, tint * 0.5, 95), 'sidebar-ink': hsl(h, tint * 0.5, 89), muted: hsl(h, tint * 0.5, 60),
          accent: hsl(h, acc * 0.7, bright), 'accent-text': hsl(h, acc * 0.7, bright), 'accent-hover': hsl(h, acc * 0.7, bright + 8), 'accent-ink': hsl(h, 30, 8),
          'accent-soft': hsl(h, acc * 0.7, 64, 0.14), moss: hsl(h, acc * 0.6, 64),
        }
      : {
          bg: hsl(h, tint, 94), sidebar: hsl(h, tint * 1.2, 89), topbar: hsl(h, tint * 1.3, 86), surface: hsl(h, tint, 98), 'surface-2': hsl(h, tint, 92),
          line: hsl(h, tint, 85), 'field-line': hsl(h, tint, 56), hover: hsl(h, 30, 30, 0.07), 'code-bg': hsl(h, tint, 90),
          text: hsl(h, tint * 0.6, 17), 'text-strong': hsl(h, tint * 0.6, 10), 'sidebar-ink': hsl(h, tint * 0.6, 15), muted: hsl(h, tint * 0.4, readable(h, tint * 0.4, 42, [h, tint * 1.3, 86])),
          accent: hsl(h, acc * 0.6, deep), 'accent-text': hsl(h, acc * 0.6, deep), 'accent-hover': hsl(h, acc * 0.6, deep - 6), 'accent-ink': '#ffffff',
          'accent-soft': hsl(h, acc * 0.6, 30, 0.12), moss: hsl(h, acc * 0.45, 51),
        };
  }

  const vars = (p) => Object.entries(p).map(([k, v]) => `--${k}: ${v};`).join(' ');

  /** Use a theme color ({ h: 0-360, s: 0-100 }), or null for Peiskos's own ember colors. */
  function applyThemeColor(color) {
    let tag = document.getElementById('theme-color');
    if (!color) return tag?.remove();
    if (!tag) {
      tag = document.createElement('style');
      tag.id = 'theme-color';
      document.head.append(tag);
    }
    const light = vars(palette(color, false)), dark = vars(palette(color, true));
    tag.textContent = `:root:not([data-theme="dark"]) { ${light} }
:root[data-theme="dark"] { ${dark} }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { ${dark} } }`;
  }
  window.applyThemeColor = applyThemeColor;

  /**
   * How Peiskos looks for you on this device: compact messages, text size (the whole app is
   * scaled, as zooming does), less motion and low resource mode (which brings less motion with it).
   * Applied here too, so the first paint is right.
   */
  function applyDisplay() {
    const root = document.documentElement;
    let d = {};
    try { d = JSON.parse(localStorage.getItem('display')) || {}; } catch {}
    root.dataset.density = d.compact ? 'compact' : 'cozy';
    root.dataset.power = d.power === 'low' ? 'low' : 'normal';
    root.dataset.motion = d.power === 'low' || d.motion === 'reduce' ? 'reduce' : d.motion === 'full' ? 'full' : 'system';
    // The time of year (northern hemisphere), and a few holidays, for the seasonal touches.
    const now = new Date(), month = now.getMonth() + 1, md = month * 100 + now.getDate();
    const off = d.seasons === 'off';
    root.dataset.season = off ? 'none' : month === 12 || month <= 2 ? 'winter' : month <= 5 ? 'spring' : month <= 8 ? 'summer' : 'autumn';
    const holiday = off ? '' : md >= 1024 && md <= 1031 ? 'halloween' : md >= 1218 && md <= 1226 ? 'yule'
      : md >= 1231 || md <= 101 ? 'newyear' : md >= 620 && md <= 624 ? 'midsummer' : '';
    if (holiday) root.dataset.holiday = holiday;
    else delete root.dataset.holiday;
    // The holiday season on the hearth map and at the fires: snow, lights and decorations through
    // December, gone after New Year's Day.
    root.dataset.festive = !off && (month === 12 || md === 101) ? 'on' : 'off';
    const size = Number(d.textSize) || 100;
    // The desktop app zooms the whole window itself, which is sharper; browsers use CSS zoom.
    if (window.burrowDesktop?.setZoom) window.burrowDesktop.setZoom(size / 100);
    else {
      root.style.zoom = size === 100 ? '' : String(size / 100);
      measureZoom(root, size / 100);
    }
  }
  // Zoom also enlarges vw and vh, and leaves a pop-up's position and the window's size in different
  // pixels, and browsers don't all do it alike. So measure it: --zoom is what style.css divides
  // viewport units by, and uiZoom is what core.js divides an element's box and the window's size by.
  function measureZoom(root, zoom) {
    window.uiZoom = { box: 1, page: zoom };
    root.style.removeProperty('--zoom');
    if (zoom === 1) return;
    const probe = document.createElement('i');
    const wide = (w) => { probe.style.cssText = `position:fixed;visibility:hidden;width:${w}`; return probe.getBoundingClientRect().width; };
    root.append(probe);
    const px = wide('100px'), vw = wide('100vw');
    probe.remove();
    if (!px || !vw) return;
    window.uiZoom.box = px / 100;
    root.style.setProperty('--zoom', ((vw / px) * 100 * zoom / innerWidth).toFixed(4));
  }
  window.applyDisplay = applyDisplay;

  try {
    applyDisplay();
    const t = localStorage.getItem('theme');
    if (t) document.documentElement.dataset.theme = t;
    const c = JSON.parse(localStorage.getItem('themeColor'));
    if (c && Number.isFinite(c.h) && Number.isFinite(c.s)) applyThemeColor(c);
  } catch {}
})();
