# Pile ou face

Lance une pièce de 1 € ou 2 € devant la caméra. Le site la trouve tout seul, suit sa rotation en l'air et annonce la face visible quand elle retombe dans ta main. Ensuite il lit la pièce dans ta main et te dit s'il avait raison.

**Pile** = le côté commun (grand chiffre et carte d'Europe). **Face** = le côté national.

## S'en servir

1. Pose le téléphone, écran et caméra tournés vers toi, à 40–60 cm, avec une bonne lumière.
2. Tiens la pièce une seconde, un côté vers la caméra. Attends « Départ : PILE » ou « Départ : FACE ».
3. Lance-la sans sortir de l'image et rattrape-la à plat, main ouverte.

Boutons : caméra avant, caméra arrière, démo, analyse d'une vidéo du téléphone. Tout se calcule dans le navigateur, aucune image n'est envoyée.

## Comment ça marche

- `vision.js` + `model.js` : deux petits réseaux de neurones (moteur C compilé en WebAssembly). L'un cherche la pièce dans l'image, l'autre lit la face, l'inclinaison et la valeur.
- `tracker.js` : suit la pièce, repère le départ et la réception grâce à la trajectoire en cloche. Si le suivi se perd, il relit les images du vol et garde la seule trajectoire compatible avec la pesanteur.
- `spin.js` : cherche la vitesse de rotation qui explique le mieux les inclinaisons vues, à partir de la face de départ, puis la prolonge jusqu'à la main.

## Mesures

Sur de **vraies vidéos**. Celles de pièces n'ont pas servi à l'apprentissage, sauf une partie d'une vidéo (`Ddf6`). Celles sans pièce ont fourni des décors d'apprentissage : ce test-là est donc optimiste.

| Essai | Résultat |
|---|---|
| Vraies pièces de 2 € dans la main, 12 passages, 5 vidéos | bonne face 91,5 % des images, face fausse 0 %, « pas encore dit » 8,5 % |
| 981 images sans pièce | 0 faux lancer, face annoncée 0,3 % du temps |
| 1 vrai lancer filmé (dollar canadien, 30 images/s) | trouvé tout seul, 10,2 tours/s pour 9,6 en référence, mais face non tranchée (50 %) |

Sur des **lancers simulés** avec des photos de vraies pièces que le réseau n'avait jamais vues :

| | 60 images/s | 30 images/s |
|---|---|---|
| Lancers vus sans rien toucher | 89 % (50/56) | 79 % (44/56) |
| Face annoncée juste | 66 % (33/50) | 59 % (26/44) |
| Vitesse de rotation juste à 0,6 tour/s | 82 % | 48 % |
| Juste quand il se dit sûr à 80 % ou plus | 85 % (23/27, trois séries) | jamais aussi sûr |

Le hasard donne 50 %. La version publiée a ensuite fait une dernière passe d'apprentissage avec toutes les pièces : ces chiffres simulés datent d'avant cette passe. Le tableau des vraies vidéos, lui, est mesuré avec la version publiée.

## Limites

- Aucune vidéo réelle de lancer d'une pièce d'euro filmée en entier n'a été trouvée : les lancers testés sont simulés à partir de photos de vraies pièces, sauf un.
- À 30 images par seconde, une pièce rapide fait presque un demi-tour entre deux images : le site répond, mais « sans certitude ».
- Si la pièce arrive presque sur la tranche, ou si elle se retourne au contact de la main, le calcul ne peut pas le savoir.
- Une pièce petite dans l'image ou sombre est moins bien lue, surtout les faces nationales rares.

## Refaire les tests

```
node test/spin.mjs                                   # le calcul seul
python test/flips.py 61 28 60 | node test/flips.mjs -v   # lancers simulés (graine, nombre, images/s)
node test/real.mjs DOSSIER                           # vraies pièces de 2 €
node test/toss.mjs reel.mp4                          # vrai lancer
node test/traps.mjs videos…                          # vidéos sans pièce
```

Les vidéos et photos d'apprentissage ne sont pas dans le dépôt : elles appartiennent à leurs auteurs. `train/` contient de quoi refaire l'apprentissage avec d'autres.
