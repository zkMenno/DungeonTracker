// Optional private modules in the browser (#651, open core): loads each module's main.js, as the build listed them in
// /modules/index.json (tools/modules.js). The public build lists none, so this asks for one small file and stops.
// A page opts in with <script src="/modules.js" defer>; a module that fails to load is skipped, never the page.
(function () {
  fetch('/modules/index.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : { modules: [] }).then(j => {
    for (const n of j.modules || []) {
      if (!/^[a-z][a-z0-9-]{1,30}$/.test(n)) continue;
      const s = document.createElement('script'); s.src = '/modules/' + n + '/main.js'; s.defer = true;
      document.head.appendChild(s);
    }
  }).catch(() => {});
})();
