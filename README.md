# Lire le stylo

Un site qui devine ce que tu écris en regardant seulement le haut de ton stylo, jamais la feuille. Tout tourne dans le navigateur, sans bibliothèque.

1. `tracker.js` suit le bout du stylo touché à l'écran (caméra avant ou arrière).
2. Quatre coins posés sur la feuille redressent la perspective (`reader.js`).
3. Le mouvement est découpé aux pauses ; un petit réseau (`model.js`) reconnaît chaque majuscule et repère les moments où le stylo est levé.

`demo.js` remplace la caméra par un stylo dessiné ; le reste du site traite ses images comme celles d'une vraie caméra.

En local : `python3 -m http.server`, puis `http://localhost:8000`.

## Ce qui a été mesuré

- Lecture : 98,9 % des majuscules sur 4 000 mouvements **de synthèse**, volontairement déformés. Aucune mesure avec de vraies mains.
- Suivi : 1 à 2 pixels d'erreur sur images dessinées (`node test/tracker.mjs`).
- Objets pièges : sur le mauvais objet dans 0,5 % des images dessinées, contre 24,7 % avant (`node test/traps.mjs`). Le stylo doit garder sa forme et sa couleur de départ, et ce qui appartenait déjà au décor est écarté.
- `node test/reader.mjs` compare le lecteur JavaScript à PyTorch.

## Limites

Majuscules sans accents, une par une, avec une pause entre deux. Pas d'écriture attachée. Si seuls les doigts bougent, le haut du stylo bouge peu ou à l'envers : il faut écrire grand, en déplaçant la main.

## Réentraîner

`python train/train.py 7` (PyTorch, NumPy). Les façons de tracer chaque lettre sont dans `letters.js` ; après une modification, réexporter `train/letters.json`.
