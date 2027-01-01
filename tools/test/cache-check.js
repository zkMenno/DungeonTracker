// The workflows save only what the public build makes (README "Open core"): in a job that checks modules out, no step
// from there on may save an image cache, a cache or an artifact, because every pull request run can read those. The
// steps before it can't have a module in. Such a job may use only the actions on OK: others save things on their own, also
// at the job's end (actions/cache) or unasked (setup-go keeps compiled code). setup-node's npm cache is fine: it holds npm's
// downloads for package-lock.json. It can't see what a script prints or writes to the job summary, nor a script that fetches a
// module with a key from the job's env: that is for the review.
// Reads .github/workflows/*.yml, and first shows on invented jobs that it sees each way to get it wrong. One of
// tools/test.sh's lint checks.
const fs = require('fs'), path = require('path'), yaml = require('js-yaml');
const DIR = path.join(__dirname, '..', '..', '.github', 'workflows');
const SAVES = /cache-to|gh cache|\bbake\b|ACTIONS_(CACHE|RUNTIME|RESULTS)/i;
const OK = /^(actions\/(checkout|setup-node|setup-python)|docker\/(setup-buildx-action|login-action|build-push-action))@/, MODULE = /\bmodules\/\w|"repository":|DungeonTracker-supporters|SUPPORTERS_DEPLOY_KEY/;   // any other repo counts as a module

// The one artifact such a job may hand over: the folder `tools/coverage.js pack` writes (names of served engine files and byte
// ranges, for the `coverage` job, #1278). Exactly this step: another path, or one more setting, is refused. Nothing else in the job
// may name that folder but the setting that tells tools/test.sh where to pack.
const PACK = JSON.stringify({ name: 'coverage-${{ matrix.part }}', path: '${{ runner.temp }}/coverage-pack/engine-part-*.json', 'if-no-files-found': 'error', 'retention-days': 1 });
const packed = s => /^actions\/upload-artifact@[0-9a-f]{40}$/.test(s.uses || '') && JSON.stringify(s.with) === PACK;

/** The steps that save something once a module may be there, as "job: step". */
function wrong(workflow) {
  const out = [];
  for (const [name, job] of Object.entries(workflow.jobs)) {
    const steps = job.steps || [], has = steps.some(s => MODULE.test(JSON.stringify(s)));
    let module = false;
    for (const s of steps) {
      if (packed(s)) continue;
      const text = JSON.stringify(s);
      if (has && text.replace('"COVERAGE_PACK":"${{ runner.temp }}/coverage-pack"', '').includes('coverage-pack')) { out.push(`${name}: ${s.name || s.run} (writes to the coverage folder?)`); continue; }
      if (has && s.uses && !OK.test(s.uses)) { out.push(`${name}: ${s.uses}`); continue; }
      module ||= MODULE.test(text);
      if (module && SAVES.test(text)) out.push(`${name}: ${s.name || s.uses || s.run}`);
    }
  }
  return out;
}
let fails = 0;
const check = (name, ok, got) => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : '  → ' + got)); if (!ok) fails++; };

const mod = { uses: 'actions/checkout@x', with: { path: 'modules/supporters' } }, save = { uses: 'docker/build-push-action@x', with: { 'cache-to': 'type=gha,mode=max' } };
const sees = (...steps) => wrong({ jobs: { a: { steps } } }).length;
check('saving before the modules come is fine', sees(save, mod) === 0);
check('saving in a job without modules is fine', sees(save) === 0);
check('saving after it is not', sees(mod, save) === 1);
check('…nor in capitals', sees(mod, { with: { 'CACHE-TO': 'type=gha' } }) === 1);
check('…nor through a bake file', sees(mod, { run: 'docker buildx bake' }) === 1);
check('…also when only the key gives the module away', sees({ env: { K: '${{ secrets.SUPPORTERS_DEPLOY_KEY }}' }, run: 'git clone $R $P' }, save) === 1);
check('…also for a checkout of any other repo', sees({ uses: 'actions/checkout@x', with: { repository: 'a/b', path: 'modules' } }, save) === 1);
check('…nor from a script', sees(mod, { run: 'docker buildx build --cache-to type=gha .' }) === 1);
check('…nor with the cache action', sees(mod, { uses: 'actions/cache/save@x' }) === 1);
check('…nor as an artifact', sees(mod, { uses: 'actions/upload-artifact@x' }) === 1);
const cov = w => ({ uses: 'actions/upload-artifact@' + 'a'.repeat(40), with: Object.assign(JSON.parse(PACK), w) });
check('…except the coverage numbers', sees(mod, cov()) === 0);
check('…and those only from their own folder', sees(mod, cov({ path: '${{ runner.temp }}/' })) === 1 && sees(mod, cov({ path: '${{ runner.temp }}/coverage-pack/engine-part-*.json\nmodules/' })) === 1);
check('…and no other step may put something there', sees(mod, { run: 'cp -r modules "$RUNNER_TEMP/coverage-pack/"' }) === 1 && sees(mod, { run: 'x', env: { OUT: '${{ runner.temp }}/coverage-pack' } }) === 1
  && sees(mod, { run: 'x', env: { COVERAGE_PACK: '${{ runner.temp }}/coverage-pack' } }) === 0);
check('…nor with an action before it that saves at the end of the job', sees({ uses: 'actions/cache@x' }, mod) === 1);
check('…nor with setup-go, which keeps compiled code', sees({ uses: 'actions/setup-go@x' }, mod) === 1);
check('…nor with a script that talks to the cache itself', sees(mod, { run: 'curl $ACTIONS_RESULTS_URL' }) === 1);

const files = fs.readdirSync(DIR).filter(f => /\.ya?ml$/.test(f)).map(f => [f, yaml.load(fs.readFileSync(path.join(DIR, f), 'utf8'))]);
for (const [f, w] of files) check(`${f} saves nothing once a module is checked out`, wrong(w).length === 0, wrong(w).join(', '));
// docker/build-push-action uploads a record of each build as an artifact unless this is off
for (const [f, w] of files) if (MODULE.test(JSON.stringify(w.jobs))) check(`${f} uploads no build records`, w.env?.DOCKER_BUILD_RECORD_UPLOAD === false, w.env?.DOCKER_BUILD_RECORD_UPLOAD);
// the check has something to look at: deploy.yml checks a module out, and one step still saves the cache
const all = files.map(([, w]) => JSON.stringify(w.jobs)).join('');
check('a workflow checks modules out, and exactly one step saves an image cache', MODULE.test(all) && all.split(/"cache-to"/i).length === 2);
process.exit(fails ? 1 : 0);
