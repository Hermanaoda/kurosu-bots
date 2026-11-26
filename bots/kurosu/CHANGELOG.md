# Changelog — Kurosu

Format : [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/) · versionnage : [SemVer](https://semver.org/lang/fr/) · politique : [docs/VERSIONING.md](../../docs/VERSIONING.md)

## [Non publié]

### Ajouté
- Bot dérivé de Ciné Club (`bots/cinema`, version 1.2.0) : toutes ses commandes sont conservées.
- `/envie` (`/mood`) : les envies de Kurosu (😂 Rigoler, 💕 Romance, 😱 Frissons, 🔥 Adrénaline, 😢 Émotion, 🤯 Cerveau retourné, 🕵️ Enquête, 🌌 Évasion, ☕ Doux, ⏱ J'ai 2 h), avec un menu de boutons, `/envie rigoler` en direct, et « 🔀 Autres idées » pour parcourir les 5 premières pages. Mêmes filtres TMDB que Kurosu, sans IA ; l'animation japonaise est écartée (elle relève du catalogue anime).
- Bouton « 🎭 Une envie ? » dans l'accueil et l'aide.
- Envies : tri à choisir en un bouton (🔥 Populaires, 🏆 Mieux notés, 🆕 Récents), rappelé dans l'en-tête avec la page.
- Pays demandé la première fois qu'une réponse en dépend (sorties, streaming), avec 8 pays suggérés en boutons ; bouton « 🌍 Pays : … · changer » ; `/pays` sans code ouvre les suggestions.
- **Quiz refait** : 3 types de questions qui alternent (synopsis au titre masqué, image du film, année de sortie) ; 3 niveaux (🍿 Facile, 🎬 Normal, 🎓 Cinéphile) demandés au premier quiz et modifiables ; réponses A/B/C/D sur une ligne avec les titres complets dans le texte ; leurres du même genre ; correction dans le message (titre, année, note) ; score détaillé (bonnes réponses, série 🔥, record) ; « ⏭️ Passer » ; films déjà posés évités ; quiz à thème (`/quiz frissons`, `/quiz comédie`) ; `/quiz score`.

### Modifié
- Listes pensées pour le téléphone : boutons numérotés 1️⃣…🔟 (4 par ligne) au lieu de titres coupés ; le titre complet reste dans le texte. Recherche ambiguë, tendances, similaires, envies et fiches d'acteur.
- `/bientot` : sorties au cinéma **dans le pays de l'utilisateur**, avec la date (« ven. 18 déc. », « demain »), triées par date sur 45 jours ; les ressorties de vieux films sont exclues.
- Notes : masquées sous 50 votes (films pas encore sortis), décimale à la française (7,9).
- « Où voir » indique aussi le **cinéma** : sortie à venir (« Sortie au cinéma : mer. 16 déc. · dans 20 j ») ou récente (« probablement encore en salle ») ; « Pas encore disponible en streaming » au lieu de « aucune offre » ; lien des offres en bouton ; sans offre, rappel des plateformes suivies dans le pays. Plus de conseil trompeur de changer de pays.
- Pays sans calendrier de sorties dans TMDB (Cameroun, Sénégal…) : `/bientot` et « Où voir » utilisent le calendrier d'un pays de référence (France pour l'Afrique francophone, sinon États-Unis), annoncé clairement.
- Journal de debug des événements (type, commande, bouton ; jamais le texte libre ni l'identifiant).
