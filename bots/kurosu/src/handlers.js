'use strict';
const { t } = require('./i18n');
const F = require('./format');
const { Tmdb } = require('./tmdb');
const E = require('./envies');
const Q = require('./quiz');

const JOUR = 24 * 60 * 60 * 1000;
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
// Pays proposés quand le bot a besoin du pays (sorties, streaming) : public francophone d'abord.
const PAYS_SUGGERES = ['FR', 'CM', 'BE', 'CH', 'CA', 'CI', 'SN', 'US'];

const COMMANDS = {
  start: 'start', aide: 'help', help: 'help',
  film: 'movie', movie: 'movie', acteur: 'person', actrice: 'person', actor: 'person', actress: 'person',
  tendances: 'trending', trending: 'trending', bientot: 'upcoming', upcoming: 'upcoming',
  hasard: 'random', random: 'random', ou_voir: 'where', where: 'where', similaires: 'similar', similar: 'similar',
  comparer: 'compare', compare: 'compare', liste: 'list', list: 'list', ajouter: 'add', add: 'add', retirer: 'remove', remove: 'remove',
  envie: 'mood', envies: 'mood', mood: 'mood', moods: 'mood',
  quiz: 'quiz', langue: 'lang', lang: 'lang', pays: 'country', country: 'country', apropos: 'about', about: 'about',
};

/** « /film@bot_aTYUTzr Dune » → { name: 'movie', arg: 'Dune' } ; texte libre → { name: 'movie', arg: texte }. */
function parseCommand(text) {
  const s = String(text || '').trim();
  if (!s) return null;
  if (!s.startsWith('/')) return { name: 'free', arg: s };
  const m = /^\/([a-zA-Z_]+)(?:@\w+)?\s*([\s\S]*)$/.exec(s);
  if (!m) return null;
  return { name: COMMANDS[m[1].toLowerCase()] || 'unknown', arg: m[2].trim() };
}

function createHandler({ bot, tmdb, omdb, store, button, random = Math.random, now = Date.now, log = { error() {}, warn() {}, debug() {} } }) {
  const quizzes = new Map(); // qid -> { correct, title, expires }

  const target = (c) => (c.groupId ? { groupId: c.groupId } : { to: c.to });
  const prefsOf = (userId) => store.user(userId);
  const L = (userId) => prefsOf(userId).lang;

  async function say(c, text, opts = {}) {
    if (c.groupId) return bot.sendGroupMessage(c.groupId, text, { markdown: true, ...opts });
    return bot.sendMessage(c.to, text, { markdown: true, ...opts });
  }
  async function card(c, k) {
    if (k.poster) {
      try { return await bot.send({ ...target(c), type: 'image', fileUrl: k.poster, caption: k.caption, buttons: k.buttons }); } catch { /* affiche refusée : repli texte */ }
    }
    return say(c, k.caption, { markdown: false, buttons: k.buttons });
  }

  async function findMovie(query, lang) {
    const results = await tmdb.searchMovie(query, lang === 'en' ? 'en-US' : 'fr-FR');
    return results;
  }
  const loc = (lang) => (lang === 'en' ? 'en-US' : 'fr-FR');

  async function showMovie(c, id, userId) {
    const lang = L(userId);
    const movie = await tmdb.movie(id, loc(lang));
    const omdb_ = omdb ? await omdb.byImdbId(movie.external_ids && movie.external_ids.imdb_id) : null;
    return card(c, F.movieCard(movie, omdb_, lang, button, prefsOf(userId).country));
  }

  async function searchAndShow(c, userId, query) {
    const lang = L(userId);
    if (!query) return say(c, t(lang, 'askTitle'));
    const results = await findMovie(query, lang);
    if (!results.length) return say(c, t(lang, 'noResult', { q: query }));
    const exact = results.filter((r) => F.norm(r.title) === F.norm(query));
    if (results.length === 1 || exact.length === 1) return showMovie(c, (exact[0] || results[0]).id, userId);
    const list = results.slice(0, 8);
    return say(c, listMessage(lang, t(lang, 'pick', { q: query }), list), { buttons: F.numberButtons(list, button) });
  }

  const quickButtons = (lang) => [
    [button.callback(t(lang, 'btnMoods'), 'x:mood')],
    [button.callback(t(lang, 'btnTrending'), 'x:trending'), button.callback(t(lang, 'btnRandom'), 'x:random')],
    [button.callback(t(lang, 'btnQuiz'), 'x:quiz'), button.callback(t(lang, 'btnMyList'), 'x:list')],
  ];

  const listMessage = (lang, head, movies, line = F.listLine) => `${head}\n\n${movies.slice(0, 10).map((m, i) => line(m, i, lang)).join('\n')}`;

  async function commands(c, userId, cmd) {
    const u = prefsOf(userId);
    const lang = u.lang;
    switch (cmd.name) {
      case 'start': return say(c, t(lang, 'welcome'), { buttons: quickButtons(lang) });
      case 'help': return say(c, t(lang, 'help'), { buttons: quickButtons(lang) });
      case 'about': return say(c, t(lang, 'about'), { markdown: false });
      case 'free':
      case 'movie': return searchAndShow(c, userId, cmd.arg);
      case 'person': {
        if (!cmd.arg) return say(c, t(lang, 'askPerson'));
        const found = await tmdb.searchPerson(cmd.arg, loc(lang));
        if (!found.length) return say(c, t(lang, 'noResult', { q: cmd.arg }));
        const person = await tmdb.person(found[0].id, loc(lang));
        return card(c, F.personCard(person, lang, button));
      }
      case 'trending': {
        const list = (await tmdb.trending(loc(lang))).slice(0, 10);
        return say(c, listMessage(lang, t(lang, 'trending'), list), { buttons: F.numberButtons(list, button) });
      }
      case 'upcoming': return sendUpcoming(c, userId);
      case 'random': {
        let genre = null;
        if (cmd.arg) {
          genre = F.genreId(cmd.arg);
          if (genre == null) return say(c, t(lang, 'unknownGenre', { list: F.genreList().join(', ') }));
        }
        const pool = await tmdb.discover({ language: loc(lang), with_genres: genre || undefined, 'vote_count.gte': 300, page: 1 + Math.floor(random() * 5) });
        if (!pool.length) return say(c, t(lang, 'noResult', { q: cmd.arg || '…' }));
        const pick = pool[Math.floor(random() * pool.length)];
        await say(c, t(lang, 'randomPick'));
        return showMovie(c, pick.id, userId);
      }
      case 'where': {
        if (!cmd.arg) return say(c, t(lang, 'askTitle'));
        const [first] = await findMovie(cmd.arg, lang);
        if (!first) return say(c, t(lang, 'noResult', { q: cmd.arg }));
        if (!u.countryChosen) return askCountry(c, lang, `w${first.id}`);
        return sendWhere(c, userId, first.id);
      }
      case 'similar': {
        if (!cmd.arg) return say(c, t(lang, 'askTitle'));
        const [first] = await findMovie(cmd.arg, lang);
        if (!first) return say(c, t(lang, 'noResult', { q: cmd.arg }));
        return sendSimilar(c, userId, first.id, first.title);
      }
      case 'compare': {
        const [a, b] = cmd.arg.split('|').map((x) => x.trim());
        if (!a || !b) return say(c, t(lang, 'askCompare'));
        const [ra, rb] = await Promise.all([findMovie(a, lang), findMovie(b, lang)]);
        if (!ra[0]) return say(c, t(lang, 'noResult', { q: a }));
        if (!rb[0]) return say(c, t(lang, 'noResult', { q: b }));
        const [ma, mb] = await Promise.all([tmdb.movie(ra[0].id, loc(lang)), tmdb.movie(rb[0].id, loc(lang))]);
        const [oa, ob] = omdb ? await Promise.all([omdb.byImdbId(ma.external_ids && ma.external_ids.imdb_id), omdb.byImdbId(mb.external_ids && mb.external_ids.imdb_id)]) : [null, null];
        return say(c, F.compareText(ma, mb, oa, ob, lang));
      }
      case 'list': return showList(c, userId);
      case 'add': {
        if (!cmd.arg) return say(c, t(lang, 'askTitle'));
        const [first] = await findMovie(cmd.arg, lang);
        if (!first) return say(c, t(lang, 'noResult', { q: cmd.arg }));
        return addToList(c, userId, first);
      }
      case 'remove': {
        const n = Number.parseInt(cmd.arg, 10);
        if (!Number.isInteger(n) || n < 1 || n > u.watchlist.length) return say(c, t(lang, 'badIndex'));
        const [gone] = u.watchlist.splice(n - 1, 1);
        store.save();
        return say(c, t(lang, 'removed', { title: gone.title }));
      }
      case 'mood': {
        if (!cmd.arg) return say(c, t(lang, 'moodsMenu'), { buttons: E.boutonsEnvies(lang, button) });
        const e = E.trouverEnvie(cmd.arg);
        if (!e) return say(c, t(lang, 'moodUnknown', { q: cmd.arg }), { buttons: E.boutonsEnvies(lang, button) });
        return showMood(c, userId, e, 1, E.triParDefaut(e));
      }
      case 'quiz': {
        if (cmd.arg && cmd.arg.trim().toLowerCase() === 'score') return say(c, quizScoreText(lang, quizStats(u)), { buttons: [[button.callback(t(lang, 'quizNext'), 'qn:0')]] });
        const theme = quizTheme(cmd.arg);
        if (cmd.arg && !theme) return say(c, t(lang, 'quizBadTheme', { list: F.genreList().slice(0, 8).join(', ') }));
        return startQuiz(c, userId, theme);
      }
      case 'lang': {
        const v = cmd.arg.toLowerCase();
        if (v !== 'fr' && v !== 'en') return say(c, t(lang, 'langBad'));
        u.lang = v; store.save();
        return say(c, t(v, 'langSet'));
      }
      case 'country': {
        if (!cmd.arg) return askCountry(c, lang, '');
        const v = cmd.arg.toUpperCase();
        if (!/^[A-Z]{2}$/.test(v)) return say(c, t(lang, 'countryBad'));
        u.country = v; u.countryChosen = true; store.save();
        return say(c, t(lang, 'countrySet', { country: `${F.flag(v)} ${v}` }));
      }
      default: return say(c, t(lang, 'unknownCmd'));
    }
  }

  async function sendWhere(c, userId, id) {
    const lang = L(userId);
    const country = prefsOf(userId).country;
    const movie = await tmdb.movie(id, loc(lang));
    const p = movie['watch/providers'] && movie['watch/providers'].results && movie['watch/providers'].results[country];
    // Aucune offre : rappeler les plateformes suivies dans le pays aide à comprendre (ex. Disney+ absent au Cameroun).
    const followed = p || !tmdb.regionProviders ? [] : await tmdb.regionProviders(country)
      .then((l) => l.map((x) => x.provider_name).filter((n) => !/justwatch/i.test(n))).catch(() => []);
    const rows = [[countryButton(lang, country, `w${id}`)]];
    if (p && p.link && /^https:\/\//.test(p.link)) rows.unshift([button.link(t(lang, 'btnOffers'), p.link)]);
    return say(c, F.providersText(movie, country, lang, isoDay(now()), followed), { buttons: rows });
  }
  async function sendSimilar(c, userId, id, title) {
    const lang = L(userId);
    const list = (await tmdb.similar(id, loc(lang))).slice(0, 8);
    if (!list.length) return say(c, t(lang, 'noResult', { q: title }));
    return say(c, listMessage(lang, t(lang, 'similarTo', { title }), list), { buttons: F.numberButtons(list, button) });
  }

  // ——— Pays : demandé une fois, avec des suggestions, quand une réponse en dépend ———
  const countryButton = (lang, country, then) => button.callback(t(lang, 'btnCountry', { country: `${F.flag(country)} ${country}` }), `c:_:${then}`);

  /** « Dans quel pays es-tu ? » + 8 pays en boutons (2 par ligne) ; `then` = action à reprendre après le choix. */
  function askCountry(c, lang, then) {
    const names = t(lang, 'countryNames');
    const rows = [];
    PAYS_SUGGERES.forEach((cc, i) => {
      if (i % 2 === 0) rows.push([]);
      rows.at(-1).push(button.callback(`${F.flag(cc)} ${names[cc] || cc}`, `c:${cc}:${then}`));
    });
    return say(c, t(lang, 'askCountry'), { buttons: rows });
  }

  /** Date de sortie au cinéma dans le pays (types 2 et 3 de TMDB), à partir d'aujourd'hui ; repli : date principale. */
  async function regionalDate(movie, country, today) {
    try {
      const all = await tmdb.releaseDates(movie.id);
      const mine = (all.find((r) => r.iso_3166_1 === country) || {}).release_dates || [];
      const dates = mine.filter((d) => d.type === 2 || d.type === 3).map((d) => String(d.release_date).slice(0, 10)).filter((d) => d >= today).sort();
      if (dates.length) return dates[0];
    } catch { /* dates indisponibles : repli sur la date principale */ }
    return movie.release_date && movie.release_date >= today ? movie.release_date : null;
  }

  /** Sorties au cinéma d'un pays sur 45 jours (populaires d'abord), datées dans ce pays, sans les ressorties. */
  async function cinemaCalendar(lang, country, today) {
    const pool = await tmdb.discover({
      language: loc(lang), region: country, with_release_type: '2|3',
      'release_date.gte': today, 'release_date.lte': isoDay(now() + 45 * JOUR), sort_by: 'popularity.desc',
    });
    // Une ressortie (film sorti il y a plus d'un an) n'est pas une « prochaine sortie ».
    const recent = pool.filter((m) => !m.release_date || m.release_date >= isoDay(now() - 365 * JOUR)).slice(0, 12);
    const dated = await Promise.all(recent.map(async (m) => ({ ...m, sortie: await regionalDate(m, country, today) })));
    return dated.filter((m) => m.sortie);
  }

  /**
   * Prochaines sorties au cinéma dans le pays de l'utilisateur, triées par date.
   * Pays sans calendrier dans TMDB (Cameroun, Sénégal…) : calendrier d'un pays de référence (France pour
   * l'Afrique francophone, sinon États-Unis), annoncé clairement.
   */
  async function sendUpcoming(c, userId) {
    const u = prefsOf(userId);
    const lang = u.lang;
    if (!u.countryChosen) return askCountry(c, lang, 'b');
    const today = isoDay(now());
    let list = await cinemaCalendar(lang, u.country, today);
    const ref = F.referenceCountry(u.country);
    const useRef = !list.length && ref !== u.country;
    if (useRef) list = await cinemaCalendar(lang, ref, today);
    const tomorrow = isoDay(now() + JOUR);
    list = list.sort((a, b) => a.sortie.localeCompare(b.sortie)).slice(0, 10)
      .map((m) => ({ ...m, sortieLabel: m.sortie === today ? t(lang, 'today') : m.sortie === tomorrow ? t(lang, 'tomorrow') : null }));
    const label = `${F.flag(u.country)} ${u.country}`;
    const refLabel = `${F.flag(ref)} ${F.countryName(ref, lang)}`;
    const head = useRef
      ? `${t(lang, 'upcomingRef', { country: refLabel })}\n_${t(lang, 'refNote', { country: label, ref: refLabel })}_`
      : t(lang, 'upcoming', { country: label });
    const change = [countryButton(lang, u.country, 'b')];
    if (!list.length) return say(c, `${head}\n\n${t(lang, 'upcomingNone')}`, { buttons: [change] });
    return say(c, listMessage(lang, head, list, F.upcomingLine), { buttons: [...F.numberButtons(list, button), change] });
  }
  /**
   * Une envie : 8 films (sans animation japonaise, voir envies.js), numérotés, avec
   * 1️⃣…8️⃣ pour ouvrir une fiche, deux tris pour affiner (populaires / mieux notés / récents),
   * « Autres idées » (page suivante) et « Autres envies ».
   */
  async function showMood(c, userId, e, page, tri) {
    const lang = L(userId);
    const params = E.parametresDiscover(e, { language: loc(lang), page, tri, aujourdhui: isoDay(now()) });
    const list = (await tmdb.discover(params)).filter((m) => !E.estUnAnime(m)).slice(0, 8);
    if (!list.length) return say(c, t(lang, 'noResult', { q: E.nom(e, lang) }));
    const head = `**${E.libelle(e, lang)}** · ${t(lang, `tri_${tri}`)}${page > 1 ? ` · ${t(lang, 'page', { n: page })}` : ''}\n_${E.phrase(e, lang)}_`;
    return say(c, listMessage(lang, head, list), {
      buttons: [
        ...F.numberButtons(list, button),
        E.TRIS.filter((x) => x !== tri).map((x) => button.callback(t(lang, `btnTri_${x}`), `e:${e.cle}:1:${x}`)),
        [button.callback(t(lang, 'btnMoreIdeas'), `e:${e.cle}:${E.pageSuivante(page)}:${tri}`), button.callback(t(lang, 'btnOtherMoods'), 'e:menu')],
      ],
    });
  }

  async function showList(c, userId) {
    const u = prefsOf(userId);
    if (!u.watchlist.length) return say(c, t(u.lang, 'listEmpty'));
    const lines = u.watchlist.slice(0, 30).map((m, i) => `${i + 1}. ${m.title}${m.year ? ` (${m.year})` : ''}`);
    return say(c, `${t(u.lang, 'listTitle')}\n\n${lines.join('\n')}`);
  }
  async function addToList(c, userId, movie) {
    const u = prefsOf(userId);
    if (u.watchlist.some((m) => m.id === movie.id)) return say(c, t(u.lang, 'alreadyIn', { title: movie.title }));
    if (u.watchlist.length >= 100) u.watchlist.shift();
    u.watchlist.push({ id: movie.id, title: movie.title, year: F.year(movie.release_date) });
    store.save();
    return say(c, t(u.lang, 'added', { title: movie.title }));
  }

  // ——— Quiz ———
  const QUIZ_TTL = 15 * 60 * 1000;
  const RECENTS_MAX = 40; // films déjà posés à ne pas reposer tout de suite
  const quizStats = (u) => {
    u.quizWins = u.quizWins || 0; u.quizPlayed = u.quizPlayed || 0; u.quizStreak = u.quizStreak || 0; u.quizBest = u.quizBest || 0;
    u.quizRecent = u.quizRecent || [];
    return u;
  };
  const niveauLabel = (lang, n) => `${Q.NIVEAUX[n].emoji} ${t(lang, `quizLevel_${n}`)}`;

  const quizScoreText = (lang, u) => `📊 ${t(lang, 'quizScore', { wins: u.quizWins, played: u.quizPlayed, streak: u.quizStreak, best: u.quizBest })}`;

  /** Thème facultatif : une envie (« frissons ») ou un genre (« comédie ») → identifiant de genre TMDB. */
  function quizTheme(arg) {
    if (!arg) return null;
    const e = E.trouverEnvie(arg);
    if (e && e.genre) return e.genre;
    return F.genreId(arg);
  }

  /** Choix du niveau (demandé au premier quiz, modifiable) ; `theme` = genre à garder pour la suite. */
  function askQuizLevel(c, lang, theme) {
    const rows = Object.keys(Q.NIVEAUX).map((n) => [button.callback(niveauLabel(lang, n), `ql:${n}:${theme || 0}`)]);
    return say(c, t(lang, 'quizAskLevel'), { buttons: rows });
  }

  /** Texte de la question (Markdown pour un message texte, brut pour une légende d'image). */
  function quizText(lang, q, u, md) {
    const b = (x) => (md ? `**${x}**` : x);
    const head = [`🎯 ${b(t(lang, 'quizTitle'))} · ${niveauLabel(lang, q.niveau)}`];
    if (u.quizStreak >= 2) head.push(`🔥 ${u.quizStreak}`);
    const lines = [head.join(' · '), ''];
    const r = q.reponse;
    if (q.type === 'synopsis') {
      lines.push(b(t(lang, 'quizAskSynopsis')), `« ${F.clip(Q.masquer(r.overview, r.title, r.original_title), 360)} »`);
      lines.push(`📅 ${F.year(r.release_date)}`); // le genre désignait trop souvent la réponse parmi les choix
    } else if (q.type === 'image') {
      lines.push(b(t(lang, 'quizAskImage'))); // l'image suffit comme indice
    } else {
      lines.push(b(t(lang, 'quizAskYear', { title: r.title })));
    }
    lines.push('', ...q.options.map((o, i) => `${Q.LETTRES[i]}. ${o.label}`));
    return lines.join('\n');
  }

  async function startQuiz(c, userId, theme) {
    const u = quizStats(prefsOf(userId));
    const lang = u.lang;
    if (!u.quizLevel) return askQuizLevel(c, lang, theme);
    const genre = Number(theme) || null;
    let q = null;
    for (let essai = 0; essai < 3 && !q; essai += 1) {
      const pool = await tmdb.discover(Q.parametresPool(u.quizLevel, { language: loc(lang), rng: random, genre }));
      q = Q.construireQuestion(pool, { rng: random, exclure: u.quizRecent, anneeMax: new Date(now()).getUTCFullYear() });
    }
    if (!q) return say(c, t(lang, 'error'));
    q.niveau = u.quizLevel;
    const qid = Math.floor(random() * 1e8).toString(36);
    for (const [k, v] of quizzes) if (v.expires < now()) quizzes.delete(k);
    const rows = [
      Q.LETTRES.map((l, i) => button.callback(l, `q:${qid}:${i}`)),
      [button.callback(t(lang, 'quizSkip'), `q:${qid}:s`), button.callback(t(lang, 'quizLevelBtn'), `ql:_:${genre || 0}`)],
    ];
    if (q.type === 'image') {
      try {
        await bot.send({ ...target(c), type: 'image', fileUrl: Tmdb.poster(q.reponse.backdrop_path, 'w780'), caption: quizText(lang, q, u, false), buttons: rows });
        quizzes.set(qid, { ...q, genre, image: true, expires: now() + QUIZ_TTL });
        return undefined;
      } catch { q.type = 'synopsis'; if (!(q.reponse.overview && q.reponse.overview.length > 60)) return say(c, t(lang, 'error')); }
    }
    quizzes.set(qid, { ...q, genre, image: false, expires: now() + QUIZ_TTL });
    return say(c, quizText(lang, q, u, true), { buttons: rows });
  }

  async function answerQuiz(c, userId, qid, choice, msgId) {
    const lang = L(userId);
    const q = quizzes.get(qid);
    if (!q || q.expires < now()) return say(c, t(lang, 'quizExpired'), { buttons: [[button.callback(t(lang, 'quizNext'), 'qn:0')]] });
    quizzes.delete(qid); // une seule réponse par question (en groupe : la première)
    const u = quizStats(prefsOf(userId));
    const skipped = choice === 's';
    const ok = !skipped && Number(choice) === q.correct;
    u.quizPlayed += 1;
    if (ok) { u.quizWins += 1; u.quizStreak += 1; u.quizBest = Math.max(u.quizBest, u.quizStreak); } else u.quizStreak = 0;
    u.quizRecent = [...u.quizRecent, q.reponse.id].slice(-RECENTS_MAX);
    store.save();
    const r = q.reponse;
    const md = !q.image;
    const b = (x) => (md ? `**${x}**` : x);
    const good = `${Q.LETTRES[q.correct]}. ${q.options[q.correct].label}`;
    const detail = [`${r.title} (${F.year(r.release_date)})`, F.noteFiable(r) ? `⭐ ${F.note(r.vote_average, lang)}` : null].filter(Boolean).join(' · ');
    let verdict;
    if (ok) verdict = `✅ ${b(t(lang, 'quizRight'))} ${t(lang, 'quizItWas')} ${b(detail)}`;
    else if (skipped) verdict = `⏭️ ${t(lang, 'quizSkipped', { answer: b(good) })}`;
    else verdict = `❌ ${t(lang, 'quizWrong', { mine: Q.LETTRES[Number(choice)] || '?', answer: b(good) })}`;
    if (!ok && q.type === 'annee') verdict += ` · ${detail}`; // l'année seule ne dit pas tout : rappeler le film
    const score = t(lang, 'quizScore', { wins: u.quizWins, played: u.quizPlayed, streak: u.quizStreak, best: u.quizBest });
    const text = `${quizText(lang, q, { quizStreak: 0 }, md)}\n\n${verdict}\n📊 ${score}`;
    const buttons = [[button.callback(t(lang, 'quizNext'), `qn:${q.genre || 0}`), button.callback(t(lang, 'quizCard'), `m:${r.id}`)]];
    const patch = q.image ? { caption: F.clip(text, 1024), buttons } : { content: text, parseMode: 'markdown', buttons };
    try {
      await bot.editMessage(target(c), msgId, patch);
    } catch {
      // parseMode refusé à l'édition, ou message trop ancien : on retente sans, puis on envoie un nouveau message
      try { await bot.editMessage(target(c), msgId, q.image ? patch : { content: text, buttons }); } catch { await say(c, `${verdict}\n📊 ${score}`, { buttons }); }
    }
    return undefined;
  }

  async function callback(c, userId, data, msgId) {
    const lang = L(userId);
    const [kind, a, b, d] = String(data || '').split(':');
    if (kind === 'm') return showMovie(c, a, userId);
    if (kind === 'w') {
      if (!prefsOf(userId).countryChosen) return askCountry(c, lang, `w${a}`);
      return sendWhere(c, userId, a);
    }
    if (kind === 'c') {
      if (a === '_') return askCountry(c, lang, b || '');
      if (!/^[A-Z]{2}$/.test(a || '')) return undefined;
      const u = prefsOf(userId);
      u.country = a; u.countryChosen = true; store.save();
      if (b === 'b') return sendUpcoming(c, userId);
      if (/^w\d+$/.test(b || '')) return sendWhere(c, userId, b.slice(1));
      return say(c, t(lang, 'countrySet', { country: `${F.flag(a)} ${a}` }));
    }
    if (kind === 's') return sendSimilar(c, userId, a, '');
    if (kind === 'a') {
      const movie = await tmdb.movie(a, loc(lang));
      return addToList(c, userId, movie);
    }
    if (kind === 'q') return answerQuiz(c, userId, a, b, msgId);
    if (kind === 'qn') return startQuiz(c, userId, Number(a) || null);
    if (kind === 'ql') {
      if (a === '_') return askQuizLevel(c, lang, Number(b) || null);
      if (!Q.NIVEAUX[a]) return undefined;
      const u = prefsOf(userId);
      u.quizLevel = a; store.save();
      return startQuiz(c, userId, Number(b) || null);
    }
    if (kind === 'e') {
      if (a === 'menu') return say(c, t(lang, 'moodsMenu'), { buttons: E.boutonsEnvies(lang, button) });
      const e = E.envie(a);
      if (!e) return undefined; // envie retirée depuis l'envoi du message : on ignore
      const page = Number.parseInt(b, 10);
      return showMood(c, userId, e, Number.isInteger(page) && page >= 1 && page <= E.PAGES_MAX ? page : 1, E.triValide(d, e));
    }
    if (kind === 'x' && ['mood', 'trending', 'random', 'quiz', 'list'].includes(a)) return commands(c, userId, { name: a, arg: '' });
    return undefined;
  }

  // Journal de debug : type et nom de commande seulement (jamais le texte libre ni l'identifiant de l'utilisateur).
  function trace(kind, cmd, d) {
    if (log.debug) log.debug(kind, { msgType: d.type, cmd: cmd ? cmd.name : null });
  }

  /** Point d'entrée : une mise à jour GPChat (polling ou webhook). */
  async function handle(update) {
    const d = update.data || {};
    const userId = d.from;
    if (!userId) return;
    let c;
    try {
      if (update.type === 'message.received') {
        c = { to: d.chatId || d.from };
        const cmd = parseCommand(d.textMsg);
        trace('message', cmd, d);
        if (!cmd || d.type !== 'text') return;
        bot.sendChatAction(c.to, 'typing', 3).catch(() => {}); // non attendu : l'appel ne rend la main qu'à la fin de l'animation
        await commands(c, userId, cmd);
      } else if (update.type === 'group_message.received') {
        c = { groupId: d.groupId };
        const cmd = parseCommand(d.textMsg);
        trace('groupe', cmd, d);
        // En groupe, le bot ne répond qu'aux commandes ou quand on le mentionne (jamais à toute conversation).
        if (!cmd || d.type !== 'text' || (cmd.name === 'free' && !d.isMentioned)) return;
        await commands(c, userId, cmd);
      } else if (update.type === 'callback.received') {
        c = d.groupId ? { groupId: d.groupId } : { to: d.chatId || d.from };
        if (log.debug) log.debug('bouton', { data: String(d.data || '').slice(0, 64) });
        await callback(c, userId, d.data, d.msgId);
      }
    } catch (e) {
      if (c) await say(c, t(L(userId), 'error'), { markdown: false }).catch(() => {});
      log.error('échec de traitement', { type: update.type, error: e && e.message, status: e && e.status });
    }
  }

  return { handle, parseCommand };
}

module.exports = { createHandler, parseCommand, COMMANDS, Tmdb };
