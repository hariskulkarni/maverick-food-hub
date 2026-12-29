// Another web page must not be able to start a push or a deploy. Uses an unknown action, so nothing runs.
const assert = require('node:assert');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');

const port = 20000 + Math.floor(Math.random() * 20000);
const app = spawn(process.execPath, [path.join(__dirname, '../deploy-dashboard.mjs')], {
  env: { DEPLOY_DASH_PORT: String(port), PATH: '' }, // no PATH: it cannot open a browser or run git
});
const post = (headers) => new Promise((done, fail) => {
  http.request({ host: '127.0.0.1', port, path: '/api/none', method: 'POST', headers }, (r) => { r.resume(); done(r.statusCode); })
    .on('error', fail).end('{}');
});

app.stdout.once('data', async () => {
  try {
    const own = `127.0.0.1:${port}`;
    assert.equal(await post({ host: own }), 403);
    assert.equal(await post({ host: own, origin: 'https://other.example' }), 403);
    assert.equal(await post({ host: 'other.example', origin: 'http://other.example' }), 403);
    assert.equal(await post({ host: own, origin: `http://${own}` }), 200);
    console.log('deploy-dashboard: ok');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    app.kill();
  }
});
