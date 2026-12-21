/* window.themeSwitch(apply): runs apply() inside a view transition so the new theme is revealed by the growing mask in theme-fx.css. */
(function () {
  'use strict';
  window.themeSwitch = function (apply) {
    var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || typeof document.startViewTransition !== 'function') { apply(); return; }
    try { document.startViewTransition(apply); } catch (e) { apply(); }
  };
})();
