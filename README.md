# Confluence Trading

App web d'analyse technique en journalier pour BTC, MSTR et ASST, avec tracés automatiques et alertes push quand plusieurs signaux convergent.

- `app/` : app web installable (GitHub Pages). `config.js` contient l'adresse du script Google ; vide = mode démo.
- Données : BTC sur Coinbase (API publique sans clé, Yahoo en secours), MSTR et ASST sur Yahoo Finance.
- `script/` : script Google (Code.gs, engine.gs, appsscript.json). `engine.gs` est une copie exacte de `app/engine.js` : à recopier à chaque modification du moteur.

## Signaux (17, 18 pour les actions)
Tendance : MM50/MM200, golden/death cross, Ichimoku, SuperTrend, ADX/DMI · Momentum : MACD, RSI 30/70, Stoch RSI · Volume : OBV, séance à fort volume · Structure : supports/résistances, lignes de tendance, Fibonacci, plus haut/bas 20 séances · Retournement : divergence RSI, Bollinger, figures de bougies · Force relative face au BTC (MSTR, ASST).
Un signal reste actif 3 séances. Alerte quand au moins 6 signaux vont dans le même sens, venant d au moins 3 familles, avec 2 contraires au plus. Pas de nouvelle alerte dans le même sens avant 10 séances. Réglages en tête de `engine.js` (RADAR_DEFAULTS).

## Mise en route
1. Script Google : créer un projet, coller les 3 fichiers, exécuter `setup()` (autorisations, déclencheur quotidien vers 7 h, sujet ntfy affiché dans le journal), puis Déployer > Application Web (moi / tout le monde).
2. Mettre l'adresse du déploiement dans `app/config.js`, et l'adresse de l'app dans `APP_URL` (Code.gs).
3. Publier `app/` sur GitHub Pages.
4. Téléphone : app ntfy (gratuite), s'abonner au sujet affiché par `setup()`. Ce sujet fait office de mot de passe : ne pas le partager.
