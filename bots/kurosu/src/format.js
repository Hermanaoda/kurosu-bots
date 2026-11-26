'use strict';
const { t } = require('./i18n');
const { Tmdb } = require('./tmdb');

const GENRES = {
  action: 28, aventure: 12, adventure: 12, animation: 16, comedie: 35, comedy: 35, crime: 80, documentaire: 99, documentary: 99,
  drame: 18, drama: 18, famille: 10751, family: 10751, fantastique: 14, fantasy: 14, histoire: 36, history: 36, horreur: 27, horror: 27,
  musique: 10402, music: 10402, mystere: 9648, mystery: 9648, romance: 10749, science_fiction: 878, 'science-fiction': 878, scifi: 878,
  thriller: 53, guerre: 10752, war: 10752, western: 37,
};

const NAMES = { fr: { 28: 'Action', 12: 'Aventure', 16: 'Animation', 35: 'Comédie', 80: 'Crime', 99: 'Documentaire', 18: 'Drame', 10751: 'Famille', 14: 'Fantastique', 36: 'Histoire', 27: 'Horreur', 10402: 'Musique', 9648: 'Mystère', 10749: 'Romance', 878: 'Science-fiction', 53: 'Thriller', 10752: 'Guerre', 37: 'Western' },
  en: { 28: 'Action', 12: 'Adventure', 16: 'Animation', 35: 'Comedy', 80: 'Crime', 99: 'Documentary', 18: 'Drama', 10751: 'Family', 14: 'Fantasy', 36: 'History', 27: 'Horror', 10402: 'Music', 9648: 'Mystery', 10749: 'Romance', 878: 'Science fiction', 53: 'Thriller', 10752: 'War', 37: 'Western' } };
const genreName = (id, lang) => (NAMES[lang] || NAMES.fr)[id] || '?';
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
const genreId = (name) => GENRES[norm(name).replace(/\s+/g, '_')] ?? null;
const genreList = () => ['action', 'aventure', 'animation', 'comédie', 'crime', 'documentaire', 'drame', 'famille', 'fantastique', 'horreur', 'romance', 'science_fiction', 'thriller'];

const year = (d) => (d ? String(d).slice(0, 4) : '');
const clip = (s, n) => { const x = String(s || '').replace(/\s+/g, ' ').trim(); return x.length > n ? `${x.slice(0, n - 1).trimEnd()}…` : x; };
const hm = (min, lang) => (min ? `${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')} (${min} ${t(lang, 'minutes')})` : t(lang, 'unknown'));

/** Note sur 10 au format de la langue (« 7,9 » en français). */
const note = (v, lang) => (lang === 'en' ? v.toFixed(1) : v.toFixed(1).replace('.', ','));
// En dessous de ce nombre de votes, la note TMDB n'est pas fiable (films pas encore sortis, confidentiels) : on ne l'affiche pas.
const VOTES_MIN = 50;
const noteFiable = (m) => Boolean(m.vote_average) && (m.vote_count == null || m.vote_count >= VOTES_MIN);

/** Ligne d'une liste : « 1. Titre (2018) · ⭐ 7,3 » (note masquée si trop peu de votes). */
function listLine(m, i, lang) {
  const r = noteFiable(m) ? ` · ⭐ ${note(m.vote_average, lang)}` : '';
  const y = year(m.release_date);
  return `${i + 1}. ${m.title || m.name}${y ? ` (${y})` : ''}${r}`;
}

/** Date courte et lisible sur téléphone : « ven. 12 déc. » / « Fri 12 Dec ». */
function shortDate(iso, lang) {
  if (!iso) return '';
  const d = new Date(`${String(iso).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(d);
}

/** Ligne des prochaines sorties : « 1. **ven. 12 déc.** · Titre » (la date de sortie dans le pays de l'utilisateur). */
function upcomingLine(m, i, lang) {
  return `${i + 1}. **${m.sortieLabel || shortDate(m.sortie, lang)}** · ${m.title || m.name}`;
}

const KEYCAPS = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟'];

/**
 * Boutons numérotés « 1️⃣ 2️⃣ 3️⃣ 4️⃣ » renvoyant aux lignes de la liste (callback m:<id>).
 * Sur téléphone, un titre long est coupé dans un bouton : le titre complet reste dans le texte,
 * les boutons ne portent que le numéro. 4 par ligne (limite GPChat), 10 au plus.
 */
function numberButtons(results, btn, perRow = 4) {
  const rows = [];
  results.slice(0, KEYCAPS.length).forEach((m, i) => {
    if (i % perRow === 0) rows.push([]);
    rows.at(-1).push(btn.callback(KEYCAPS[i], `m:${m.id}`));
  });
  return rows;
}

/** Ancienne présentation (un titre par bouton) : gardée pour compatibilité, les listes utilisent numberButtons. */
function pickButtons(results, btn) {
  return results.slice(0, 5).map((m) => [btn.callback(clip(`${m.title}${m.release_date ? ` (${year(m.release_date)})` : ''}`, 32), `m:${m.id}`)]);
}

/** Drapeau d'un code pays ISO (« CM » → 🇨🇲). */
const flag = (cc) => (/^[A-Z]{2}$/.test(cc || '') ? String.fromCodePoint(...[...cc].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65)) : '🌍');

/** Fiche film : texte brut (légende d'image, sans Markdown) + affiche + boutons. */
function movieCard(movie, omdb, lang, btn, country) {
  const crew = (movie.credits && movie.credits.crew) || [];
  const director = crew.filter((c) => c.job === 'Director').map((c) => c.name).slice(0, 2).join(', ');
  const cast = ((movie.credits && movie.credits.cast) || []).slice(0, 5).map((c) => c.name).join(', ');
  const genres = (movie.genres || []).map((g) => g.name).join(', ');
  const lines = [`🎬 ${movie.title}${movie.release_date ? ` (${year(movie.release_date)})` : ''}`];
  if (movie.tagline) lines.push(`« ${clip(movie.tagline, 120)} »`);
  const ratings = [];
  if (omdb && omdb.imdbRating) ratings.push(`IMDb ${omdb.imdbRating}/10`);
  if (omdb && omdb.rottenTomatoes) ratings.push(`🍅 ${omdb.rottenTomatoes}`);
  if (omdb && omdb.metascore) ratings.push(`Metacritic ${omdb.metascore}`);
  if (noteFiable(movie)) ratings.push(`TMDB ${note(movie.vote_average, lang)}/10`);
  if (ratings.length) lines.push(`⭐ ${ratings.join(' · ')}`);
  lines.push(`⏱️ ${hm(movie.runtime, lang)}${genres ? ` · ${genres}` : ''}`);
  if (director) lines.push(`🎥 ${t(lang, 'director')} : ${director}`);
  if (cast) lines.push(`👥 ${cast}`);
  if (omdb && omdb.awards) lines.push(`🏆 ${clip(omdb.awards, 110)}`);
  if (movie.overview) lines.push('', clip(movie.overview, 420));
  const rows = [
    [btn.callback(t(lang, 'btnWhere'), `w:${movie.id}`), btn.callback(t(lang, 'btnSimilar'), `s:${movie.id}`)],
    [btn.callback(t(lang, 'btnList'), `a:${movie.id}`)],
  ];
  const trailer = ((movie.videos && movie.videos.results) || []).find((v) => v.site === 'YouTube' && v.type === 'Trailer');
  if (trailer) rows[1].push(btn.link(t(lang, 'btnTrailer'), `https://www.youtube.com/watch?v=${trailer.key}`));
  return { caption: clip(lines.join('\n'), 1000), poster: Tmdb.poster(movie.poster_path), buttons: rows, country };
}

/** Fiche acteur / actrice. */
function personCard(person, lang, btn) {
  const credits = ((person.movie_credits && person.movie_credits.cast) || [])
    .filter((c) => c.title && c.vote_count > 200).sort((a, b) => b.popularity - a.popularity).slice(0, 6);
  const lines = [`🎭 ${person.name}`];
  if (person.birthday) lines.push(`🎂 ${t(lang, 'born')} : ${shortDate(person.birthday, lang).replace(/^\S+\s/, '')} ${year(person.birthday)}${person.place_of_birth ? ` — ${person.place_of_birth}` : ''}`);
  if (credits.length) lines.push('', `🎬 ${t(lang, 'knownFor')} :`, ...credits.map((c, i) => `${i + 1}. ${c.title}${c.release_date ? ` (${year(c.release_date)})` : ''}`));
  if (person.biography) lines.push('', clip(person.biography, 420));
  const rows = numberButtons(credits, btn, 3);
  return { caption: clip(lines.join('\n'), 1000), poster: Tmdb.poster(person.profile_path), buttons: rows };
}

const JOUR_MS = 24 * 60 * 60 * 1000;

// Pays sans calendrier de sorties dans TMDB : on s'appuie sur un pays de référence, annoncé comme tel.
// Afrique francophone (et Maghreb) → France ; ailleurs → États-Unis.
const FRANCOPHONES = new Set(['CM', 'CI', 'SN', 'BJ', 'TG', 'ML', 'BF', 'NE', 'GA', 'CG', 'CD', 'TD', 'CF', 'GN', 'MG', 'DJ', 'KM', 'MA', 'DZ', 'TN', 'MU', 'RW', 'BI', 'HT', 'RE', 'GP', 'MQ', 'GF', 'NC', 'PF']);
const referenceCountry = (cc) => (cc === 'FR' || FRANCOPHONES.has(cc) ? 'FR' : 'US');
const NOMS_PAYS = { fr: { FR: 'France', US: 'États-Unis' }, en: { FR: 'France', US: 'the United States' } };
const countryName = (cc, lang) => (NOMS_PAYS[lang] || NOMS_PAYS.fr)[cc] || cc;

const joursEntre = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / JOUR_MS);
// Un film sorti au cinéma il y a moins de 90 jours y est probablement encore (fenêtre courante avant le streaming).
const FENETRE_SALLE_JOURS = 90;

/**
 * Sortie au cinéma vue depuis un pays : dates « salle » du pays (types 2 et 3 de TMDB) si elles existent,
 * sinon date principale (mondiale) — beaucoup de pays (Cameroun, Sénégal…) n'ont pas de calendrier propre.
 * → { date, mondiale, etat: 'bientot' | 'en_salle' | 'ancien' } ou null.
 */
function cinemaRelease(movie, country, today) {
  const all = (movie.release_dates && movie.release_dates.results) || [];
  const salle = (cc) => ((all.find((r) => r.iso_3166_1 === cc) || {}).release_dates || [])
    .filter((d) => d.type === 2 || d.type === 3).map((d) => String(d.release_date).slice(0, 10)).sort();
  let source = country;
  let dates = salle(country);
  if (!dates.length) { source = referenceCountry(country); dates = source === country ? [] : salle(source); }
  const mondiale = !dates.length;
  if (mondiale) source = null;
  const date = mondiale ? (movie.release_date || null) : (dates.find((d) => d >= today) || dates.at(-1));
  if (!date) return null;
  const ecart = joursEntre(date, today); // > 0 : déjà sorti
  const etat = ecart <= 0 ? 'bientot' : ecart <= FENETRE_SALLE_JOURS ? 'en_salle' : 'ancien';
  return { date, mondiale, source, local: source === country, etat, dans: -ecart };
}

/** Ligne « 🎬 Au cinéma » de « Où voir », ou null si le film n'est plus en salle. */
function cinemaLine(rel, lang, country) {
  if (!rel || rel.etat === 'ancien') return null;
  const quand = rel.etat === 'bientot' && rel.dans <= 1 ? t(lang, rel.dans === 0 ? 'today' : 'tomorrow') : shortDate(rel.date, lang);
  const portee = rel.local ? '' : ` ${rel.mondiale ? t(lang, 'worldDate') : t(lang, 'refDate', { country: `${flag(rel.source)} ${countryName(rel.source, lang)}` })}`;
  return rel.etat === 'bientot'
    ? t(lang, 'cinemaSoon', { date: quand, scope: portee, days: rel.dans > 1 ? t(lang, 'inDays', { n: rel.dans }) : '' })
    : t(lang, 'cinemaNow', { date: quand, scope: portee });
}

/** « Où voir » : au cinéma (sortie à venir ou récente) puis plateformes de streaming du pays (JustWatch via TMDB). */
function providersText(movie, country, lang, today = new Date().toISOString().slice(0, 10), followed = []) {
  const p = movie['watch/providers'] && movie['watch/providers'].results && movie['watch/providers'].results[country];
  const label = `${flag(country)} ${country}`;
  const head = t(lang, 'whereTitle', { title: movie.title, country: label });
  const rel = cinemaRelease(movie, country, today);
  const cinema = cinemaLine(rel, lang, label);
  const part = (name, arr) => (arr && arr.length ? `**${name}** : ${arr.map((x) => x.provider_name).join(', ')}` : null);
  const body = p ? [part(t(lang, 'stream'), p.flatrate), part(t(lang, 'free'), p.free || p.ads), part(t(lang, 'rent'), p.rent), part(t(lang, 'buy'), p.buy)].filter(Boolean) : [];
  const blocks = [head];
  if (cinema) blocks.push(cinema);
  // Le lien des offres (long) est proposé en bouton par le gestionnaire, pas dans le texte.
  if (body.length) blocks.push(`📺 ${t(lang, 'streamingIn', { country: label })}\n${body.join('\n')}`);
  else if (rel && rel.etat !== 'ancien') blocks.push(t(lang, 'notYetStreaming'));
  else blocks.push(t(lang, 'whereNone', { country: label }) + (followed.length ? `\n_${t(lang, 'followedIn', { list: followed.slice(0, 5).join(', ') })}_` : ''));
  return blocks.join('\n\n');
}

function compareText(a, b, oa, ob, lang) {
  const v = (x) => (x == null || x === '' ? '—' : x);
  const rate = (m, o) => (o && o.imdbRating ? `${o.imdbRating} (IMDb)` : noteFiable(m) ? `${note(m.vote_average, lang)} (TMDB)` : '—');
  return [
    t(lang, 'compareTitle', { a: a.title, b: b.title }), '',
    `**${t(lang, 'cmpRating')}** : ${rate(a, oa)}  |  ${rate(b, ob)}`,
    `**${t(lang, 'cmpYear')}** : ${v(year(a.release_date))}  |  ${v(year(b.release_date))}`,
    `**${t(lang, 'cmpRuntime')}** : ${v(a.runtime)} ${t(lang, 'minutes')}  |  ${v(b.runtime)} ${t(lang, 'minutes')}`,
    `**${t(lang, 'genres')}** : ${(a.genres || []).map((g) => g.name).join(', ') || '—'}  |  ${(b.genres || []).map((g) => g.name).join(', ') || '—'}`,
  ].join('\n');
}

/** Indice de quiz : le synopsis dont le titre est masqué. */
function maskTitle(overview, title) {
  const words = norm(title).split(/[^a-z0-9]+/).filter((w) => w.length > 2);
  let out = String(overview || '');
  for (const w of words) out = out.replace(new RegExp(`\\b${w}\\b`, 'gi'), '█████');
  return clip(out, 380);
}

module.exports = { referenceCountry, countryName, cinemaRelease, cinemaLine, genreName, GENRES, genreId, genreList, listLine, upcomingLine, shortDate, numberButtons, flag, note, noteFiable, pickButtons, movieCard, personCard, providersText, compareText, maskTitle, clip, norm, year };
