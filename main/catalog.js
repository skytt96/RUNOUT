/* RUNOUT — where music lookups go (main process). With a Spotify key: Spotify.
   Without one: Deezer's open catalogue. Something already linked is always read
   from where it was linked ("dz:" ids are Deezer's), so adding or removing a key
   later never breaks existing links. */
const Spotify = require('./spotify.js');
const Deezer = require('./deezer.js');

const search = () => (Spotify.hasKey() ? Spotify : Deezer);
const byId = id => (Deezer.isDeezerId(id) ? Deezer : Spotify);
function byLink(link, fn) {
  if (Deezer.parseLink(link)) return Deezer[fn](link);
  if (!Spotify.hasKey()) throw new Error('Reading Spotify links needs a Spotify key (Settings). A Deezer album or track link works without one.');
  return Spotify[fn](link);
}

module.exports = {
  health: async () => { const src = search(); await src.health(); return { source: src === Spotify ? 'spotify' : 'deezer' }; },
  searchAlbum: q => search().searchAlbum(q),
  searchArtist: q => search().searchArtist(q),
  searchTracks: q => search().searchTracks(q),
  getAlbum: id => byId(id).getAlbum(id),
  getArtist: id => byId(id).getArtist(id),
  artistAlbums: id => byId(id).artistAlbums(id),
  artistLatest: id => byId(id).artistLatest(id),
  artistTracks: (id, onProgress) => byId(id).artistTracks(id, onProgress),
  // Festival playlists are made on Spotify, so Deezer tracks can't go in them
  newestTracks: async (id, n) => (Deezer.isDeezerId(id) ? [] : Spotify.newestTracks(id, n)),
  resolveLink: async link => byLink(link, 'resolveLink'),
  sessionResolve: async link => byLink(link, 'sessionResolve')
};
