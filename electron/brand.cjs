// The app's name, in one place. The build name is `productName` in package.json, the phone's is in strings.xml.
const NAME = "Adret";
const isSelf = (app) => String(app || "").toLowerCase().replace(/\.exe$/, "") === NAME.toLowerCase();
/** The browser name a site sees, without this program's own mark. */
const plainAgent = (ua) => String(ua || "").replace(/\s(electron|adret)\/\S+/gi, "");
module.exports = { NAME, isSelf, plainAgent };
