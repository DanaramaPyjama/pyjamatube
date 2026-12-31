// PyjamaTube 1.0.3: follow YouTube channels without an account, and play their videos in Realfin.
// Asking YouTube for a video follows AIOStreams (github.com/Viren070/AIOStreams, packages/web/src/lib/hosts/youtube.ts),
// which is under the GNU AGPL v3, so this add-on is too.
const FRESH = 15 * 60000, PER_CHANNEL = 15, LATEST = 100;
const why = (x) => String((x && x.message) || x || "no reason given").slice(0, 300);
const clean = (x) => String(x === undefined || x === null ? "" : x).trim();
const later = (f, ms) => setTimeout(f, ms);
const AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15";

// ---------- What's remembered on the TV
let followed = [], history = {}, feeds = {}, lengths = {};        // [{id,name,pic}], { video: {title,channel,cid,pos,dur,at,done} }, { channel: {at,videos} }
const loaded = (async () => {
  try { followed = (await app.storage.get("followed")) || []; history = (await app.storage.get("history")) || {}; feeds = (await app.storage.get("feeds")) || {}; lengths = (await app.storage.get("lengths")) || {}; prefs = Object.assign(prefs, (await app.storage.get("prefs")) || {}); } catch (_) {}
})();
// What's chosen with the settings button.
let prefs = { size: 1080, hdr: false, sound: "original", home: true, scope: "all", show: "all" };
const save = (name, value) => Promise.resolve(app.storage.set(name, value)).catch(() => {});
function saveHistory() {
  const keep = Object.entries(history).sort((a, b) => b[1].at - a[1].at).slice(0, 300);
  history = Object.fromEntries(keep); save("history", history);
}
const isFollowed = (id) => followed.some((c) => c.id === id);

// ---------- Asking YouTube
async function tube(what, body) {
  const r = await fetch("https://www.youtube.com/youtubei/v1/" + what + "?prettyPrint=false", { method: "POST",
    headers: { "Content-Type": "application/json", "Origin": "https://www.youtube.com", "X-YouTube-Client-Name": "1", "X-YouTube-Client-Version": "2.20260114.08.00" },
    body: JSON.stringify(Object.assign({ context: { client: { clientName: "WEB", clientVersion: "2.20260114.08.00", hl: "en-GB", gl: "GB" } } }, body)) });
  if (r.status !== 200) throw new Error("YouTube answered " + r.status);
  return r.json();
}
const words = (x) => clean(!x ? "" : typeof x === "string" ? x : x.simpleText !== undefined ? x.simpleText : x.content !== undefined ? x.content : (x.runs || []).map((r) => r.text).join(""));
function findAll(x, test, out = [], depth = 0) {    // every value for which test(key, value) is true, however YouTube nests it
  if (!x || typeof x !== "object" || depth > 40) return out;
  for (const k of Object.keys(x)) { const v = x[k]; if (test(k, v)) out.push(v); else if (v && typeof v === "object") findAll(v, test, out, depth + 1); }
  return out;
}
const channelIn = (x) => findAll(x, (k, v) => k === "browseId" && /^UC[\w-]{22}$/.test(v))[0] || "";
const TIME = /^\d+(?::\d\d)+$/;
function videosIn(data) {
  const out = [], seen = {}, shorts = app.settings.get("shorts") === true || app.settings.get("shorts") === "true";
  findAll(data, (k) => k === "videoRenderer" || k === "gridVideoRenderer" || k === "lockupViewModel").forEach((v) => {
    let x;
    if (v.videoId) {
      if (!shorts && findAll(v, (k, u) => k === "url" && /^\/shorts\//.test(u)).length) return;
      x = { id: v.videoId, title: words(v.title), channel: words(v.ownerText || v.longBylineText || v.shortBylineText), cid: channelIn(v.ownerText || v.longBylineText || v.shortBylineText), length: words(v.lengthText), when: words(v.publishedTimeText) };
      if (!x.length) x.length = findAll(v, (k, u) => k === "simpleText" && TIME.test(u))[0] || "";
    } else {
      if (v.contentType !== "LOCKUP_CONTENT_TYPE_VIDEO" || !v.contentId) return;
      const meta = (v.metadata && v.metadata.lockupMetadataViewModel) || {}, parts = findAll(meta.metadata, (k) => k === "metadataParts").reduce((a, p) => a.concat(p), []).map((p) => words(p && p.text)).filter(Boolean);
      const when = parts.find((t) => /\bago$/.test(t)) || "";
      x = { id: v.contentId, title: words(meta.title), channel: parts.find((t) => t !== when && !/\bviews?$/.test(t)) || "", cid: channelIn(meta), length: findAll(v.contentImage, (k, u) => k === "text" && typeof u === "string" && TIME.test(u))[0] || "", when };
    }
    if (!x.title || seen[x.id]) return;
    seen[x.id] = true; out.push(x);
  });
  return out;
}
const web = (u) => u ? (u.startsWith("//") ? "https:" + u : u) : "";
function channelsIn(data) {
  return findAll(data, (k) => k === "channelRenderer").filter((c) => c.channelId).map((c) => {
    const pics = (c.thumbnail && c.thumbnail.thumbnails) || [], lines = [words(c.videoCountText), words(c.subscriberCountText)];
    return { id: c.channelId, name: words(c.title), pic: web((pics[pics.length - 1] || {}).url), note: lines.find((t) => /subscriber/.test(t)) || "" };
  });
}

// A channel's public feed: its newest 15 or so. The first address leaves out Shorts and live streams.
const plainText = (t) => t.replace(/^<!\[CDATA\[|\]\]>$/g, "").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const inside = (xml, tag) => { const m = xml.match(new RegExp("<" + tag + "[^>]*>([\\s\\S]*?)</" + tag + ">")); return m ? plainText(m[1].trim()) : ""; };
async function feed(channel) {
  const shorts = app.settings.get("shorts") === true || app.settings.get("shorts") === "true", base = "https://www.youtube.com/feeds/videos.xml?";
  const tries = shorts ? ["channel_id=" + channel.id] : ["playlist_id=UULF" + channel.id.slice(2), "channel_id=" + channel.id];
  let last = "no answer";
  for (const t of tries) {
    const r = await fetch(base + t);
    if (r.status !== 200) { last = "YouTube answered " + r.status; continue; }
    const xml = await r.text();
    const videos = xml.split("<entry>").slice(1).filter((e) => shorts || !/href="[^"]*\/shorts\//.test(e)).map((e) => ({ id: inside(e, "yt:videoId"), title: inside(e, "title"), channel: channel.name, cid: channel.id, length: "", at: Date.parse(inside(e, "published")) || 0 })).filter((v) => v.id && v.title);
    if (videos.length || t === tries[tries.length - 1]) return videos.slice(0, PER_CHANNEL);
  }
  throw new Error(last);
}
// The search box on a channel's own page, which goes back further than its newest videos. YouTube says where it is on every channel's page; this is where it was last.
let searchTab = "EgZzZWFyY2jyBgQKAloA";
const boxIn = (d) => findAll(d, (k) => k === "expandableTabRenderer")[0];
async function searchIn(c, text) {
  const d = await tube("browse", { browseId: c.id, query: text, params: searchTab }), box = boxIn(d);
  if (box && box.selected === false) throw new Error("YouTube opened a different page");
  return videosIn(d).map((v) => Object.assign(v, { channel: c.name || v.channel, cid: c.id }));
}
async function channelPage(channel) {               // about 30 videos with their lengths; the feed if that fails
  try {
    const d = await tube("browse", { browseId: channel.id, params: "EgZ2aWRlb3PyBgQKAjoA" }), about = findAll(d, (k) => k === "channelMetadataRenderer")[0] || {};
    const box = boxIn(d), tab = box && box.endpoint && box.endpoint.browseEndpoint && box.endpoint.browseEndpoint.params; if (tab) searchTab = decodeURIComponent(tab);
    if (about.title) channel.name = about.title;
    const pic = about.avatar && about.avatar.thumbnails && about.avatar.thumbnails[0]; if (pic && !channel.pic) channel.pic = web(pic.url);
    const videos = videosIn(d).map((v) => Object.assign(v, { channel: channel.name, cid: channel.id }));
    if (videos.length) return videos;
  } catch (_) {}
  return feed(channel);
}

// ---------- Cards
function ago(at) {
  const m = Math.max(0, (Date.now() - at) / 60000), say = (n, w) => Math.floor(n) + " " + w + (Math.floor(n) === 1 ? "" : "s") + " ago";
  return m < 60 ? say(Math.max(1, m), "minute") : m < 1440 ? say(m / 60, "hour") : m < 10080 ? say(m / 1440, "day") : m < 43200 ? say(m / 10080, "week") : m < 525600 ? say(m / 43200, "month") : say(m / 525600, "year");
}
const clock = (s) => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, two = (n) => (n < 10 ? "0" : "") + n; return (h ? h + ":" + two(m) : m) + ":" + two(s % 60); };
const halfway = (h) => h && !h.done && h.pos > 30 && h.dur > 0;
function card(v, options = {}) {
  const h = history[v.id];
  const menu = [];
  if (v.cid && !options.inChannel) menu.push({ title: "Go to " + (v.channel || "the channel"), onSelect: () => later(() => openChannel({ id: v.cid, name: v.channel, pic: "" }), 400) });
  if (halfway(h)) menu.push({ title: "Play from the beginning", onSelect: () => play(v, true) });
  menu.push(h && h.done ? { title: "Mark as not watched", onSelect: () => { delete history[v.id]; saveHistory(); redraw(); } }
    : { title: "Mark as watched", onSelect: () => { history[v.id] = Object.assign({ title: v.title, channel: v.channel, cid: v.cid, pos: 0, dur: 0 }, h, { done: true, at: Date.now() }); saveHistory(); redraw(); } });
  if (halfway(h)) menu.push({ title: "Forget where I stopped", onSelect: () => { delete history[v.id]; saveHistory(); redraw(); } });
  const when = v.at ? ago(v.at) : v.when || "", length = v.length || lengths[v.id] || (h && h.dur ? clock(h.dur) : "");
  return { id: v.id, title: v.title, label2: options.inChannel ? when : v.channel, plot: [v.channel, when, length].filter(Boolean).join("  ·  "), meta: length,
    badge: h && h.done ? "watched" : "", progress: halfway(h) ? Math.min(1, h.pos / h.dur) : 0, thumb: "https://i.ytimg.com/vi/" + v.id + "/hqdefault.jpg", fanart: "https://i.ytimg.com/vi/" + v.id + "/hq720.jpg", menu };
}

// ---------- The main page
let latest = [], everything = [];
const askedLogo = {};                               // once each time Realfin runs
const pick = (list) => (item) => { const v = list().find((x) => x.id === (item && item.id)); if (v) return play(v); };
const byName = (a, b) => { const x = a.name.toLowerCase(), y = b.name.toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; };
app.list("latest", () => latest.map((v) => card(v)), { style: "landscape", onSelect: pick(() => latest) });
app.list("channels", () => followed.slice().sort(byName).map((c) => ({ id: c.id, title: c.name, thumb: c.pic || undefined })), { style: "poster", onSelect: (i) => { const c = followed.find((x) => x.id === (i && i.id)); if (c) openChannel(c); } });
const isWatched = (v) => Boolean(history[v.id] && history[v.id].done);
// Everything that's been watched, the last one first. Not only what's still in the channels' lists, as those are just the newest.
function seenAll() {
  const known = {}; everything.forEach((v) => { known[v.id] = v; });
  return Object.keys(history).filter((id) => history[id].done && (known[id] || history[id].title)).sort((a, b) => history[b].at - history[a].at).map((id) => known[id] || { id, title: history[id].title, channel: history[id].channel || "", cid: history[id].cid || "" });
}
const SHOW = { all: "All videos", unwatched: "Unwatched", watched: "Watched" };
app.on("filter", async () => {
  await loaded;
  const row = await app.menu("Show", Object.keys(SHOW).map((k) => ({ title: SHOW[k] + (k === prefs.show ? "  ✓" : ""), show: k })));
  if (!row || !SHOW[row.show] || row.show === prefs.show) return;
  prefs.show = row.show; save("prefs", prefs); redraw();
});
function redraw() {
  everything = followed.reduce((all, c) => all.concat((feeds[c.id] && feeds[c.id].videos) || []), []).sort((a, b) => b.at - a.at);
  latest = (prefs.show === "unwatched" ? everything.filter((v) => !isWatched(v)) : prefs.show === "watched" ? seenAll() : everything).slice(0, LATEST);
  const some = followed.length > 0 || Object.keys(history).length > 0;
  app.set("any", latest.length ? "yes" : ""); app.set("hasfollowed", followed.length ? "yes" : "");
  app.set("canfilter", some ? "yes" : ""); app.set("filter", some && prefs.show !== "all" ? SHOW[prefs.show] : "");
  app.set("mainnote", latest.length ? "" : prefs.show === "watched" && some ? "Nothing watched yet." : everything.length ? "You've watched them all." : "Search for a channel, open it and press Follow. Its newest videos will show here.");
  ["home", "latest", "channels", "foundvideos", "channelvideos"].forEach((n) => app.refresh(n));
}
const unwatched = () => everything.filter((v) => !isWatched(v)).slice(0, 20);
let loading = false, checked = 0;
// The row on Home: the 20 newest that haven't been watched. It checks for new videos every half hour, and shows what it already has meanwhile.
// It takes its time when Realfin starts: a row that's there before the others takes the highlight, and Home then opens scrolled down to it.
// The list is kept waiting instead of being handed over empty, as Home may drop an empty row for good.
// How long is up to the person, in Settings > Add-ons, as it depends on how fast their other rows load. HOME_WAIT is for when nothing's chosen.
const HOME_WAIT = 3500, started = Date.now();
function settled() {
  const chosen = parseInt(app.settings.get("homewait"), 10);
  const left = started + (chosen >= 0 ? chosen : HOME_WAIT) - Date.now();
  return left > 0 ? new Promise((r) => setTimeout(r, left)) : Promise.resolve();
}
app.list("home", async () => {
  await loaded;
  if (!prefs.home) return [];                       // turned off with the settings button
  await settled();
  if (Date.now() - checked > FRESH) later(refresh, 0);
  return unwatched().map((v) => { const c = card(v), sharp = "https://i.ytimg.com/vi/" + v.id + "/hq720.jpg"; return Object.assign(c, { thumb: sharp, fanart: sharp, meta: "" }); });
}, { style: "landscape", every: 30, onSelect: pick(unwatched) });
// The feed doesn't say how long a video is, but the channel's page does. One request for a channel with something new.
const measured = {};
async function measure() {
  const missing = (c) => ((feeds[c.id] && feeds[c.id].videos) || []).filter((v) => !v.length && !lengths[v.id]).map((v) => v.id).join();
  const todo = followed.filter((c) => { const m = missing(c); return m && measured[c.id] !== m; });
  let next = 0, found = 0;
  const worker = async () => { while (next < todo.length) { const c = todo[next++]; measured[c.id] = missing(c);
    try { videosIn(await tube("browse", { browseId: c.id, params: "EgZ2aWRlb3PyBgQKAjoA" })).forEach((v) => { if (v.length && !lengths[v.id]) { lengths[v.id] = v.length; found++; } }); measured[c.id] = missing(c); }
    catch (x) { try { console.log("PyjamaTube: no lengths for " + c.name + ": " + why(x)); } catch (_) {} } } };
  await Promise.all([worker(), worker()]);
  if (!found) return;
  const shown = {}; everything.forEach((v) => { if (lengths[v.id]) shown[v.id] = lengths[v.id]; });
  lengths = shown; save("lengths", lengths); redraw();
}
async function refresh(force) {
  await loaded;
  if (loading) return;
  checked = Date.now();
  const old = followed.filter((c) => force || !feeds[c.id] || Date.now() - feeds[c.id].at > FRESH);
  if (!old.length) return measure();
  loading = true; app.set("status", "Checking for new videos…");
  let failed = 0, next = 0;
  const worker = async () => { while (next < old.length) { const c = old[next++]; try { feeds[c.id] = { at: Date.now(), videos: await feed(c) }; } catch (_) { failed++; } } };
  await Promise.all([worker(), worker(), worker(), worker()]);
  loading = false;
  Object.keys(feeds).forEach((id) => { if (!isFollowed(id)) delete feeds[id]; });
  save("feeds", feeds); redraw();
  const bare = followed.filter((c) => !c.pic && !askedLogo[c.id]).slice(0, 10);
  for (const c of bare) { askedLogo[c.id] = true; try { await channelPage(c); } catch (_) {} }
  if (bare.some((c) => c.pic)) { save("followed", followed); app.refresh("channels"); }
  measure();
  app.set("status", failed ? "Couldn't check " + failed + (failed === 1 ? " channel" : " channels") : "");
}

// ---------- Search
let foundChannels = [], foundVideos = [], search = 0;
app.list("foundchannels", () => foundChannels.map((c) => ({ id: c.id, title: c.name, label2: isFollowed(c.id) ? "Following" : c.note, thumb: c.pic || undefined })), { style: "poster", onSelect: (i) => { const c = foundChannels.find((x) => x.id === (i && i.id)); if (c) openChannel(c); } });
app.list("foundvideos", () => foundVideos.map((v) => card(v)), { style: "landscape", onSelect: pick(() => foundVideos) });
const videoIn = (t) => { const m = t.match(/(?:[?&]v=|youtu\.be\/|\/shorts\/|\/live\/|\/embed\/)([\w-]{11})(?![\w-])/); return m ? m[1] : null; };
function showFound(note) {
  app.set("haschannels", foundChannels.length ? "yes" : ""); app.set("hasvideos", foundVideos.length ? "yes" : ""); app.set("resultsnote", note || "");
  app.refresh("foundchannels"); app.refresh("foundvideos");
}
app.on("search", async () => {
  await loaded;
  let text;
  try { text = clean(await app.input("Search YouTube")); } catch (x) { app.toast("The text box didn't open: " + why(x)); return; }
  if (!text) return;
  const link = videoIn(text);
  if (link) return play({ id: link, title: "", channel: "", cid: "" });
  asked = text; const going = look(); app.open("results"); return going;
});
let asked = "";
const plain = (x) => clean(x).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
async function look() {
  const text = asked, mine = ++search, only = prefs.scope === "followed" && followed.length > 0;
  foundChannels = []; foundVideos = []; app.set("query", text);
  app.set("scopetext", followed.length ? WHERE[only ? "followed" : "all"] : "");
  showFound("Searching…");
  if (only) return lookInMine(text, mine);
  const got = await Promise.all([tube("search", { query: text, params: "EgIQAg==" }).then(channelsIn), tube("search", { query: text, params: "EgIQAQ==" }).then(videosIn)].map((x) => x.catch((e) => e)));
  if (mine !== search) return;
  foundChannels = Array.isArray(got[0]) ? got[0].slice(0, 12) : []; foundVideos = Array.isArray(got[1]) ? got[1].slice(0, 40) : [];
  const wrong = got.find((x) => !Array.isArray(x));
  showFound(foundChannels.length || foundVideos.length ? "" : wrong ? "Search didn't work: " + why(wrong) : "Nothing found.");
}
// Only the channels that are followed: each one is asked in turn, five at a time. Titles with the most of the words come first, then each channel's best match, its second, and so on.
async function lookInMine(text, mine) {
  const list = followed.slice(), all = [], parts = plain(text).split(/\s+/).filter(Boolean);
  let next = 0, done = 0, wrong = null, failed = 0;
  const worker = async () => { while (next < list.length && mine === search) { const c = list[next++];
    try { (await searchIn(c, text)).slice(0, 12).forEach((v, i) => { const title = plain(v.title); all.push({ v, i, hits: parts.filter((p) => title.includes(p)).length }); }); } catch (x) { wrong = x; failed++; }
    done++; if (mine === search && done < list.length) app.set("resultsnote", "Searching… " + done + " of " + list.length + " channels"); } };
  await Promise.all([worker(), worker(), worker(), worker(), worker()]);
  if (mine !== search) return;
  if (failed) { try { console.log("PyjamaTube: search failed on " + failed + " of " + list.length + " channels: " + why(wrong)); } catch (_) {} }
  foundChannels = list.filter((c) => { const n = plain(c.name); return parts.length && parts.every((p) => n.includes(p)); }).sort(byName).slice(0, 12);
  foundVideos = all.sort((a, b) => b.hits - a.hits || a.i - b.i).slice(0, 60).map((x) => x.v);
  showFound(foundChannels.length || foundVideos.length ? "" : failed === list.length ? "Search didn't work: " + why(wrong) : "Nothing found in the channels you follow.");
}
const WHERE = { all: "All of YouTube", followed: "Channels I follow" };
app.on("scope", async () => {                       // the same search, somewhere else
  await loaded; if (!asked || !followed.length) return;
  const now = prefs.scope === "followed" ? "followed" : "all";
  const row = await app.menu("Search in", Object.keys(WHERE).map((k) => ({ title: WHERE[k] + (k === now ? "  ✓" : ""), scope: k })));
  if (!row || !WHERE[row.scope] || row.scope === now) return;
  prefs.scope = row.scope; save("prefs", prefs); look();
});

// ---------- One channel
let channel = null, channelVideos = [], channelAsk = 0;
app.list("channelvideos", () => channelVideos.map((v) => card(v, { inChannel: true })), { style: "landscape", onSelect: pick(() => channelVideos) });
function showChannel(note) {
  app.set("channel", channel.name || "Channel"); app.set("following", isFollowed(channel.id) ? "yes" : ""); app.set("followtext", isFollowed(channel.id) ? "Following" : "Follow");
  app.set("haschannelvideos", channelVideos.length ? "yes" : ""); app.set("channelnote", note || ""); app.refresh("channelvideos");
}
async function openChannel(c) {
  const mine = channel = { id: c.id, name: c.name, pic: c.pic };
  const going = newest(mine); app.open("channel"); return going;
}
async function newest(mine) {
  const ask = ++channelAsk, still = () => channel === mine && ask === channelAsk;
  channelVideos = []; app.set("channelquery", ""); showChannel("Loading the videos…");
  try { const got = await channelPage(mine); if (!still()) return; channelVideos = got; showChannel(got.length ? "" : "This channel has no videos to show."); }
  catch (x) { if (still()) showChannel("Couldn't load the videos: " + why(x)); }
}
app.on("newest", () => { if (channel) newest(channel); });
app.on("searchchannel", async () => {
  const mine = channel; if (!mine) return;
  let text;
  try { text = clean(await app.input("Search " + (mine.name || "this channel"))); } catch (x) { app.toast("The text box didn't open: " + why(x)); return; }
  if (!text || channel !== mine) return;
  const ask = ++channelAsk, still = () => channel === mine && ask === channelAsk;
  channelVideos = []; app.set("channelquery", "Results for “" + text + "”"); showChannel("Searching…");
  try { const got = await searchIn(mine, text); if (!still()) return; channelVideos = got.slice(0, 60); showChannel(got.length ? "" : "Nothing found on this channel."); }
  catch (x) { if (still()) showChannel("Search didn't work: " + why(x)); }
});
app.on("follow", async () => {
  const c = channel; if (!c) return;
  await loaded;
  if (isFollowed(c.id)) { followed = followed.filter((x) => x.id !== c.id); delete feeds[c.id]; }
  else followed.push({ id: c.id, name: c.name, pic: c.pic || "" });
  save("followed", followed); showChannel(""); app.refresh("foundchannels"); redraw(); refresh();
});
// ---------- Settings, in Realfin's own menu so it looks like the skin
const CHOICES = {
  size: { name: "Highest quality", options: [[2160, "4K"], [1440, "1440p"], [1080, "1080p"], [720, "720p"], [480, "480p"]] },
  hdr: { name: "HDR", options: [[true, "On, when a video has it"], [false, "Off"]] },
  sound: { name: "Sound", options: [["original", "Original language"], ["en", "English, when a video has it"]] },
  home: { name: "Newest on Home", options: [[true, "On"], [false, "Off"]] },
};
app.on("settings", async () => {
  await loaded;
  for (;;) {                                        // back to this menu after each choice, until Back
    const now = (k) => (CHOICES[k].options.find((o) => o[0] === prefs[k]) || CHOICES[k].options[0])[1].split(",")[0];
    const row = await app.menu("PyjamaTube", Object.keys(CHOICES).map((k) => ({ title: CHOICES[k].name + ": " + now(k), part: k })));
    if (!row || !row.part) return;
    const got = await app.menu(CHOICES[row.part].name, CHOICES[row.part].options.map((o, i) => ({ title: o[1] + (o[0] === prefs[row.part] ? "  ✓" : ""), pick: i })));
    if (!got || got.pick === undefined) return;
    prefs[row.part] = CHOICES[row.part].options[got.pick][0]; save("prefs", prefs);
    if (row.part === "home") app.refresh("home");
  }
});

// The channels, in Realfin's own menu too. Skins can show the logos.
app.on("channels", async () => {
  await loaded;
  const picked = await app.menu("Channels", followed.slice().sort(byName).map((c) => ({ title: c.name, thumb: c.pic || undefined, channel: c.id })));
  const c = picked && followed.find((x) => x.id === picked.channel);
  if (c) openChannel(c);
});

// ---------- Playing
async function player(video, visitor) {
  const headers = { "Content-Type": "application/json", "User-Agent": AGENT, "Origin": "https://www.youtube.com", "Referer": "https://www.youtube.com/", "X-YouTube-Client-Name": "101", "X-YouTube-Client-Version": "1.02" };
  const client = { clientName: "VISIONOS", clientVersion: "1.02", hl: "en", gl: "GB", deviceMake: "Apple", deviceModel: "RealityDevice17,1", osName: "visionOS", osVersion: "26.5.23O471" };
  if (visitor) { headers["X-Goog-Visitor-Id"] = visitor; client.visitorData = visitor; }
  const r = await fetch("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", { method: "POST", headers, body: JSON.stringify({ videoId: video, context: { client }, contentCheckOk: true, racyCheckOk: true }) });
  if (r.status !== 200) throw new Error("YouTube answered " + r.status);
  return r.json();
}
async function find(video) {
  let visitor = null, said = "";
  for (let i = 0; i < 2; i++) {                     // YouTube may refuse at first, but gives a visitor ID to ask again with
    const a = await player(video, visitor), state = a.playabilityStatus || {}, data = a.streamingData || {}, about = a.videoDetails || {};
    if (state.status === "OK") {
      if (about.isLive) throw new Error("live videos don't work yet");
      if (!data.hlsManifestUrl) throw new Error("YouTube gave no address for it");
      const own = (data.adaptiveFormats || []).map((f) => f.audioTrack).find((t) => t && t.audioIsDefault);
      return { url: data.hlsManifestUrl, title: about.title, channel: about.author, cid: about.channelId, dur: Number(about.lengthSeconds) || 0, about: about.shortDescription || "", captions: ((a.captions && a.captions.playerCaptionsTracklistRenderer) || {}).captionTracks || [], language: own && own.id ? own.id.split(".")[0] : "" };
    }
    said = state.reason || state.status || "no answer";
    visitor = a.responseContext && a.responseContext.visitorData;
    if (!visitor) break;
  }
  throw new Error("YouTube says: " + said);
}
const field = (line, name) => { const m = line.match(new RegExp("[:,]" + name + '=("[^"]*"|[^,]*)')); return m ? m[1].replace(/"/g, "") : ""; };
const whole = (u, base) => /^https?:/.test(u) ? u : u.startsWith("/") ? base.match(/^https?:\/\/[^/]+/)[0] + u : base.replace(/[^/]*$/, "") + u;
async function text(url) { const r = await fetch(url); if (r.status !== 200) throw new Error("YouTube's list answered " + r.status); return r.text(); }
// Subtitles: English and the video's own language, written by a person if possible. Never worth holding up the video for.
const stamp = (ms) => { const two = (n, l = 2) => String(n).padStart(l, "0"); ms = Math.max(0, Math.round(ms)); return two(Math.floor(ms / 3600000)) + ":" + two(Math.floor(ms / 60000) % 60) + ":" + two(Math.floor(ms / 1000) % 60) + "." + two(ms % 1000, 3); };
function toVtt(events, auto) {
  const cues = (events || []).filter((e) => e.segs).map((e) => ({ from: e.tStartMs || 0, to: (e.tStartMs || 0) + (e.dDurationMs || 0), text: e.segs.map((s) => s.utf8 || "").join("").replace(/\u200b/g, "").split("\n").map((l) => l.trim()).filter(Boolean).join("\n") })).filter((c) => c.text && c.to > c.from);
  // Automatic ones overlap, for a scrolling effect. One line at a time is easier to read.
  if (auto) cues.forEach((c, i) => { if (cues[i + 1] && cues[i + 1].from > c.from) c.to = Math.min(c.to, cues[i + 1].from); });
  return cues.length ? "WEBVTT\n\n" + cues.map((c) => stamp(c.from) + " --> " + stamp(c.to) + "\n" + c.text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")).join("\n\n") + "\n" : "";
}
async function subtitles(v) {
  const base = (l) => clean(l).toLowerCase().split("-")[0], auto = (t) => t.kind === "asr", all = v.captions.filter((t) => t.baseUrl && t.languageCode);
  const spoken = base((all.find(auto) || {}).languageCode || v.language), want = [];
  [...new Set(["en", spoken])].filter(Boolean).forEach((l) => { const own = all.filter((t) => base(t.languageCode) === l), hand = own.filter((t) => !auto(t)); want.push(...(hand.length ? hand.slice(0, 2) : own.slice(0, 1))); });
  const got = await Promise.all(want.map(async (t) => {
    try {
      const r = await fetch(whole(t.baseUrl.replace(/&fmt=[^&]*/, ""), "https://www.youtube.com/") + "&fmt=json3"), raw = r.status === 200 ? await r.text() : "";
      return { name: words(t.name) || t.languageCode, lang: t.languageCode, vtt: raw ? toVtt(JSON.parse(raw).events, auto(t)) : "", why: raw ? "" : "answered " + r.status + " with nothing" };
    } catch (x) { return { name: t.languageCode, vtt: "", why: why(x) }; }
  }));
  try { console.log("PyjamaTube subtitles: " + all.length + " listed" + got.map((g) => ", " + g.name + (g.vtt ? " ok" : " failed (" + (g.why || "empty") + ")")).join("")); } catch (_) {}
  return got.filter((g) => g.vtt).map((g) => ({ title: g.name, language: g.lang, text: g.vtt }));
}
// YouTube sometimes lists addresses that lead nowhere (404). This is what one answers, or 0 if it doesn't.
async function answer(url) { try { return (await fetch(url, { headers: { "User-Agent": AGENT } })).status; } catch (_) { return 0; } }
const dead = (status) => status === 404 || status === 410 || status === 403;
// A playlist with only the picture and sound that were chosen, for Realfin to play straight from YouTube.
// "last" is for the second try, when it's worth looking for any other version that works.
async function playlist(v, last) {
  const lines = (await text(v.url)).split(/\r?\n/), all = [], sounds = [];
  lines.forEach((line, i) => {
    if (line.startsWith("#EXT-X-STREAM-INF:")) {
      const codecs = field(line, "CODECS"), size = field(line, "RESOLUTION").split("x").map(Number);
      if (!/avc1|vp09/.test(codecs) || size.length < 2) return;      // many TV boxes can't decode AV1
      // "size" is what YouTube would call it, such as 1080, for wide and for upright videos too.
      all.push({ line, url: whole((lines[i + 1] || "").trim(), v.url), size: Math.max(Math.min(...size), Math.round(Math.max(...size) * 9 / 16)), rate: Number(field(line, "BANDWIDTH")) || 0,
        h264: /avc1/.test(codecs), hdr: /vp09\.02/.test(codecs) || /PQ|HLG/.test(field(line, "VIDEO-RANGE")) });
    } else if (line.startsWith("#EXT-X-MEDIA:") && field(line, "TYPE") === "AUDIO" && field(line, "URI")) sounds.push(line);
  });
  // Biggest first, then HDR if it's wanted, then H.264, which is the lightest to play.
  const fits = all.filter((x) => prefs.hdr || !x.hdr).sort((a, b) => b.size - a.size || b.hdr - a.hdr || b.h264 - a.h264 || b.rate - a.rate);
  if (!fits.length) throw new Error("there's no version the TV can play");
  let best = fits.find((x) => x.size <= prefs.size + 8) || fits[fits.length - 1];
  const group = sounds.filter((l) => field(l, "GROUP-ID") === field(best.line, "AUDIO")), speaks = (l, w) => w && field(l, "LANGUAGE").toLowerCase().split("-")[0] === w.toLowerCase().split("-")[0];
  let sound = (prefs.sound !== "original" && group.find((l) => speaks(l, prefs.sound))) || group.find((l) => v.language && field(l, "LANGUAGE") === v.language) || group.find((l) => speaks(l, v.language)) || group.find((l) => field(l, "DEFAULT") === "YES") || group[0];
  try {
    console.log("PyjamaTube offered: " + all.map((x) => x.size + (x.h264 ? " h264" : " vp9") + (x.hdr ? " hdr" : "")).join(", ") + " | sound: " + [...new Set(sounds.map((l) => [field(l, "GROUP-ID"), field(l, "LANGUAGE"), field(l, "NAME"), field(l, "CHANNELS")].filter(Boolean).join(" ")))].join(", ")
      + " | chose " + field(best.line, "RESOLUTION") + " " + field(best.line, "CODECS"));
  } catch (_) {}
  const heard = (l) => l ? answer(whole(field(l, "URI"), v.url)) : 200, [pictureSays, soundSays] = await Promise.all([answer(best.url), heard(sound)]);
  try { console.log("PyjamaTube: picture answers " + pictureSays + ", sound " + soundSays); } catch (_) {}
  if (dead(pictureSays) || dead(soundSays)) {
    try { console.log("PyjamaTube: YouTube's addresses don't work, picture " + pictureSays + ", sound " + soundSays + (last ? ", second try" : "")); } catch (_) {}
    if (!last) return null;
    if (dead(pictureSays)) {
      const others = fits.filter((x) => x !== best && x.size <= prefs.size + 8), say = await Promise.all(others.map((x) => answer(x.url))), works = others.find((x, i) => say[i] === 200);
      try { console.log("PyjamaTube: the others answer " + others.map((x, i) => x.size + (x.h264 ? " h264 " : " vp9 ") + say[i]).join(", ")); } catch (_) {}
      if (!works) throw new Error("YouTube lists this video, but its addresses don't work. It may be worth trying later");
      best = works;
    }
    const same = sounds.filter((l) => field(l, "GROUP-ID") === field(best.line, "AUDIO"));
    if (!same.includes(sound) || dead(soundSays)) {
      const tries = same.filter((l) => l !== sound || !dead(soundSays)), say = await Promise.all(tries.map(heard)), i = say.indexOf(200);
      if (same.length && i < 0) throw new Error("YouTube lists this video, but its sound doesn't work. It may be worth trying later");
      sound = tries[i];
    }
  }
  const quoted = (x) => clean(x).replace(/["\r\n]/g, " "), about = best.line.replace(/,(?:SUBTITLES|CLOSED-CAPTIONS)=(?:"[^"]*"|[^,]*)/g, "");
  return ["#EXTM3U", "#EXT-X-INDEPENDENT-SEGMENTS"].concat(sound ? '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="' + field(best.line, "AUDIO") + '",NAME="' + (quoted(field(sound, "NAME")) || "Sound") + '",' + (field(sound, "LANGUAGE") ? 'LANGUAGE="' + quoted(field(sound, "LANGUAGE")) + '",' : "") + 'DEFAULT=YES,AUTOSELECT=YES,URI="' + whole(field(sound, "URI"), v.url) + '"' : [], about, best.url).join("\n") + "\n";
}
// ---------- Skipping sponsors, with SponsorBlock (sponsor.ajay.app): times sent in by its users, under CC BY-NC-SA 4.0
// It's only told the first 4 characters of a scrambled form (SHA-256) of the video's ID, which many videos share, so it can't tell which one is playing.
const SKIPS = { sponsor: "a sponsor", selfpromo: "some self-promotion", interaction: "a reminder to subscribe" };
const SKIPPING = { sponsor: ["sponsor"], more: ["sponsor", "selfpromo", "interaction"] };
function sha256(text) {
  const primes = []; for (let n = 2; primes.length < 64; n++) if (primes.every((p) => n % p)) primes.push(n);
  const part = (x) => ((x - Math.floor(x)) * 4294967296) | 0, K = primes.map((p) => part(Math.cbrt(p))), H = primes.slice(0, 8).map((p) => part(Math.sqrt(p)));
  const turn = (x, n) => (x >>> n) | (x << (32 - n)), size = ((text.length + 8) >> 6) + 1, w = new Array(size * 16).fill(0);
  for (let i = 0; i < text.length; i++) w[i >> 2] |= text.charCodeAt(i) << (24 - (i % 4) * 8);
  w[text.length >> 2] |= 0x80 << (24 - (text.length % 4) * 8); w[size * 16 - 1] = text.length * 8;
  for (let b = 0; b < size; b++) {
    const m = w.slice(b * 16, b * 16 + 16), s = H.slice();
    for (let i = 0; i < 64; i++) {
      if (i > 15) { const x = m[i - 15], y = m[i - 2]; m[i] = (m[i - 16] + (turn(x, 7) ^ turn(x, 18) ^ (x >>> 3)) + m[i - 7] + (turn(y, 17) ^ turn(y, 19) ^ (y >>> 10))) | 0; }
      const one = (s[7] + (turn(s[4], 6) ^ turn(s[4], 11) ^ turn(s[4], 25)) + ((s[4] & s[5]) ^ (~s[4] & s[6])) + K[i] + m[i]) | 0;
      const two = ((turn(s[0], 2) ^ turn(s[0], 13) ^ turn(s[0], 22)) + ((s[0] & s[1]) ^ (s[0] & s[2]) ^ (s[1] & s[2]))) | 0;
      s.pop(); s.unshift((one + two) | 0); s[4] = (s[4] + one) | 0;
    }
    s.forEach((x, i) => { H[i] = (H[i] + x) | 0; });
  }
  return H.map((x) => (x >>> 0).toString(16).padStart(8, "0")).join("");
}
async function sponsors(id, dur) {
  const wanted = SKIPPING[app.settings.get("sponsors")];
  if (!wanted || !app.player) return [];
  const q = (x) => encodeURIComponent(JSON.stringify(x));
  const r = await fetch("https://sponsor.ajay.app/api/skipSegments/" + sha256(id).slice(0, 4) + "?categories=" + q(wanted) + "&actionTypes=" + q(["skip"]));
  if (r.status === 404) return [];                   // nobody has sent any in
  if (r.status !== 200) throw new Error("SponsorBlock answered " + r.status);
  const mine = (await r.json()).find((x) => x.videoID === id), out = [];
  ((mine && mine.segments) || []).filter((s) => s.segment && s.segment[1] - s.segment[0] > 1 && wanted.includes(s.category))
    .filter((s) => !(s.videoDuration > 0 && dur > 0 && Math.abs(s.videoDuration - dur) > 3))      // the video has been edited since, so the times are wrong
    .sort((a, b) => a.segment[0] - b.segment[0]).forEach((s) => {
      const last = out[out.length - 1], from = s.segment[0], to = dur > 0 ? Math.min(s.segment[1], dur - 1) : s.segment[1];
      if (last && from <= last.to + 1) last.to = Math.max(last.to, to); else out.push({ from, to, what: SKIPS[s.category], done: false });
    });
  return out;
}
// Realfin only says where the video is every 10 seconds or so, and whenever something changes. In between, this keeps time itself.
let skipTimer = null, seen = { pos: 0, at: 0, state: "" };
function planSkip() {
  if (skipTimer !== null) clearTimeout(skipTimer);
  skipTimer = null;
  if (!playing || !playing.skips || seen.state !== "playing") return;
  const pos = seen.pos + (Date.now() - seen.at) / 1000, next = playing.skips.find((s) => !s.done && s.to > pos + 1);
  if (!next) return;
  skipTimer = setTimeout(() => {
    skipTimer = null; next.done = true;              // once only, so going back to watch it works
    try { app.player.seek(next.to); say("Skipped " + next.what); seen = { pos: next.to, at: Date.now(), state: "playing" }; } catch (x) { try { console.log("PyjamaTube couldn't skip: " + why(x)); } catch (_) {} }
    planSkip();
  }, Math.max(0, (next.from - pos) * 1000));
}

// ---------- Chapters, for Realfin's own chapter list and seek bar. YouTube's list has a picture for each, and its automatic ones. If it doesn't come, the times in the description do.
const seconds = (x) => x.split(":").reduce((a, n) => a * 60 + Number(n), 0);
function tidy(list, dur) {                           // in order, one for each time, inside the video. Realfin needs at least two
  const at = {}, out = list.filter((c) => c.title && c.start >= 0 && !(dur > 0 && c.start >= dur) && !at[c.start] && (at[c.start] = true)).sort((a, b) => a.start - b.start).slice(0, 500);
  return out.length > 1 ? out : [];
}
function written(about, dur) {                       // as YouTube reads them: at least three, from 0:00, each later than the last
  const out = [];
  String(about).split(/\r?\n/).forEach((line) => {
    const first = line.match(/^[^\p{L}\p{N}]*(\d{1,2}(?::\d\d){1,2})(?!\d)[^\p{L}\p{N}"'(]*(.+)$/u), last = !first && line.match(/^(.+?)[^\p{L}\p{N}"'!?)]+(\d{1,2}(?::\d\d){1,2})\W*$/u);
    const c = first ? { title: clean(first[2]), start: seconds(first[1]) } : last ? { title: clean(last[1]), start: seconds(last[2]) } : null;
    if (c && c.title && (out.length ? c.start > out[out.length - 1].start : c.start === 0)) out.push(c);
  });
  return out.length > 2 ? tidy(out, dur) : [];
}
async function listed(id, dur) {
  const data = await tube("next", { videoId: id }), all = [];
  const pic = (x) => { const p = ((x && x.thumbnails) || []).slice().sort((a, b) => (b.width || 0) - (a.width || 0))[0], url = p && p.url ? p.url.replace(/^\/\//, "https://") : ""; return /^https:\/\/i\.ytimg\.com\//.test(url) ? url : ""; };
  const add = (key, list) => { if (list.length > 1) all.push({ auto: /auto/i.test(key), list }); };
  const one = (title, start, image) => Object.assign({ title: words(title), start }, image ? { image } : {});
  // on the seek bar
  findAll(data, (k) => k === "markersMap").forEach((map) => (Array.isArray(map) ? map : []).forEach((m) => {
    if (/CHAPTERS/.test(m.key)) add(m.key, ((m.value && m.value.chapters) || []).map((c) => c.chapterRenderer).filter(Boolean).map((c) => one(c.title, Math.floor((Number(c.timeRangeStartMillis) || 0) / 1000), pic(c.thumbnail))));
  }));
  // and in the panel beside the video
  findAll(data, (k) => k === "engagementPanelSectionListRenderer").forEach((p) => {
    const name = String(p.panelIdentifier || p.targetId || ""); if (!/chapters/.test(name)) return;
    add(name, findAll(p, (k) => k === "macroMarkersListItemRenderer").filter((c) => TIME.test(words(c.timeDescription))).map((c) => one(c.title, seconds(words(c.timeDescription)), pic(c.thumbnail))));
  });
  const hand = all.filter((x) => !x.auto), best = (hand.length ? hand : all).map((x) => tidy(x.list, dur)).sort((a, b) => b.length - a.length || b.filter((c) => c.image).length - a.filter((c) => c.image).length)[0];
  return best || [];
}

let playing = null, starting = false;
function nowPlaying(x) { playing = x; app.set("playing", x ? "yes" : ""); app.set("qrready", x ? "yes" : ""); if (!x) planSkip(); }
async function play(v, fromStart) {
  if (starting) return;
  starting = true;
  try {
    await loaded;
    say("Opening " + (v.title || "the video") + "…");
    const can = Boolean(app.player && typeof app.player.update === "function");      // an older Realfin can't show them
    let theirs = null;
    const asked = can ? listed(v.id, 0).then((c) => { theirs = c; }, (x) => { theirs = []; try { console.log("PyjamaTube: no chapters: " + why(x)); } catch (_) {} }) : null;
    const found = await find(v.id);
    const skips = sponsors(v.id, found.dur).catch((x) => { try { console.log("PyjamaTube: no sponsor times: " + why(x)); } catch (_) {} return []; });
    const ready = async () => await playlist(found) || playlist(await find(v.id), true);
    const [list, subs] = await Promise.all([ready(), Promise.race([subtitles(found).catch(() => []), new Promise((r) => setTimeout(() => r([]), 4000))])]);
    const h = history[v.id], from = !fromStart && halfway(h) ? Math.max(0, Math.floor(h.pos - 5)) : 0;
    const what = { playlist: list, title: found.title || v.title, subtitle: found.channel || v.channel, headers: { "User-Agent": AGENT } };
    if (subs.length) what.subtitles = subs;
    if (from) what.from = from;
    const own = can ? written(found.about, found.dur) : [], fits = () => { const c = tidy(theirs || [], found.dur); return c.length ? c : own; }, first = can ? fits() : [];
    if (first.length) what.chapters = first;
    const late = can && theirs === null;             // YouTube's list hasn't come yet
    if (playing) saveHistory();                      // one video straight after another
    const mine = { id: v.id, title: what.title, channel: what.subtitle, cid: found.cid || v.cid, dur: found.dur, from, saved: 0, since: Date.now() };
    seen = { pos: 0, at: 0, state: "" }; nowPlaying(mine); planSkip();
    skips.then((s) => { mine.skips = s; if (playing === mine) planSkip(); });
    try { await app.play(what); } catch (x) { if (playing === mine) nowPlaying(null); throw x; }
    if (late) asked.then(async () => { const c = fits(); if (playing === mine && c !== own && c.length) await app.player.update({ chapters: c }); }).catch((x) => { try { console.log("PyjamaTube couldn't add the chapters: " + why(x)); } catch (_) {} });
    later(() => { if (playing === mine) others().catch(() => {}); }, 5000);      // so the strip is ready when it's asked for
  } catch (x) { app.toast("Couldn't play it: " + why(x)); }
  starting = false;
}
app.on("playback", (e) => {
  if (!e || !playing) return;
  if (clean(e.title) !== clean(playing.title)) { if (e.state === "playing" && Date.now() - playing.since > 15000) nowPlaying(null); return; }      // not ours. Just after starting, it can still be the video before
  const pos = Number(e.position) || 0, dur = Number(e.duration) || playing.dur, stopped = e.state === "stopped";
  seen = { pos, at: Date.now(), state: e.state }; planSkip();
  if (pos > 5 && dur > 0) {
    const done = pos > dur * 0.95 || (dur - pos < 15 && pos > dur / 2);
    history[playing.id] = { title: playing.title, channel: playing.channel, cid: playing.cid, pos: done ? 0 : pos, dur, at: Date.now(), done };
    if (stopped || e.state === "paused" || Date.now() - playing.saved > 25000) { playing.saved = Date.now(); saveHistory(); }
  }
  if (stopped) { saveHistory(); nowPlaying(null); redraw(); }
});

// ---------- More from this channel, in a strip over the video
let more = [];
const strips = {};                                  // { channel: { at, videos } }
app.list("more", () => more.map((v) => card(v, { inChannel: true })), { style: "landscape", onSelect: pick(() => more) });
async function others() {
  const now = playing;
  if (!now || !now.cid) return everything.slice(0, 40);
  const had = strips[now.cid];
  if (!had || Date.now() - had.at > FRESH) strips[now.cid] = { at: Date.now(), videos: await channelPage({ id: now.cid, name: now.channel, pic: "" }) };
  return strips[now.cid].videos.filter((v) => v.id !== now.id);      // newest first, as YouTube lists them
}
// From a skin's button, or our own in Realfin's player. With something else playing, it shows the newest from every channel.
app.on("more", async () => {
  await loaded;
  const now = playing, show = (list, note) => { more = list; app.set("hasmore", list.length ? "yes" : ""); app.set("morenote", note); app.refresh("more"); };
  app.set("morename", now && now.cid ? now.channel || "This channel" : "Newest videos");
  const asked = others().then((list) => show(list, list.length ? "" : now ? "Nothing else from this channel." : "Follow some channels in PyjamaTube first."), (x) => show([], "Couldn't load the videos: " + why(x)));
  show([], "Loading the videos…");
  await Promise.race([asked, new Promise((r) => setTimeout(r, 2500))]);      // open it with the videos in place if they come quickly
  app.open("more");
});

// ---------- A QR code of the video's address, to open it on a phone. Made here, so no website is told.
// Always the same size (version 2, level L: 25 x 25 squares), which holds 32 characters. "https://youtu.be/" and an ID is 28.
function qrRows(text) {
  const N = 25, bits = [], put = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >> i) & 1); };
  if (text.length > 32) throw new Error("the address is too long");
  put(4, 4); put(text.length, 8); for (const c of text) put(c.charCodeAt(0), 8);
  for (let i = 0; i < 4 && bits.length < 272; i++) bits.push(0);
  while (bits.length % 8) bits.push(0);
  const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  for (let p = 236; data.length < 34; p ^= 236 ^ 17) data.push(p);
  // Ten more bytes, so a phone can repair what it misreads (Reed-Solomon)
  const times = (a, b) => { let r = 0; for (; b; b >>= 1) { if (b & 1) r ^= a; a = (a << 1) ^ (a & 128 ? 285 : 0); } return r; };
  let gen = [1]; for (let i = 0, root = 1; i < 10; i++, root = times(root, 2)) { const g = gen.concat(0); gen.forEach((c, k) => { g[k + 1] ^= times(c, root); }); gen = g; }
  const rest = data.concat(Array(10).fill(0));
  for (let i = 0; i < 34; i++) { const lead = rest[i]; gen.forEach((c, k) => { rest[i + k] ^= times(c, lead); }); }
  const stream = []; for (const b of data.concat(rest.slice(34))) for (let i = 7; i >= 0; i--) stream.push((b >> i) & 1);
  // The parts that never change
  const base = Array.from({ length: N }, () => Array(N).fill(0)), fixed = Array.from({ length: N }, () => Array(N).fill(false));
  const set = (x, y, v) => { if (x >= 0 && y >= 0 && x < N && y < N) { base[y][x] = v ? 1 : 0; fixed[y][x] = true; } };
  for (let i = 0; i < N; i++) { set(i, 6, i % 2 === 0); set(6, i, i % 2 === 0); }
  const ring = (cx, cy, size, on) => { for (let y = -size; y <= size; y++) for (let x = -size; x <= size; x++) set(cx + x, cy + y, on(Math.max(Math.abs(x), Math.abs(y)))); };
  [[3, 3], [21, 3], [3, 21]].forEach((c) => ring(c[0], c[1], 4, (d) => d !== 2 && d !== 4)); ring(18, 18, 2, (d) => d !== 1);
  const format = (m, mask) => {
    let r = 8 | mask, f; for (f = r << 10, r = f; r >> 10;) r ^= 1335 << (Math.floor(Math.log2(r)) - 10);
    f = (f | r) ^ 21522; const bit = (i) => (f >> i) & 1, to = (x, y, v) => { m[y][x] = v; fixed[y][x] = true; };
    for (let i = 0; i < 6; i++) to(8, i, bit(i)); to(8, 7, bit(6)); to(8, 8, bit(7)); to(7, 8, bit(8)); for (let i = 9; i < 15; i++) to(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) to(N - 1 - i, 8, bit(i)); for (let i = 8; i < 15; i++) to(8, N - 15 + i, bit(i)); to(8, N - 8, 1);
  };
  format(base, 0);
  const masks = [(x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => (x * y) % 2 + (x * y) % 3, (x, y) => ((x * y) % 2 + (x * y) % 3) % 2, (x, y) => ((x + y) % 2 + (x * y) % 3) % 2];
  // Eight patterns are allowed. The one with the fewest blobs, long lines and false corners is the easiest to scan.
  const cost = (m) => {
    let sum = 0, dark = 0;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { dark += m[y][x]; if (x && y && m[y][x] === m[y - 1][x] && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x - 1]) sum += 3; }
    for (const line of m.map((r) => r.join("")).concat(m.map((_, x) => m.map((r) => r[x]).join("")))) { (line.match(/0{5,}|1{5,}/g) || []).forEach((r) => { sum += r.length - 2; }); sum += 40 * (line.match(/(?=0000(?=1011101)|1011101(?=0000))/g) || []).length; }
    return sum + 10 * Math.floor(Math.abs(dark / (N * N) - 0.5) * 20);
  };
  let best = null;
  masks.forEach((off, mask) => {
    const m = base.map((r) => r.slice()); let i = 0;
    for (let right = N - 1; right > 0; right -= 2) {
      if (right === 6) right = 5;
      for (let k = 0; k < N; k++) for (let j = 0; j < 2; j++) {
        const x = right - j, y = ((right + 1) & 2) === 0 ? N - 1 - k : k;
        if (!fixed[y][x]) { m[y][x] = (stream[i++] || 0) ^ (off(x, y) === 0 ? 1 : 0); }
      }
    }
    format(m, mask); const c = cost(m); if (!best || c < best.c) best = { c, m };
  });
  return best.m;
}
app.on("qr", () => {
  if (!playing) { app.toast("That isn't playing from PyjamaTube."); return; }
  try {
    const link = "youtu.be/" + playing.id;
    qrRows("https://" + link).forEach((row, y) => app.set("qr" + y, row.map((on, x) => (on ? "abcdefghijklmnopqrstuvwxy"[x] : "")).join("")));      // PyjamaTube.xml has a square for each letter
    app.set("qrlink", link); app.open("qr");
  } catch (x) { app.toast("Couldn't make the QR code: " + why(x)); }
});

app.on("open", () => { refresh(); });
app.on("refresh", () => { refresh(); });            // for skins that show the videos on their own pages
app.on("setting", (name) => { if (!name || name === "shorts" || (name && name.id === "shorts")) refresh(true); });
["status", "query", "resultsnote", "channelnote", "any", "hasfollowed", "haschannels", "hasvideos", "haschannelvideos", "following", "playing", "qrready", "qrlink", "hasmore", "morenote", "morename"].forEach((n) => app.set(n, ""));
app.set("followtext", "Follow");
loaded.then(() => { redraw(); app.set("ready", "yes"); });

// Messages that only say what's happening can be turned off. Ones that say something went wrong always show.
function say(text) { if (String(app.settings.get("messages")) !== "false") app.toast(text); }
