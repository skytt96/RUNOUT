/* RUNOUT — small helpers shared by the main process: JSON over https and
   debounced JSON cache files. */
const https = require('https');
const fs = require('fs');
const { app } = require('electron');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const userAgent = () => `RUNOUT/${app.getVersion()} (personal music app; https://github.com/skytt96/RUNOUT)`;

// → { status, ok, body (parsed JSON or null), raw, headers }. options.timeout is in ms.
function httpsJson(urlStr, options = {}, body) {
  return new Promise((resolve, reject) => {
    const req = https.request(urlStr, options, res => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', c => data += c);
      res.on('end', () => {
        let parsed = null;
        try { parsed = JSON.parse(data); } catch { /* non-JSON error body */ }
        resolve({ status: res.statusCode, ok: res.statusCode >= 200 && res.statusCode < 300, body: parsed, raw: data, headers: res.headers });
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

// A cache file read once and written a moment after the last change.
function jsonCache(file, delay = 600) {
  let data = null, timer = null;
  return {
    get() { if (!data) { try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { data = {}; } } return data; },
    save() {
      clearTimeout(timer);
      timer = setTimeout(() => { try { fs.writeFileSync(file, JSON.stringify(data || {})); } catch (e) { console.error('Cache write failed:', file, e.message); } }, delay);
    }
  };
}

module.exports = { sleep, userAgent, httpsJson, jsonCache };
