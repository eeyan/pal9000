// Runs before the page is drawn. Two jobs that can't wait for the page's own
// scripts: the color theme, and saying so if those scripts never arrive. It has
// no build in its address, so it is there even when they aren't.
(function () {
  var root = document.documentElement;
  var dark = matchMedia('(prefers-color-scheme: dark)');
  // The student's choice in Settings, or else the device's own setting.
  function paint() {
    var choice = null;
    try { choice = localStorage.getItem('pal9000.theme'); } catch (e) { /* blocked */ }
    var theme = choice === 'light' || choice === 'dark' ? choice : (dark.matches ? 'dark' : 'light');
    root.dataset.theme = theme;
    // The browser's own bars match the page.
    document.querySelector('meta[name="theme-color"]').content = theme === 'dark' ? '#0b0c10' : '#f4f1ea';
  }
  paint();
  dark.addEventListener('change', paint);
  addEventListener('storage', function (event) { if (event.key === 'pal9000.theme') paint(); });

  var said = false;
  function say(text) {
    var box = document.getElementById('notices');
    if (said || !box || root.dataset.ready !== undefined) return;
    said = true;
    var p = document.createElement('p');
    p.className = 'notice';
    var reload = document.createElement('button');
    reload.type = 'button';
    reload.className = 'link';
    reload.textContent = 'Reload';
    reload.addEventListener('click', function () { location.reload(); });
    p.append(text + ' ', reload);
    box.append(p);
  }

  function whenReady(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }

  // A script or style of ours failed. Usually the site was updated a moment ago, or
  // the connection stalled, and loading the page again helps. Once; after that, the
  // student decides.
  addEventListener('error', function (event) {
    var el = event.target;
    var url = el && (el.tagName === 'SCRIPT' ? el.src : el.tagName === 'LINK' && el.rel === 'stylesheet' && el.href);
    if (!url || url.indexOf(location.origin + '/') !== 0) return;
    var again = false;
    try {
      again = navigator.onLine !== false && Date.now() - Number(sessionStorage.getItem('pal9000.reloaded')) > 60000;
      if (again) sessionStorage.setItem('pal9000.reloaded', String(Date.now()));
    } catch (e) { /* then don't */ }
    if (again) location.reload();
    else whenReady(function () { say('This page did not load completely.'); });
  }, true);

  // Or they are stuck, or this browser is too old to run them.
  setTimeout(function () {
    whenReady(function () { say('This page is taking long to load. If it stays empty, try a newer browser.'); });
  }, 12000);
})();
