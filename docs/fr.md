# WiCAN

[WiCAN](https://www.meatpi.com/) est un adaptateur OBD-II libre de MeatPi que
l'on laisse branché dans la voiture. Son mode **AutoPID** lit les valeurs de la
voiture (niveau de charge, vitesse, températures, pression des pneus,
kilométrage...) d'après un profil de véhicule, et l'adaptateur les partage sur
votre Wi-Fi. Cette intégration les lit dans Gladys, en local, par l'API HTTP de
l'adaptateur : chaque adaptateur devient un véhicule dans Gladys avec la tension
de sa batterie 12 V, son état d'éveil et une fonctionnalité par paramètre
AutoPID. Des scènes peuvent démarrer quand la voiture se réveille, s'endort ou
quand sa batterie 12 V faiblit.

**Développée sans le matériel : vos retours sont les bienvenus.** Aucun
adaptateur n'a été utilisé : les tests rejouent les réponses du firmware
(reconstituées depuis son code source et ses profils de véhicules) contre
l'image Docker de l'intégration, pas encore sur une vraie instance de Gladys.
Dites-nous comment elle marche avec votre voiture dans
[les issues](https://github.com/guim31/gladys-wican/issues).

## Ce qu'il vous faut

- Gladys Assistant 5.2.0 ou plus récent.
- Un adaptateur WiCAN (WiCAN OBD, WiCAN Pro ou WiCAN USB) avec un firmware
  récent, connecté au Wi-Fi de la maison, en protocole **AutoPID**.
- La voiture garée à portée de ce Wi-Fi (garage, allée) : l'intégration lit
  l'adaptateur sur votre réseau local uniquement, sans cloud.

## Pour commencer

### 1. Régler le WiCAN

Ouvrez la page web de l'adaptateur (voir la
[documentation WiCAN](https://meatpihq.github.io/wican-fw/)) :

1. **Settings** : mode Wi-Fi **Station** (ou AP + Station), avec le réseau de
   la maison. Donnez à l'adaptateur une **adresse IP fixe** dans votre box
   (réservation DHCP) : le nom en `.local` ne fonctionne pas depuis
   l'intégration.
2. **Protocol** : **AutoPID**. Dans la page **Automate**, choisissez le profil
   de votre véhicule (ou les PID standard voulus) et enregistrez.
3. **Sleep** : laissez la mise en veille active, pour que l'adaptateur ne vide
   pas la batterie quand la voiture est coupée.

Les réglages MQTT et webhook du WiCAN ne sont pas nécessaires : ils peuvent
rester tels quels, l'intégration lit l'API HTTP en parallèle.

### 2. Installer l'intégration

Dans Gladys, **Intégrations → Installer depuis GitHub**, adresse
`https://github.com/guim31/gladys-wican`. Saisissez l'adresse IP de
l'adaptateur dans la configuration, puis utilisez **Tester les adaptateurs**.

### 3. Ajouter le véhicule

Voiture allumée (ou en charge), l'adaptateur apparaît dans l'onglet
**Découverte** de l'intégration après sa première réponse. Ajoutez-le à Gladys.
Si vous ajoutez plus tard des paramètres à l'AutoPID de l'adaptateur, l'onglet
Découverte propose de mettre le véhicule à jour.

## Configuration

- **Adresse IP du WiCAN** : l'adresse de l'adaptateur, par exemple
  `192.168.1.50`. Plusieurs adaptateurs (plusieurs voitures) : séparez-les par
  des virgules.
- **Intervalle d'interrogation** : fréquence de lecture de l'adaptateur, 30
  secondes par défaut (20 secondes minimum). Seules les valeurs qui changent
  sont envoyées à Gladys.
- **Batterie 12 V faible sous** : le seuil du déclencheur « Batterie 12 V
  faible ».
- **Langue des noms et des textes** : la langue des noms des fonctionnalités
  (figés à l'ajout du véhicule) et des textes écrits par l'intégration.

## Les appareils

Chaque adaptateur a ces fonctionnalités :

| Fonctionnalité              | Valeur                                                 |
| --------------------------- | ------------------------------------------------------ |
| Tension de la batterie 12 V | La tension que l'adaptateur mesure sur la prise OBD-II |
| Adaptateur éveillé          | Oui tant que l'adaptateur répond, non quand il dort    |
| Calculateur joignable       | Oui quand la voiture répond à l'adaptateur             |

### Veille

Voiture coupée, le WiCAN se met en veille au bout de quelques minutes (ses
propres réglages « sleep voltage » et « sleep time ») et coupe son Wi-Fi : il
ne répond plus. Après deux lectures sans réponse, le véhicule est **en veille
ou absent** (l'intégration ne peut pas distinguer un adaptateur endormi d'une
voiture partie) ; les autres valeurs gardent les dernières lues. C'est l'état
normal d'une voiture garée, pas une erreur. L'adaptateur se réveille quand la
voiture démarre ou charge.

### Paramètres AutoPID

Puis une fonctionnalité par paramètre de l'AutoPID de l'adaptateur, nommée
comme dans l'adaptateur, ou traduite pour les plus courants (niveau de charge,
vitesse, régime moteur, température du liquide de refroidissement, niveau de
carburant, kilométrage, autonomie...). L'unité du paramètre donne son type dans
Gladys : pourcentage, volts, ampères, kW, kWh, °C, km/h, km, psi, kPa, bar,
heures, degrés ; un niveau de charge, un kilométrage, une autonomie et des
pressions de pneus prennent les fonctionnalités véhicule de Gladys ; les
paramètres « on/off » deviennent des fonctionnalités oui/non. Les miles par
heure sont convertis en km/h. Une unité sans équivalent dans Gladys (Ah, kOhm,
g/s...) est écrite dans le nom.

Les tensions cellule par cellule (`HV_C_V_001`...) sont écartées : leur
minimum, leur maximum et leur écart sont gardés. 80 paramètres au plus par
adaptateur, 5 adaptateurs au plus.

Un paramètre devient une fonctionnalité dès que l'adaptateur en a donné une
valeur : laissez la voiture allumée quelques minutes avant d'ajouter le
véhicule, pour que tous les paramètres soient là. **Limite du firmware** :
l'API HTTP du firmware WiCAN 4.x ne remplit que le premier paramètre de chaque
PID d'un profil de véhicule (dans le profil Kia EV6, 7 PID et 66 paramètres,
seule la vitesse sort). Les PID standard et les PID personnalisés à un seul
paramètre sortent en entier ; les paramètres manquants apparaissent d'eux-mêmes
(onglet Découverte, « Mettre à jour ») quand le firmware les donne.

## Actions

**Tester les adaptateurs** (écran de configuration) lit chaque adresse tout de
suite et indique, pour chacune, si un WiCAN a répondu, son modèle, son
firmware, la tension de la batterie et le nombre de valeurs AutoPID. Le
résultat s'affiche en rouge quand aucun n'a répondu.

## Tableau de bord

Le widget **Véhicule WiCAN** montre un véhicule (le premier si aucun n'est
choisi) : sa batterie 12 V et jusqu'à cinq paramètres AutoPID en tuiles en
direct (tapez leurs noms dans les réglages du widget, par exemple `SOC, SPEED` ;
par défaut niveau de charge, carburant, autonomie, vitesse, température du
liquide de refroidissement ou kilométrage quand l'adaptateur les a), et l'état
de l'adaptateur (éveillé ou en veille depuis quand, calculateur, firmware), que
l'on peut masquer.

## Scènes

### Déclencheurs

- **Le véhicule se réveille** : l'adaptateur répond de nouveau après sa veille.
  Variables : nom du véhicule, tension de la batterie 12 V.
- **Le véhicule s'endort** : l'adaptateur ne répond plus (deux lectures de
  suite). Variables : nom du véhicule, minutes d'éveil.
- **Batterie 12 V faible** : la tension reste sous le seuil de la configuration
  sur deux lectures de suite, adaptateur éveillé. Une fois par baisse : il ne se
  redéclenche qu'après une remontée de 0,3 V au-dessus du seuil.

Chaque déclencheur peut se limiter à un véhicule. Les fonctionnalités (niveau
de charge, températures...) peuvent aussi lancer des scènes avec le
déclencheur habituel « valeur d'un appareil » de Gladys.

### Action

**Lire l'état d'un véhicule** renvoie, sans réveiller la voiture, une phrase
comme « Zoe est éveillé, batterie 12 V à 12,6 V, Niveau de charge : 80 %. »
pour un message ou une réponse vocale, et les valeurs : éveillé, batterie 12 V,
calculateur joignable, dernière valeur du paramètre AutoPID nommé (par exemple
`SOC`), dernière réponse.

## Limites

- La limite du firmware ci-dessus : avec un profil de véhicule, souvent
  quelques paramètres seulement. Préférez des PID standard ou personnalisés à
  un paramètre chacun.
- Pendant la veille, seuls « Adaptateur éveillé » et « Calculateur joignable »
  sont mis à jour : au bout de deux jours, Gladys montre les autres valeurs
  comme pas récentes.
- Local uniquement : la voiture doit être à portée de votre Wi-Fi. Sur la
  route, l'adaptateur est « en veille ou absent ».
- La batterie 12 V n'est mesurée que pendant l'éveil de l'adaptateur : une
  batterie qui se vide pendant la veille se voit au réveil suivant.
- L'intégration ne fait que lire : elle n'envoie rien à la voiture et ne
  modifie aucun réglage de l'adaptateur.
- Développée sans le matériel, d'après le code du firmware (version 4.x, API
  AutoPID `/check_status`, `/autopid_data`, `/load_car_config`).

## Dépannage

- **Rien dans Découverte** : l'adaptateur ne répond qu'éveillé. Démarrez la
  voiture, puis utilisez **Tester les adaptateurs**. Vérifiez l'adresse depuis
  un ordinateur : `http://<adresse>/check_status` doit afficher un texte JSON.
- **« Pas un WiCAN »** : un autre appareil répond à cette adresse ; vérifiez la
  réservation DHCP.
- **Trois fonctionnalités seulement** : le protocole de l'adaptateur n'est pas
  AutoPID, ou aucun profil de véhicule n'est choisi.
- **Journaux** : l'intégration écrit une ligne quand un adaptateur s'endort ou
  se réveille ; `LOG_LEVEL=debug` pour chaque lecture.
