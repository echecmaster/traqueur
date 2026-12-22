# traqueur

- `index.html` : Puissance 4 contrôlé par gestes.
- `de/` : **Sous le gobelet**, qui prédit la face d'un dé caché à partir du mouvement du gobelet (caméra, deux pastilles de couleur) et du bruit des chocs (micro).

## Le prédicteur de dé

160 dés virtuels suivent le même mouvement que le vrai gobelet. Ceux dont les chocs tombent en même temps que les bruits entendus sont gardés, les autres sont remplacés. La face majoritaire est la prédiction. Tout tourne dans le navigateur.

Lancer en local : `python3 -m http.server`, puis ouvrir `http://localhost:8000/de/`.

### Ce que ça vaut

Mesuré **en simulation** (`node test/bench.mjs`, 100 lancers par ligne, face de départ connue, avec le son) :

| Secousse | Bonnes réponses | Dé effectivement retourné |
|---|---|---|
| douce (0,7) | 75 % | 25 % |
| moyenne (1) | 47 % | 47 % |
| forte (1,6) | 24 % | 73 % |

Le hasard donne 17 %. Quand la secousse est douce, la réussite vient surtout du fait que le dé reste sur sa face de départ. Sur ces essais, le son n'apporte pas de gain net. Aucune mesure n'a encore été faite avec un vrai dé : l'application tient le score.
