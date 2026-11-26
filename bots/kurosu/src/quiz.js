'use strict';
// Quiz cinéma : construction des questions (sans réseau, testable).
// Trois types de questions qui alternent : synopsis au titre masqué, image du film (sans l'affiche,
// qui porte le titre), année de sortie. Trois niveaux. Les mauvaises réponses partagent si possible
// un genre avec la bonne, pour que la réponse ne saute pas aux yeux.

const NIVEAUX = {
  f: { emoji: '🍿', votes: 8000, pages: 5, sort: 'popularity.desc' }, // films très connus
  n: { emoji: '🎬', votes: 2500, pages: 10, sort: 'popularity.desc' },
  c: { emoji: '🎓', votes: 400, pages: 25, sort: 'vote_average.desc' }, // films acclamés, moins grand public
};
const NIVEAU_DEFAUT = 'n';
const LETTRES = ['A', 'B', 'C', 'D'];
const TYPES = ['synopsis', 'image', 'annee'];

const year = (d) => (d ? String(d).slice(0, 4) : '');
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Mélange (Fisher-Yates) avec un générateur injectable, pour des tests déterministes. */
function shuffle(arr, rng) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Paramètres /discover/movie d'un niveau (et d'un genre facultatif). */
function parametresPool(niveau, { language, rng, genre }) {
  const n = NIVEAUX[niveau] || NIVEAUX[NIVEAU_DEFAUT];
  return {
    language,
    sort_by: n.sort,
    'vote_count.gte': genre ? Math.round(n.votes / 3) : n.votes, // un genre seul a moins de films très votés
    page: 1 + Math.floor(rng() * (genre ? Math.ceil(n.pages / 2) : n.pages)),
    with_genres: genre || undefined,
  };
}

/** Masque le titre (et le titre original) dans un texte : « █████ ». */
function masquer(texte, ...titres) {
  let out = String(texte || '');
  const mots = new Set(titres.flatMap((t) => norm(t).split(/[^a-z0-9]+/)).filter((w) => w.length > 2));
  for (const w of mots) {
    // Recherche insensible aux accents : on compare sur la version normalisée, position par position.
    const n = norm(out);
    const re = new RegExp(`\\b${w}\\b`, 'g');
    const spans = [];
    let m;
    while ((m = re.exec(n))) spans.push([m.index, m.index + w.length]);
    for (const [a, b] of spans.reverse()) out = `${out.slice(0, a)}█████${out.slice(b)}`;
  }
  return out;
}

const peutPoser = {
  synopsis: (m) => Boolean(m.overview && m.overview.length > 60),
  image: (m) => Boolean(m.backdrop_path),
  annee: (m) => Boolean(m.release_date),
};

/** Trois mauvaises réponses : d'abord des films qui partagent un genre, puis les autres ; titres distincts. */
function leurres(reponse, pool, rng) {
  const genres = new Set(reponse.genre_ids || []);
  const autres = pool.filter((m) => m.id !== reponse.id && m.title && norm(m.title) !== norm(reponse.title));
  const proches = shuffle(autres.filter((m) => (m.genre_ids || []).some((g) => genres.has(g))), rng);
  const loin = shuffle(autres.filter((m) => !proches.includes(m)), rng);
  const choisis = [];
  for (const m of [...proches, ...loin]) {
    if (choisis.length === 3) break;
    if (!choisis.some((x) => norm(x.title) === norm(m.title))) choisis.push(m);
  }
  return choisis;
}

/** Trois années proches et distinctes de la bonne (jamais dans le futur), mélangées puis triées. */
function anneesLeurres(y, rng, anneeMax) {
  const ecarts = shuffle([-7, -5, -4, -3, -2, -1, 1, 2, 3, 4, 5, 7], rng);
  const out = [];
  for (const e of ecarts) {
    const v = y + e;
    if (v <= anneeMax && v >= 1900 && !out.includes(v)) out.push(v);
    if (out.length === 3) break;
  }
  return out;
}

/**
 * Construit une question à partir d'un lot de films (résultats /discover).
 * `exclure` : identifiants déjà posés récemment. `type` : forcé, sinon tiré au sort parmi les types possibles.
 * → { type, reponse, options: [{ label, id? }], correct } ou null si le lot ne suffit pas.
 */
function construireQuestion(pool, { rng = Math.random, exclure = [], type, anneeMax = new Date().getUTCFullYear() } = {}) {
  const candidats = shuffle(pool.filter((m) => m.title && !exclure.includes(m.id)), rng);
  const ordreTypes = type ? [type] : shuffle(TYPES, rng);
  for (const reponse of candidats) {
    for (const t of ordreTypes) {
      if (!peutPoser[t](reponse)) continue;
      if (t === 'annee') {
        const y = Number(year(reponse.release_date));
        const faux = anneesLeurres(y, rng, anneeMax);
        if (faux.length < 3) continue;
        const annees = [y, ...faux].sort((a, b) => a - b);
        return { type: t, reponse, options: annees.map((v) => ({ label: String(v) })), correct: annees.indexOf(y) };
      }
      const faux = leurres(reponse, pool, rng);
      if (faux.length < 3) continue;
      const options = shuffle([reponse, ...faux], rng);
      return { type: t, reponse, options: options.map((m) => ({ label: m.title, id: m.id, annee: year(m.release_date) })), correct: options.indexOf(reponse) };
    }
  }
  return null;
}

module.exports = { NIVEAUX, NIVEAU_DEFAUT, LETTRES, TYPES, parametresPool, construireQuestion, masquer, leurres, anneesLeurres, shuffle };
