/* global API browser addEventListener console document fetch location setTimeout */
/**
 * Added by e2e.mjs to each page in a temporary copy of the extension, because safaridriver
 * can't access them: runs simple commands from the test and reports errors.
 */
(() => {
  const PAGE = location.pathname.slice(1, -5);
  const post = data => fetch('http://localhost:8123/remote', {
    method: 'POST',
    body: JSON.stringify({page: PAGE, ...data}),
  }).then(r => r.json());
  const errors = [];
  const report = err => errors.push([err?.message || err, err?.stack].join('\n'));
  const COMMANDS = {
    async api(path, ...args) {
      const [ns, method] = path.split('.');
      return await API[ns][method].apply({sender: {}}, args) ?? null;
    },
    browser: (ns, method, ...args) => browser[ns][method](...args),
    click: sel => document.querySelector(sel).click(),
    exists: sel => !!document.querySelector(sel),
    text: sel => document.querySelector(sel)?.textContent,
  };
  const {error} = console;
  console.error = (...args) => {
    error(...args);
    report(args.map(a => a?.stack || a).join(' '));
  };
  addEventListener('error', e => report(e.error || e.message));
  addEventListener('unhandledrejection', e => report(e.reason));
  (async () => {
    while (true) {
      try {
        // retrying until the user allows access to the site
        while (errors.length) {
          await post({error: errors[0]});
          errors.shift();
        }
        const {id, cmd, args} = await post({});
        if (id) {
          let res;
          try {
            res = {value: await COMMANDS[cmd](...args)};
          } catch (err) {
            res = {failure: `${err.message || err}`};
          }
          await post({id, ...res});
          continue;
        }
      } catch {
        // no access to the site yet
      }
      await new Promise(resolve => setTimeout(resolve, 200));
    }
  })();
})();
