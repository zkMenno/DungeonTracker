// Page weight (#1150): the KB each page brings over the wire, against the budgets in tools/perf.js, so a page that grows
// past its budget turns a normal run red. The front page once grew to 670 KB against 520 and nobody saw it: the speed
// test only ran when somebody asked. This is its weight part alone (exact bytes, no timing noise, about 45 s).
// usage: node tools/test/web/e2e-weight.js [server URL]   (a tools/devserver.sh with fixtures)
process.env.PERF_WEIGHT = '1';
require('../../perf.js');
