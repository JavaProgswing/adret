# Drawing scenes

![Nine of the scenes at dusk](screenshots/scenes.webp)

The landscapes in Adret are not image files. Each one is a short list of shapes in [`src/lib/scene-art.mjs`](../src/lib/scene-art.mjs), and both the desktop and the phone draw from that list. That is why they follow the time of day, move with your progress and stay sharp at every size.

You add a scene by writing one entry. It then shows up in Settings, in the rotation and on the phone.

## Start the preview

```powershell
npm run scenes
```

A page opens with every scene. It reloads when you save. Click one to see it at night, dawn, day and dusk and in all the shapes the app uses, and drag **Hour** and **Progress**. Mistakes, like a colour that does not exist, are listed under the picture.

## Add your first scene

1. Open `src/lib/scene-art.mjs` and find `export const DRAW={`.
2. Paste this above `newyear:`:

```js
windmill:{name:'Windmill',fits:'calm mar may',draw:()=>[
  // Far hills, birds, then a nearer hill
  ['land0','M0 120q150-50 320-20t330-10 300 0 190-14v80H0z'],
  ...birds([[690,40],[710,32,.8]]),
  ['leaf0','M0 132q240-34 520-14t620-8v46H0z'],
  // The mill: light, tower, door, window, roof
  glow(820,112,34,{when:'dark'}),
  ['snow0','M804 137l6-62h20l6 62z'],
  ['#8a5a42','M815 137v-16q5-5 10 0v16z'],
  ['lamp',box(816,98,8,9)],
  ['#e9604a','M807 76q13-22 26 0z'],
  // Four sails that turn around one point
  ['#6a4636','M820 70l-2-34h10v26zM820 70l34-2v10h-26zM820 70l2 34h-10v-26zM820 70l-34 2v-10h26z',{move:['turn',0],mid:[820,70]}],
  // Someone who gets there as you reach your goal
  {from:[620,136],to:[784,136],layers:[
    ['ink','M-2 0v-5h5v5z'],
    ['#ff7a2f','M-3-4v-9q0-4 4-4t4 4v9z'],
    ['#f2c9a5',dot(1,-20,3.2)],
  ]},
  // The ground in front
  ['leaf1','M0 150v-8q280-14 560-5t580-6v19z'],
]},
```

3. Save. **Windmill** is in the preview.

Change a number and save again. That is the whole loop. Try `820` in the sails, or `'leaf0'` instead of `'land0'`.

## How it is built

Drag **Layers** in the preview to watch any scene go together, one shape at a time. The code of the last shape is shown under the picture. This is the quickest way to learn from the scenes that are already there.

The windmill in four steps:

![The hills, the empty land, the tower, and the finished scene](screenshots/scenes-build.webp)

1. One wide hill: `['land0','M0 120q150-50 …']`. The sky, the sun and the clouds are already there.
2. A nearer hill in front of it. What comes later in the list covers what came before.
3. The light, the tower, the door, the window and the roof.
4. The sails, the walker and the ground in front.

## The canvas

It is 1140 wide and 150 high. Turn on **Lines** in the preview to see the limits:

![The canvas with its limits](screenshots/scenes-canvas.webp)

- Text covers the dark part. Your subject stands between the two upright lines, 600 and 990.
- A wide window cuts off what is above the top line, 18. Tall shapes show more sky, up to -330.
- Things stand on the bottom line, 142.
- `y` grows downwards. Up is a smaller number, and above the canvas it is negative.
- Hills, sea and ground run from 0 to 1140, so no shape shows an end.
- Sky, sun, moon, stars, clouds and weather are added for you.

## A layer

`[colour, path, options]`, from back to front.

### Colour

A name changes with the time of day. A hex value like `'#e9604a'` stays the same. Use names for land and large things, and hex for a few small things that should stand out.

| Name | For |
|---|---|
| `land0` `land1` `land2` | hills and buildings, far to near |
| `leaf0` `leaf1` `leaf2` | grass and trees |
| `sea0` `sea1` `sea2` | water |
| `snow0` `snow1` `snow2` | snow, white walls |
| `rock0` `rock1` | rock, light and shaded side |
| `dune0` to `dune3` | sand, `dune3` is far away |
| `wall0` `wall1` `wall2` | a room |
| `cloth0` `cloth1`, `wood0` `wood1` | curtains, a table |
| `stone`, `hide`, `ink` | bridges and metal, dark animals, dark clothes that still show at night |
| `cloud`, `lamp` | smoke, lit windows |

To add a name, put a row in `COLORS` with its night, dawn, day and dusk value.

### Path

The path is what SVG calls `d`:

| Write | Draws |
|---|---|
| `M820 70` | go to this point |
| `l10 5` | a line, 10 to the right and 5 down |
| `h20` `v-8` | a line sideways, a line up or down |
| `q10-20 20 0` | a curve: the bend, then the end |
| `t20 0` | another curve that continues smoothly |
| `z` | close the shape |

The tower of the windmill, `M804 137l6-62h20l6 62z`, reads: start at the bottom left, go up and a little right, across the top, down and a little right, close.

Small letters count from the last point, capital letters from the corner of the canvas. You can also draw in [Inkscape](https://inkscape.org) or Figma on a 1140 by 150 page and copy the `d` of each path from the exported SVG. Set it to use paths, not transforms.

These helpers save typing:

| Helper | Gives |
|---|---|
| `dot(x,y,r)` | a circle, as a path |
| `box(x,y,width,height)` | a rectangle, as a path. Join paths with `+` |
| `pines([[x,y,size],…])` | fir trees, as a path |
| `glow(x,y,r,{when:'dark'})` | soft light, as a layer |
| `...birds([[x,y,size],…])` | birds in daytime, as layers |

### Options

| Option | Does |
|---|---|
| `o:.5` | half see-through |
| `s:2` | draws a line 2 wide, not a filled shape |
| `at:.4` | lights up once progress passes 40% |
| `when:'dark'` | only when it is not daytime. Also `'night'` and `'day'` |
| `soft:40,mid:[x,y]` | fades out 40 away from the middle |
| `e:1` | a shape inside the shape becomes a hole |
| `move:['bob',0]` | a small movement. The number, 0 to 1, shifts its start so that things do not move together |

| Movement | For |
|---|---|
| `bob` | floating up and down |
| `wave` | flags |
| `flick` | flames |
| `steam` | smoke and steam |
| `star` | blinking |
| `turn` | going round, like sails |
| `sway` | leaning, like palm leaves |
| `beam` | a searchlight |
| `burst` | fireworks |

`turn`, `sway`, `beam` and `burst` need `mid:[x,y]`, the point they move around.

### Progress

Use one of these, so the picture shows how far you are:

- **Something travels:** `{from:[x,y],to:[x,y],layers:[…]}`. Its layers are drawn around `0,0`. It is left out when no goal is set.
- **Something lights up:** give windows, candles or books an `at`, spread from about `.1` to `.9`.

## When it is shown

| Field | Example | Does |
|---|---|---|
| `fits` | `'calm mar may'` | puts it in the rotation for these days |
| `on` | `{'12-25':'Christmas'}` | always shows it on this date |
| `on` with a year | `{'2027-03-22':'Holi'}` | for a festival whose date moves |
| `night` | `1` | keeps the sky dark all day |
| `noMoon` | `1` | leaves out the moon, when you draw your own |
| `weather` | `'snow'` | its usual weather. `'none'` keeps it dry. Without it, the scene follows the real sky when the weather is on |

Words for `fits`:

| Word | Day |
|---|---|
| `contest` | a coding contest |
| `code` `build` `study` `send` `health` | a task of this kind is due |
| `classes` | four classes or more |
| `off` | a day off |
| `calm` | after a long day |
| `jan` `mar` `may` `jul` `sep` `nov` | all other days in these two months |

A scene without `fits` is listed under **Festive pictures**, and people can pick it for a day of their own. The rules behind the words are in [`src/lib/scenes.mjs`](../src/lib/scenes.mjs).

## Make it look like the others

- Three depths are enough: something far, the subject, the ground in front.
- One subject. If you have to explain it, make it bigger or take things away.
- Two or three bright colours, all else in named colours.
- A light side and a shaded side make a flat shape look solid.
- At night, give windows and lamps a `glow`. Check that dark things do not vanish.
- Move one or two things, slowly.
- Look at the smallest card. What you can not see there is not needed.

## Put it in the app

```powershell
npm run scenes:export
```

This writes the scenes for the phone. `npm run check` fails if you forget it.

```powershell
npm run check
```

Then see it for real. On the desktop:

```powershell
npm run dev
```

It is in **Settings > Appearance > Scenery**. On a phone that is plugged in:

```powershell
npm run mobile:install:build
```

There, hold your finger on the picture on the Today page to open the list.

When it is good, commit `src/lib/scene-art.mjs` and `mobile_android/app/src/main/assets/scenes.json` together.

## Go further

- **Change a scene:** find its entry by name. The preview shows every change at once.
- **A new movement:** add its name to `MOVES`, a `.scene-name` rule in `src/styles/lively.css`, and a line in `draw` in `Scenes.kt`.
- **A new kind of day:** add a word to `TASKS` or `SMART` in `scenes.mjs`. Facts about the day, like the number of classes, come from `electron/services/scene-day.cjs`.
- **Festival dates after 2030:** add them to `on` of `diwali`, `holi` and `eid`.

## When something looks wrong

| You see | Try |
|---|---|
| The page is empty after a save | A bracket, quote or comma is missing. The red message names the line; the mistake is there or just above |
| A shape is missing | It is behind a later one, or `when` hides it at this hour. Drag **Layers** and **Hour** |
| A shape is black | The colour name is wrong. The list under the picture says which |
| The travelling part is missing in the app | No goal is set for today. It travels with your points |
| It turns around the wrong point | `mid` is the point it turns around, in canvas numbers |
| The phone still has the old picture | Run `npm run scenes:export`, then install the app again |
