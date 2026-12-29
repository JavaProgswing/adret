// Watches Adret can be set up with. Most hand their days to Health Connect through their own app, and the phone passes
// them on. `where` is the place in that app, left out where it is not known for sure.
// Checked against https://support.google.com/googlehealth/answer/14236613 and the makers' own pages.
export const BRANDS=[
  {key:'xiaomi',name:'Xiaomi, Redmi',app:'Mi Fitness',names:/(redmi|xiaomi|\bmi\b).*(watch|band)/i},
  {key:'samsung',name:'Samsung',app:'Samsung Health',where:'Settings',names:/galaxy (watch|fit|ring)/i},
  {key:'garmin',name:'Garmin',app:'Garmin Connect',names:/garmin|forerunner|f[eē]nix|\bvenu\b|v[ií]vo(active|smart|sport|fit)|instinct|\bepix|enduro/i},
  {key:'google',name:'Fitbit, Pixel',app:'Google Health',where:'Connections, Partner apps',names:/fitbit|pixel watch|^(charge|versa|inspire|sense|luxe)\b/i},
  {key:'zepp',name:'Amazfit',app:'Zepp',where:'Profile, 3rd-party accounts',names:/amazfit|zepp|t-rex|helio/i},
  {key:'nothing',name:'CMF, Nothing',app:'the watch’s app',where:'third-party sync',names:/(cmf|nothing).*watch/i},
  {key:'health',name:'Oura, Whoop, Withings',app:'its app',names:/^(oura|whoop)|withings|scanwatch/i},
  {key:'other',name:'Another one',app:'the watch’s app'},
];
/** What is going on while the watch is wanted. Two of them need its owner. */
export const DOING={watch:'Reaching the watch',ask:'Allow it on your phone',hand:'Turn Bluetooth off on your phone',read:'Reading its days'};
export const brandOf=name=>BRANDS.find(b=>b.names?.test(name||''))?.key||'';
/** Bands talk another way over Bluetooth than watches do, so the phone is the better start for them. */
export const readsHere=name=>brandOf(name)==='xiaomi'&&!/band/i.test(name);
/** A pasted key without the 0x, spaces and dashes it may come with. */
export const cleanKey=text=>String(text||'').trim().replace(/^0x/i,'').replace(/[^0-9a-f]/gi,'').slice(0,32);
