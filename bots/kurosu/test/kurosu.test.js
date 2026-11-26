'use strict';
process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHandler, parseCommand } = require('../src/handlers');
const { Tmdb, Omdb } = require('../src/tmdb');
const { Store } = require('../src/store');
const F = require('../src/format');
const { button } = require('../../../packages/sdk');

const DUNE = { id: 1, title: 'Dune', release_date: '2021-09-15', vote_average: 7.8, overview: 'Paul Atreides rejoint la planète Dune pour sauver sa famille.', poster_path: '/dune.jpg', genre_ids: [878] };
const movieFull = (id, title) => ({
  id, title, release_date: '2021-09-15', runtime: 155, vote_average: 7.8, tagline: 'Beyond fear', overview: 'Un synopsis.', poster_path: '/p.jpg',
  genres: [{ name: 'Science-fiction' }], credits: { crew: [{ job: 'Director', name: 'Denis Villeneuve' }], cast: [{ name: 'Timothée Chalamet' }, { name: 'Zendaya' }] },
  videos: { results: [{ site: 'YouTube', type: 'Trailer', key: 'abc123' }] }, external_ids: { imdb_id: 'tt1160419' },
  'watch/providers': { results: { FR: { flatrate: [{ provider_name: 'Netflix' }], rent: [{ provider_name: 'Orange VOD' }], link: 'https://justwatch.test' } } },
});

function setup(over = {}) {
  const sent = [];
  const bot = {
    sendMessage: async (to, text, o) => sent.push({ kind: 'dm', to, text, o }),
    sendGroupMessage: async (groupId, text, o) => sent.push({ kind: 'group', groupId, text, o }),
    send: async (body) => sent.push({ kind: 'raw', body }),
    sendChatAction: async () => {},
    editMessage: async (target, msgId, patch) => sent.push({ kind: 'edit', target, msgId, patch }),
  };
  const tmdb = {
    searchMovie: async () => [DUNE],
    searchPerson: async () => [{ id: 9 }],
    movie: async (id) => movieFull(id, 'Dune'),
    person: async () => ({ name: 'Zendaya', birthday: '1996-09-01', biography: 'Actrice.', movie_credits: { cast: [{ id: 1, title: 'Dune', vote_count: 9000, popularity: 90 }] } }),
    trending: async () => [DUNE],
    upcoming: async () => [DUNE],
    similar: async () => [{ ...DUNE, id: 2, title: 'Arrival' }],
    discover: async () => [1, 2, 3, 4].map((i) => ({ ...DUNE, id: i, title: `Film ${i}`, overview: `Film ${i} raconte une histoire assez longue pour servir d'indice au quiz du bot.` })),
    ...over.tmdb,
  };
  const omdb = over.omdb === undefined ? { byImdbId: async () => ({ imdbRating: '8.0', rottenTomatoes: '83%', metascore: '74', awards: 'Won 6 Oscars' }) } : over.omdb;
  const store = new Store(null);
  const h = createHandler({ bot, tmdb, omdb, store, button, random: () => 0.1, now: over.now });
  const dm = (text, from = 'u1') => h.handle({ type: 'message.received', data: { from, chatId: from, type: 'text', textMsg: text } });
  return { sent, dm, h, store };
}

test('parseCommand : commandes, suffixe @bot, texte libre', () => {
  assert.deepEqual(parseCommand('/film Black Panther'), { name: 'movie', arg: 'Black Panther' });
  assert.deepEqual(parseCommand('/FILM@bot_aTYUTzr Dune'), { name: 'movie', arg: 'Dune' });
  assert.deepEqual(parseCommand('/ou_voir Dune'), { name: 'where', arg: 'Dune' });
  assert.deepEqual(parseCommand('Dune'), { name: 'free', arg: 'Dune' });
  assert.equal(parseCommand('/zzz').name, 'unknown');
  assert.equal(parseCommand(''), null);
});

test('/film : fiche avec affiche, notes IMDb/RT, réalisateur et boutons', async () => {
  const { sent, dm } = setup();
  await dm('/film dune');
  const raw = sent.find((s) => s.kind === 'raw').body;
  assert.equal(raw.type, 'image');
  assert.equal(raw.to, 'u1');
  assert.match(raw.fileUrl, /^https:\/\/image\.tmdb\.org\/t\/p\/w500\/p\.jpg$/);
  assert.match(raw.caption, /IMDb 8\.0\/10/);
  assert.match(raw.caption, /🍅 83%/);
  assert.match(raw.caption, /Denis Villeneuve/);
  assert.ok(raw.caption.length <= 1024);
  const flat = raw.buttons.flat();
  assert.ok(flat.some((b) => b.callbackData === 'w:1'));
  assert.ok(flat.some((b) => b.url === 'https://www.youtube.com/watch?v=abc123'));
});

test('/film sans OMDb : la fiche reste disponible (note TMDB)', async () => {
  const { sent, dm } = setup({ omdb: null });
  await dm('/film dune');
  const c = sent.find((s) => s.kind === 'raw').body.caption;
  assert.match(c, /TMDB 7,8\/10/); // décimale à la française
  assert.doesNotMatch(c, /IMDb/);
});

test('titre ambigu : liste de choix en boutons', async () => {
  const { sent, dm } = setup({ tmdb: { searchMovie: async () => [DUNE, { ...DUNE, id: 5, title: 'Dune 2' }] } });
  await dm('/film dun');
  const m = sent.find((s) => s.kind === 'dm');
  assert.match(m.text, /Plusieurs résultats/);
  assert.equal(m.o.buttons[0][0].callbackData, 'm:1');
});

test("aucun résultat et message d'aide", async () => {
  const { sent, dm } = setup({ tmdb: { searchMovie: async () => [] } });
  await dm('/film xyzxyz');
  assert.match(sent[0].text, /Aucun résultat/);
  await dm('/film');
  assert.match(sent[1].text, /Quel film/);
});

test('texte libre en message privé = recherche de film', async () => {
  const { sent, dm } = setup();
  await dm('Dune');
  assert.ok(sent.some((s) => s.kind === 'raw'));
});

test('en groupe : réponse aux commandes ou aux mentions seulement', async () => {
  const { sent, h } = setup();
  const g = (textMsg, isMentioned = false) => h.handle({ type: 'group_message.received', data: { from: 'u1', groupId: 'G1', type: 'text', textMsg, isMentioned } });
  await g('salut tout le monde');
  assert.equal(sent.length, 0);
  await g('/aide');
  assert.equal(sent[0].kind, 'group');
  assert.equal(sent[0].groupId, 'G1');
  await g('Dune', true);
  assert.ok(sent.some((s) => s.kind === 'raw' && s.body.groupId === 'G1'));
});

test('liste « à voir » : ajouter, doublon, lister, retirer', async () => {
  const { sent, dm } = setup();
  await dm('/ajouter Dune');
  assert.match(sent.at(-1).text, /ajouté/);
  await dm('/ajouter Dune');
  assert.match(sent.at(-1).text, /déjà/);
  await dm('/liste');
  assert.match(sent.at(-1).text, /1\. Dune \(2021\)/);
  await dm('/retirer 9');
  assert.match(sent.at(-1).text, /invalide/);
  await dm('/retirer 1');
  assert.match(sent.at(-1).text, /retiré/);
  await dm('/liste');
  assert.match(sent.at(-1).text, /vide/);
});

test('boutons : où voir (pays) et ajout depuis la fiche', async () => {
  const { sent, h } = setup();
  const cb = (data) => h.handle({ type: 'callback.received', data: { from: 'u1', chatId: 'u1', msgId: 'M1', data } });
  await cb('w:1');
  assert.match(sent.at(-1).text, /Dans quel pays/); // pays jamais choisi : le bot le demande d'abord
  assert.ok(sent.at(-1).o.buttons.flat().some((b) => b.callbackData === 'c:FR:w1'));
  await cb('c:FR:w1');
  assert.match(sent.at(-1).text, /Netflix/);
  assert.equal(sent.at(-1).o.buttons[0][0].url, 'https://justwatch.test'); // lien des offres en bouton
  assert.doesNotMatch(sent.at(-1).text, /justwatch\.test/);
  assert.equal(sent.at(-1).o.buttons[1][0].callbackData, 'c:_:w1'); // « changer de pays »
  assert.match(sent.at(-1).text, /Orange VOD/);
  await cb('a:1');
  assert.match(sent.at(-1).text, /ajouté/);
});

test('/pays et /langue : préférences et pays sans offre', async () => {
  const { sent, dm } = setup();
  await dm('/pays cm');
  assert.match(sent.at(-1).text, /CM/);
  await dm('/ou_voir dune');
  assert.match(sent.at(-1).text, /Aucune offre/);
  await dm('/langue en');
  assert.match(sent.at(-1).text, /English/);
  await dm('/help');
  assert.match(sent.at(-1).text, /Search/);
  await dm('/langue xx');
  assert.match(sent.at(-1).text, /Available languages/);
  await dm('/pays 12');
  assert.match(sent.at(-1).text, /country code/);
});

test('/hasard : genre connu, inconnu, et /comparer', async () => {
  const { sent, dm } = setup();
  await dm('/hasard thriller');
  assert.ok(sent.some((s) => s.kind === 'raw'));
  await dm('/hasard xyz');
  assert.match(sent.at(-1).text, /Genre inconnu/);
  await dm('/comparer Dune | Dune 2');
  assert.match(sent.at(-1).text, /vs/);
  await dm('/comparer Dune');
  assert.match(sent.at(-1).text, /Format/);
});

test('erreur du service de données : message poli, pas de plantage', async () => {
  const { sent, dm } = setup({ tmdb: { searchMovie: async () => { throw new Error('TMDB 500'); } } });
  await dm('/film dune');
  assert.match(sent.at(-1).text, /momentanément indisponible/);
});

test('messages non texte ignorés ; utilisateurs isolés', async () => {
  const { sent, h, dm, store } = setup();
  await h.handle({ type: 'message.received', data: { from: 'u1', chatId: 'u1', type: 'image', textMsg: '' } });
  assert.equal(sent.length, 0);
  await dm('/ajouter Dune', 'a');
  assert.equal(store.user('b').watchlist.length, 0);
});

test('format : genres, masquage du titre, plafond de légende', () => {
  assert.equal(F.genreId('Comédie'), 35);
  assert.equal(F.genreId('Science-Fiction'), 878);
  assert.equal(F.genreId('nope'), null);
  assert.doesNotMatch(F.maskTitle('Dune est un désert. Paul visite Dune.', 'Dune'), /Dune/);
  const huge = { ...movieFull(1, 'X'), overview: 'a'.repeat(5000) };
  assert.ok(F.movieCard(huge, null, 'fr', button, 'FR').caption.length <= 1000);
});

test('client TMDB : en-tête Bearer, cache, erreur HTTP', async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url, auth: opts.headers.Authorization });
    return { ok: true, status: 200, json: async () => ({ results: [DUNE] }) };
  };
  const api = new Tmdb({ token: 'TOK', fetchImpl });
  assert.equal((await api.searchMovie('dune', 'fr-FR')).length, 1);
  await api.searchMovie('dune', 'fr-FR');
  assert.equal(calls.length, 1, 'la 2e requête vient du cache');
  assert.equal(calls[0].auth, 'Bearer TOK');
  assert.match(calls[0].url, /query=dune/);
  const bad = new Tmdb({ token: 'T', fetchImpl: async () => ({ ok: false, status: 429 }) });
  await assert.rejects(() => bad.trending('fr-FR'), /TMDB 429/);
  assert.throws(() => new Tmdb({}), /TMDB_TOKEN/);
});

test('client OMDb : notes, identifiant invalide, panne = null', async () => {
  const good = new Omdb({ apiKey: 'K', fetchImpl: async () => ({ ok: true, json: async () => ({ Response: 'True', imdbRating: '8.0', Ratings: [{ Source: 'Rotten Tomatoes', Value: '83%' }], Metascore: 'N/A' }) }) });
  assert.deepEqual(await good.byImdbId('tt1'), { imdbRating: '8.0', imdbVotes: null, metascore: null, rottenTomatoes: '83%', awards: null });
  assert.equal(await good.byImdbId('pas-un-id'), null);
  const down = new Omdb({ apiKey: 'K', fetchImpl: async () => { throw new Error('réseau'); } });
  assert.equal(await down.byImdbId('tt2'), null);
  assert.equal(await new Omdb({ apiKey: '' }).byImdbId('tt3'), null);
});

test('aide : sections courtes et boutons d\'accès rapide qui déclenchent les commandes', async () => {
  const { sent, dm, h } = setup();
  await dm('/aide');
  const m = sent.at(-1);
  assert.match(m.text, /🔎 \*\*Chercher\*\*/);
  assert.doesNotMatch(m.text, /•/);
  assert.deepEqual(m.o.buttons.flat().map((b) => b.callbackData), ['x:mood', 'x:trending', 'x:random', 'x:quiz', 'x:list']);
  await h.handle({ type: 'callback.received', data: { from: 'u1', chatId: 'u1', msgId: 'H1', data: 'x:trending' } });
  assert.match(sent.at(-1).text, /Tendances/);
  await h.handle({ type: 'callback.received', data: { from: 'u1', chatId: 'u1', msgId: 'H1', data: 'x:inconnu' } });
});

test('« écrit… » ne retarde pas la réponse', async () => {
  const { sent, h } = setup();
  let release;
  const slow = new Promise((r) => { release = r; });
  const bot2 = { sendMessage: async (to, text, o) => sent.push({ to, text, o }), send: async (b) => sent.push({ kind: 'raw', body: b }), sendChatAction: () => slow };
  const { createHandler: ch } = require('../src/handlers');
  const { Store: S2 } = require('../src/store');
  const fast = ch({ bot: bot2, tmdb: { searchMovie: async () => [] }, omdb: null, store: new S2(null), button });
  await fast.handle({ type: 'message.received', data: { from: 'u9', chatId: 'u9', type: 'text', textMsg: '/aide' } });
  assert.match(sent.at(-1).text, /Kurosu/);
  release();
  void h;
});

// ——— Envies (reprises de Kurosu) ———
const E = require('../src/envies');

function setupEnvies(results) {
  const calls = [];
  const s = setup({ tmdb: { discover: async (p) => { calls.push(p); return results; } } });
  return { ...s, calls };
}
const FILMS = Array.from({ length: 10 }, (_, i) => ({ id: 100 + i, title: `Film ${i}`, release_date: '2020-01-01', vote_average: 7, genre_ids: [35], original_language: 'fr' }));
const cb = (h, data) => h.handle({ type: 'callback.received', data: { from: 'u1', chatId: 'u1', msgId: 'M1', data } });

test('envies : recherche par clé, nom FR/EN ou « 2h »', () => {
  assert.equal(E.trouverEnvie('rire').cle, 'rire');
  assert.equal(E.trouverEnvie('Rigoler').cle, 'rire');
  assert.equal(E.trouverEnvie('laugh').cle, 'rire');
  assert.equal(E.trouverEnvie('ÉVASION').cle, 'evasion');
  assert.equal(E.trouverEnvie('cerveau retourné').cle, 'cerveau');
  assert.equal(E.trouverEnvie("j'ai 2 h").cle, 'deuxHeures');
  assert.equal(E.trouverEnvie('2h').cle, 'deuxHeures');
  assert.equal(E.trouverEnvie('sport'), null); // pas de réglage film dans Kurosu
  assert.equal(E.trouverEnvie(''), null);
  assert.equal(parseCommand('/envie frissons').name, 'mood');
  assert.equal(parseCommand('/mood chills').name, 'mood');
});

test('envies : paramètres TMDB identiques à Kurosu', () => {
  const p = E.parametresDiscover(E.envie('emotion'), { language: 'fr-FR', page: 2 });
  assert.equal(p.with_genres, 18);
  assert.equal(p.sort_by, 'vote_average.desc');
  assert.equal(p['vote_count.gte'], 1000);
  assert.equal(p.page, 2);
  const t2 = E.parametresDiscover(E.envie('deuxHeures'), { language: 'fr-FR' });
  assert.equal(t2.with_genres, undefined);
  assert.equal(t2['with_runtime.lte'], 120);
  assert.equal(t2['with_runtime.gte'], 40);
  assert.equal(E.parametresDiscover(E.envie('rire'), {}).sort_by, 'popularity.desc');
});

test('envies : les boutons respectent les limites GPChat', () => {
  for (const lang of ['fr', 'en']) {
    const rows = E.boutonsEnvies(lang, button);
    assert.ok(rows.length <= 5);
    assert.ok(rows.every((r) => r.length <= 4));
    const flat = rows.flat();
    assert.equal(flat.length, E.ENVIES.length);
    assert.ok(flat.every((b) => b.text.length <= 32 && /^[\w\-:.|/=+#@]{1,64}$/.test(b.callbackData)));
  }
});

test('/envie sans argument : menu des envies', async () => {
  const { sent, dm } = setupEnvies(FILMS);
  await dm('/envie');
  const m = sent.at(-1);
  assert.match(m.text, /envie de quoi/);
  assert.ok(m.o.buttons.flat().some((b) => b.callbackData === 'e:frissons'));
});

test('/envie inconnue : message et menu', async () => {
  const { sent, dm, calls } = setupEnvies(FILMS);
  await dm('/envie zzz');
  assert.match(sent.at(-1).text, /« zzz » inconnue/);
  assert.equal(calls.length, 0);
});

test('/envie rigoler : 8 films numérotés, boutons 1️⃣…8️⃣, tris, « Autres idées »', async () => {
  const { sent, dm, calls } = setupEnvies(FILMS);
  await dm('/envie rigoler');
  assert.equal(calls[0].with_genres, 35);
  assert.equal(calls[0].page, 1);
  assert.equal(calls[0].sort_by, 'popularity.desc');
  const m = sent.at(-1);
  assert.match(m.text, /😂 Rigoler\*\* · populaires/);
  assert.match(m.text, /8\. Film 7/);
  assert.doesNotMatch(m.text, /9\. Film 8/);
  const rows = m.o.buttons;
  assert.ok(rows.length <= 5 && rows.every((r) => r.length <= 4));
  assert.deepEqual(rows[0].map((b) => b.text), ['1️⃣', '2️⃣', '3️⃣', '4️⃣']);
  assert.deepEqual(rows.slice(0, 2).flat().map((b) => b.callbackData), FILMS.slice(0, 8).map((f) => `m:${f.id}`));
  assert.deepEqual(rows[2].map((b) => b.callbackData), ['e:rire:1:n', 'e:rire:1:r']);
  assert.deepEqual(rows[3].map((b) => b.callbackData), ['e:rire:2:p', 'e:menu']);
  assert.ok(rows.flat().every((b) => b.text.length <= 32 && /^[\w\-:.|/=+#@]{1,64}$/.test(b.callbackData)));
});

test('envies : tri « mieux notés » et « récents »', async () => {
  const { sent, h, calls } = setupEnvies(FILMS);
  await cb(h, 'e:rire:1:n');
  assert.equal(calls.at(-1).sort_by, 'vote_average.desc');
  assert.equal(calls.at(-1)['vote_count.gte'], 1000);
  assert.match(sent.at(-1).text, /mieux notés/);
  assert.deepEqual(sent.at(-1).o.buttons[2].map((b) => b.callbackData), ['e:rire:1:p', 'e:rire:1:r']);
  await cb(h, 'e:rire:1:r');
  assert.equal(calls.at(-1).sort_by, 'primary_release_date.desc');
  assert.match(calls.at(-1)['primary_release_date.lte'], /^\d{4}-\d{2}-\d{2}$/);
  await cb(h, 'e:emotion:1:zz'); // tri inconnu : tri par défaut de l'envie (Émotion = mieux notés)
  assert.equal(calls.at(-1).sort_by, 'vote_average.desc');
});

test('envies : l\'animation japonaise est écartée (catalogue anime de Kurosu)', async () => {
  const anime = { id: 999, title: 'Your Name', original_language: 'ja', genre_ids: [16, 10749] };
  const { sent, dm } = setupEnvies([anime, ...FILMS.slice(0, 2)]);
  await dm('/envie romance');
  assert.doesNotMatch(sent.at(-1).text, /Your Name/);
  assert.match(sent.at(-1).text, /Film 0/);
});

test('envies : boutons (menu, page suivante, retour au début, envie inconnue)', async () => {
  const { sent, h, calls } = setupEnvies(FILMS);
  await cb(h, 'x:mood');
  assert.match(sent.at(-1).text, /envie de quoi/);
  await cb(h, 'e:frissons');
  assert.equal(calls.at(-1).with_genres, 27);
  await cb(h, 'e:frissons:3:p');
  assert.equal(calls.at(-1).page, 3);
  assert.match(sent.at(-1).text, /page 3/);
  assert.deepEqual(sent.at(-1).o.buttons.at(-1)[0].callbackData, 'e:frissons:4:p');
  await cb(h, `e:frissons:${E.PAGES_MAX}:n`);
  assert.equal(sent.at(-1).o.buttons.at(-1)[0].callbackData, 'e:frissons:1:n');
  await cb(h, 'e:frissons:999');
  assert.equal(calls.at(-1).page, 1);
  await cb(h, 'e:menu');
  assert.match(sent.at(-1).text, /envie de quoi/);
  const n = sent.length;
  await cb(h, 'e:inexistante');
  assert.equal(sent.length, n);
});

test('envies : aucun résultat et anglais', async () => {
  const { sent, dm, store } = setupEnvies([]);
  store.user('u1').lang = 'en';
  await dm('/mood chills');
  assert.match(sent.at(-1).text, /No result for "Chills"/);
});

// ——— Précision et ergonomie téléphone ———

test('listes : note masquée si trop peu de votes, décimale française, anglais', () => {
  assert.equal(F.listLine({ title: 'A', release_date: '2026-01-01', vote_average: 7.9, vote_count: 3 }, 0, 'fr'), '1. A (2026)');
  assert.equal(F.listLine({ title: 'B', release_date: '2020-01-01', vote_average: 7.94, vote_count: 900 }, 1, 'fr'), '2. B (2020) · ⭐ 7,9');
  assert.equal(F.listLine({ title: 'B', release_date: '2020-01-01', vote_average: 7.94, vote_count: 900 }, 1, 'en'), '2. B (2020) · ⭐ 7.9');
});

test('dates courtes et drapeaux', () => {
  assert.equal(F.shortDate('2026-12-18', 'fr'), 'ven. 18 déc.');
  assert.equal(F.shortDate('2026-12-18', 'en'), 'Fri 18 Dec');
  assert.equal(F.shortDate('', 'fr'), '');
  assert.equal(F.flag('CM'), '🇨🇲');
  assert.equal(F.flag('x'), '🌍');
});

test('boutons numérotés : 4 par ligne, 10 au plus', () => {
  const ten = Array.from({ length: 12 }, (_, i) => ({ id: i }));
  const rows = F.numberButtons(ten, button);
  assert.deepEqual(rows.map((r) => r.length), [4, 4, 2]);
  assert.equal(rows[2][1].text, '🔟');
  assert.equal(rows[2][1].callbackData, 'm:9');
});

const NOW = Date.parse('2026-11-26T12:00:00Z');
function setupSorties({ pool, dates }) {
  const calls = [];
  const s = setup({
    now: () => NOW,
    tmdb: {
      discover: async (p) => { calls.push(p); return pool; },
      releaseDates: async (id) => { if (dates[id] === 'boom') throw new Error('TMDB 500'); return dates[id] || []; },
    },
  });
  return { ...s, calls };
}
const rd = (country, ...list) => [{ iso_3166_1: country, release_dates: list.map(([type, d]) => ({ type, release_date: `${d}T00:00:00.000Z` })) }];

test('/bientot : demande le pays la première fois, puis sorties datées dans ce pays', async () => {
  const pool = [
    { id: 1, title: 'Avengers : Doomsday', release_date: '2026-12-16' },
    { id: 2, title: 'La La Land', release_date: '2016-12-01' }, // ressortie : exclue
    { id: 3, title: 'Dune : Troisième partie', release_date: '2026-12-16' },
    { id: 4, title: 'Sans date', release_date: '2026-11-01' }, // déjà sorti, aucune date à venir : exclu
    { id: 5, title: 'Erreur TMDB', release_date: '2026-12-30' }, // releaseDates en erreur : repli sur la date principale
    { id: 6, title: 'Demain', release_date: '2026-11-27' },
  ];
  const dates = { 1: rd('CM', [3, '2026-12-18']), 3: rd('CM', [1, '2026-12-01'], [3, '2026-12-04']), 4: rd('FR', [3, '2026-12-10']), 5: 'boom' };
  const { sent, dm, h, calls } = setupSorties({ pool, dates });
  await dm('/bientot');
  assert.match(sent.at(-1).text, /Dans quel pays/);
  assert.equal(calls.length, 0);
  await h.handle({ type: 'callback.received', data: { from: 'u1', chatId: 'u1', msgId: 'P', data: 'c:CM:b' } });
  assert.equal(calls[0].region, 'CM');
  assert.equal(calls[0]['release_date.gte'], '2026-11-26');
  assert.equal(calls[0]['release_date.lte'], '2027-01-10');
  const m = sent.at(-1);
  assert.match(m.text, /🇨🇲 CM/);
  const lines = m.text.split('\n').filter((l) => /^\d+\./.test(l));
  assert.deepEqual(lines, [
    '1. **demain** · Demain',
    '2. **ven. 4 déc.** · Dune : Troisième partie',
    '3. **ven. 18 déc.** · Avengers : Doomsday',
    '4. **mer. 30 déc.** · Erreur TMDB',
  ]);
  assert.deepEqual(m.o.buttons[0].map((b) => b.callbackData), ['m:6', 'm:3', 'm:1', 'm:5']);
  assert.equal(m.o.buttons.at(-1)[0].callbackData, 'c:_:b');
  // Pays mémorisé : plus de question
  await dm('/bientot');
  assert.match(sent.at(-1).text, /Prochaines sorties/);
});

test('/pays sans code : suggestions ; « changer » redemande ; /pays XX mémorise', async () => {
  const { sent, dm, h, store } = setupSorties({ pool: [], dates: {} });
  await dm('/pays');
  const flat = sent.at(-1).o.buttons.flat();
  assert.equal(flat.length, 8);
  assert.ok(flat.every((b) => b.text.length <= 32));
  assert.ok(flat.some((b) => b.text === '🇨🇲 Cameroun' && b.callbackData === 'c:CM:'));
  await h.handle({ type: 'callback.received', data: { from: 'u1', chatId: 'u1', msgId: 'P', data: 'c:CM:' } });
  assert.match(sent.at(-1).text, /🇨🇲 CM/);
  assert.equal(store.user('u1').countryChosen, true);
  await h.handle({ type: 'callback.received', data: { from: 'u1', chatId: 'u1', msgId: 'P', data: 'c:_:b' } });
  assert.match(sent.at(-1).text, /Dans quel pays/);
  await dm('/bientot');
  assert.match(sent.at(-1).text, /Aucune sortie/);
  const n = sent.length;
  await h.handle({ type: 'callback.received', data: { from: 'u1', chatId: 'u1', msgId: 'P', data: 'c:zz:b' } });
  assert.equal(sent.length, n); // code invalide ignoré
});

test('recherche ambiguë : liste numérotée et boutons numéros', async () => {
  const many = [1, 2, 3].map((i) => ({ id: i, title: `Dune ${i}`, release_date: `198${i}-01-01` }));
  const { sent, dm } = setup({ tmdb: { searchMovie: async () => many } });
  await dm('/film Dun');
  assert.match(sent.at(-1).text, /1\. Dune 1 \(1981\)/);
  assert.deepEqual(sent.at(-1).o.buttons[0].map((b) => b.text), ['1️⃣', '2️⃣', '3️⃣']);
});

// ——— Où voir : cinéma + streaming ———
const rdm = (country, ...list) => ({ results: rd(country, ...list) });

test('où voir : film à venir sans date locale → date mondiale, « pas encore en streaming »', () => {
  const m = { title: 'Avengers : Doomsday', release_date: '2026-12-16', release_dates: rdm('FR', [3, '2026-12-16']), 'watch/providers': { results: {} } };
  const txt = F.providersText(m, 'CM', 'fr', '2026-11-26');
  assert.match(txt, /🎬 \*\*Sortie au cinéma : mer\. 16 déc\.\*\* \(date en 🇫🇷 France\) · dans 20 j/); // Cameroun → calendrier français
  assert.match(txt, /Pas encore disponible en streaming/);
  assert.doesNotMatch(txt, /pays FR/); // plus de conseil trompeur de changer de pays
});

test('où voir : date locale prioritaire, sortie demain', () => {
  const m = { title: 'X', release_date: '2026-11-20', release_dates: rdm('CM', [3, '2026-11-27']), 'watch/providers': { results: {} } };
  assert.match(F.providersText(m, 'CM', 'fr', '2026-11-26'), /Sortie au cinéma : demain\*\*$/m);
});

test('où voir : sorti récemment → encore en salle, et streaming s\'il existe', () => {
  const m = { title: 'Y', release_date: '2026-10-01', 'watch/providers': { results: { CM: { rent: [{ provider_name: 'Canal+' }] } } } };
  const txt = F.providersText(m, 'CM', 'fr', '2026-11-26');
  assert.match(txt, /Au cinéma depuis le jeu\. 1 oct\.\*\* \(date mondiale\) : probablement encore en salle/);
  assert.match(txt, /En streaming · 🇨🇲 CM\n\*\*Location\*\* : Canal\+/);
});

test('où voir : vieux film sans offre → aucune ligne cinéma', () => {
  const m = { title: 'Z', release_date: '2016-12-01', 'watch/providers': { results: {} } };
  const txt = F.providersText(m, 'CM', 'fr', '2026-11-26');
  assert.doesNotMatch(txt, /cinéma/);
  assert.match(txt, /Aucune offre de streaming référencée pour 🇨🇲 CM/);
});

test('/bientot : pays sans calendrier → calendrier du pays de référence, annoncé', async () => {
  const calls = [];
  const s = setup({
    now: () => NOW,
    tmdb: {
      discover: async (p) => { calls.push(p); return p.region === 'FR' ? [{ id: 7, title: 'Dune 3', release_date: '2026-12-15' }, { id: 8, title: 'Avengers', release_date: '2026-12-16' }] : []; },
      releaseDates: async (id) => rd('FR', [3, id === 7 ? '2026-12-16' : '2026-12-16']),
    },
  });
  s.store.user('u1').countryChosen = true;
  s.store.user('u1').country = 'CM';
  await s.dm('/bientot');
  assert.deepEqual(calls.map((c) => c.region), ['CM', 'FR']);
  const txt = s.sent.at(-1).text;
  assert.match(txt, /dates en 🇫🇷 France/);
  assert.match(txt, /Pas de calendrier de sorties pour 🇨🇲 CM dans nos données/);
  assert.match(txt, /1\. \*\*mer\. 16 déc\.\*\* · Dune 3/);
});

test('pays de référence', () => {
  assert.equal(F.referenceCountry('CM'), 'FR');
  assert.equal(F.referenceCountry('SN'), 'FR');
  assert.equal(F.referenceCountry('NG'), 'US');
  assert.equal(F.referenceCountry('FR'), 'FR');
});

test('où voir : aucune offre → plateformes suivies dans le pays', async () => {
  const s = setup({ tmdb: { regionProviders: async () => [{ provider_name: 'Netflix' }, { provider_name: 'JustWatch TV Beta' }, { provider_name: 'Amazon Prime Video' }] } });
  s.store.user('u1').countryChosen = true;
  s.store.user('u1').country = 'CM';
  await s.h.handle({ type: 'callback.received', data: { from: 'u1', chatId: 'u1', msgId: 'M', data: 'w:1' } });
  assert.match(s.sent.at(-1).text, /Aucune offre de streaming référencée pour 🇨🇲 CM/);
  assert.match(s.sent.at(-1).text, /Plateformes suivies dans ce pays : Netflix, Amazon Prime Video/);
});

// ——— Quiz ———
const Q = require('../src/quiz');
const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };
const POOL = [
  { id: 1, title: 'Inception', original_title: 'Inception', release_date: '2010-07-15', genre_ids: [878, 28], overview: 'Dom Cobb vole des secrets dans les rêves. Pour Inception, il doit implanter une idée.', backdrop_path: '/b1.jpg', vote_average: 8.4, vote_count: 30000 },
  { id: 2, title: 'Interstellar', release_date: '2014-11-05', genre_ids: [878], overview: 'x'.repeat(80), backdrop_path: '/b2.jpg' },
  { id: 3, title: 'Titanic', release_date: '1997-11-18', genre_ids: [18, 10749], overview: 'y'.repeat(80), backdrop_path: '/b3.jpg' },
  { id: 4, title: 'Matrix', release_date: '1999-03-30', genre_ids: [878, 28], overview: 'z'.repeat(80), backdrop_path: '/b4.jpg' },
  { id: 5, title: 'Tenet', release_date: '2020-08-22', genre_ids: [878, 28], overview: 'w'.repeat(80), backdrop_path: '/b5.jpg' },
  { id: 6, title: 'Coco', release_date: '2017-10-27', genre_ids: [16, 10751], overview: 'v'.repeat(80), backdrop_path: '/b6.jpg' },
];

test('quiz : masquage du titre, accents compris', () => {
  assert.equal(Q.masquer('Le Château ambulant vole', 'Le château ambulant'), 'Le █████ █████ vole');
  assert.doesNotMatch(Q.masquer(POOL[0].overview, 'Inception'), /Inception/);
});

test('quiz : question « synopsis », leurres du même genre, bonne réponse repérée', () => {
  const q = Q.construireQuestion(POOL, { rng: seq(0), type: 'synopsis', exclure: [2, 3, 4, 5, 6] });
  assert.equal(q.reponse.id, 1);
  assert.equal(q.options.length, 4);
  assert.equal(q.options[q.correct].label, 'Inception');
  // Les 3 leurres sont les films de science-fiction (Interstellar, Matrix, Tenet), pas Titanic ni Coco
  assert.deepEqual(q.options.filter((x) => x.id !== 1).map((x) => x.id).sort(), [2, 4, 5]);
  assert.equal(new Set(q.options.map((o) => o.label)).size, 4);
});

test('quiz : question « année », années distinctes, triées, jamais dans le futur', () => {
  for (let k = 0; k < 20; k += 1) {
    const q = Q.construireQuestion([{ ...POOL[4], release_date: '2025-05-01' }], { rng: Math.random, type: 'annee', anneeMax: 2026 });
    const ys = q.options.map((o) => Number(o.label));
    assert.equal(new Set(ys).size, 4);
    assert.deepEqual(ys, [...ys].sort((x, y) => x - y));
    assert.ok(ys.every((y) => y <= 2026));
    assert.equal(ys[q.correct], 2025);
  }
});

test('quiz : lot trop petit ou films déjà posés → null', () => {
  assert.equal(Q.construireQuestion(POOL.slice(0, 3), { type: 'synopsis' }), null);
  assert.equal(Q.construireQuestion(POOL, { type: 'synopsis', exclure: POOL.map((m) => m.id) }), null);
});

test('quiz : paramètres par niveau et par thème', () => {
  assert.equal(Q.parametresPool('f', { rng: seq(0) })['vote_count.gte'], 8000);
  const c = Q.parametresPool('c', { rng: seq(0.99), genre: 27 });
  assert.equal(c.sort_by, 'vote_average.desc');
  assert.equal(c.with_genres, 27);
  assert.ok(c.page >= 1 && c.page <= 13);
});

function setupQuiz(pool = POOL.map(({ backdrop_path, ...m }) => m), over = {}) {
  const calls = [];
  const s = setup({ tmdb: { discover: async (p) => { calls.push(p); return pool; } }, ...over });
  const cbq = (data, from = 'u1') => s.h.handle({ type: 'callback.received', data: { from, chatId: from, msgId: 'Q1', data } });
  const lastQuestion = () => [...s.sent].reverse().find((m) => (m.o && m.o.buttons && m.o.buttons[0] && /^q:/.test(m.o.buttons[0][0].callbackData)) || (m.kind === 'raw' && m.body.buttons && /^q:/.test(m.body.buttons[0][0].callbackData)));
  return { ...s, calls, cbq, lastQuestion };
}
const qButtons = (m) => (m.kind === 'raw' ? m.body.buttons : m.o.buttons);

test('/quiz : niveau demandé la première fois, puis question A/B/C/D sur une ligne', async () => {
  const { sent, dm, cbq, calls, store, lastQuestion } = setupQuiz();
  await dm('/quiz');
  assert.match(sent.at(-1).text, /quel niveau/);
  assert.deepEqual(sent.at(-1).o.buttons.map((r) => r[0].callbackData), ['ql:f:0', 'ql:n:0', 'ql:c:0']);
  assert.equal(calls.length, 0);
  await cbq('ql:f:0');
  assert.equal(store.user('u1').quizLevel, 'f');
  assert.equal(calls[0]['vote_count.gte'], 8000);
  const q = lastQuestion();
  const rows = qButtons(q);
  assert.deepEqual(rows[0].map((b) => b.text), ['A', 'B', 'C', 'D']);
  assert.match(rows[1][0].callbackData, /^q:\w+:s$/);
  assert.equal(rows[1][1].callbackData, 'ql:_:0');
  assert.match(q.text, /🍿 Facile/);
  assert.match(q.text, /\nA\. .+\nB\. .+\nC\. .+\nD\. .+$/);
  await dm('/quiz'); // niveau mémorisé : question directe
  assert.ok(/^q:/.test(qButtons(sent.at(-1))[0][0].callbackData));
});

/** Lettre de la bonne réponse, retrouvée depuis le texte de la question (synopsis masqué ou titre de la question « année »). */
function bonneLettre(text, pool = POOL) {
  const lines = text.split('\n');
  const opt = (pred) => lines.find((l) => /^[A-D]\. /.test(l) && pred(l.slice(3)))[0];
  const an = /En quelle année est sorti « (.+) »/.exec(text);
  if (an) { const m = pool.find((x) => x.title === an[1]); return opt((v) => v === m.release_date.slice(0, 4)); }
  const m = pool.find((x) => x.overview && text.includes(Q.masquer(x.overview, x.title, x.original_title).slice(0, 40)));
  return opt((v) => v === m.title);
}
const lettreFausse = (bonne) => ['A', 'B', 'C', 'D'].find((l) => l !== bonne);
const qidOf = (m) => qButtons(m)[0][0].callbackData.split(':')[1];
const choix = (lettre) => 'ABCD'.indexOf(lettre);

test('quiz : bonne réponse, série et record, correction et boutons ; question expirée', async () => {
  const { sent, dm, cbq, store } = setupQuiz();
  const u = store.user('u1');
  u.quizLevel = 'n';
  for (let k = 1; k <= 2; k += 1) {
    await dm('/quiz');
    const q = sent.at(-1);
    await cbq(`q:${qidOf(q)}:${choix(bonneLettre(q.text))}`);
    const edit = sent.at(-1);
    assert.equal(edit.kind, 'edit');
    assert.equal(edit.patch.parseMode, 'markdown');
    assert.match(edit.patch.content, /✅ \*\*Bravo !\*\* C’était \*\*.+ \(\d{4}\)/);
    assert.match(edit.patch.content, new RegExp(`📊 ${k}/${k} bonnes réponses · 🔥 série ${k} \\(record ${k}\\)`));
    assert.deepEqual(edit.patch.buttons[0].map((b) => b.callbackData.split(':')[0]), ['qn', 'm']);
  }
  assert.equal(u.quizRecent.length, 2);
  assert.notEqual(u.quizRecent[0], u.quizRecent[1]); // pas deux fois le même film
  // Série affichée dans l'en-tête à partir de 2
  await dm('/quiz');
  const q3 = sent.at(-1);
  assert.match(q3.text, /🔥 2/);
  // Mauvaise réponse : série remise à zéro, record gardé, bonne lettre indiquée
  const bonne = bonneLettre(q3.text);
  await cbq(`q:${qidOf(q3)}:${choix(lettreFausse(bonne))}`);
  assert.match(sent.at(-1).patch.content, new RegExp(`❌ Raté \\(tu as répondu ${lettreFausse(bonne)}\\)\\. La réponse : \\*\\*${bonne}\\. `));
  assert.equal(u.quizStreak, 0);
  assert.equal(u.quizBest, 2);
  assert.equal(u.quizPlayed, 3);
  // Deuxième réponse à la même question : expirée
  await cbq(`q:${qidOf(q3)}:0`);
  assert.match(sent.at(-1).text, /expiré/);
  assert.equal(u.quizPlayed, 3);
});

test('quiz : « passer » remet la série à zéro', async () => {
  const { sent, dm, cbq, store } = setupQuiz();
  const u = store.user('u1');
  Object.assign(u, { quizLevel: 'n', quizStreak: 3, quizBest: 3 });
  await dm('/quiz');
  await cbq(`q:${qidOf(sent.at(-1))}:s`);
  assert.match(sent.at(-1).patch.content, /⏭️ Passé\. La réponse : \*\*[A-D]\. /);
  assert.equal(u.quizStreak, 0);
  assert.equal(u.quizBest, 3);
});

test('quiz : thème par envie ou genre, thème inconnu, /quiz score', async () => {
  const { sent, dm, calls, store } = setupQuiz();
  store.user('u1').quizLevel = 'n';
  await dm('/quiz frissons');
  assert.equal(calls.at(-1).with_genres, 27);
  assert.equal(sent.at(-1).o.buttons[1][1].callbackData, 'ql:_:27');
  await dm('/quiz comédie');
  assert.equal(calls.at(-1).with_genres, 35);
  const n = calls.length;
  await dm('/quiz zzz');
  assert.match(sent.at(-1).text, /Thème inconnu/);
  assert.equal(calls.length, n);
  await dm('/quiz score');
  assert.match(sent.at(-1).text, /📊 0\/0 bonnes réponses · 🔥 série 0 \(record 0\)/);
});

test('quiz : changer de niveau garde le thème', async () => {
  const { sent, cbq, calls, store } = setupQuiz();
  store.user('u1').quizLevel = 'n';
  await cbq('ql:_:27');
  assert.match(sent.at(-1).text, /quel niveau/);
  assert.equal(sent.at(-1).o.buttons[2][0].callbackData, 'ql:c:27');
  await cbq('ql:c:27');
  assert.equal(store.user('u1').quizLevel, 'c');
  assert.equal(calls.at(-1).with_genres, 27);
  assert.equal(calls.at(-1).sort_by, 'vote_average.desc');
  const n = sent.length;
  await cbq('ql:z:0'); // niveau inconnu : ignoré
  assert.equal(sent.length, n);
});

test('quiz image : image sans affiche, légende sans Markdown, correction dans la légende', async () => {
  const imgPool = POOL.map(({ overview, release_date, ...m }) => m); // seule la question « image » est possible
  const { sent, dm, cbq, store } = setupQuiz(imgPool);
  store.user('u1').quizLevel = 'n';
  await dm('/quiz');
  const raw = sent.at(-1);
  assert.equal(raw.kind, 'raw');
  assert.equal(raw.body.type, 'image');
  assert.match(raw.body.fileUrl, /\/w780\/b\d\.jpg$/);
  assert.doesNotMatch(raw.body.caption, /\*\*/);
  assert.match(raw.body.caption, /Quel film montre cette image/);
  await cbq(`q:${qidOf(raw)}:1`);
  const edit = sent.at(-1);
  assert.ok(edit.patch.caption);
  assert.equal(edit.patch.content, undefined);
  assert.doesNotMatch(edit.patch.caption, /\*\*/);
});

test('quiz : édition refusée → nouvel essai sans Markdown, puis message à part', async () => {
  const sent = [];
  const edits = [];
  let refuse = 2;
  const bot = {
    sendMessage: async (to, text, o) => sent.push({ text, o }),
    sendChatAction: async () => {},
    editMessage: async (tg, msgId, patch) => { edits.push(patch); if (refuse-- > 0) throw new Error('400'); },
  };
  const store = new Store(null);
  store.user('u1').quizLevel = 'n';
  const h = createHandler({ bot, tmdb: { discover: async () => POOL.map(({ backdrop_path, ...m }) => m) }, omdb: null, store, button, random: () => 0.1 });
  await h.handle({ type: 'message.received', data: { from: 'u1', chatId: 'u1', type: 'text', textMsg: '/quiz' } });
  const qid = sent.at(-1).o.buttons[0][0].callbackData.split(':')[1];
  await h.handle({ type: 'callback.received', data: { from: 'u1', chatId: 'u1', msgId: 'Q', data: `q:${qid}:0` } });
  assert.equal(edits.length, 2);
  assert.equal(edits[0].parseMode, 'markdown');
  assert.equal(edits[1].parseMode, undefined);
  assert.match(sent.at(-1).text, /📊 \d\/1 bonnes réponses/); // repli : nouveau message
});

test('quiz : aucun lot exploitable → message d\'erreur poli', async () => {
  const { sent, dm, store } = setupQuiz([]);
  store.user('u1').quizLevel = 'n';
  await dm('/quiz');
  assert.match(sent.at(-1).text, /momentanément indisponible/);
});
