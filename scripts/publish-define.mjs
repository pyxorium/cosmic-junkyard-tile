// Publishes Cosmic Junkyard's listing for ATmosphere Games: one games.atmosphere.define record in thunderbird.cafe's
// repo, key "cosmic-junkyard", naming the tile in webtileUri (the lexicon: https://tangled.org/atmosphere.games/lexicons,
// docs https://atmosphere.games/docs). Run from C:\thunderbird-cafe\cosmic-junkyard-tile (Node 22, no packages needed):
//
//   node scripts/publish-define.mjs --dry-run    show the record it would write; ask nothing, write nothing
//   node scripts/publish-define.mjs              publish it (or update it in place, same key)
//
// The pictures come from catalogue\cover.png (1280 x 720) and catalogue\icon.png (256 x 256). releasedAt is the
// tile's first publish (the time in its record key); updatedAt is its last revise (published.json's tile.revisedAt).
// It takes the app password from $env:BSKY_APP_PASSWORD (or asks, hidden), asks once more before writing, uploads
// the two pictures, writes the record, reads it back to check, and notes it in published.json under "define".
import readline from 'node:readline';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
export const ACCOUNT = 'did:plc:6vxjigxrqizmbo56gojxico3';     // thunderbird.cafe: publishes the tile and the listing
export const COLLECTION = 'games.atmosphere.define';
export const RKEY = 'cosmic-junkyard';
export const TILE = `at://${ACCOUNT}/ing.dasl.masl/3mwvoqidyqd24`;
export const PLAY_URL = 'https://raku.lexicographer.space/#t=' + encodeURIComponent(TILE) + '&a=0';
export const DEVELOPER = { name: 'Nathan Cassell', did: 'did:plc:rqbqpaaluty5v47jwciowpik' };   // pyxorium.com
export const PUBLISHED_FILE = join(ROOT, 'published.json');
export const COVER_FILE = join(ROOT, 'catalogue', 'cover.png');
export const ICON_FILE = join(ROOT, 'catalogue', 'icon.png');
const RUN = 'cafe.thunderbird.cosmicjunkyard.run';

/** The time a TID record key was made (its first 53 bits are microseconds since 1970). */
export function tidTime(rkey) {
  const ALPHA = '234567abcdefghijklmnopqrstuvwxyz';
  if (!/^[2-7a-z]{13}$/.test(rkey)) throw new Error(`${rkey} isn't a TID.`);
  let n = 0n;
  for (const c of rkey) n = n * 32n + BigInt(ALPHA.indexOf(c));
  return new Date(Number((n >> 10n) / 1000n)).toISOString();
}

/** A PNG's width and height, from its header; throws if it isn't a PNG. */
export function pngSize(bytes) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length < 24 || sig.some((b, i) => bytes[i] !== b)) throw new Error('not a PNG');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: v.getUint32(16), height: v.getUint32(20) };
}

/** Checks a picture against what the listing needs (the lexicon's limits, and the sizes chosen). */
export function checkPicture(bytes, { name, width, height, maxSize }) {
  const s = pngSize(bytes);
  if (s.width !== width || s.height !== height) throw new Error(`${name} is ${s.width} x ${s.height}, not ${width} x ${height}.`);
  if (bytes.length > maxSize) throw new Error(`${name} is ${bytes.length} bytes, over the lexicon's ${maxSize}.`);
  return s;
}

/** The listing itself. cover and icon are blob objects (from uploadBlob), or placeholders for a dry run. */
export function buildRecord({ cover, icon, releasedAt, updatedAt, createdAt }) {
  return {
    $type: COLLECTION,
    name: 'Cosmic Junkyard',
    tagline: 'A daily dodge-and-catch run, played as a web tile with your rpg.actor character.',
    description: 'Dodge the falling dice, catch the saucers and aliens. Every day has its own course, the same for every player. '
      + 'Cosmic Junkyard is a web tile: one sealed page at an atproto address, with no server of its own. '
      + 'In Raku it plays as your rpg.actor character, and at the end of a run you can save it to your own account, '
      + 'with your moves if you like, so anyone can replay the run and check its score.',
    url: PLAY_URL,
    webtileUri: TILE,
    publisher: `at://${ACCOUNT}`,
    category: 'browser',
    tags: ['arcade', 'webtile', 'rpg-actor', 'daily', 'dice'],
    cover,
    icon,
    developer: { ...DEVELOPER },
    status: 'live',
    releasedAt,
    uses: [
      { role: 'character', nsid: 'actor.rpg.sprite', label: 'Your rpg.actor character',
        purpose: "The game plays as the signed-in player's rpg.actor sprite, handed to the tile by its host (Raku).",
        acquire: 'https://rpg.actor' },
      { role: 'activity', nsid: RUN, rkey: 'any', label: 'Saved runs',
        purpose: 'Each run the player chose to save: the day, when it was played, and optionally the moves, so the run can be replayed and checked.' },
      { role: 'stats', nsid: RUN, rkey: 'any', path: 'score', label: 'Score',
        purpose: "The run's score; the tally of dice dodged, dice hit, saucers and aliens is beside it." },
    ],
    createdAt,
    updatedAt,
  };
}

async function getJson(fetchImpl, url, init) {
  const res = await fetchImpl(url, init);
  const text = await res.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = null; }
  if (!res.ok) {
    const err = new Error((body && (body.message || body.error)) || `Request failed (${res.status})`);
    err.status = res.status; err.error = body && body.error;
    throw err;
  }
  return body;
}
async function getRecordOrNull(fetchImpl, pds, collection, rkey) {
  try {
    return await getJson(fetchImpl, `${pds}/xrpc/com.atproto.repo.getRecord?repo=${encodeURIComponent(ACCOUNT)}&collection=${collection}&rkey=${encodeURIComponent(rkey)}`);
  } catch (err) {
    if (err.error === 'RecordNotFound' || err.status === 404) return null;
    throw err;
  }
}
const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v);
const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));

export async function runPublish({ fetchImpl = fetch, ask, askHidden, log = console.log, dryRun = false, env = process.env,
  readPublished = () => (existsSync(PUBLISHED_FILE) ? JSON.parse(readFileSync(PUBLISHED_FILE, 'utf8')) : {}),
  writePublished = (o) => writeFileSync(PUBLISHED_FILE, JSON.stringify(o, null, 2) + '\n'),
  readCover = () => readFileSync(COVER_FILE), readIcon = () => readFileSync(ICON_FILE),
  now = () => new Date().toISOString() } = {}) {
  const coverBytes = new Uint8Array(readCover());
  const iconBytes = new Uint8Array(readIcon());
  checkPicture(coverBytes, { name: 'catalogue\\cover.png', width: 1280, height: 720, maxSize: 4000000 });
  checkPicture(iconBytes, { name: 'catalogue\\icon.png', width: 256, height: 256, maxSize: 512000 });

  const published = readPublished() || {};
  const updatedAt = published.tile && published.tile.revisedAt;
  if (!updatedAt) throw new Error("published.json has no tile.revisedAt (the tile's last revise); nothing was published.");
  const releasedAt = tidTime(TILE.split('/').pop());

  const doc = await getJson(fetchImpl, `https://plc.directory/${ACCOUNT}`);
  const svc = (doc.service || []).find((s) => s.type === 'AtprotoPersonalDataServer' || String(s.id).endsWith('#atproto_pds'));
  if (!svc) throw new Error("Could not find thunderbird.cafe's server.");
  const pds = String(svc.serviceEndpoint).replace(/\/+$/, '');
  const aka = (doc.alsoKnownAs || []).find((a) => a.startsWith('at://'));
  const handle = aka ? aka.slice(5) : ACCOUNT;

  const tile = await getRecordOrNull(fetchImpl, pds, 'ing.dasl.masl', TILE.split('/').pop());
  if (!tile) throw new Error(`The tile ${TILE} wasn't found; nothing was published.`);
  const existing = await getRecordOrNull(fetchImpl, pds, COLLECTION, RKEY);
  const createdAt = (existing && existing.value && existing.value.createdAt) || now();

  const place = (name, bytes) => ({ $type: 'blob', ref: { $link: `(uploaded on publish: ${name})` }, mimeType: 'image/png', size: bytes.length });
  const preview = buildRecord({ cover: place('cover.png', coverBytes), icon: place('icon.png', iconBytes), releasedAt, updatedAt, createdAt });

  log(`\nAccount: @${handle} (${ACCOUNT}), server ${pds}`);
  log(`The tile: ${TILE} (found)`);
  log(`\nThis will ${existing ? 'update' : 'create'} ${COLLECTION}/${RKEY}${existing ? ' in place (same key)' : ''}:\n`);
  log(JSON.stringify(preview, null, 2));
  log(`\nPictures: catalogue\\cover.png (1280 x 720, ${coverBytes.length} bytes), catalogue\\icon.png (256 x 256, ${iconBytes.length} bytes).`);
  log('It is public. Nothing else in the account is touched.');
  if (dryRun) { log('\nDry run: nothing was written.'); return { changed: false, record: preview, existing: !!existing }; }

  let password = (env.BSKY_APP_PASSWORD || '').trim();
  if (password) log(`\nUsing the app password in $env:BSKY_APP_PASSWORD (${password.length} characters).`);
  else password = await askHidden(`\nApp password for @${handle} (hidden): `);
  if (!password) throw new Error('No app password given; nothing was published.');
  const session = await getJson(fetchImpl, `${pds}/xrpc/com.atproto.server.createSession`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: ACCOUNT, password }),
  });
  if (session.did !== ACCOUNT) throw new Error('That app password belongs to a different account; nothing was published.');
  const ok = (await ask('Publish now? [y/N] ')).trim().toLowerCase();
  if (ok !== 'y' && ok !== 'yes') { log('Stopped; nothing was published.'); return { changed: false, record: preview }; }

  const auth = { Authorization: `Bearer ${session.accessJwt}` };
  const upload = async (bytes) => (await getJson(fetchImpl, `${pds}/xrpc/com.atproto.repo.uploadBlob`, {
    method: 'POST', headers: { 'Content-Type': 'image/png', ...auth }, body: bytes,
  })).blob;
  log('\nUploading the cover and the icon…');
  const cover = await upload(coverBytes);
  const icon = await upload(iconBytes);
  const record = buildRecord({ cover, icon, releasedAt, updatedAt, createdAt });

  log(`Writing ${COLLECTION}/${RKEY}…`);
  const body = { repo: ACCOUNT, collection: COLLECTION, rkey: RKEY, record };
  if (existing && existing.cid) body.swapRecord = existing.cid;
  const put = await getJson(fetchImpl, `${pds}/xrpc/com.atproto.repo.putRecord`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify(body),
  });
  const back = await getRecordOrNull(fetchImpl, pds, COLLECTION, RKEY);
  if (!back || !same(back.value, record)) throw new Error(`${COLLECTION}/${RKEY} didn't read back as written.`);

  const out = { ...published, define: { uri: put.uri, cid: put.cid, cover: cover.ref.$link, icon: icon.ref.$link, publishedAt: now() } };
  writePublished(out);
  log(`  done: ${put.uri}`);
  log(`  look: https://pdsls.dev/${put.uri}`);
  log(`  the catalogue: https://atmosphere.games/${handle}/${RKEY}`);
  log('\nPublished, and read back to check. Commit published.json (and the two pictures).');
  log('Delete this app password once you are done with it (Bluesky: Settings > Privacy and security > App passwords).');
  return { changed: true, record, uri: put.uri };
}

function makeAsk() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  let muted = false;
  const write = rl._writeToOutput.bind(rl);
  rl._writeToOutput = (s) => { if (!muted || s.includes('\n')) write(muted ? '\n' : s); };
  const ask = (q) => new Promise((r) => rl.question(q, r));
  const askHidden = (q) => new Promise((r) => { process.stdout.write(q); muted = true; rl.question('', (a) => { muted = false; r(a.trim()); }); });
  return { ask, askHidden, close: () => rl.close() };
}

if (process.argv[1] && resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
  const args = process.argv.slice(2);
  const io = makeAsk();
  runPublish({ ask: io.ask, askHidden: io.askHidden, dryRun: args.includes('--dry-run') })
    .catch((err) => { console.error(`\n${err.message}`); process.exitCode = 1; })
    .finally(() => io.close());
}
