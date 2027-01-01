/* RUNOUT — what Spotify is playing, asked for in one place. The window, Discord,
   quick rate and the overlay share the answer instead of each asking Spotify. */
const Spotify = require('./spotify.js');

let last = null, at = 0, busy = null;
const listeners = [];
// maxAge: how old an answer may be, in ms (0 = ask now)
function get(maxAge = 0) {
  if (last && maxAge && Date.now() - at <= maxAge) return Promise.resolve(last);
  if (!busy) busy = Spotify.nowPlaying().then(np => {
    last = np; at = Date.now();
    for (const fn of listeners) { try { fn(np); } catch (e) { console.error('Now playing:', e.message); } }
    return np;
  }).finally(() => { busy = null; });
  return busy;
}
module.exports = { get, onUpdate: fn => listeners.push(fn) };
