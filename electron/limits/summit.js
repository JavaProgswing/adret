// The mountain on both block screens: the page over other apps loads this file as a plain
// script, and Adret itself imports it. The flag stands as far up the route as `share` (0 to 1).
// The sun, or the moon at night, grows and shrinks at the pace of a slow breath.
(function (root) {
  const SKY = {
    night: [["#070c20", "#16264f", "#3a5594"], ["#2a4079", "#182752", "#0b1330"], ["#dfe7fb", "#7f95c9"], "#e8edff"],
    dawn: [["#1d2c60", "#b7667c", "#ffc08a"], ["#8a6291", "#4d4276", "#26264f"], ["#fff1ea", "#c99bb0"], "#ffdf9e"],
    day: [["#174fa8", "#4c8ddf", "#b3d8ff"], ["#7ba6dc", "#3a6cab", "#1c4478"], ["#f6faff", "#9db9ea"], "#ffd98a"],
    dusk: [["#1f2057", "#9c4b78", "#ffab6c"], ["#7d4c80", "#483566", "#221d48"], ["#ffece0", "#b98aae"], "#ffc777"],
  };
  const STARS = [[90, 170], [210, 260], [330, 150], [470, 300], [560, 190], [690, 260], [760, 140], [860, 330], [930, 180], [1010, 280], [1240, 160], [1330, 420], [1480, 170], [1540, 330], [400, 420], [130, 400]];
  const ROUTE = "M596 806 C650 742 716 742 762 692 S836 640 872 592 S962 556 986 484 S1050 420 1062 344 S1104 268 1120 214";
  const phaseAt = (h) => (h < 5 || h >= 20 ? "night" : h < 8 ? "dawn" : h < 17 ? "day" : "dusk");
  let count = 0;

  root.adretSummit = function ({ share = 0, now = new Date() } = {}) {
    const phase = phaseAt(now.getHours() + now.getMinutes() / 60), id = "summit" + ++count;
    const [sky, land, snow, light] = SKY[phase], at = Math.min(1, Math.max(0, Number(share) || 0));
    const stops = (list) => list.map((c, i) => `<stop offset="${[0, 0.55, 1][i]}" stop-color="${c}"/>`).join("");
    return `<svg class="summit" data-phase="${phase}" viewBox="0 0 1600 900" preserveAspectRatio="xMaxYMid slice" aria-hidden="true" style="--share:${at}">
  <defs><linearGradient id="${id}s" x1="0" y1="0" x2="0" y2="1">${stops(sky)}</linearGradient>
  <linearGradient id="${id}v" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#050a1c" stop-opacity=".74"/><stop offset=".42" stop-color="#050a1c" stop-opacity=".42"/><stop offset=".68" stop-color="#050a1c" stop-opacity="0"/></linearGradient></defs>
  <rect width="1600" height="900" fill="url(#${id}s)"/>
  ${phase === "night" ? `<g fill="#fff">${STARS.map(([x, y], i) => `<circle class="summit-star" cx="${x}" cy="${y}" r="${i % 3 ? 1.6 : 2.4}" style="animation-delay:${(i % 5) * 0.8}s"/>`).join("")}</g><path class="summit-meteor" d="M0 0 120 -46" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/>`
    : `<g class="summit-clouds" fill="#fff"><path opacity=".34" d="M700 330q8-30 42-26 20-34 58-16 38-6 42 28 30 2 26 26H706q-20-2-6-12z"/><path opacity=".16" d="M330 200q8-30 42-26 20-34 58-16 38-6 42 28 30 2 26 26h-162q-20-2-6-12z"/></g>`}
  <g transform="translate(1400 262)"><circle class="summit-breath" r="104" fill="${light}" opacity=".16"/><circle class="summit-breath late" r="74" fill="${light}" opacity=".24"/><circle r="44" fill="${light}"/><g class="summit-cue" fill="#fff" font-size="21" text-anchor="middle"><text y="204">Breathe in</text><text y="204">Breathe out</text></g></g>
  <path fill="${land[0]}" d="M0 690 170 560l150 74 190-128 190 120 170-70 210 92 220-120 180 84 120-60v450H0z"/>
  <path fill="${snow[0]}" d="M1106 214q14-18 28 0l470 690H620z"/>
  <path fill="${snow[1]}" d="M1120 206q8 0 14 8l470 690h-300l-60-190-96-104 42-96-66-116 30-96z"/>
  <path fill="${land[1]}" d="M0 800q240-90 520-40t520 30 560-60v170H0z"/>
  <path fill="none" stroke="#0c1a3c" stroke-opacity=".42" stroke-width="5" stroke-linecap="round" stroke-dasharray="2 15" d="${ROUTE}"/>
  <path class="summit-done" pathLength="1" fill="none" stroke="#ff7a2f" stroke-width="6" stroke-linecap="round" d="${ROUTE}"/>
  <path fill="${land[2]}" d="M0 862q400-60 800-14t800-26v90H0z"/>
  <g class="summit-flag" style="offset-path:path('${ROUTE}')"><circle r="9" fill="#ff7a2f" stroke="#fff" stroke-width="4"/><path d="M0-8v-54" stroke="#fff" stroke-width="5" stroke-linecap="round"/><path class="summit-cloth" d="M3-62 44-48 3-33z" fill="#ff7a2f"/></g>
  <rect width="1600" height="900" fill="url(#${id}v)"/>
</svg>`;
  };
  // A different line each time.
  let last = -1;
  root.adretQuote = function (list) {
    let i = Math.floor(Math.random() * list.length);
    if (i === last) i = (i + 1) % list.length;
    last = i;
    return { text: list[i][0], by: list[i][1] };
  };
})(globalThis);
