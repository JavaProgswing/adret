// Work and distractions share one browser, so a page is judged by its site and title, not by the program.
// Everything here reads a window title and nothing else.
const BROWSER=/^(brave|chrome|chromium|firefox|msedge|opera|opera_gx|vivaldi|arc|safari|zen|librewolf|waterfox|floorp|thorium|iridium|duckduckgo|comet|dia)$/;
const norm=app=>String(app||'').trim().toLowerCase().replace(/\.exe$/,'');
const isBrowser=app=>BROWSER.test(norm(app));

// What browsers add after the page title, some with the profile behind it.
const TAIL=/\s[-–—]\s(?:brave|(?:google chrome|chromium)(?:\s[-–—]\s.{1,40})?|(?:mozilla )?firefox(?: (?:nightly|developer edition))?(?: private browsing)?|opera(?: gx)?|vivaldi|arc|zen browser|librewolf|waterfox|floorp|thorium|duckduckgo|comet)$/i;
const EDGE=/\s[-–—]\smicrosoft\W*edge$/i;
// A private window is still the same site.
const PRIVATE=/\s*\((?:incognito|inprivate|guest|private(?: browsing| window)?(?: with tor)?)\)$/i;
function strip(title){
  let text=String(title||'').trim().replace(PRIVATE,'');
  if(EDGE.test(text)){
    text=text.replace(EDGE,'').replace(/\s[-–—]\s\[inprivate\]$/i,'');
    // "Page and 3 more pages - Personal": the profile is not the site.
    text=text.replace(/\s+and \d+ more pages?(?:\s[-–—]\s.{1,40})?$/i,'').replace(/\s[-–—]\s(?:personal|work|school|guest|default|profile \d+)$/i,'');
  }
  return text.replace(TAIL,'').replace(/^\(\d+\+?\)\s*/,'').trim();
}
/** The title without the browser's name and unread counts. The site is its last part, sometimes its first. */
function siteOf(title){
  const text=strip(title);
  const parts=text.split(/\s[-–—|•·/:]\s|:\s/).map(p=>p.trim().toLowerCase()).filter(Boolean);
  return {text,last:parts.at(-1)||'',first:parts[0]||'',parts};
}

// name, group, how the site signs its titles. Groups with a daily limit: social, video, movies, games.
const SITES=[
  ['Instagram','social',/^instagram$/],['Facebook','social',/^facebook$/],['Snapchat','social',/^snapchat$/],['TikTok','social',/^tiktok$/],
  ['Threads','social',/^threads$/],['Reddit','social',/^reddit$/],['X','social',/^(x|twitter)$/],['Pinterest','social',/^pinterest$/],['9GAG','social',/^9gag$/],
  ['Bluesky','social',/^bluesky$/],['Mastodon','social',/^mastodon$/],['ShareChat','social',/^sharechat$/],['BuzzFeed','social',/^buzzfeed$/],
  ['Netflix','movies',/^netflix$/],['Prime Video','movies',/^(amazon )?prime video$/],['JioHotstar','movies',/^(jio)?hotstar$/],['Disney+','movies',/^disney\+( hotstar)?$/],
  ['Crunchyroll','movies',/^crunchyroll$/],['Streaming','movies',/^(jiocinema|sonyliv|sony liv|zee5|mx player|hulu|(hbo )?max|apple tv\+?|peacock( tv)?|paramount\+|plex|tubi|discovery\+|mubi|viki|iqiyi|sun nxt|hoichoi|eros now)$/],
  ['Anime','movies',/^(hianime(\.\w+)?|aniwatch(\.\w+)?|9anime(\.\w+)?|gogoanime|animepahe|animekai|miruro|animixplay)$/],
  ['YouTube','video',/^youtube$/],['Twitch','video',/^twitch$/],['Kick','video',/^kick$/],['Dailymotion','video',/^dailymotion$/],['Rumble','video',/^rumble$/],['Bilibili','video',/^bilibili$/],
  ['Chess','games',/^(chess\.com|lichess\.org)$/],['Browser games','games',/^(poki|crazygames.*|krunker.*|cool ?math games.*|(slither|agar|skribbl|diep|paper|zombsroyale|surviv|shellshock|moomoo|hole|ev|deeeep|gartic|wings|snake|smashkarts|bloxd|itch)\.io|1v1\.lol|miniclip(\.com)?|armor games|newgrounds(\.com)?|kongregate|y8(\.com)?|friv(\.com)?|geoguessr|now\.gg|gartic phone|geforce now|xbox cloud gaming.*)$/],
  ['Roblox','games',/^roblox$/],['Steam','games',/^(welcome to )?steam$| on steam$/],['Epic Games','games',/^epic games store$/],
  ['Discord','other',/^discord$/],['LinkedIn','other',/^linkedin$/],['Quora','other',/^quora$/],['Hacker News','other',/^hacker news$/],['Imgur','other',/^imgur$/],['Tumblr','other',/^tumblr$/],
  ['WhatsApp','other',/^whatsapp( web)?$/],['Telegram','other',/^telegram( web)?$/],['Messenger','other',/^messenger$/],
  ['Sports','other',/^(cricbuzz(\.com)?|espncricinfo(\.com)?|espn(\.com|\.in)?|fotmob|sofascore|livescore(\.com)?|goal\.com|onefootball|bleacher report)$/],
  ['Film and anime lists','other',/^(imdb|letterboxd|rotten tomatoes|myanimelist(\.net)?|anilist|bookmyshow)$/],['Comics','other',/^(mangadex|webtoon|mangakakalot(\.\w+)?|manganato(\.\w+)?|manga plus.*|tapas)$/],
  ['Dating','other',/^(tinder|bumble|hinge|ometv|omegle)$/],['Adult site','other',/^(pornhub(\.com)?|xvideos(\.com)?|xnxx(\.com)?|xhamster|redgifs|onlyfans)$/],
  ['Shopping','other',/^(amazon(\.\w+)*|flipkart(\.com)?|myntra|ajio|nykaa|meesho|ebay|temu|shein|aliexpress|snapdeal|croma|etsy)$/],['Betting','other',/^(dream11|bet365|stake\.com|stake)$/],
];
// Sites that put their own name first, such as "Netflix - Watch TV".
const FIRST=/^(instagram|netflix|jiohotstar|prime video|youtube|reddit|discord|twitch|amazon\.\w+|chess\.com|pinterest|cricbuzz(\.com)?|hianime|roblox|whatsapp|telegram web|pornhub(\.com)?|xvideos(\.com)?|cool ?math games|poki)$/;
const WORK_SITE=/^(github|gitlab|bitbucket|wikipedia|stack overflow|stack exchange|geeksforgeeks|medium|dev community|mdn|arxiv|leetcode|codeforces|codechef|hackerrank|atcoder|kaggle|coursera|udemy|edx|nptel|swayam|youtube studio)$/;
/** The distracting site a page belongs to, or null: {name,group,feed}. */
function site(title){
  const {text,last,first}=siteOf(title);
  if(!text||WORK_SITE.test(last))return null;
  const found=(name,group,feed=false)=>({name,group,feed});
  if(/^youtube shorts$|#shorts\b|^shorts - youtube$/i.test(text))return found('YouTube Shorts','social',true);
  if(/^r\/\w+$|\s:\s*r\/\w+$/i.test(text))return found('Reddit','social');
  const post=text.match(/ on (instagram|threads|x):/i);
  if(post)return found({instagram:'Instagram',threads:'Threads',x:'X'}[post[1].toLowerCase()],'social',true);
  if(/^prime video:/i.test(text))return found('Prime Video','movies');
  const hit=SITES.find(([,,re])=>re.test(last))||(FIRST.test(first)?SITES.find(([,,re])=>re.test(first)):null);
  // A post on Reddit can be about the task. A photo feed never is.
  return hit?found(hit[0],hit[1],hit[1]==='social'&&hit[0]!=='Reddit'):null;
}

const STUDY=new RegExp([
  'neural|machine learning|deep learning|transformer (?:model|architecture|network|explained|from scratch)|vision transformer|transformers? (?:in|for) |attention (?:is all|mechanism|head|layer)|self.attention',
  'gradient|backprop|regression|classif|pytorch|tensorflow|statquest|3blue1brown|karpathy|andrew ng|system design|spring ?boot|\\bjava\\b(?! edition)|\\bc\\+\\+|\\brust (?:lang|programming|tutorial|book|crash|for|in)',
  'docker|kubernetes|postgres|\\bredis\\b|\\bkafka\\b|\\bapis?\\b|backend|frontend|\\breact(?:\\.?js| js| native| hooks?| router| query| course| tutorial| crash)|algorithm|data structure|segment tree|dynamic programming|graph theory|binary search',
  'codeforces|leetcode|codechef|icpc|explained in|lecture|(?<!of )\\bcourses?\\b|tutorial|\\blessons?\\b|programming|coding|\\bdsa\\b|dbms|operating system|computer network|compiler|parser|calculus|linear algebra|\\bmath(?:s|ematics)?\\b|probability|statistics|nptel|gate cse',
  'cuda|gpu computing|\\bmri\\b|medical imaging|radiance field|gaussian splat|research paper|podcast|interview prep|mit ocw|opencourseware|stanford|cs50|freecodecamp|khan academy',
].join('|'),'i');
const TOOLS=/documentation|\bdocs\b|docs\.|devdocs|\bmdn\b|stack ?overflow|stack exchange|github|gitlab|bitbucket|arxiv|\bpapers?\b|research|scholar|\bcourses?\b|syllabus|assignment|leetcode|codeforces|codechef|hackerrank|atcoder|kattis|topcoder|nptel|geeksforgeeks|wikipedia|notion|obsidian|overleaf|google (?:docs|sheets|slides)|\bword\b|\bexcel\b|powerpoint|figma|\bmiro\b|excalidraw|draw\.io|lucidchart|jupyter|\bcolab\b|kaggle|chatgpt|\bclaude\b|\bgemini\b|perplexity|localhost|127\.0\.0\.1/i;
/** Whether a page looks like study or a work tool. Ask site() first: a feed can mention anything. */
const study=title=>STUDY.test(strip(title));
const tool=title=>TOOLS.test(strip(title));

// Words that say nothing about what a task is about.
const COMMON=new Set(('about after again before build call check class code coding complete continue course daily deep design dev development doing email episode exam exercise final finish first focus from full hour hours homework idea into just learn learning lecture lesson live make meeting minute minutes more music new notes official part plan playlist practice prepare prep problem problems project questions read reading report research review revise revision season session short solve some start study studying stuff task tasks test that this time today tomorrow topic trailer tutorial unit update using video videos watch watching week what when with work working write writing your youtube').split(' '));
const stem=w=>w.length>4?w.replace(/(?:ies)$/,'y').replace(/([^s])s$/,'$1'):w;
const words=text=>new Set((String(text||'').toLowerCase().match(/[\p{L}\p{N}+#]{3,}/gu)||[]).filter(w=>!COMMON.has(w)).map(stem).filter(w=>w.length>=4&&!COMMON.has(w)));
/** A page about the task in hand is part of it, wherever it is hosted. Never true for a feed or a front page. */
function fits(title,task){
  const at=site(title);
  if(at?.feed)return false;
  const want=[...words(task)];
  if(!want.length)return false;
  const {parts}=siteOf(title);
  const names=at?SITES.find(([n])=>n===at.name)?.[2]:null;
  const have=words(parts.filter(p=>!names?.test(p)).join(' '));
  return want.filter(w=>have.has(w)).length>=Math.min(2,want.length);
}
module.exports={isBrowser,norm,strip,siteOf,site,study,tool,fits};
