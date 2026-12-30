// The app's page contract. Navigation, discovery and the guide share this catalogue.
export const MODULES=[
 {id:'today',label:'Today',group:'Work',purpose:'Choose priorities, start a block and check in against your plan.',next:'Pick one goal and start a focus block.'},
 {id:'plan',label:'Planner',group:'Work',purpose:'Keep actionable tasks and your calendar together.',next:'Add a task or reserve time for it.'},
 {id:'focus',label:'Time & focus',group:'Work',purpose:'Run one timer, review activity and manage reminders or exceptions.',next:'Start work, a break or leisure; review the result afterwards.'},
 {id:'notes',label:'Notes',group:'Personal',purpose:'Keep reusable knowledge, links and learning notes.',next:'Write or open a note; use preview for reading.'},
 {id:'journal',label:'Journal',group:'Personal',purpose:'Reflect privately in dated entries, with optional local AI.',next:'Write a moment or open a private reflection.'},
 {id:'assistant',label:'Assistant',group:'Personal',purpose:'Plan the day, find where time went and get quizzed on your next topic.',next:'Press Plan the rest of my day.'},
 {id:'fitness',label:'Fitness',group:'Personal',optional:true,purpose:'See steps, sleep and heart rate from your phone or watch.',next:'Press Devices to connect a watch.'},
 {id:'practice',label:'Practice',group:'Growth',purpose:'Turn problem-solving practice into focused attempts and retained learning.',next:'Try one problem, then save what clicked.'},
 {id:'progress',label:'Progress',group:'Growth',purpose:'See what stood out in the last seven days and which tracks are behind.',next:'Open the first finding and act on it.'},
 {id:'network',label:'Network',group:'Growth',optional:true,purpose:'Explore public profiles, repositories and collaboration ideas.',next:'Add a profile when you want public project context.'},
 {id:'settings',label:'Settings',group:'Preferences',purpose:'Configure appearance, optional connections, privacy and backups.',next:'Use the app guide or search for a specific setting.'},
];
export const ROUTE_ALIASES={dashboard:'today',adret:'today',tasks:'plan',habits:'plan-habits',brain:'plan',upcoming:'plan-schedule',schedule:'plan-schedule',people:'network',cp:'practice',harbor:'assistant',insights:'focus-activity',activity:'focus-activity',wellbeing:'focus-activity','daily-detail':'focus-activity',spotify:'music',reminders:'focus-accountability'};
export const UTILITY_ROUTES={'plan-schedule':'plan','plan-habits':'plan','focus-sessions':'focus','focus-activity':'focus','focus-accountability':'focus','focus-shield':'focus',music:'settings'};
export function normalizeRoute(route){const key=ROUTE_ALIASES[route]||route;return MODULES.some(m=>m.id===key)||Object.hasOwn(UTILITY_ROUTES,key)?key:'today';}
export function activeModule(route){const key=normalizeRoute(route);return UTILITY_ROUTES[key]||key;}
export function navigationModules(hidden=[]){return MODULES.filter(m=>!m.optional||!hidden.includes(m.id));}
export function openSettings(go,tab){sessionStorage.setItem('adret.settings.tab',tab);go('settings');}
