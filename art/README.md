# The paintings

The fire backgrounds, the fire, the seats, the icons and the login picture are WebP files in `client/art/`. The
scripts here paint them, stroke by stroke, on a canvas in Chromium. The app only shows the pictures, so
nothing here runs in it.

```
cd e2e && npm ci && npx playwright install chromium && cd ..   # once
node art/paint.mjs                  # everything, about a minute
node art/paint.mjs fire/fjord seat- # only the pictures whose names start with these
```

- `painter.js`: the brush: strokes, clouds, stars, grass, trees.
- `scenes.js`: the nine backgrounds. Each is painted by day and by night, wide and tall.
- `skies.js`: the hearth's skies: a hill for a fire with no background, the stars, northern lights and a shooting
  star, which also go over the outdoor backgrounds. `client/art/sky/mask-*` is where each scene's sky shows at
  night; a scene calls `K.skyEnd()` once its sky is painted, so repaint the masks when you change a scene.
- `drawings.js`: line drawings of the logs, stones, seats, card table and rug.
- `icons.js`: line drawings of the small icons (`client/art/icon`) used for games, "By the fire" and signs.
- `pieces.js`: paints those drawings, the flame, the moon, the login picture, Home's view and the movie room,
  and lists every file.

The place where the fire stands in each background is in `SHAPES` (`pieces.js`) and `BACKDROP_SHAPES`
(`client/js/backdrops.js`). Keep the two the same.

The casino's rug and card table are drawn on the floor and then seen from the room's own height (`EYE` in
`drawings.js`), so they match the floorboards. Their boxes are in `TABLE_ART` and `RUG_ART`, in `pieces.js` and
`client/js/fire-ground.js`. Keep the two the same.
