// Everything that describes the content: activities, destinations, the living room.
// Every destination is generated in 3D (`scene`); its points of interest refer to places of that scene (`ref`).
// A destination can instead show a 360° photo (`photo`, `u0`, and points given as (u, v) on the photo).

export const ACTIVITIES = [
  ["hiking", "Hiking"], ["cycling", "Cycling"], ["diving", "Diving"], ["food", "Food"], ["relax", "Relax"],
];

export const ROOM = {
  card: { w: .94, h: 1.5, y: 1.68, r: 2.5, slots: [-54, -18, 18, 54] },
};

export const DESTINATIONS = [
  {
    id: "dolomites", name: "Dolomites", country: "Italy", price: 840, scene: "dolomites",
    scores: { hiking: .95, cycling: .8, food: .5, relax: .4, diving: 0 },
    poi: [
      { kind: "Hiking", t: "Tre Cime Loop", s: "3 h 40 · +420 m · Moderate", col: "#7dffb4", ref: "trail" },
      { kind: "Cycling path", t: "Lago di Braies", s: "18 km · 2 h · Easy", col: "#ffd166", ref: "road" },
      { kind: "Food", t: "Rifugio Auronzo", s: "Polenta & strudel · €12", col: "#ff9fb1", ref: "refuge", up: 1.6 },
    ],
  },
  {
    id: "algarve", scene: "algarve", name: "Algarve", country: "Portugal", price: 690,
    scores: { diving: .9, relax: .85, food: .8, cycling: .4, hiking: .5 },
    poi: [
      { kind: "Diving", t: "Benagil Caves", s: "Snorkelling · 2 h · €45", col: "#6fd3ff", ref: "caves" },
      { kind: "Hiking", t: "Seven Hanging Valleys Trail", s: "5.7 km · 2 h · +80 m", col: "#7dffb4", ref: "trail" },
      { kind: "Food", t: "Cataplana in Lagos", s: "Harbour table · €28", col: "#ff9fb1", ref: "town" },
    ],
  },
  {
    id: "arashiyama", scene: "arashiyama", name: "Arashiyama", country: "Japan", price: 1290,
    scores: { food: .9, relax: .85, hiking: .7, cycling: .5, diving: 0 },
    poi: [
      { kind: "Hiking", t: "Bamboo Grove", s: "2.5 km · 50 min · Easy", col: "#7dffb4", ref: "bamboo" },
      { kind: "Food", t: "Kaiseki Dinner", s: "6 courses · €85", col: "#ff9fb1", ref: "ryokan" },
      { kind: "Relax", t: "Private Onsen", s: "2 h soak · €18", col: "#c9a7ff", ref: "onsen" },
    ],
  },
  {
    id: "merzouga", scene: "merzouga", name: "Merzouga", country: "Morocco", price: 520,
    scores: { relax: .6, food: .7, cycling: .55, hiking: .6, diving: 0 },
    poi: [
      { kind: "Ride", t: "Camel Caravan", s: "Sunset · 1 h 30 · €40", col: "#ffd166", ref: "caravan", up: 2.6 },
      { kind: "Cycling", t: "Fat Bike in the Dunes", s: "12 km · 2 h · Moderate", col: "#6fd3ff", ref: "bike" },
      { kind: "Relax", t: "Night in a Berber Tent", s: "From €95 / night", col: "#c9a7ff", ref: "tent" },
    ],
  },
];
