# Jarvis — assistant de bord

Appli web (HTML/JS, aucun serveur) : voix, cerveau Claude, lecture OBD Bluetooth, affichage sur l'écran de la voiture via un boîtier CarPlay Android (Ottocast).

Design : combiné d'instruments façon course en relief (cadrans inclinés, sol en perspective, jauge turbo centrale, label « JARVIS RACE » modifiable), dessiné sur une surface 1280×720 mise à l'échelle de l'écran. En bas au centre, le noyau 3D de Jarvis (sphère de particules) : on le touche pour parler ; il respire en veille, s'ouvre quand il écoute, tourbillonne en orange quand il réfléchit et vibre quand il parle.

## Fichiers
- `index.html` : la page
- `style.css` : le style (écran voiture paysage, iPad, téléphone)
- `app.js` : voix (reconnaissance + synthèse), appels à Claude en streaming, outils, interface
- `obd.js` : dongle ELM327 Bluetooth LE (Web Bluetooth) + simulateur du mode démo
- `extras.js` : les modules (météo, touriste, téléphone, santé, bio-scan, banc de puissance, 0-100, atelier, fête, blind test, menu)
- `orb.js` : le noyau 3D animé de Jarvis
- `saira-normal.woff2`, `saira-italic.woff2`, `OFL-Saira.txt` : police Saira embarquée (fonctionne sans internet), licence OFL
- `manifest.json`, `icon-192.png`, `icon-512.png` : installation comme une appli

## Mettre en ligne (GitHub Pages, gratuit)
1. github.com → New repository → nom `jarvis`, Public → Create.
2. « uploading an existing file » → sélectionner tous les fichiers (aucun sous-dossier) → Commit changes.
3. Settings → Pages → Source : Deploy from a branch → `main` / `(root)` → Save.
4. Adresse après environ une minute : `https://VOTRE-PSEUDO.github.io/jarvis/`

## Clé Claude
console.anthropic.com → Billing (ajouter du crédit, fixer une limite de dépense) → API Keys → Create Key → coller la clé dans les réglages de Jarvis. Elle reste stockée dans le navigateur de l'appareil, jamais dans le code.

## Ce que Jarvis sait faire
- Toucher le rond au centre en bas (ou dire « Jarvis, … » dans Chrome), puis parler normalement
- Réponses courtes et naturelles (il tutoie, une ou deux phrases) ; sous-titres synchronisés avec la voix
- Ordres instantanés, sans attendre Claude : « reviens à l'accueil », « ferme ça », « retour », « mode course », « mode confort », « menu », « stop »
- Données moteur : vitesse, régime, pression turbo, températures, tension, codes défaut (OBD)
- Actualité et infos récentes (recherche web), photos (à l'arrêt uniquement)
- Waze, Spotify (bouton à l'écran), mode « sport » (grands compteurs)
- Alertes automatiques : moteur froid à haut régime, surchauffe, charge batterie, nouveau code défaut
- Conversation continue, suggestions spontanées, mémoire (« retiens que… »), rappels (« préviens-moi quand… »)
- Météo ici ou ailleurs, température extérieure et autonomie (km) en haut de l'écran
- « Où sommes-nous ? », mode touriste (il commente les monuments croisés)
- « Envoie-moi ça sur mon téléphone », « passe sur mon téléphone »
- Santé (pouls, sommeil, pas, via un raccourci iPhone) et bio-scan musculaire : « j'ai fait jambes hier », « qu'est-ce que je travaille aujourd'hui ? »
- Banc de puissance et chrono 0-100 (circuit ou route fermée uniquement) : « lance le banc », « chrono 0-100 »
- Atelier animé : « montre-moi comment marche le turbo » (aussi moteur, freins, transmission)
- Mode fête (boule à facettes et playlist)
- Blind test : « lance un blind test années 80 ». La partie se déroule toute seule : annonce, extrait de 15 s (micro coupé), « Alors ? », ta réponse (« passe » si tu sèches, « encore » pour réécouter, « stop » pour arrêter), verdict, score final. Toucher le rond pendant l'extrait = « je sais ! ».
- Bouton « modules » (quatre carrés, en bas à droite) : accès direct à tout

## Sécurité
Les images et listes s'effacent dès que la voiture dépasse 5 km/h et reviennent à l'arrêt (article R412-6-2 du Code de la route).

## Relier le téléphone (ntfy, gratuit)
1. App Store → installer « ntfy ».
2. Dans Jarvis : Réglages → Téléphone → copier le « Code de liaison ».
3. Dans ntfy : + → coller le code → Subscribe.
4. Jarvis : « Envoyer un test au téléphone » → la notification arrive.

## Santé (raccourci iPhone, facultatif)
Jarvis ne peut pas lire Santé directement ; un raccourci lui envoie les mesures quand l'iPhone se connecte à CarPlay.
1. Raccourcis → Automatisation → + → CarPlay → « Se connecte » → Exécuter immédiatement → Nouveau raccourci vide.
2. « Rechercher des échantillons de santé » : Fréquence cardiaque, trier par date de début (le plus récent d'abord), limite 1.
3. Pareil pour « Fréquence cardiaque au repos », puis « Nombre de pas » (date de début : aujourd'hui) suivi de « Calculer les statistiques » → Somme.
4. Action « Texte » : `fc=[FC];repos=[repos];pas=[pas]` (insérer les variables). Ajouter `;sommeil=7,5` si tu veux.
5. « Obtenir le contenu de l'URL » : `https://ntfy.sh/TON-CODE-sante`, Méthode POST, Corps de la requête : Fichier → le Texte.

## Ce qui n'est pas vérifiable sans la voiture
- Le banc de puissance donne une estimation (masse, aérodynamique, rendement fixés) ; il faut une route fermée ou un circuit.
- Le GPS du boîtier CarPlay : la localisation doit être autorisée dans Chrome.

## Une voix plus naturelle
- Jarvis choisit tout seul la voix la plus naturelle de l'appareil (★ dans Réglages › Voix).
- Sur iPad ou iPhone : Réglages › Accessibilité › Contenu énoncé › Voix › Français, télécharger une voix « améliorée » ou « premium », puis la choisir dans Réglages › Voix de Jarvis.
- Voix vraiment humaine : ElevenLabs (offre gratuite d'environ 10 minutes par mois, environ 5 $ par mois au-delà). Coller la clé dans Réglages › Voix : la liste des voix se charge, choisir, « Écouter », Enregistrer.

## Mettre à jour une version déjà en ligne
GitHub → le dépôt → Add file → Upload files → sélectionner tous les fichiers du zip → Commit changes. Les fichiers de même nom sont remplacés. Attendre 2 minutes, fermer l'onglet de Jarvis et le rouvrir.
