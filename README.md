# traqueur

- `index.html` : Puissance 4 contrôlé par gestes.
- `de/` : **Sous le gobelet**, qui devine la face d'un dé caché d'après la façon dont on secoue le gobelet.

## Le prédicteur de dé

Tout est automatique et tourne dans le navigateur :

1. un petit réseau de neurones trouve le dé à l'image, un second lit sa face (`de/vision.js`, poids dans `de/vision.bin`) ;
2. quand le dé est recouvert, les couleurs du gobelet sont apprises à cet endroit, puis suivies (`de/cup.js`) ;
3. 160 dés virtuels subissent le même mouvement, chacun avec une variante du geste ; la face majoritaire est la prédiction (`de/core.js`) ;
4. quand le gobelet est levé, le dé est relu et le score mis à jour.

En local : `python3 -m http.server`, puis `http://localhost:8000/de/`.

### Mesures (en simulation, 100 lancers par ligne, `test/camera.mjs`)

| Geste | Bonnes réponses | Confiance annoncée |
|---|---|---|
| glissé doucement sur la table | 94 % | 93 % |
| soulevé, secoué doucement | 87 % | 85 % |
| soulevé, secoué normalement | 55 % | 57 % |
| secoué fort | 26 % | 24 % |

Le hasard donne 17 %. Le son n'améliore pas ces résultats : il ne pèse presque pas. Suivi du gobelet : environ 1 pixel d'erreur sur images dessinées (`test/cup.mjs`). Lecture de face : 96 % sur images de synthèse ; un seul vrai dé a été essayé.

### Réentraîner les réseaux

`python train/train.py find 14 find.pt`, `python train/train.py read 35 read.pt`, puis `python train/export.py find.pt read.pt de/vision.bin` (PyTorch et scikit-image).
