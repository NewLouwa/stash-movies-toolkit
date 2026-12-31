"""Movies - the server half: lookups, saving, and background runs.

Stash serves its pages with a Content-Security-Policy whose connect-src is
'self', so the plugin's page cannot call another site itself ("Failed to
fetch", user report on 0.1.0). Everything that reaches outside Stash runs
here, and since 0.3.0 so does the saving, so the same code serves "Run here"
(the page calls one movie at a time through runPluginOperation) and "Run in
the background" (a Stash task that goes on after the browser is closed).

Outside Stash, two things only, each to a fixed host: ThePornDB's movie and
scene endpoints (the path is checked) and Adult Empire's title search. This
is not a way to fetch anything else. Standard library only, so it runs on
any Stash with Python 3.6 or later.

The rules here mirror Movies.js (scene numbers, what a movie lacks, what a
scene keeps); scripts/test_movies.js runs the same cases against both.
"""
import errno
import html
import http.client
import os
import json
import re
import socket
import ssl
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

PLUGIN_ID = "MoviesToolkit"
# The page asks for it (ping) and says "update the server part" when this
# copy is older than the page: Stash can serve a new page with an old .py
# (Scenes Toolkit's handshake; validate.sh checks .yml, .py and .js agree).
PLUGIN_VERSION = "3.0.2"
# What this plugin keeps in Suite Data's store when that plugin is
# installed (Stash.sd_read); everything else stays in the plugin config.
DATA_KEYS = ["log", "sceneDefaults", "run", "runStop", "runJob"]
API = "https://api.theporndb.net"
AE = "https://www.adultempire.com"
UA = "Mozilla/5.0 (stash-movies-plugin)"
LOG_MAX = 40
FULL_SEC = 70 * 60
# 1.3.0: the scan (a Stash task) keeps what it found here, in the plugin's
# own folder, for the page to pull (Scenes Toolkit's results file)
RESULTS = "results.json"
LOOK_DAYS = 14            # a movie scanned since is skipped unless asked again
CACHE_V = 5               # the page's CACHE_V: a look-up's shape
STOP_EVERY = 3            # a run reads the user's Stop at most this often (seconds)
# what encodeURIComponent leaves in a title: letters, digits, %xx and -_.!~*'()
PATH_OK = re.compile(r"^/(movies|scenes)(/[A-Za-z0-9._~%!*'()-]+)?(\?[A-Za-z0-9._~%&=+!*'()-]*)?$")
SRC_NAME = {"tpdb_scene":"TPDB · Fiche de scène", "adm": "Adult DVD Marketplace", "afdb": "Adult Film Database", "stashdb": "StashDB", "ade": "Adult Empire", "data18": "data18", "iafd": "IAFD", "tpdb": "ThePornDB", "name": "file names"}
SRC_ORDER = ["adm", "afdb", "ade", "data18", "iafd", "tpdb"]
# Tags Toolkit (another plugin here) parks unused tags under its own "Unused"
# tag and makes group and category tags whose description starts with this.
# A match must not quietly add those back and undo its clean-up (audit A5).
ORG_MARK = "Made by Tag Atlas"
PARKED_UNDER = "Unused"


def answer(output=None, error=None):
    sys.stdout.write(json.dumps({"output": output, "error": error}))
    sys.stdout.flush()


def say(level, msg):
    # Stash's plugin log protocol: \x01 + level + \x02 + text, on stderr;
    # level "p" is a task's progress, 0..1
    sys.stderr.write("\x01%s\x02%s\n" % (level, msg))
    sys.stderr.flush()


# ═══ Calls to sites outside Stash: IPv4 first, one retry, plain reasons ═════
# 2026-11-19 (a Stash in Docker with no IPv6 route): a site such as
# stashdb.org has IPv6 and IPv4 addresses. Python's own connect tries them
# in the resolver's order, IPv6 first, and since 3.11 raises the FIRST
# failure, so when the IPv4 connect timed out (a busy uplink) the page said
# "Network unreachable" (the instant IPv6 one) and hid what really failed.
# Every call to the internet goes through net_open: IPv4 first (IPv6 only
# when this machine can route it, or the name has nothing else), at most
# NET_CONNECT seconds per address, one retry after NET_PAUSE when the
# connection failed and the call is safe to repeat, and net_why for the
# words. A handler of its own rather than a patched socket.getaddrinfo for
# the whole process: Stash's own GraphQL (often localhost / ::1) keeps
# Python's behaviour, and a test's stubbed sockets cannot leak into other
# calls. The same copy in every toolkit that calls outside (check_shared.py
# NET_PY_SHARED).
NET_CONNECT = 15          # seconds one address may take to connect
NET_PAUSE = 2             # seconds before the one retry
NET_STATE = {}            # this process's answer to "can IPv6 be routed"
# a global IPv6 address only for the route look-up (nothing is sent to it)
NET_V6_PROBE = ("2001:4860:4860::8888", 53)
# the failures a second try may get past: a busy or dropped connection
NET_AGAIN = ("connect", "slow", "dns-again", "route", "reset")
NET_WORDS = {
    "connect": "connecting timed out; the Stash server's internet connection looks busy or down",
    "slow": "it did not answer in time; the Stash server's internet connection, or the site, looks busy",
    "dns-again": "its name could not be looked up (DNS) just now; the Stash server's internet connection or DNS looks down",
    "dns": "its name could not be looked up (DNS)",
    "route": "there is no network route to it; the Stash server's internet connection looks down",
    "refused": "the connection was refused",
    "reset": "the connection was cut off",
    "tls": "the secure connection (TLS) failed",
    "answer": "its answer could not be read",
}


def net_v6_route():
    """Whether this machine can route IPv6 at all, asked once per process:
    a UDP socket's connect only looks the route up, nothing is sent."""
    if "v6" not in NET_STATE:
        s = None
        try:
            s = socket.socket(socket.AF_INET6, socket.SOCK_DGRAM)
            s.connect(NET_V6_PROBE)
            NET_STATE["v6"] = True
        except (OSError, AttributeError, ValueError):
            NET_STATE["v6"] = False
        finally:
            if s is not None:
                s.close()
    return NET_STATE["v6"]


def net_order(infos):
    """getaddrinfo's answers, IPv4 first; IPv6 kept only when this machine
    can route it or the name has no IPv4 address."""
    v4 = [i for i in infos if i[0] == socket.AF_INET]
    v6 = [i for i in infos if i[0] == socket.AF_INET6]
    rest = [i for i in infos if i[0] not in (socket.AF_INET, socket.AF_INET6)]
    return v4 + (v6 if not v4 or net_v6_route() else []) + rest


def net_connect(address, timeout=None, source_address=None):
    """socket.create_connection in net_order's order, NET_CONNECT at most
    per address. The error raised is the first address's (IPv4's): the one
    that says what really failed."""
    host, port = address[0], address[1]
    wait = timeout if isinstance(timeout, (int, float)) else socket.getdefaulttimeout()
    errors = []
    for fam, kind, proto, _name, addr in net_order(socket.getaddrinfo(host, port, 0, socket.SOCK_STREAM)):
        s = None
        try:
            s = socket.socket(fam, kind, proto)
            s.settimeout(min(wait, NET_CONNECT) if wait else NET_CONNECT)
            if source_address:
                s.bind(source_address)
            s.connect(addr)
            s.settimeout(wait)
            return s
        except OSError as e:
            errors.append(e)
            if s is not None:
                s.close()
    if errors:
        raise errors[0]
    raise OSError("no address for %s" % host)


class NetHTTP(http.client.HTTPConnection):
    def __init__(self, *a, **k):
        http.client.HTTPConnection.__init__(self, *a, **k)
        self._create_connection = net_connect


class NetHTTPS(http.client.HTTPSConnection):
    def __init__(self, *a, **k):
        http.client.HTTPSConnection.__init__(self, *a, **k)
        self._create_connection = net_connect


class NetHTTPHandler(urllib.request.HTTPHandler):
    def http_open(self, req):
        return self.do_open(NetHTTP, req)


class NetHTTPSHandler(urllib.request.HTTPSHandler):
    def https_open(self, req):
        return self.do_open(NetHTTPS, req, context=self._context)


def net_opener(context=None, *handlers):
    """urllib's opener with net_connect underneath (build_opener leaves out
    its own HTTP and HTTPS handlers when these are given)."""
    return urllib.request.build_opener(NetHTTPHandler(), NetHTTPSHandler(context=context), *handlers)


def net_safe(req):
    """A call that may be sent again: a GET or HEAD, or a GraphQL query
    (not a mutation) sent by POST. A write is never sent twice."""
    m = req.get_method()
    if m in ("GET", "HEAD"):
        return True
    if m != "POST" or not req.data:
        return False
    try:
        q = json.loads(req.data.decode("utf-8")).get("query")
    except (ValueError, AttributeError, UnicodeDecodeError):
        return False
    return isinstance(q, str) and not re.match(r"\s*mutation\b", q)


def net_kind(e):
    """What failed, as one of NET_WORDS' keys (None for an HTTP answer).
    urllib wraps what failed while connecting and sending in a URLError;
    a timeout waiting for the answer comes bare."""
    if isinstance(e, urllib.error.HTTPError):
        return None
    wrapped = isinstance(e, urllib.error.URLError)
    r = e.reason if wrapped else e
    if isinstance(r, str):
        return "connect" if "timed out" in r else "other"
    if isinstance(r, socket.timeout) or (isinstance(r, OSError) and r.errno == errno.ETIMEDOUT):
        return "connect" if wrapped else "slow"
    if isinstance(r, socket.gaierror):
        return "dns-again" if r.errno == getattr(socket, "EAI_AGAIN", -3) else "dns"
    if isinstance(r, ssl.SSLError) or isinstance(r, ssl.CertificateError):
        return "tls"
    if isinstance(r, ConnectionRefusedError):
        return "refused"
    if isinstance(r, (ConnectionResetError, ConnectionAbortedError, BrokenPipeError, http.client.RemoteDisconnected)):
        return "reset"
    if isinstance(r, OSError) and r.errno in (errno.ENETUNREACH, errno.EHOSTUNREACH, getattr(errno, "ENETDOWN", -1)):
        return "route"
    if isinstance(r, ValueError):
        return "answer"
    return "other"


def net_why(name, e):
    """"<name> could not be reached from the Stash server: <what failed, in
    plain words> (<the raw error, short>)"."""
    if isinstance(e, urllib.error.HTTPError):
        return "%s answered %s" % (name, e.code)
    r = e.reason if isinstance(e, urllib.error.URLError) else e
    raw = re.sub(r"\s+", " ", str(r) or type(r).__name__).strip()[:80]
    if getattr(e, "net_tries", 1) > 1:
        raw = "tried twice; " + raw
    return "%s could not be reached from the Stash server: %s (%s)" % (name, NET_WORDS.get(net_kind(e), "the connection failed"), raw)


def net_open(req, timeout, context=None, retry=None, opener=None):
    """urlopen for a site outside Stash, through net_connect, asked once
    more after NET_PAUSE when the connection failed in a way a second try
    may get past and the call is safe to repeat (net_safe, unless `retry`
    says). An HTTP answer (404, 401, 429...) is raised as it came, never
    asked again here. A failure after the retry carries net_tries = 2 for
    net_why."""
    again = net_safe(req) if retry is None else retry
    op = opener or net_opener(context)
    for n in (1, 2):
        try:
            return op.open(req, timeout=timeout)
        except urllib.error.HTTPError:
            raise
        except OSError as e:          # a URLError, a timeout, a reset
            if n == 2 or not again or net_kind(e) not in NET_AGAIN:
                if n == 2:
                    e.net_tries = 2
                raise
            time.sleep(NET_PAUSE)


# ═══ Pure (tested from scripts/test_movies.js, same cases as the page) ═══════

def lc(s):
    return str(s if s is not None else "").strip().lower()


def norm(s):
    return re.sub(r"[^a-z0-9]+", "", lc(s).replace("&", "and"))


def fold(s):
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")



ADM = "https://www.adultdvdmarketplace.com"
DISC_SUFFIX = re.compile(r"\s*\(\s*\d+\s*(?:disc|disk|dvd)s?\s*(?:set)?\s*\)\s*$", re.I)


def catalog_link(url):
    m = re.fullmatch(r"https?://(?:www\.)?adultdvdmarketplace\.com/(?:dvd_view_(\d+)\.html|xcart/adult_dvd/dvd_view\.php\?adult_dvd_id=(\d+))(?:[&#?].*)?", url, re.I)
    if m:
        ident = m.group(1) or m.group(2)
        return {"src": "adm", "key": "adm:" + ident, "url": ADM + "/dvd_view_" + ident + ".html"}
    m = re.fullmatch(r"https?://(?:www\.)?adultfilmdatabase\.com/video/([a-z0-9._~%/-]+)(?:[?#].*)?", url, re.I)
    if m:
        return {"src": "afdb", "key": "afdb:" + m.group(1).lower().rstrip("/"), "url": url}


def adm_page(url):
    req = urllib.request.Request(url)
    with net_open(req, 15, retry=False) as response:
        return response.read(3000000).decode("utf-8", "replace")


def clean_markup(value):
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", value)).split())


def adm_items(page):
    found = {}
    for href, label in re.findall(r'<a\b[^>]*\bhref="([^"]+)"[^>]*>(.*?)</a>', page, re.S | re.I):
        link = catalog_link(urllib.parse.urljoin(ADM, html.unescape(href)))
        name = clean_markup(label)
        if link and link["src"] == "adm" and name and name.lower() != "no image" and link["key"] not in found:
            found[link["key"]] = dict(link, title=name, cover="")
    return list(found.values())[:40]


def adm_details(link):
    page = adm_page(link["url"])
    meta = dict(re.findall(r'<meta property="og:([^"]+)" content="([^"]*)"', page))
    title = html.unescape(meta.get("title", "")).strip()
    if not title or catalog_link(meta.get("url", "")) != link:
        raise ValueError("Unverified DVD page")
    info = {}
    for key, value in re.findall(r'<dt\b[^>]*>(.*?)</dt>\s*<dd\b[^>]*>(.*?)</dd>', page, re.S):
        info.setdefault(clean_markup(key), clean_markup(value))
    image = meta.get("image", "")
    return {"name": title, "studio": {"name": info.get("Studio", "")}, "dvd_release": info.get("Released", ""),
            "urls": [link["url"]], "synopsis": html.unescape(meta.get("description", "")),
            "front_image": image if re.fullmatch(re.escape(ADM) + r"/images/[\w/-]+\.jpg", image) else ""}


def same_print(file, hit):
    """Match the actual file, never the film's sequence or the order of API hits."""
    for remote in hit.get("fingerprints") or []:
        kind = str(remote.get("algorithm") or "").lower()
        value = str(remote.get("hash") or "").lower()
        if kind not in ("phash", "oshash") or not re.fullmatch("[0-9a-f]{16}", value) or int(value, 16) == 0:
            continue
        if not file.get("duration") or abs(float(file["duration"]) - float(remote.get("duration") or 0)) > 2:
            continue
        if any(f["type"].lower() == kind and str(f["value"]).lower() == value for f in file.get("fingerprints") or []):
            return kind
    return None


def scene_proof(st, ids):
    if not ids or len(ids) > 100 or any(not re.fullmatch(r"\d+", i) for i in ids):
        raise ValueError("Select 1–100 scenes")
    rows = st.q("""query($ids:[ID!]!) {findScenes(ids:$ids, filter:{per_page:-1}){
      scenes{id updated_at performers{id name} files{id duration fingerprints{type value}}}}}""", {"ids": ids})["findScenes"]["scenes"]
    result = {i: [] for i in ids}
    failed = []
    boxes = st.q("{configuration {general {stashBoxes {endpoint}}}}")["configuration"]["general"]["stashBoxes"]
    labels = {"stashdb.org": "StashDB", "theporndb.net": "ThePornDB", "api.theporndb.net": "ThePornDB"}
    for index, box in enumerate(boxes or []):
        label = labels.get(urllib.parse.urlsplit(box["endpoint"]).hostname)
        if not label:
            continue
        for start in range(0, len(ids), 20):
            batch = ids[start:start + 20]
            try:
                groups = st.q("""query($ids:[ID!]!, $idx:Int!){
                  scrapeMultiScenes(source:{stash_box_index:$idx},input:{scene_ids:$ids}){
                    title studio{name} date details remote_site_id performers{name gender stored_id remote_site_id} fingerprints{algorithm hash duration}
                  }}""", {"ids": batch, "idx": index})["scrapeMultiScenes"]
                for group in groups or []:
                    for hit in group or []:
                        for row in rows:
                            if row["id"] not in batch or len(row["files"]) != 1:
                                continue
                            kind = same_print(row["files"][0], hit)
                            names = [p["name"] for p in hit.get("performers") or [] if p and p.get("name")]
                            proof = sorted({same_print(row["files"][0], {"fingerprints":[fp]})
                                            for fp in hit.get("fingerprints") or []} - {None})
                            item = {"source": label, "kind": kind, "proof":proof,
                                    "title":hit.get("title") or "", "studio":(hit.get("studio") or {}).get("name") or "",
                                    "date":hit.get("date") or "", "details":hit.get("details") or "", "names": names, "id": hit.get("remote_site_id"),
                                    "credits": [p for p in hit.get("performers") or [] if p and p.get("name")],
                                    "endpoint": box["endpoint"]}
                            if kind and names and item not in result[row["id"]]:
                                result[row["id"]].append(item)
            except Exception:
                failed.append(label)
                break
    conflicts = []
    for ident, hits in result.items():
        if any(sum(h["source"] == x["source"] for h in hits) > 1 for x in hits):
            conflicts.append(ident)
            result[ident] = []
    return {"rows": result, "failed": failed, "conflicts": conflicts,
            "local": {x["id"]: {"updated_at": x.get("updated_at"), "performers": x.get("performers") or [],
                                "files": [f.get("id") for f in x["files"]]} for x in rows}}


def cover_info(url):
    """Read the dimensions from a bounded JPEG header on a known catalogue CDN."""
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme != "https" or parsed.hostname not in ("www.adultdvdmarketplace.com", "cdn.theporndb.net", "imgs1cdn.adultempire.com", "images.excaliburfilms.com"):
        return None
    with net_open(urllib.request.Request(url), 10, retry=False) as response:
        data = response.read(131072)
    if not data.startswith(b"\xff\xd8"):
        return None
    pos = 2
    while pos + 9 <= len(data) and data[pos] == 255:
        size = int.from_bytes(data[pos+2:pos+4], "big")
        if size < 2:
            break
        if data[pos+1] in (192, 193, 194) and size >= 7:
            return [int.from_bytes(data[pos+7:pos+9], "big"), int.from_bytes(data[pos+5:pos+7], "big")]
        pos += 2 + size
    return None


def alternate_art(st, record):
    """Only suggest art from an unambiguous same-studio, same-year edition."""
    studio = record["studio"]["name"]
    title = DISC_SUFFIX.sub("", record["name"])
    year = re.search(r"\b(?:19|20)\d{2}\b", record.get("dvd_release", ""))
    if not studio or not year or not st.setup().get("key"):
        return None
    hits = tpdb_movie_rows(st, title, year[0], studio)
    matches = [h for h in hits if norm((h.get("site") or {}).get("name")) == norm(studio)
               and title_norm(h.get("title")) == title_norm(title)
               and (h.get("date") or "").startswith(year[0])]
    return tpdb_movie(matches[0]) if len(matches) == 1 else None


def cast_preview(st, report):
    """Only show a creation option for a credited, uniquely identified performer."""
    profiles = {}
    for sid, hits in report["rows"].items():
        if sid in report["conflicts"]:
            continue
        candidates = {}
        for source in ("StashDB", "ThePornDB"):
            for hit in hits:
                if hit["source"] != source:
                    continue
                for p in hit.get("credits", []):
                    if p.get("gender") not in ("FEMALE", "TRANSGENDER_FEMALE"):
                        continue
                    key = norm(re.sub(r"\s+\d{3,}$", "", p["name"]))
                    if key and key not in candidates:
                        candidates[key] = dict(p, source=source, endpoint=hit["endpoint"])
        hint = report.get("hypothesis") or {}
        if sid == hint.get("scene") and not hits:
            candidates[norm(hint["name"])] = {"name": hint["name"], "source": ui_text("Inferred", "Déduction"), "hint": True}
        for p in candidates.values():
            name = p["name"]
            if name not in profiles:
                d = st.q("""query($q:String!){findPerformers(filter:{q:$q,per_page:50}){
                    count performers{id name alias_list gender stash_ids{endpoint stash_id}}}}""", {"q": name})
                profiles[name] = d["findPerformers"]
            result = profiles[name]
            exact = [x for x in result["performers"] if any(lc(s) == lc(name) for s in [x["name"]] + (x.get("alias_list") or []))]
            stored = p.get("stored_id")
            if stored:
                exact = [x for x in exact if x["id"] == stored]
            if len(exact) == 1:
                x = exact[0]
                if x.get("gender") not in ("FEMALE", "TRANSGENDER_FEMALE", None):
                    continue
                if any(z["endpoint"] == p.get("endpoint") and z["stash_id"] != p.get("remote_site_id")
                       for z in x.get("stash_ids") or []):
                    continue
                if p.get("hint") and not x.get("gender"):
                    continue
                p["local"] = x["id"]
                p["name"] = x["name"]
            elif (stored or result["count"] or p.get("hint") or not p.get("remote_site_id")):
                continue
            report.setdefault("options", {}).setdefault(sid, []).append(p)
    return report


def cast_set(names):
    return {norm(n) for n in names if n and norm(n)}


def matching_release(hit, rows):
    """Titles alone collide. Require the credited studio and complete cast too."""
    matches = {}
    if not hit["studio"] or not hit["title"] or not hit["names"]:
        return None
    for row in rows:
        slug = row.get("slug") or ""
        if not re.fullmatch(r"[a-zA-Z0-9_-]+", slug):
            continue
        if norm(row.get("title")) != norm(hit["title"]) or norm((row.get("site") or {}).get("name")) != norm(hit["studio"]):
            continue
        if hit["date"] and row.get("date") and hit["date"] != row["date"]:
            continue
        if cast_set(p.get("name") for p in row.get("performers") or [] if p) != cast_set(hit["names"]):
            continue
        matches[slug] = row
    return next(iter(matches.values())) if len(matches) == 1 else None


def scene_metadata(st, report, url):
    # A hit belongs to one local file. Never distribute movie credits by position.
    report["metadata"] = {}
    searches = {}
    cfg = st.setup()
    union = set()
    for sid, hits in report["rows"].items():
        if not hits or sid in report["conflicts"]:
            continue
        hit = max(hits, key=lambda x: (len(x["proof"]), x["source"] == "StashDB"))
        if any(cast_set(x["names"]) != cast_set(hit["names"]) or
               any(x[k] and hit[k] and norm(x[k]) != norm(hit[k]) for k in ("title", "studio", "date"))
               for x in hits):
            report["conflicts"].append(sid)
            continue
        strong = len(hit["proof"]) == 2
        if strong:
            union.update(cast_set(hit["names"]))
        meta = {k: hit[k] for k in ("title","studio","date","details","source","proof")}
        meta.update(strong=strong, links=[], ids=[])
        report["metadata"][sid] = meta
        for h in hits:
            if not re.fullmatch(r"[0-9a-fA-F-]{36}", h["id"] or ""):
                continue
            if len(h["proof"]) == 2:
                meta["ids"].append({"endpoint":h["endpoint"],"stash_id":h["id"]})
            if h["source"] == "StashDB":
                meta["links"].append("https://stashdb.org/scenes/"+h["id"])
        try:
            if meta["studio"]:
                meta["studioId"] = studio_ref(st,meta["studio"])[0]
            title = hit["title"]
            if not strong or not cfg["key"] or not title:
                continue
            if title not in searches:
                searches[title] = st.tpdb("/scenes?q=%s&per_page=25&page=1"%urllib.parse.quote(title,safe="")) or []
            row = matching_release(hit, searches[title])
            if not row:
                continue
            direct = [h for h in hits if h["source"] == "ThePornDB"]
            if direct and any(h["id"] != row.get("id") for h in direct):
                continue
            meta["cross"] = True
            meta["links"].append("https://theporndb.net/scenes/"+row["slug"])
            meta["details"] = meta["details"] or row.get("description") or ""
            meta["date"] = meta["date"] or row.get("date") or ""
            meta["remoteDuration"] = parse_duration(row.get("duration"))
            poster = row.get("poster") or ""
            if re.match(r"^https://thumb\.theporndb\.net/",poster):
                meta["poster"] = poster
        except Exception:
            meta["unavailable"] = True
    match = re.fullmatch(r"https://theporndb\.net/scenes/([a-zA-Z0-9_-]+)",url or "")
    if match and cfg["key"]:
        try:
            film = st.tpdb("/scenes/"+match[1])
            expected = cast_set(p.get("name") for p in film.get("performers") or [] if p)
            if expected:
                report["comparison"] = {"common":len(expected & union), "expected":len(expected),
                                        "extra":len(union-expected), "url":url,
                                        "verified":sum(x["strong"] for x in report["metadata"].values())}
        except Exception:
            report["failed"].append("TPDB film")
    return report


def review_edition(st, args):
    report = scene_proof(st, list(dict.fromkeys(json.loads(args["ids"]))))
    scene_metadata(st,report,args.get("url"))
    report["covers"] = {}
    report["art"] = []
    link = movie_key_of(args.get("url"))
    if not link or link["src"] not in ("adm", "tpdb"):
        return report
    try:
        if link["src"] == "adm":
            record = adm_details(link)
            front, back = record.get("front_image"), record.get("back_image")
            cast = (record.get("synopsis") or "").partition("Starring:")[2]
            cast = [x.strip() for x in cast.rstrip(".").split(",") if x.strip()]
            report["cast"] = cast
            missing = [i for i, hits in report["rows"].items() if not hits]
            known = {norm(re.sub(r"\s+\d{3,}$", "", n)) for hits in report["rows"].values() for h in hits for n in h["names"]}
            left = [n for n in cast if norm(n) not in known]
            if (len(missing) == len(left) == 1 and len(report["rows"]) >= 3
                    and not report["failed"] and not report["conflicts"] and known <= {norm(n) for n in cast}):
                report["hypothesis"] = {"scene": missing[0], "name": left[0]}
            try:
                alt = alternate_art(st, record)
            except Exception:
                alt = None
                report["failed"].append("ThePornDB covers")
        else:
            movie = tpdb_get_movie(st, link["key"][5:]) or {}
            front, back = movie.get("front"), movie.get("back")
        for side, url in (("front", front), ("back", back)):
            if url:
                try:
                    report["covers"][side] = cover_info(url) or []
                    if report["covers"][side]:
                        report["art"].append({"side": side, "url": url, "size": report["covers"][side], "source": SRC_NAME[link["src"]]})
                except Exception:
                    report["covers"][side] = []
        if link["src"] == "adm" and alt:
            for side in ("front", "back"):
                if alt.get(side):
                    try:
                        size = cover_info(alt[side])
                        if size:
                            report["art"].append({"side": side, "url": alt[side], "size": size, "source": "ThePornDB"})
                    except Exception:
                        continue
    except Exception:
        report["failed"].append(SRC_NAME[link["src"]])
    return report


def spelling_variants(title):
    # Bound expansion to known compounds and visible word boundaries.
    spaced = re.sub(r"(?<=[a-z])(?=[A-Z][a-z])", " ", title)
    spaced = re.sub(r"(?i)\bout[ -]?numbered\b", "Out Numbered", spaced)
    joined = re.sub(r"(?i)\bout[ -]numbered\b", "Outnumbered", spaced)
    hyphen = re.sub(r"(?<=\w)-(?=\w)", " ", spaced)
    return list(dict.fromkeys([title, spaced, joined, hyphen]))


def volume_queries(title):
    queries = []
    for spelling in spelling_variants(title):
        queries.extend(base_queries(spelling))
    return list(dict.fromkeys(queries))


def base_queries(title):
    title = DISC_SUFFIX.sub("", title).strip()
    match = re.search(r"\s+(?:(?:vol(?:ume)?|part|pt|no|episode|ep|chapter)\.?\s*)?#?\s*(\d+|[ivxl]+)$", title, re.I)
    if not match or title_norm(title)["vol"] is None:
        return search_queries(title)
    root = title[:match.start()].strip()
    number = str(title_norm(title)["vol"])
    return list(dict.fromkeys([root + " " + number, title, root]))


def stashdb_hints(st, title, notes, context=None):
    """Only trusted group links become selectable. Never assign a scene from a text hit."""
    endpoint = st.setup().get("stashdb")
    if not endpoint:
        return []
    rows = st.q("""query ($e:String!, $q:String!) {
      scrapeSingleScene(source:{stash_box_endpoint:$e}, input:{query:$q}) {
        title urls groups { name urls } remote_site_id duration studio{name} performers{name}
      }}""", {"e": endpoint, "q": title})["scrapeSingleScene"]
    choices = {}
    hits = 0
    for row in rows or []:
        scene = scene_number_of(row.get("title"))
        if scene and title_score(title, scene["title"]) >= SURE:
            hits += 1
            if context is not None and row.get("remote_site_id") and title_score(title,scene["title"])==1:
                ids=[str(local["id"]) for local in context["castRows"] if local.get("id") and any(
                    link.get("endpoint")==endpoint and link.get("stash_id")==row["remote_site_id"]
                    for link in local.get("stash_ids") or [])]
                if ids and row.get("duration") and row.get("performers"):
                    context.setdefault("verifiedCredits",{})[row["remote_site_id"]]=dict(
                        row,localIds=ids,site=row.get("studio"),origin="StashDB",number=scene["n"])
        for group in (row.get("groups") or []) + [{"name": (scene or {}).get("title"), "urls": row.get("urls")}]:
            name = group.get("name")
            if not name or title_score(title, name) < SURE:
                continue
            for url in group.get("urls") or []:
                link = catalog_link(url)
                if link:
                    choices[link["key"]] = dict(link, title=name, score=title_score(title, name), cover="")
    notes.append("StashDB: %d scene titles consistent with the movie, %d DVD links" % (hits, len(choices)))
    return list(choices.values())


def movie_key_of(url):
    u = str(url or "").strip()
    link = catalog_link(u)
    if link:
        return link
    m = re.search(r"iafd\.com/title\.rme/(.+?)/?(?:[?#]|$)", u, re.I)
    if m:
        return {"src": "iafd", "key": "iafd:" + re.sub(r"\.htm$", "", lc(m.group(1))), "url": u}
    m = re.search(r"data18\.com/movies/(\d+)", u, re.I)
    if m:
        return {"src": "data18", "key": "data18:" + m.group(1), "url": u}
    m = re.search(r"adult(?:dvd)?empire\.com/(\d+)/", u, re.I)
    if m:
        return {"src": "ade", "key": "ade:" + m.group(1), "url": u}
    m = re.search(r"theporndb\.net/movies/([^/?#]+)", u, re.I)
    if m:
        return {"src": "tpdb", "key": "tpdb:" + lc(m.group(1)), "url": u}
    return None


def tpdb_scene_of(url):
    m = re.search(r"theporndb\.net/scenes/([^/?#]+)", str(url or ""), re.I)
    return m.group(1) if m else None


def clean_title(t):
    x = str(t or "").strip()
    if not re.search(r"\s", x):
        x = x.replace("-", " ")
    x = re.sub(r"^\d{4}(\s+\d{1,2}){1,2}\b\s*", "", x)
    x = re.sub(r"^(\[[^\]]*\]\s*)+", "", x)
    if x.count("(") > x.count(")"):
        x = x[x.rfind("(") + 1:]
    return re.sub(r"\s+", " ", re.sub(r"[\s\-:|,~]+$", "", x)).strip()


SCENE_RX = re.compile(r"^(.*?[a-z0-9)\]!?'])\s*(?:[-_.,:|~]+\s*|\s+)(?:scene|sc|szene|escena)\s*[-_.#]?\s*0*(\d{1,2})(?!\d)", re.I)


def scene_number_of(text):
    t = re.sub(r"\.[a-z0-9]{2,4}$", "", str(text or ""), flags=re.I)
    t = re.sub(r"\s+", " ", re.sub(r"[._]+", " ", t)).strip()
    m = SCENE_RX.match(t)
    if not m:
        return None
    title, n = clean_title(m.group(1)), int(m.group(2))
    if len(norm(title)) < 2 or not n:
        return None
    return {"title": title, "n": n}


def parse_duration(v):
    if v is None or v == "":
        return None
    if isinstance(v, (int, float)):
        return int(round(v)) if v > 0 else None
    s = str(v).strip().lower()
    m = re.match(r"^(\d+):(\d{1,2}):(\d{1,2})$", s)
    if m:
        return int(m.group(1)) * 3600 + int(m.group(2)) * 60 + int(m.group(3))
    m = re.match(r"^(\d+):(\d{1,2})$", s)
    if m:
        return int(m.group(1)) * 60 + int(m.group(2))
    m = re.match(r"^(?:(\d+)\s*h(?:ours?|rs?)?)?\s*(?:(\d+)\s*m(?:in(?:utes?|s)?)?)?\s*(?:(\d+)\s*s(?:ec(?:onds?)?)?)?$", s)
    if m and (m.group(1) or m.group(2) or m.group(3)):
        return int(m.group(1) or 0) * 3600 + int(m.group(2) or 0) * 60 + int(m.group(3) or 0)
    if re.match(r"^\d+(\.\d+)?$", s):
        n = float(s)
        return int(round(n * 60)) if n <= 600 else int(round(n))
    return None


ROMAN = {"ii": 2, "iii": 3, "iv": 4, "v": 5, "vi": 6, "vii": 7, "viii": 8, "ix": 9, "x": 10, "xi": 11, "xii": 12, "xiii": 13,
         "xiv": 14, "xv": 15, "xvi": 16, "xvii": 17, "xviii": 18, "xix": 19, "xx": 20}
VOL_MARK = {"vol", "volume", "part", "pt", "no", "episode", "ep", "chapter", "#"}
TITLE_NOISE = {"the", "a", "an", "dvd", "bluray", "blu", "ray", "vod", "hd", "4k", "uncut", "edition", "remastered"}


def title_norm(t):
    s = fold(DISC_SUFFIX.sub("", str(t or ""))).lower()
    s = re.sub(r"\((?:19|20)\d\d\)", " ", s)
    s = re.sub(r"\[[^\]]*\]", " ", s)
    s = s.replace("&", " and ")
    s = re.sub(r"\b(und|et)\b", "and", s)
    s = re.sub(r"['\u2019`]", "", s)
    s = re.sub(r"\b\d+\s*-?\s*hours?\b", " ", s)
    s = re.sub(r"[^a-z0-9#]+", " ", s.replace("#", " # "))
    words = [w for w in s.split(" ") if w and w not in TITLE_NOISE]
    toks = []
    for i, w in enumerate(words):
        if w in ROMAN and (w not in ("x", "v") or i == len(words) - 1):
            toks.append(str(ROMAN[w]))
        else:
            toks.append(w)
    vol = None
    for i in range(len(toks) - 1):
        if toks[i] in VOL_MARK and toks[i + 1].isdigit():
            vol = int(toks[i + 1])
            del toks[i:i + 2]
            break
    if vol is None and len(toks) > 1 and toks[-1].isdigit():
        n = int(toks.pop())
        if not 1950 <= n <= 2035:          # a year at the end is not a volume
            vol = n
    toks = [str(int(w)) if w.isdigit() else w for w in toks if w != "#"]
    return {"tokens": toks, "vol": vol, "compact": "".join(toks)}


def lev(a, b):
    if abs(len(a) - len(b)) > 2:
        return 3
    prev = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        cur = [i]
        for j in range(1, len(b) + 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (0 if a[i - 1] == b[j - 1] else 1)))
        prev = cur
    return prev[len(b)]


def near_word(a, b):
    m = min(len(a), len(b))
    return a == b or (m >= 4 and lev(a, b) <= (2 if m >= 8 else 1))


def bigram_dice(a, b):
    if a == b:
        return 1.0 if a else 0.0
    if len(a) < 2 or len(b) < 2:
        return 0.0
    grams = {}
    for i in range(len(a) - 1):
        g = a[i:i + 2]
        grams[g] = grams.get(g, 0) + 1
    hit = 0
    for i in range(len(b) - 1):
        g = b[i:i + 2]
        if grams.get(g):
            hit += 1
            grams[g] -= 1
    return 2.0 * hit / (len(a) + len(b) - 2)


def _adopt(x, y):
    # "A2M 10: The Art..." against "A2M #10: The Art...": a bare number on one
    # side is the other side's volume
    if x["vol"] is not None and y["vol"] is None and str(x["vol"]) in y["tokens"]:
        toks = list(y["tokens"])
        toks.remove(str(x["vol"]))
        return {"tokens": toks, "vol": x["vol"], "compact": "".join(toks)}
    return y


def title_score(a, b):
    if isinstance(a, str) and isinstance(b, str):
        a, b = (re.sub(r"(?i)\bout[ -]?numbered\b", "Outnumbered", t) for t in (a, b))
    A = title_norm(a) if isinstance(a, str) else a
    B = title_norm(b) if isinstance(b, str) else b
    B = _adopt(A, B)
    A = _adopt(B, A)
    if not A["tokens"] or not B["tokens"]:
        return 0
    if A["vol"] is not None and B["vol"] is not None and A["vol"] != B["vol"]:
        return 0
    used, m = set(), 0
    for w in A["tokens"]:
        for k, u in enumerate(B["tokens"]):
            if k not in used and near_word(w, u):
                used.add(k)
                m += 1
                break
    f1 = 2.0 * m / (len(A["tokens"]) + len(B["tokens"]))
    dice = bigram_dice(A["compact"], B["compact"])
    sc = max(f1, 0.6 * f1 + 0.4 * dice, 0.95 * dice)
    if A["vol"] is not None and B["vol"] is None:
        return 0
    if (A["vol"] is None) != (B["vol"] is None):
        sc *= 0.85
    return round(sc + 1e-9, 3)


def search_queries(title):
    base = re.sub(r"\s+", " ", re.sub(r"\[[^\]]*\]", " ", re.sub(r"\((?:19|20)\d\d\)", " ", str(title or "")))).strip()
    out = [base]
    plain = fold(base)
    if plain != base:
        out.append(plain)
    cut = re.split(r"\s*(?::|\s-\s|\s\u2013\s)\s*", base)[0]
    if cut and cut != base:
        out.append(cut)
    words = [w for w in re.split(r"\s+", re.sub(r"[^\w\s'&]", " ", base)) if w]
    if len(words) > 3:
        out.append(" ".join(words[:3]))
    seen, res = set(), []
    for q in out:
        if len(q) >= 2 and q not in seen:
            seen.add(q)
            res.append(q)
    return res


def context_of(cand):
    sc = cand.get("scenes") or []
    studios = []
    for s in sc:
        n = (s.get("studio") or {}).get("name")
        if n and n not in studios:
            studios.append(n)
    gs = ((cand.get("group") or {}).get("studio") or {}).get("name")
    if gs and gs not in studios:
        studios.append(gs)
    years = [int(str(s.get("date"))[:4]) for s in sc if re.match(r"^\d{4}", str(s.get("date") or ""))]
    perf = []
    for s in sc:
        for p in s.get("performers") or []:
            if p.get("name") and p["name"] not in perf:
                perf.append(p["name"])
    one = dur_of(sc[0]) if len(sc) == 1 and dur_of(sc[0]) >= FULL_SEC else None
    return {"studios": studios, "years": years, "performers": perf, "fileSec": one}


def dur_of(s):
    return max([f.get("duration") or 0 for f in (s.get("files") or [])] + [0])


def context_score(score, cand, ctx, capped=True):
    if not score:
        return 0
    s = score
    st = norm(cand.get("studio"))
    if st and ctx["studios"]:
        hit = any(norm(x) == st or (len(norm(x)) > 3 and (norm(x) in st or st in norm(x))) for x in ctx["studios"])
        s += 0.08 if hit else -0.05
    y = int(str(cand.get("date"))[:4]) if re.match(r"^\d{4}", str(cand.get("date") or "")) else 0
    if y and ctx["years"]:
        if any(y - 1 <= x <= y + 4 for x in ctx["years"]):
            s += 0.04
        elif all(abs(x - y) > 6 for x in ctx["years"]):
            s -= 0.08
    if cand.get("performers") and ctx["performers"]:
        mine = set(norm(p) for p in ctx["performers"])
        s += 0.1 if any(norm(p) in mine for p in cand["performers"]) else -0.05
    if ctx["fileSec"] and cand.get("duration"):
        r = float(ctx["fileSec"]) / cand["duration"]
        s += 0.08 if 0.9 <= r <= 1.1 else (-0.1 if r < 0.6 or r > 1.6 else 0)
    value = max(0, round(s + 1e-9, 3))
    return min(1, value) if capped else value


SURE, SURE_GAP, MAYBE = 0.9, 0.08, 0.55


def decide_match(lst):
    seen, uniq = set(), []
    for x in sorted(lst, key=lambda x: -x["score"]):
        n = title_norm(x["title"])
        k = (x.get("key") if x["src"]=="tpdb" else None) or "%s|%s|%s" % (x["src"], n["compact"], n["vol"])
        if k not in seen:
            seen.add(k)
            uniq.append(x)
    best = uniq[0] if uniq else None
    nxt = uniq[1] if len(uniq) > 1 else None
    # a clear lead on the title alone counts too: the same studio and year
    # lift "Summit Collection" next to an exact "Summit Collection 2" (seen 0.3.0)
    lead = nxt is None or best["score"] - nxt["score"] >= SURE_GAP or best.get("base", best["score"]) - nxt.get("base", nxt["score"]) >= SURE_GAP
    use = best if best and best["score"] >= SURE and lead else None
    return {"use": use, "choices": [x for x in uniq if x["score"] >= MAYBE][:3]}


def tpdb_movie(d):
    if not d:
        return None

    def names(lst):
        return [p.get("name") or p.get("full_name") for p in (lst or []) if p and (p.get("name") or p.get("full_name"))]
    scenes = []
    for x in d.get("scenes") or []:
        ids = [lc(v) for v in (x.get("id"), x.get("_id"), x.get("slug"), x.get("uuid")) if v is not None and v != ""]
        scenes.append({"ids": ids, "id": str(x.get("id") or ""), "title": x.get("title") or "", "duration": parse_duration(x.get("duration")),
                       "performers": names(x.get("performers")), "url": x.get("url") or "",
                       "tags": names(x.get("tags")), "date": x.get("date"), "studio": (x.get("site") or {}).get("name")})
    markers = []
    for x in d.get("markers") or []:
        st = parse_duration(x.get("start_time"))
        if st is not None:
            markers.append({"title": x.get("title") or "", "start": st})
    return {"id": str(d.get("id") or d.get("_id") or ""), "slug": d.get("slug") or "", "title": d.get("title") or "", "date": d.get("date") or "",
            "duration": parse_duration(d.get("duration")), "synopsis": d.get("description") or "", "director": (names(d.get("directors")) or [""])[0],
            "studio": (d.get("site") or {}).get("name") or "", "url": "https://theporndb.net/movies/%s" % d["slug"] if d.get("slug") else "",
            "front": d.get("poster") or d.get("image") or "", "back": d.get("back_image") or "", "scenes": scenes, "markers": markers}


def tpdb_index_of(scene, n, movie):
    if not movie or not movie.get("scenes"):
        return None
    ids = set()
    for u in scene.get("urls") or []:
        t = tpdb_scene_of(u)
        if t:
            ids.add(lc(t))
    for sid in scene.get("stash_ids") or []:
        if re.search("theporndb", sid.get("endpoint") or "", re.I):
            ids.add(lc(sid.get("stash_id")))
    for i, x in enumerate(movie["scenes"]):
        if any(v in ids for v in x["ids"]):
            return i + 1
    return n if n and n <= len(movie["scenes"]) else None


def scene_order(cand, movie):
    used, out = set(), {}
    for x in cand["scenes"]:
        i = tpdb_index_of(x, x.get("n"), movie)
        if i is None:
            i = x.get("n")
        if i and i not in used:
            used.add(i)
            out[str(x["id"])] = i
    nxt = 1
    for x in cand["scenes"]:
        if str(x["id"]) in out:
            continue
        while nxt in used:
            nxt += 1
        used.add(nxt)
        out[str(x["id"])] = nxt
    return out


def merge_details(title, links, scraped, movie, parked=None):
    """`parked`: tag ids no match may add (tag_atlas_parked); they are left
    out of tag_ids and named in parked_tags for the notes."""
    sc, mv = scraped or {}, movie or {}
    parked = parked or set()
    tags = [t for t in (sc.get("tags") or []) if t.get("stored_id")]
    urls = []
    for u in list(sc.get("urls") or []) + [l["url"] for l in links] + [mv.get("url")]:
        if u and u not in urls:
            urls.append(u)
    st = sc.get("studio") or {}
    return {"name": str(sc.get("name") or mv.get("title") or title or "").strip(), "aliases": sc.get("aliases") or "",
            "date": sc.get("date") or mv.get("date") or "", "duration": parse_duration(sc.get("duration")) or mv.get("duration") or None,
            "director": sc.get("director") or mv.get("director") or "", "synopsis": sc.get("synopsis") or mv.get("synopsis") or "",
            "studio_id": str(st["stored_id"]) if st.get("stored_id") else (str(mv["studio_id"]) if mv.get("studio_id") else None),
            "studio_name": st.get("name") or mv.get("studio") or "",
            "tag_ids": [str(t["stored_id"]) for t in tags if str(t["stored_id"]) not in parked],
            "parked_tags": [t.get("name") or str(t["stored_id"]) for t in tags if str(t["stored_id"]) in parked], "urls": urls,
            "front_image": sc.get("front_image") or mv.get("front") or "", "back_image": sc.get("back_image") or mv.get("back") or ""}


def has_cover(path):
    return bool(path) and not re.search(r"[?&]default=true", path)


def gap_fill(group, d):
    up, what = {}, []

    def empty(v):
        return v is None or v == "" or v == 0
    for k, w in (("date", "date"), ("duration", "length"), ("director", "director"), ("synopsis", "synopsis"), ("aliases", "aliases")):
        if empty(group.get(k)) and d.get(k):
            up[k] = d[k]
            what.append(w)
    if not group.get("studio") and d.get("studio_id"):
        up["studio_id"] = d["studio_id"]
        what.append("studio")
    if not has_cover(group.get("front_image_path")) and d.get("front_image"):
        up["front_image"] = d["front_image"]
        what.append("cover")
    if not has_cover(group.get("back_image_path")) and d.get("back_image"):
        up["back_image"] = d["back_image"]
        what.append("back cover")
    urls = list(group.get("urls") or [])
    for u in d.get("urls") or []:
        if u not in urls:
            urls.append(u)
    if len(urls) > len(group.get("urls") or []):
        up["urls"] = urls
        what.append("links")
    tags = [str(t["id"]) for t in (group.get("tags") or [])]
    more = [t for t in (d.get("tag_ids") or []) if t not in tags]
    if more:
        up["tag_ids"] = tags + more
        what.append("tags")
    return up, what


def group_before(group, up):
    b = {}
    for k in up:
        if k in ("front_image", "back_image"):
            continue
        if k == "studio_id":
            b[k] = str(group["studio"]["id"]) if group.get("studio") else None
        elif k == "tag_ids":
            b[k] = [str(t["id"]) for t in (group.get("tags") or [])]
        elif k == "urls":
            b[k] = group.get("urls") or []
        else:
            b[k] = group.get(k)
    return b


def unless_undone(fn):
    """A batch History's Undo has taken back gets nothing more logged into it
    (audit 2026-11-03): an entry added after the Undo would be undone by
    nobody, or undone again on a second click."""
    return lambda b: b if b.get("undone") else fn(b)


class BatchUndone(RuntimeError):
    """Raised by log_into: History's Undo took the run's batch back meanwhile."""


def log_into(st, batch_id, fn, undo=None):
    """An entry into a run's History batch, written before what it describes
    (audit 2026-12-10, D2 and D7). A batch History's Undo has taken back gets
    nothing more (unless_undone), and the write the entry was for is not
    made: BatchUndone, and the run is stopped (st.stops), so it does not go
    on writing past the Undo. `undo` takes back what was made just before
    the entry (a studio, a performer, a movie) when the entry did not go in,
    so nothing is left that History cannot remove."""
    seen = {}

    def add(b):
        seen["undone"] = bool(b.get("undone"))
        return unless_undone(fn)(b)

    def drop():
        if undo:
            try:
                undo()
            except Exception:
                pass
    try:
        st.patch_batch(batch_id, add)
    except Exception:
        drop()
        raise
    if seen.get("undone"):
        drop()
        if getattr(st, "run_id", None):
            st.stops.add(st.run_id)
        raise BatchUndone("History's Undo took this run back while it went on, so this was not saved")


def batch_undone(mine, batch_id):
    """Whether the page's Undo marked this run's batch while it went on: the
    run then stops before the next movie instead of writing past it."""
    try:
        lst = json.loads(mine.get("log") or "[]")
    except Exception:
        return False
    return isinstance(lst, list) and any(isinstance(b, dict) and b.get("id") == batch_id and b.get("undone") for b in lst)


def with_group(scene_groups, gid, index):
    out = []
    for g in scene_groups or []:
        out.append({"group_id": str(g["group"]["id"] if g.get("group") else g["group_id"]), "scene_index": g.get("scene_index")})
    for g in out:
        if g["group_id"] == str(gid):
            if index is not None:
                g["scene_index"] = index
            return out
    out.append({"group_id": str(gid), "scene_index": index})
    return out


def scene_fill(scene, d, group_studio_id):
    up = {}
    studio = d.get("studio_id") or group_studio_id
    if not scene.get("studio") and studio:
        up["studio_id"] = studio
    if not scene.get("date") and d.get("date"):
        up["date"] = d["date"]
    if not scene.get("director") and d.get("director"):
        up["director"] = d["director"]
    return up


def scene_before(scene):
    return {"groups": [{"group_id": str(g["group"]["id"]), "scene_index": g.get("scene_index")} for g in scene.get("groups") or []],
            "studio_id": str(scene["studio"]["id"]) if scene.get("studio") else None, "date": scene.get("date") or None,
            "director": scene.get("director") or None, "title": scene.get("title") or "", "details": scene.get("details") or "",
            "urls": list(scene.get("urls") or []), "performer_ids": [str(p["id"]) for p in scene.get("performers") or []],
            "tag_ids": [str(t["id"]) for t in scene.get("tags") or []],
            "stash_ids": [{"endpoint": x["endpoint"], "stash_id": x["stash_id"]} for x in scene.get("stash_ids") or []]}


def placeholder_title(scene, movie_title):
    # a title nobody typed: empty, the file's name, "Movie - Scene 3", or the
    # movie's own title (the user chose to replace these, 0.3.0)
    t = str(scene.get("title") or "").strip()
    if not t:
        return True
    bases = [re.sub(r"\.[a-z0-9]{2,4}$", "", f.get("basename") or "", flags=re.I) for f in scene.get("files") or []]
    if any(norm(t) == norm(b) for b in bases if b):
        return True
    if scene_number_of(t):
        return True
    return bool(movie_title) and norm(t) == norm(movie_title)


def scene_scrape_update(scene, tsc, resolved, movie_title, endpoint):
    """What a scene gets from its ThePornDB scene: never removes anything.
    `resolved` holds Stash ids for the performers, tags and studio found."""
    up, what = {}, []
    if tsc.get("title") and placeholder_title(scene, movie_title):
        up["title"] = tsc["title"]
        what.append("title")
    if not str(scene.get("details") or "").strip() and tsc.get("description"):
        up["details"] = tsc["description"]
        what.append("description")
    if not scene.get("date") and tsc.get("date"):
        up["date"] = tsc["date"]
        what.append("date")
    if not scene.get("studio") and resolved.get("studio_id"):
        up["studio_id"] = resolved["studio_id"]
        what.append("studio")
    have = [str(p["id"]) for p in scene.get("performers") or []]
    more = [p for p in resolved.get("performer_ids") or [] if p not in have]
    if more:
        up["performer_ids"] = have + more
        what.append("performers")
    tags = [str(t["id"]) for t in scene.get("tags") or []]
    moret = [t for t in resolved.get("tag_ids") or [] if t not in tags]
    if moret:
        up["tag_ids"] = tags + moret
        what.append("tags")
    urls = list(scene.get("urls") or [])
    for u in (tsc.get("url"), tsc.get("tpdb_url")):
        if u and u not in urls:
            urls.append(u)
    if len(urls) > len(scene.get("urls") or []):
        up["urls"] = urls
    sids = [{"endpoint": x["endpoint"], "stash_id": x["stash_id"]} for x in scene.get("stash_ids") or []]
    if endpoint and tsc.get("id") and not any(x["endpoint"] == endpoint for x in sids):
        up["stash_ids"] = sids + [{"endpoint": endpoint, "stash_id": tsc["id"]}]
        what.append("ThePornDB link")
    return up, what


# ═══ Outside Stash ════════════════════════════════════════════════════════════

def tpdb(path, key):
    if not isinstance(path, str) or not PATH_OK.match(path):
        return None, "not a ThePornDB movie or scene path"
    if not key:
        return None, "no ThePornDB key"
    req = urllib.request.Request(API + path, headers={
        "Authorization": "Bearer " + str(key), "Accept": "application/json", "User-Agent": "stash-movies-plugin",
    })
    try:
        with net_open(req, 40) as res:
            return {"status": res.status, "data": json.loads(res.read().decode("utf-8") or "null")}, None
    except urllib.error.HTTPError as e:
        # 401, 404, 429: the caller decides what each means
        return {"status": e.code, "data": None}, None
    except Exception as e:  # network, TLS, a body that is not JSON
        return None, net_why("ThePornDB", e)


# One result card on Adult Empire's search page: its title link, and the
# box cover inside the same card. Clips and scenes have other paths and
# are not matched.
CARD = re.compile(r'id="card(\d+)"(.*?)(?=id="card\d+"|$)', re.S)
TITLE = re.compile(r'<a href="/(\d+)/([a-z0-9-]+)\.html"[^>]*?title="([^"]*)"[^>]*Label="Title"', re.S)
COVER = re.compile(r'<img src="(https://[^"]+/movie/\d+[^"]*)"')


def ae_items(page):
    out, seen = [], set()
    for _card_id, body in CARD.findall(page):
        m = TITLE.search(body)
        if not m or m.group(1) in seen:
            continue
        seen.add(m.group(1))
        c = COVER.search(body)
        out.append({"id": m.group(1), "title": html.unescape(m.group(3)).strip(),
                    "url": "%s/%s/%s.html" % (AE, m.group(1), m.group(2)),
                    "cover": html.unescape(c.group(1)) if c else ""})
    return out


# A movie page's scene list: each scene's preview button carries its start
# and end in seconds (ShowMoreScreens2017(movie, start, end, scene)), and its
# block has the title and "Starring" links. Chapter times for most movies
# ThePornDB has no scene list for (0.3.4).
AE_MOVIE = re.compile(r"^https?://(?:www\.)?adult(?:dvd)?empire\.com/(\d+)/[a-z0-9-]+\.html$", re.I)
SCENE_BLOCK = re.compile(r'<a name="scene_(\d+)"(.*?)(?=<a name="scene_\d+"|$)', re.S)


def ae_scenes(page):
    times = {}
    for _movie, a, b, sid in re.findall(r"ShowMoreScreens2017\((\d+),\s*(\d+),\s*(\d+),\s*(\d+)", page):
        times.setdefault(sid, (int(a), int(b)))
    out = []
    for sid, body in SCENE_BLOCK.findall(page):
        if sid not in times:
            continue
        t = re.search(r'Label="Scene Title"[^>]*>\s*([^<]+?)\s*</a>', body)
        # only this scene's "Starring:" line (the last block runs on into
        # the movie's whole cast)
        star = re.search(r"Starring:(.*?)</div>", body, re.S)
        perf = [html.unescape(p).strip() for p in re.findall(r'href="/porn-videos/\d+/[^"]*-pornstars?\.html"[^>]*>\s*([^<]+?)\s*</a>', star.group(1) if star else "")]
        out.append({"id": sid, "title": html.unescape(t.group(1)).strip() if t else "", "start": times[sid][0], "end": times[sid][1], "performers": perf})
    text = re.sub(r"<[^>]+>", " ", page)
    m = re.search(r"Length:\s*(\d+)\s*hrs?\.?\s*(\d+)\s*mins?", text)
    length = int(m.group(1)) * 3600 + int(m.group(2)) * 60 if m else None
    return {"scenes": sorted(out, key=lambda x: x["start"]), "length": length}


def ae_movie_scenes(url):
    if not isinstance(url, str) or not AE_MOVIE.match(url.strip()):
        return None, "not an Adult Empire movie page"
    req = urllib.request.Request(url.strip(), headers={"User-Agent": UA, "Cookie": "ageConfirmed=true"})
    try:
        with net_open(req, 25) as res:
            return ae_scenes(res.read().decode("utf-8", "replace")), None
    except Exception as e:
        return None, net_why("Adult Empire", e)


def ae_search(q):
    if not isinstance(q, str) or not q.strip() or len(q) > 150:
        return None, "nothing to search for"
    url = AE + "/allsearch/search?" + urllib.parse.urlencode({"q": q.strip()})
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Cookie": "ageConfirmed=true"})
    try:
        with net_open(req, 25) as res:
            page = res.read().decode("utf-8", "replace")
        return {"status": 200, "items": ae_items(page)[:30]}, None
    except urllib.error.HTTPError as e:
        return {"status": e.code, "items": []}, None
    except Exception as e:
        return None, net_why("Adult Empire", e)


# ═══ Stash ════════════════════════════════════════════════════════════════════

def tag_atlas_parked(tags):
    """The ids of tags no match may add: the ones Tags Toolkit made (its group,
    category and "Unused" tags) and the ones it parked under "Unused". A tag
    already on a scene or movie stays there (rule 5); this only keeps a match
    from adding one."""
    out = set()
    for t in tags or []:
        if not str(t.get("description") or "").startswith(ORG_MARK):
            continue
        out.add(str(t["id"]))
        if lc(t.get("name")) == lc(PARKED_UNDER):
            out.update(str(c["id"]) for c in t.get("children") or [] if c.get("id") is not None)
    return out


class Stash(object):
    """GraphQL on the Stash that started us, with the session it handed over."""

    def __init__(self, conn):
        conn = conn or {}
        host = conn.get("Host") or "localhost"
        if host in ("0.0.0.0", "::", ""):
            host = "localhost"
        self.url = "%s://%s:%s/graphql" % (conn.get("Scheme") or "http", host, conn.get("Port") or 9999)
        ck = conn.get("SessionCookie") or {}
        self.headers = {"Content-Type": "application/json", "Accept": "application/json"}
        if ck.get("Value"):
            self.headers["Cookie"] = "%s=%s" % (ck.get("Name") or "session", ck["Value"])
        if conn.get("ApiKey"):
            self.headers["ApiKey"] = conn["ApiKey"]
        self.ctx = ssl.create_default_context()
        self.ctx.check_hostname = False          # Stash's own address, often a self-signed certificate
        self.ctx.verify_mode = ssl.CERT_NONE
        self._cfg = None
        self._parked = None
        self.cache = {}
        self.stops = set()       # every runStop seen in a config read (update_config)
        self.run_id = None       # the background run this process is, if any
        # the plugin's own folder (Stash says where), for the scan's results file
        self.plugin_dir = conn.get("PluginDir") or os.path.dirname(os.path.abspath(__file__))

    def q(self, query, variables=None):
        body = json.dumps({"query": query, "variables": variables or {}}).encode("utf-8")
        req = urllib.request.Request(self.url, data=body, headers=self.headers)
        with urllib.request.urlopen(req, timeout=180, context=self.ctx) as res:
            d = json.loads(res.read().decode("utf-8"))
        if d.get("errors"):
            raise RuntimeError(d["errors"][0].get("message") or "Stash error")
        return d.get("data") or {}

    def setup(self):
        if self._cfg is None:
            d = self.q("""{ configuration { plugins(include: ["MoviesToolkit"]) general { stashBoxes { endpoint api_key } } } listScrapers(types: [GROUP]) { id group { urls } } }""")
            plugins = (d.get("configuration") or {}).get("plugins") or {}
            mine = plugins.get(PLUGIN_ID) or {}
            box = next((b for b in (d["configuration"]["general"].get("stashBoxes") or []) if re.search("theporndb", b["endpoint"], re.I)), None)
            # the key: a ThePornDB stash-box's, else this plugin's setting,
            # else Scenes Toolkit's (it reads this one the same way, audit C5).
            # 1.10.0 (audit 2026-12-10, L2): Scenes Toolkit's config is read
            # only when the first two have none, and only its key is kept
            key = (box or {}).get("api_key") or str(mine.get("tpdbKey") or "").strip()
            if not key:
                other = (self.q('{ configuration { plugins(include: ["SceneToolkit"]) } }').get("configuration") or {}).get("plugins") or {}
                key = str((other.get("SceneToolkit") or {}).get("tpdbKey") or "").strip()
            self._cfg = {"key": key,
                         "stashdb": next((b["endpoint"] for b in d["configuration"]["general"].get("stashBoxes") or []
                                          if urllib.parse.urlsplit(b["endpoint"]).hostname == "stashdb.org"), None),
                         "endpoint": box["endpoint"] if box else None,
                         "scrapers": [[str(u).lower() for u in ((s.get("group") or {}).get("urls") or [])] for s in d.get("listScrapers") or []]}
        return self._cfg

    def scraper_for(self, url):
        if (catalog_link(url) or {}).get("src") == "adm":
            return True
        u = str(url).lower()
        return any(any(p in u for p in urls) for urls in self.setup()["scrapers"])

    def ae_ready(self):
        return self.scraper_for("https://www.adultempire.com/1/x.html")

    # ── the plugin config: read, change, write back with every other key ───
    # With the Suite Data plugin installed and enabled (MAINTENANCE §4.24)
    # DATA_KEYS live in its store, where Stash's Settings page cannot roll
    # them back; settings stay in the config, and the page's client keeps a
    # copy of the data there. The same rules as the page's suiteData():
    # missing keys are copied in on base revision 0 (never over something
    # already there), a write on an old revision is refused and run again,
    # and when Suite Data does not answer the config is written as before,
    # with a mark so the page takes the change back into the store later.
    def sd_on(self):
        """Suite Data installed and enabled; asked once per process."""
        if getattr(self, "_sd_on", None) is None:
            try:
                ps = self.q("{ plugins { id enabled } }").get("plugins") or []
                self._sd_on = any(isinstance(p, dict) and p.get("id") == "SuiteData" and p.get("enabled") is not False for p in ps)
            except Exception:
                self._sd_on = False
        return self._sd_on

    def sd_op(self, args):
        r = self.q('mutation ($a: Map) { runPluginOperation(plugin_id: "SuiteData", args: $a) }', {"a": args}).get("runPluginOperation")
        if not isinstance(r, dict):
            raise RuntimeError("Suite Data did not answer")
        return r

    def sd_read(self, raw):
        """(map, revs): the config with the stored data keys over it and their
        revisions, or (raw, None) when the store is not in use."""
        if not DATA_KEYS or not self.sd_on():
            return raw, None
        try:
            # audit 2026-12-10 (D6): a key Suite Data could not read comes back in
            # `errors`; it is not copied in from the settings (base 0 would fail and
            # turn Suite Data off for the whole plugin): its settings copy stays read
            got = self.sd_op({"mode": "get", "plugin": PLUGIN_ID, "keys": json.dumps(DATA_KEYS)})
            items = got.get("items") or {}
            unread = got.get("errors") or {}
            fresh = dict((k, {"value": raw[k], "base": 0}) for k in DATA_KEYS if k in raw and k not in items and k not in unread)
            if fresh:
                r = self.sd_op({"mode": "put", "plugin": PLUGIN_ID, "items": json.dumps(fresh), "by": "copied from the plugin settings"})
                if r.get("ok"):
                    for k in fresh:
                        items[k] = {"rev": r["revs"][k], "value": fresh[k]["value"]}
                else:
                    for k, c in (r.get("conflict") or {}).items():
                        if c:
                            items[k] = c
        except Exception as e:
            if not getattr(self, "_sd_err", False):
                say("w", "Suite Data did not answer (%s); using the copy in the plugin settings" % e)
            self._sd_err = True
            return raw, None
        self._sd_err = False
        mine, revs = dict(raw), {}
        for k, it in items.items():
            if k in DATA_KEYS and isinstance(it, dict) and isinstance(it.get("rev"), int):
                revs[k] = it["rev"]
                if it.get("value") is None:
                    mine.pop(k, None)
                else:
                    mine[k] = it["value"]
        self._sd_last = revs
        return mine, revs

    def config(self):
        raw = ((self.q('{ configuration { plugins(include: ["%s"]) } }' % PLUGIN_ID).get("configuration") or {}).get("plugins") or {}).get(PLUGIN_ID) or {}
        mine, self._sd_revs = self.sd_read(raw)
        self._sd_raw = raw
        # a Stop the page asked for is remembered once seen: a later write
        # that lost it (the race below) does not take it back
        if mine.get("runStop"):
            self.stops.add(str(mine["runStop"]))
        return mine

    def update_config(self, fn):
        """configurePlugin replaces the whole map: read just before writing
        (the page may have written in between), change, write back with
        every other key. The page writes `runStop` into the same map; a write
        of it that lands between this read and this write is lost, so while
        this process is a run that has seen its Stop, the Stop rides along
        in every write it makes (audit A10). The page also asks again while
        the run goes on (pollRun). In Suite Data's store each key has its
        own revision, so that race cannot happen there; the ride-along
        stays for the config."""
        for _ in range(6):
            mine = dict(self.config())
            raw, revs = self._sd_raw, self._sd_revs
            nxt = fn(dict(mine))
            if nxt is None:
                return nxt
            if self.run_id and self.run_id in self.stops and nxt.get("runStop") != self.run_id:
                nxt = dict(nxt, runStop=self.run_id)
            items = {}
            if revs is not None:
                for k in DATA_KEYS:
                    if (json.dumps(mine.get(k)) != json.dumps(nxt.get(k))) if k in revs else nxt.get(k) is not None:
                        items[k] = {"value": nxt.get(k), "base": revs.get(k, 0)}
                if items:
                    try:
                        r = self.sd_op({"mode": "put", "plugin": PLUGIN_ID, "items": json.dumps(items), "by": "%s task" % PLUGIN_ID})
                    except Exception as e:
                        say("w", "Suite Data did not answer (%s); saved in the plugin settings for now" % e)
                        self._sd_err = True
                        revs = dict(revs, _off=1)
                        r = None
                    if r is not None and not r.get("ok"):
                        continue        # someone else wrote first: run fn again on theirs
                    if r is not None:
                        self._sd_last = dict(revs, **(r.get("revs") or {}))
            if revs is None or "_off" in revs:
                # the config alone, as before Suite Data; once it held this
                # plugin's data, a changed data key is marked for taking back
                try:
                    mk = json.loads(raw.get("suiteDataMirror") or "null")
                except Exception:
                    mk = None
                mk = mk if isinstance(mk, dict) else None
                down = revs is not None or getattr(self, "_sd_err", False)
                if (mk is not None or down) and any(json.dumps(mine.get(k)) != json.dumps(nxt.get(k)) for k in DATA_KEYS):
                    # the revisions the change was based on, when known
                    base = revs if revs is not None else getattr(self, "_sd_last", None) if down else None
                    off = dict(base or {})
                    off.pop("_off", None)
                    nxt = dict(nxt, suiteDataMirror=json.dumps(dict(mk or {}, dirty=int(time.time() * 1000),
                                                                      revs=off if base is not None else (mk or {}).get("revs") or {})))
                self.q("mutation ($id: ID!, $input: Map!) { configurePlugin(plugin_id: $id, input: $input) }", {"id": PLUGIN_ID, "input": nxt})
                return nxt
            changed = [k for k in set(raw) | set(nxt) if k not in DATA_KEYS and k != "suiteDataMirror" and json.dumps(raw.get(k)) != json.dumps(nxt.get(k))]
            if changed:
                fresh = dict(raw)
                for k in changed:
                    if k in nxt:
                        fresh[k] = nxt[k]
                    else:
                        fresh.pop(k, None)
                self.q("mutation ($id: ID!, $input: Map!) { configurePlugin(plugin_id: $id, input: $input) }", {"id": PLUGIN_ID, "input": fresh})
            return nxt
        raise RuntimeError("Suite Data: other writes kept getting in first; nothing was saved")

    def update_log(self, fn):
        def change(mine):
            lst = []
            if mine.get("log"):
                try:
                    lst = json.loads(mine["log"])
                except Exception:
                    raise RuntimeError("the undo log could not be read; nothing was changed")
            if not isinstance(lst, list):
                raise RuntimeError("the undo log could not be read; nothing was changed")
            mine["log"] = json.dumps(fn(lst)[-LOG_MAX:])
            return mine
        self.update_config(change)

    def patch_batch(self, batch_id, fn):
        self.update_log(lambda lst: [fn(b) if b.get("id") == batch_id else b for b in lst])

    def ensure_batch(self, batch_id, kind, label):
        def add(lst):
            if not any(b.get("id") == batch_id for b in lst):
                lst.append({"id": batch_id, "at": int(time.time() * 1000), "kind": kind, "label": label, "groups": [], "scenes": []})
            return lst
        self.update_log(add)

    # ── reads ──────────────────────────────────────────────────────────────
    SCENE = """id title details date director urls studio { id name } files { basename duration } groups { group { id } scene_index }
      stash_ids { endpoint stash_id } performers { id name } tags { id }"""
    GROUP = """id name aliases date duration director synopsis urls studio { id name } tags { id } front_image_path back_image_path"""

    def scenes(self, ids):
        if not ids:
            return {}
        d = self.q("query ($ids: [ID!]) { findScenes(ids: $ids, filter: {per_page: -1}) { scenes { %s } } }" % self.SCENE,
                   {"ids": [str(i) for i in ids]})
        return dict((str(s["id"]), s) for s in (d.get("findScenes") or {}).get("scenes") or [])

    def group(self, gid):
        return (self.q("query ($id: ID!) { findGroup(id: $id) { %s } }" % self.GROUP, {"id": gid}) or {}).get("findGroup")

    def scrape_group(self, url):
        link = catalog_link(url)
        if link and link["src"] == "adm":
            details = adm_details(link)
            studio = details["studio"]
            if studio["name"]:
                studio["stored_id"] = studio_ref(self, studio["name"])[0]
            return details
        d = self.q("""query ($u: String!) { scrapeGroupURL(url: $u) { name aliases duration date director urls synopsis
          studio { stored_id name } tags { stored_id name } front_image back_image } }""", {"u": url})
        return d.get("scrapeGroupURL")

    def tpdb(self, path):
        key = self.setup()["key"]
        if not key:
            raise RuntimeError("no ThePornDB key")
        time.sleep(0.35)
        for attempt in range(3):
            res, err = tpdb(path, key)
            if err:
                raise RuntimeError(err)
            if res["status"] == 429:
                time.sleep(4 * (attempt + 1))
                continue
            if res["status"] == 404:
                return None
            if res["status"] in (401, 403):
                raise RuntimeError("it did not accept the API key")
            if not 200 <= res["status"] < 300:
                raise RuntimeError("it answered %s" % res["status"])
            return (res["data"] or {}).get("data")
        raise RuntimeError("it is busy; try again in a minute")

    def find_one(self, kind, name):
        """A performer, tag or studio Stash already has, by name or alias."""
        k = (kind, lc(name))
        if k in self.cache:
            return self.cache[k]
        q = {"performer": ("findPerformers", "performer_filter", "PerformerFilterType", "performers", "alias_list"),
             "tag": ("findTags", "tag_filter", "TagFilterType", "tags", "aliases"),
             "studio": ("findStudios", "studio_filter", "StudioFilterType", "studios", "aliases")}[kind]
        found = None
        for field, mod in (("name", "EQUALS"), ("aliases", "INCLUDES")):
            d = self.q("query ($f: %s) { %s(%s: $f, filter: {per_page: 20}) { %s { id name %s } } }" % (q[2], q[0], q[1], q[3], q[4]),
                       {"f": {field: {"value": name, "modifier": mod}}})
            for x in (d.get(q[0]) or {}).get(q[3]) or []:
                al = x.get(q[4]) or []
                al = al if isinstance(al, list) else re.split(r"[,;\n]", al)
                if lc(x["name"]) == lc(name) or lc(name) in [lc(a) for a in al]:
                    found = str(x["id"])
                    break
            if found:
                break
        self.cache[k] = found
        return found

    def parked(self):
        """Tags Toolkit's own and parked tags (tag_atlas_parked), read once."""
        if self._parked is None:
            fields = "id name description children { id }"
            try:
                d = self.q("query ($f: TagFilterType) { findTags(tag_filter: $f, filter: {per_page: -1}) { tags { %s } } }" % fields,
                           {"f": {"description": {"value": ORG_MARK, "modifier": "INCLUDES"}}})
            except Exception:
                # a Stash that cannot filter tags by description: all of them
                d = self.q("{ findTags(filter: {per_page: -1}) { tags { %s } } }" % fields)
            self._parked = tag_atlas_parked((d.get("findTags") or {}).get("tags") or [])
        return self._parked


# ═══ Looking a movie up ═══════════════════════════════════════════════════════

def links_of(cand, pick):
    links = list(cand.get("links") or [])
    if not pick or pick.get("none") or not pick.get("url") or any(l["url"] == pick["url"] for l in links):
        return links
    l = movie_key_of(pick["url"])
    return links + [l] if l else links


def tpdb_get_movie(st, ident):
    return tpdb_movie(st.tpdb("/movies/%s" % urllib.parse.quote(str(ident), safe="")))


def tpdb_identity(link):
    return bool(re.match(r"^https?://(?:[\w-]+\.)*theporndb\.net(?:/|$)", link or "", re.I))


def tpdb_scene_link(link):
    return tpdb_identity(link) and bool(tpdb_scene_of(link))


def fingerprint_proof(file, remote):
    found = set()
    for hit in remote.get("hashes") or []:
        kind = same_print(file, {"fingerprints": [dict(hit, algorithm=hit.get("type"))]})
        if kind:
            found.add(kind)
    return sorted(found)


def correction_rows(st, group, raw):
    members = group["members"]
    if not 1 <= len(members) <= 100:
        raise ValueError(ui_text("Select a group with 1–100 scenes.", "Sélectionner un groupe de 1 à 100 scènes."))
    local = st.q("""query($ids:[ID!]){findScenes(ids:$ids,filter:{per_page:-1}){
        scenes{id title updated_at urls stash_ids{endpoint stash_id} performers{id name}
        files{id duration fingerprints{type value}}}}}""", {"ids":sorted(members)})["findScenes"]["scenes"]
    if {str(s["id"]) for s in local} != set(members):
        raise ValueError(ui_text("Scenes have changed since the group was read.", "Scènes modifiées depuis la lecture du groupe."))
    catalog = raw.get("scenes") or []
    endpoint = st.setup().get("endpoint")
    records, changes, owners = [], {}, {}
    stamp = []
    for s in sorted(local, key=lambda x: (members[str(x["id"])] or 99999, str(x["id"]))):
        sid = str(s["id"])
        files = s["files"]
        file = files[0] if len(files) == 1 else {}
        proofs = [(pos, remote, fingerprint_proof(file, remote)) for pos, remote in enumerate(catalog, 1)]
        matches = [p for p in proofs if p[2]]
        row = {"id": sid, "slot":members[sid], "title":s["title"], "duration":file.get("duration"),
               "cast":[p["name"] for p in s["performers"]], "state":"unknown"}
        records.append(row)
        stamp.append([sid, s["updated_at"], s["urls"], s["stash_ids"], files])
        if len(matches) != 1:
            if matches:
                row["state"] = "ambiguous"
            continue
        pos, candidate, proof = matches[0]
        uid = str(candidate.get("id") or "")
        if not uid or not re.fullmatch(r"[a-zA-Z0-9_-]+", uid):
            continue
        owners.setdefault(uid, []).append(row)
        row.update(number=pos, proof=proof, remote=candidate.get("title") or "",
                   seconds=candidate.get("duration"), image=candidate.get("image") or "",
                   people=[(p.get("parent") or {}).get("name") or p.get("name") for p in candidate.get("performers") or []])
        if len(proof) < 2:
            row["state"] = "weak"
            continue
        ids = [x for x in s["stash_ids"] if tpdb_identity(x["endpoint"])]
        targets = {lc(candidate.get(k)) for k in ("id","_id","slug","uuid") if candidate.get(k)}
        links = [u for u in s["urls"] if tpdb_scene_link(u)]
        row["fromSlots"] = sorted({n for n, x, _ in proofs if catalog_scene_keys(s) &
                                   {lc(x.get(k)) for k in ("id","_id","slug","uuid") if x.get(k)}})
        if not tpdb_identity(endpoint) or any(x["endpoint"] != endpoint for x in ids):
            row["state"] = "endpoint"
            continue
        row["url"] = "https://theporndb.net/scenes/" + urllib.parse.quote(candidate.get("slug") or uid, safe="-._~")
        patch = {}
        if len(ids) != 1 or lc(ids[0]["stash_id"]) != lc(uid):
            patch["stash_ids"] = [x for x in s["stash_ids"] if not tpdb_identity(x["endpoint"])] + [
                {"endpoint":endpoint, "stash_id":uid}]
        if not links or any(lc(tpdb_scene_of(u)) not in targets for u in links):
            patch["urls"] = [u for u in s["urls"] if not tpdb_scene_link(u)] + [row["url"]]
        row["state"] = "fix" if patch else "ok"
        row["fields"] = sorted(patch)
        if patch:
            changes[sid] = {"id":sid,"before":{k:s[k] for k in patch},"after":patch,"fields":sorted(patch)}
    for rows in owners.values():
        if len(rows) > 1:
            for row in rows:
                row["state"] = "ambiguous"
                changes.pop(row["id"], None)
    preview = {"film": raw.get("title"), "rows": records, "count":len(changes),
               "token":audit_digest([group["urls"],members,stamp,changes,raw.get("id")])}
    return preview, changes


def check_associations(st, cmd):
    gid = str(cmd["group"])
    group = audit_group(st, gid)
    links = {x["key"][5:] for x in map(movie_key_of, group["urls"]) if x and x["src"] == "tpdb"}
    if len(links) != 1:
        raise ValueError(ui_text("Check the TPDB movie URL for this group.", "Vérifier le lien film TPDB du groupe."))
    raw = st.tpdb("/movies/" + urllib.parse.quote(links.pop(), safe=""))
    if not raw or not raw.get("scenes"):
        raise ValueError(ui_text("TPDB scene list unavailable.", "Liste de scènes TPDB indisponible."))
    if cmd.get("action") == "preview":
        return correction_rows(st, group, raw)[0]
    if cmd.get("action") != "apply":
        raise ValueError("Action invalide.")
    with MovieLock(st):
        current = audit_group(st, gid)
        if current["urls"] != group["urls"] or current["members"] != group["members"]:
            raise ValueError(ui_text("Group changed. Check again.", "Groupe modifié. Recommencer le contrôle."))
        preview, changes = correction_rows(st, current, raw)
        if not changes or cmd.get("token") != preview["token"]:
            raise ValueError(ui_text("Preview expired. Check again.", "Aperçu périmé. Recommencer le contrôle."))
        batch = "tpdb-" + str(time.time_ns())
        st.ensure_batch(batch, "make", "Liens TPDB · " + current["name"])
        for sid, entry in changes.items():
            fresh = st.scenes([sid]).get(sid)
            if not fresh or any(fresh[k] != v for k,v in entry["before"].items()):
                raise ValueError(ui_text("Scene changed. Check History before resuming.", "Scène modifiée. Vérifier l’historique avant de reprendre."))
            log_into(st, batch, lambda b: dict(b, scenes=b["scenes"] + [entry]))
            st.q("mutation($i:SceneUpdateInput!){sceneUpdate(input:$i){id}}", {"i":dict(entry["after"],id=sid)})
        after = correction_rows(st, audit_group(st, gid), raw)[0]
        if any(r["state"] != "ok" for r in after["rows"] if r["id"] in changes):
            raise ValueError(ui_text("Verification incomplete. Check History.", "Contrôle incomplet. Vérifier l’historique."))
        return after


def scrape_target(scene, movie):
    """A local scene number is not a TPDB identity."""
    keys = catalog_scene_keys(scene)
    candidates = [x for x in movie.get("scenes", []) if keys and keys <= set(x.get("ids", []))]
    if len(candidates) != 1:
        return None
    target = candidates[0]
    seconds = target.get("duration")
    if not seconds or not dur_of(scene) or abs(dur_of(scene) - seconds) > max(10, seconds * .05):
        return None
    return target



def catalog_scene_keys(scene):
    ids = {lc(tpdb_scene_of(u)) for u in scene.get("urls") or []
           if re.match(r"^https?://(?:www\.)?theporndb\.net/scenes/", u, re.I)}
    ids.update(lc(x.get("stash_id")) for x in scene.get("stash_ids") or []
               if re.match(r"^https?://(?:[\w-]+\.)*theporndb\.net(?:/|$)", x.get("endpoint") or "", re.I))
    return ids - {""}


def library_pages(st):
    page, seen = 1, set()
    while True:
        data = st.q("""query($page:Int!){findScenes(filter:{page:$page,per_page:1000,sort:"id",direction:ASC}){
            count scenes{id title urls files{duration} stash_ids{endpoint stash_id}}}}""", {"page": page})["findScenes"]
        for scene in data["scenes"]:
            if scene["id"] in seen:
                raise ValueError(ui_text("Library changed. Search again.", "Bibliothèque modifiée. Relancer la recherche."))
            seen.add(scene["id"])
            yield scene
        if len(seen) == data["count"]:
            return
        if not data["scenes"] or len(seen) > data["count"]:
            raise ValueError(ui_text("Library read incomplete.", "Lecture de la bibliothèque incomplète."))
        page += 1


def match_inventory(group, movie, library):
    members = group["members"]
    index, titles = {}, {}
    rows = []
    for n, item in enumerate(movie["scenes"], 1):
        ids = sorted(set(item["ids"]) - {""})
        bonus = bool(re.search(r"^(?:BTS\b|behind the scenes\b|making[- ]of\b|bonus\b|trailer\b)", item["title"], re.I))
        rows.append({"number": n, "title": item["title"], "seconds": item["duration"], "bonus": bonus,
                     "ids": ids, "hits": [], "occupied": [sid for sid, i in members.items() if i == n]})
        for key in ids:
            index.setdefault(key, set()).add(n)
        if len(norm(item["title"])) >= 8:
            titles.setdefault(norm(item["title"]), set()).add(n)
    full, unplaced = [], []
    for scene in library:
        sid, seconds = str(scene["id"]), dur_of(scene)
        keys = catalog_scene_keys(scene)
        exact = set().union(*(index.get(k, set()) for k in keys))
        numbers = exact or (titles.get(norm(scene.get("title") or ""), set()) if not keys else set())
        if sid in members and seconds:
            numbers = numbers | {r["number"] for r in rows if r["seconds"] and abs(seconds - r["seconds"]) <= 3}
        if sid in members and not exact:
            if len(rows) > 1 and seconds >= FULL_SEC and movie.get("duration") and abs(seconds - movie["duration"]) < movie["duration"] * .05:
                full.append({"id":sid,"seconds":seconds})
            else:
                unplaced.append({"id":sid,"seconds":seconds})
        for n in numbers:
            row = rows[n - 1]
            diff = abs(seconds - row["seconds"]) if seconds and row["seconds"] else None
            identity = n in exact
            if not identity and (diff is None or diff > 3):
                continue
            row["hits"].append({"id": sid, "title": scene.get("title") or "", "seconds": seconds,
                                "linked": sid in members, "exact": identity, "slot": members.get(sid),
                                "durationOnly": not identity and n not in titles.get(norm(scene.get("title") or ""), set()),
                                "conflict": identity and (len(exact) != 1 or bool(keys - set(row["ids"]))
                                or (diff is not None and diff > max(10, row["seconds"] * .05)))})
    for row in rows:
        hits = row["hits"]
        exact = [x for x in hits if x["exact"]]
        row["conflict"] = len(exact) > 1 or any(h["conflict"] for h in exact)
        row["linked"] = bool(not row["conflict"] and any(x["linked"] for x in exact))
        row["canLink"] = bool(len(exact) == 1 and not row["linked"] and not row["occupied"]
                              and not exact[0]["conflict"] and exact[0]["seconds"]
                              and not any(h["linked"] for h in hits))
    if any(r["conflict"] or r["bonus"] for r in rows):
        for row in rows:
            row["canLink"] = False
    result = {"duration":movie.get("duration"), "film": movie["title"], "rows": rows, "full": full, "unplaced": unplaced,
              "linked": sum(r["linked"] for r in rows)}
    result["token"] = audit_digest([group["id"], group["urls"], members, movie["id"], result])
    return result


def cache_split_catalog(result, movie):
    # Use the adapter's expiring candidate store. Only an opaque handle crosses the UI.
    import secrets
    bridge = splitter_path()
    if not bridge.is_file() or not movie.get("title") or not movie.get("scenes"):
        return
    for f in result["full"] + result["unplaced"]:
        if f not in result["full"] and (f.get("seconds") or 0) < 4200:
            continue
        folder = bridge.parent / "candidate-cache"
        ticket = secrets.token_hex(18)
        data = {"identity": "group-file:" + str(f["id"]), "data": movie}
        try:
            folder.mkdir(mode=0o700, exist_ok=True)
            with (folder / ticket).open("x", encoding="utf8") as out:
                json.dump(data, out)
            f["catalogTicket"] = ticket
        except OSError:
            continue


def reconcile(st, cmd):
    gid = str(cmd["group"])
    group = audit_group(st, gid)
    links = {x["key"][5:] for x in map(movie_key_of, group["urls"]) if x and x["src"] == "tpdb"}
    inferred = False
    if not links and len(group["members"]) == 1 and cmd.get("action") == "preview":
        sid = next(iter(group["members"]))
        scene = st.scenes([sid])[sid]
        info = scene_catalog(st, scene)
        if info["state"] == "none":
            return {"rows": [], "message": ui_text("TPDB does not associate this scene with a movie.", "TPDB ne relie pas cette scène à un film.")}
        if info.get("total") != 1 or not info.get("films"):
            return {"rows": [], "message": ui_text("Parent movie unknown or ambiguous. Check the group URL.", "Film parent ambigu ou inconnu. Vérifier le lien du groupe.")}
        links.add(info["films"][0]["key"])
        inferred = True
    if len(links) != 1:
        raise ValueError(ui_text("Check the TPDB movie URL for this group.", "Vérifier le lien film TPDB du groupe."))
    movie = tpdb_get_movie(st, links.pop())
    if not movie:
        raise ValueError("Film TPDB inaccessible.")
    result = match_inventory(group, movie, library_pages(st) if movie["scenes"] else ())
    if cmd.get("action") == "preview":
        if not inferred:
            cache_split_catalog(result, movie)
        if inferred:
            result["message"] = ui_text("Movie inferred from scene. Verify and add its URL to the group before linking.", "Film déduit de la scène. Vérifier et ajouter son lien au groupe avant association.")
            for row in result["rows"]:
                row["canLink"] = False
        return result
    if cmd.get("action") != "link" or cmd.get("token") != result["token"]:
        raise ValueError(ui_text("Results changed. Search again.", "Résultats modifiés. Relancer la recherche."))
    n, sid = int(cmd["number"]), str(cmd["scene"])
    row = next((r for r in result["rows"] if r["number"] == n), None)
    if not row or not row["canLink"] or not any(h["id"] == sid and h["exact"] for h in row["hits"]):
        raise ValueError(ui_text("Ambiguous match or position already occupied.", "Association ambiguë ou numéro déjà occupé."))
    with MovieLock(st):
        current = audit_group(st, gid)
        scene = st.scenes([sid]).get(sid)
        if (group["members"] != current["members"] or group["urls"] != current["urls"] or not scene
                or not catalog_scene_keys(scene) or catalog_scene_keys(scene) - set(row["ids"])
                or dur_of(scene) != next(h["seconds"] for h in row["hits"] if h["id"] == sid)
                or any(str(g["group"]["id"]) == gid for g in scene["groups"])):
            raise ValueError(ui_text("The group or scene has changed.", "Le groupe ou la scène a changé."))
        updated = with_group(scene["groups"], gid, n)
        batch = "match-" + str(time.time_ns())
        st.ensure_batch(batch, "make", ui_text("Link · %s · scene %s", "Association · %s · scène %s") % (group["name"], n))
        entry = {"id": sid, "before": scene_before(scene), "fields": ["groups"], "after": {"groups": updated}}
        log_into(st, batch, lambda b: dict(b, scenes=b["scenes"] + [entry]))
        st.q("mutation($i:SceneUpdateInput!){sceneUpdate(input:$i){id}}", {"i": {"id": sid, "groups": updated}})
        if audit_group(st, gid)["members"].get(sid) != n:
            raise ValueError(ui_text("Link not confirmed. Reload the group.", "Association non confirmée. Relire le groupe."))
    return {"linked": sid}



def scene_catalog(st, scene):
    """Check a scene's actual parent releases without guessing from its title."""
    ids = [tpdb_scene_of(u) for u in scene.get("urls") or []]
    ids += [x.get("stash_id") for x in scene.get("stash_ids") or []
            if "theporndb" in lc(x.get("endpoint"))]
    keys = list(dict.fromkeys(i for i in ids if i))
    if not keys:
        return {"state": "unknown"}
    parents = {}
    incomplete = False
    for ident in keys:
        data = st.tpdb("/scenes/" + urllib.parse.quote(str(ident), safe=""))
        if not isinstance((data or {}).get("movies"), list):
            incomplete = True
            continue
        for row in data["movies"]:
            key = row.get("slug") or row.get("id")
            if key:
                parents[key] = row
            else:
                incomplete = True
    if not parents:
        return {"state": "unknown" if incomplete else "none"}
    films = []
    for key in list(parents)[:5]:
        movie = tpdb_get_movie(st, key)
        if not movie:
            continue
        count = len(movie["scenes"])
        films.append({"key": str(key), "name": movie["title"], "count": count or None,
                      "number": tpdb_index_of(scene, None, movie)})
    return {"state": "linked" if films else "unknown", "films": films, "total": len(parents)}


def tpdb_for(st, cand, links):
    for l in links:
        if l["src"] == "tpdb":
            return tpdb_get_movie(st, l["key"][5:])
    # a scene matched to ThePornDB knows the movie it is in
    for x in cand.get("scenes") or []:
        ids = [tpdb_scene_of(u) for u in x.get("urls") or []]
        ids = [i for i in ids if i] + [s["stash_id"] for s in x.get("stash_ids") or [] if re.search("theporndb", s.get("endpoint") or "", re.I)]
        for i in ids[:1]:
            sc = st.tpdb("/scenes/%s" % urllib.parse.quote(str(i), safe=""))
            mv = (sc or {}).get("movies") or []
            if mv:
                return tpdb_get_movie(st, mv[0].get("slug") or mv[0].get("id"))
    return None


def tpdb_movie_rows(st, title, year="", studio=""):
    """Read up to 100 distinct films, sampling qualified queries before paging."""
    variants = volume_queries(title)
    if not variants:
        return []
    base = variants[0]
    studio = " ".join((studio or "").split())
    if len(studio) > 120 or any(c in studio for c in "/\\"):
        studio = ""
    if not re.fullmatch(r"(?:18|19|20)[0-9]{2}", str(year)):
        year = ""
    queries = [base]
    if studio and year:
        queries.append("%s %s %s" % (studio, base, year))
    if studio:
        queries.append("%s %s" % (studio, base))
    if year:
        queries.append("%s %s" % (base, year))
    pending = [(q, 1) for q in dict.fromkeys(queries + variants[1:])]
    movies, seen = {}, set()
    for _ in range(10):
        if not pending:
            break
        q, page = pending.pop(0)
        rows = st.tpdb("/movies?q=%s&per_page=15&page=%d" % (urllib.parse.quote(q, safe=""), page)) or []
        keys = set()
        for row in rows:
            if not isinstance(row, dict) or not row.get("title"):
                continue
            slug = lc(row.get("slug") or "")
            if not re.fullmatch(r"[a-z0-9_-]+", slug):
                continue
            keys.add(slug)
            movies.setdefault(slug, row)
            if len(movies) == 100:
                return list(movies.values())
        signature = (q, frozenset(keys))
        if keys and len(rows) >= 15 and signature not in seen:
            seen.add(signature)
            pending.insert(len(pending) if page == 1 else 0, (q, page + 1))
    return list(movies.values())


def search_site(st, src, title, ctx, notes):
    def find(q):
        if src == "adm":
            if len(q) > 150:
                return []
            url = ADM + "/xcart/adult_dvd/dvd_search.php?" + urllib.parse.urlencode({"type": "title", "search": q})
            return adm_items(adm_page(url))
        if src == "ade":
            res, err = ae_search(q)
            if err:
                raise RuntimeError(err)
            return [{"src": "ade", "key": "ade:%s" % x["id"], "url": x["url"], "title": x["title"], "cover": x["cover"]} for x in res["items"]]
        studio = ctx.get("folderStudio") or next(iter(ctx["studios"]), "")
        year = ctx.get("folderYear") or next(iter(ctx["years"]), "")
        lst = tpdb_movie_rows(st, q, year, studio)
        out = []
        for x in lst:
            if not x.get("slug"):
                continue
            out.append({"src": "tpdb", "key": "tpdb:%s" % lc(x["slug"]), "url": "https://theporndb.net/movies/%s" % x["slug"],
                        "title": x.get("title") or "", "cover": x.get("poster") or x.get("image") or "", "studio": (x.get("site") or {}).get("name") or "",
                        "date": x.get("date") or "", "duration": parse_duration(x.get("duration")),
                        "_credits":x.get("performers"), "_scenes":x.get("scenes"),
                        "versions": versions(x), "count": len(x.get("scenes") or []) or x.get("scene_count"),
                        "performers": [p.get("name") for p in x.get("performers") or [] if p and p.get("name")]})
        return out
    scored = []
    for q in ([title] if src == "tpdb" else volume_queries(title)):
        try:
            scored.extend(dict(x, score=title_score(title, x["title"])) for x in find(q))
        except Exception as e:
            notes.append("%s search: %s" % (SRC_NAME[src], e))
            return []
        scored = [x for x in scored if x["score"] >= MAYBE]
        if any(x["score"] == 1 for x in scored):
            break
    if src == "tpdb":
        # Distinguish equally titled films before the three-choice UI limit.
        # Keep equal capped scores ambiguous for automatic selection.
        context = dict(ctx, years=[ctx["folderYear"]]) if ctx.get("folderYear") else ctx
        for x in scored:
            x["base"] = x["score"]
            x["score"] = context_score(x["base"], x, context, capped=False)
        scored.sort(key=lambda x: -x["score"])
        for x in scored:
            x["score"] = min(1, x["score"])
        return decide_match(scored)["choices"]
    top = decide_match(scored)["choices"]
    if src in ("ade", "adm"):
        for x in top:
            try:
                g = st.scrape_group(x["url"])
                if g:
                    if src == "adm":
                        x["cover"] = g.get("front_image", "")
                    x.update({"studio": (g.get("studio") or {}).get("name") or "", "date": g.get("date") or "", "duration": parse_duration(g.get("duration"))})
            except Exception:
                pass
    for x in top:
        x["base"] = x["score"]
        x["score"] = context_score(x["score"], x, ctx)
    return sorted(top, key=lambda x: -x["score"])


def studio_key(name):
    # Treat only a complete bare host as a label. No arbitrary URL path,
    # network suffix or production-company suffix is a studio alias.
    value = (name or "").strip()
    host = re.fullmatch(r"(?:https?://)?(?:www\.)?([a-z0-9-]+)\s*\.\s*(?:com|net|org|tv|xxx)/?", value, re.I)
    return norm(host[1] if host else value)


def studio_index(st):
    if "studio_index" not in st.cache:
        rows = st.q("{findStudios(filter:{per_page:-1}){studios{id name aliases stash_ids{endpoint stash_id}}}}")["findStudios"]["studios"]
        index, owners = {}, {}
        for row in rows:
            sid = str(row["id"])
            for name in [row["name"]] + (row.get("aliases") or []):
                key = studio_key(name)
                if key:
                    index.setdefault(key, {})[sid] = row["name"]
            for link in row.get("stash_ids") or []:
                owners.setdefault((link["endpoint"].rstrip("/"),link["stash_id"]),set()).add(sid)
        st.cache["studio_owners"] = owners
        st.cache["studio_index"] = index
    return st.cache["studio_index"]


def verified_studio(st, name):
    """Return either an existing ID or a complete creation payload, never a bare name."""
    key = studio_key(name)
    if not key or key in ("unknown","none","various","na","other","independent","inconnu","sansstudio"):
        return None, None
    hits = studio_index(st).get(key,{})
    if hits:
        return (next(iter(hits)), None) if len(hits)==1 else (None,None)
    # A domain is useful for reuse, never as the name of a new record.
    if re.search(r"(?:\.\s*[a-z]{2,}/?$|://|[/\\@])",name,re.I):
        return None,None
    cfg = st.setup()
    refs, owners, urls = [], set(), []
    payload = {}
    for ep in dict.fromkeys([cfg.get("stashdb"),cfg.get("endpoint")]):
        if not ep:
            continue
        try:
            rows = st.q("""query($ep:String!,$name:String!){
                scrapeSingleStudio(source:{stash_box_endpoint:$ep},input:{query:$name}){
                name remote_site_id image details urls}}""",{"ep":ep,"name":name})["scrapeSingleStudio"] or []
        except Exception:
            return None,None
        exact = [r for r in rows if lc(r.get("name")).strip()==lc(name).strip()]
        if len(exact)>1:
            return None,None
        if not exact:
            continue
        row=exact[0]
        rid=row.get("remote_site_id") or ""
        if not re.fullmatch(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}",rid,re.I):
            return None,None
        owners.update(st.cache["studio_owners"].get((ep.rstrip("/"),rid),set()))
        refs.append({"endpoint":ep,"stash_id":rid})
        payload.setdefault("name",row["name"].strip())
        if row.get("details"):
            payload.setdefault("details",row["details"])
        logo=row.get("image") or ""
        if re.fullmatch(r"https://(?:cdn\.)?(?:stashdb\.org|theporndb\.net)/[^\s]+",logo):
            payload.setdefault("image",logo)
        if urllib.parse.urlsplit(ep).hostname=="stashdb.org":
            urls.append("https://stashdb.org/studios/"+rid)
        for u in row.get("urls") or []:
            if re.fullmatch(r"https://[a-zA-Z0-9.-]+(?:/[^\s]*)?",u or "") and u not in urls:
                urls.append(u)
    if owners:
        return (next(iter(owners)), None) if len(owners)==1 else (None,None)
    if not refs:
        return None,None
    # Scrapes can take seconds. A different client may have inserted the studio.
    st.cache.pop("studio_index",None)
    hits = studio_index(st).get(key,{})
    for ref in refs:
        owners.update(st.cache["studio_owners"].get((ref["endpoint"].rstrip("/"),ref["stash_id"]),set()))
    existing = owners | set(hits)
    if existing:
        return (next(iter(existing)),None) if len(existing)==1 else (None,None)
    return None,dict(payload,stash_ids=refs,urls=urls)


def parent_name(file):
    parts = re.split(r"[/\\]", file.get("path") or "")
    return file.get("folder") or (parts[-2] if len(parts)>1 else "")


def studio_ref(st, name):
    hits = studio_index(st).get(studio_key(name), {})
    return next(iter(hits.items())) if len(hits) == 1 else (None, None)


def evidence_context(st, cand, title):
    sc = cand.get("scenes") or []
    ctx = context_of(cand)
    files = [f for row in sc for f in row.get("files") or []]
    folders = {parent_name(f) for f in files}
    folder = next(iter(folders)) if len(folders) == 1 else ""
    years = re.findall(r"(?<!\d)(?:19|20)\d{2}(?!\d)", folder)
    ctx["folderYear"] = int(years[-1]) if years and years[-1] not in title else None
    ctx["folderStudio"] = None
    ctx["localCount"] = len(sc)
    ctx["castRows"] = sc
    ctx["studioAliases"] = {}
    if isinstance(st, Stash) and ctx["studios"] and ctx["performers"]:
        try:
            ctx["studioAliases"] = {k:next(iter(v)) for k,v in studio_index(st).items() if len(v)==1}
        except (KeyError, RuntimeError, OSError, ValueError):
            pass
    ctx["total"] = round(sum(dur_of(x) for x in sc), 3) if sc and all(len(x.get("files") or []) == 1 and dur_of(x)>0 for x in sc) else None
    if folder and norm(title):
        # Match only the full prefix immediately before the film title.
        prefix, sep, _ = norm(folder).partition(norm(title))
        if not sep:
            prefix = norm(folder)
        if prefix and len(prefix)>=3:
            _, name = studio_ref(st,prefix)
            if name:
                ctx["folderStudio"] = name
                if not ctx["studios"]:
                    ctx["studios"].append(name)
    return ctx


def versions(row):
    values = {parse_duration(row.get("duration"))}
    for fp in row.get("hashes") or []:
        if isinstance(fp,dict) and str(fp.get("type","")).upper() in ("OSHASH","PHASH") and fp.get("hash"):
            values.add(parse_duration(fp.get("duration")))
    return sorted(d for d in values if d and 0<d<86400)


def cast_evidence(item, ctx):
    """Keep credits scoped to their source. A shared name cannot verify a cut."""
    people = {}
    for row in ctx.get("castRows", []):
        for person in row.get("performers") or []:
            name = person.get("name")
            if not name:
                continue
            key = person.get("id") or norm(name)
            info = people.setdefault(key, {"name":name, "aliases":set(), "ids":set(), "local":set()})
            info["aliases"].update(norm(a) for a in person.get("alias_list") or [] if a)
            info["ids"].update(str(x["stash_id"]).lower() for x in person.get("stash_ids") or []
                               if x.get("stash_id") and (x.get("endpoint") or "").lower().rstrip("/") in
                               ("https://theporndb.net/graphql","https://api.theporndb.net/graphql"))
            if row.get("id"):
                info["local"].add(str(row["id"]))
    if not people:
        for name in ctx.get("performers") or []:
            people[norm(name)] = {"name":name,"aliases":set(),"ids":set(),"local":set()}
    matches = {}
    available = False
    records = [(item.pop("_credits", None) or item.get("performers"), None)]
    for scene in item.pop("_scenes", []) or []:
        if isinstance(scene, dict):
            records.append((scene.get("performers"), scene))
    if item["src"]=="tpdb" and len(records)==1 and item.get("studio"):
        # The StashDB scene is independent evidence, never a verified DVD link.
        for extra in ctx.get("verifiedCredits",{}).values():
            if studio_identity((extra.get("studio") or {}).get("name"),ctx)==studio_identity(item["studio"],ctx):
                records.append((extra["performers"],extra))
    for ref_index,(credits, scene) in enumerate(records):
        for credit in credits or []:
            credit = credit if isinstance(credit, dict) else {"name":credit}
            label = norm(credit.get("name"))
            ids = {str(credit[k]).lower() for k in ("id","uuid","_id") if credit.get(k)} if item["src"].startswith("tpdb") else set()
            if item["src"].startswith("tpdb") and isinstance(credit.get("parent"), dict):
                # REST credits have a site-specific UUID and a canonical Stash-Box UUID.
                ids.update(str(credit["parent"][k]).lower() for k in ("id","uuid") if credit["parent"].get(k))
            if not label and not ids:
                continue
            available = True
            hits = [k for k,p in people.items() if ids & p["ids"]]
            via = "id"
            if not hits and label:
                hits = [k for k,p in people.items() if label==norm(p["name"]) or label in p["aliases"]]
                if len(hits)==1:
                    person = people[hits[0]]
                    if ids and person["ids"] and ids.isdisjoint(person["ids"]):
                        continue
                    via = "name" if label==norm(person["name"]) else "alias"
            if len(hits)!=1:
                continue
            k = hits[0]
            person = people[k]
            if scene and scene.get("localIds") and person["local"].isdisjoint(scene["localIds"]):
                continue
            entry = matches.setdefault(k, {"name":person["name"], "local":sorted(person["local"]), "via":via, "scenes":[]})
            if via=="id":
                entry["via"]="id"
            ref = scene if scene is not None else item if item["src"]=="tpdb_scene" else None
            if ref is not None:
                detail = {"title":ref.get("title") or "", "duration":parse_duration(ref.get("duration")),
                          "ref":ref_index,"localIds":ref.get("localIds"),"origin":ref.get("origin","TPDB"), "studio":(ref.get("site") or {}).get("name") or item.get("studio"),
                          "versions":versions(ref)}
                if detail not in entry["scenes"]:
                    entry["scenes"].append(detail)
    return {"known":len(people),"available":available,"matches":sorted(matches.values(),key=lambda p:(not p["scenes"],p["via"]!="id",p["name"]))}


def studio_identity(name, ctx):
    key = studio_key(name)
    return ctx.get("studioAliases", {}).get(key, "name:"+key) if key else None


def scene_evidence(proof, ctx):
    # Only compare a duration to a credit from the same local scene.
    pairs = {}
    for person in proof["matches"]:
        for ref in person["scenes"]:
            for row in ctx.get("castRows", []):
                sid = str(row.get("id"))
                if sid not in person["local"] or len(row.get("files") or [])!=1:
                    continue
                if ref["localIds"] and sid not in ref["localIds"]:
                    continue
                seconds = dur_of(row)
                lengths = ref["versions"] or ([ref["duration"]] if ref["duration"] else [])
                if not seconds or not lengths:
                    continue
                nearest = min(lengths, key=lambda n:abs(n-seconds))
                delta = round(abs(seconds-nearest),2)
                local = (row.get("studio") or {}).get("name") or ctx.get("folderStudio")
                studio = ref.get("studio")
                same = studio_identity(local,ctx)==studio_identity(studio,ctx) if local and studio else None
                pair = pairs.setdefault((sid,ref["ref"]),dict(local=sid,title=ref["title"],studio=studio,
                    origin=ref["origin"],sameStudio=same,seconds=nearest,delta=delta,people=[],close=delta<=max(4,seconds*.01)))
                pair["people"].append(person["name"])
    rows = sorted(pairs.values(),key=lambda r:(not r["close"],r["sameStudio"] is not True,-len(r["people"]),r["delta"]))
    # Reject ties, including two local files competing for the same credit.
    strong = [k for k,r in pairs.items() if r["close"] and r["sameStudio"] is True]
    for key,r in pairs.items():
        r["unique"] = key in strong and sum(k[0]==key[0] or k[1]==key[1] for k in strong)==1
    return rows


def rank_edition(title, item, ctx):
    base = title_score(title,item["title"])
    names = {norm(x) for x in ctx["studios"] if norm(x)}
    studio = norm(item.get("studio"))
    known = bool(names and studio)
    same = bool(known and any(studio_identity(n,ctx)==studio_identity(item["studio"],ctx) for n in ctx["studios"]))
    total = ctx["total"]
    lengths = item.get("versions") or ([item["duration"]] if item.get("duration") else [])
    near = min(lengths,key=lambda x:abs(x-total)) if total and lengths else None
    delta = round(abs(near-total),3) if near else None
    year = str(item.get("date") or "")[:4]
    years = [ctx["folderYear"]] if ctx["folderYear"] else ctx["years"]
    proof = cast_evidence(item,ctx)
    item["castEvidence"] = proof
    pairs = scene_evidence(proof,ctx)
    proof["pairs"] = pairs
    aligned = sum(r["unique"] for r in pairs)
    independent = any(r["origin"]=="StashDB" for r in pairs)
    partial = bool(aligned and item["src"]=="tpdb" and near and total<near*.9)
    # Unknown DVD credits are neutral. A lone film-level name is weak evidence.
    matched = proof["matches"]
    excerpt = bool(ctx["localCount"] == 1 and total and total >= FULL_SEC
                   and item["src"] != "tpdb_scene" and base >= .9
                   and item.get("duration") and total < item["duration"] * .8
                   and (aligned or len(matched) >= 2))
    item["likelyExcerpt"] = excerpt
    partial = partial or excerpt
    cast_points = 10 * len(matched) / max(1,proof["known"])
    if len(matched)==1 and not matched[0]["scenes"] and matched[0]["via"]!="id":
        cast_points = min(4,cast_points)
    count = item.get("count")
    details = [ui_text("Exact title", "Titre exact") if base==1 else ui_text("Different title", "Titre différent")]
    points = {"title":round(35*base,2),"studio":25 if same else 0,
              "duration":20 if near and delta<=max(4,total*.01) else 10 if near and delta<=total*.03 else 0,
              "cast":round(cast_points,2),
              "year":5 if year.isdigit() and int(year) in years else 0,
              "structure":5 if count and count==ctx["localCount"] else 0}
    if aligned and item["src"]=="tpdb":
        points["duration"] = max(points["duration"],round(20*aligned/max(1,ctx["localCount"]),2))
    if known:
        details.append((ui_text("Studio identified from folder", "Studio reconnu depuis le dossier") if ctx["folderStudio"] and norm(ctx["folderStudio"])==studio else ui_text("Same studio", "Studio identique")) if same else ui_text("Different studio · expected ", "Studio différent · attendu ") + ", ".join(ctx["studios"]))
    if independent:
        details.append(ui_text("StashDB scene · DVD link to check","Scène StashDB · lien au DVD à vérifier"))
    if partial and aligned:
        details.append(ui_text("Partial DVD · %d of %d local scenes aligned","DVD partiel · %d scène(s) locale(s) sur %d concordent")%(aligned,ctx["localCount"]))
    elif near and not excerpt:
        label = ui_text("Combined duration", "Durée cumulée") if ctx["localCount"]>1 else ui_text("Local duration", "Durée locale")
        label += ui_text(" matches", " compatible") if delta<=max(4,total*.01) else ui_text(" to check", " à vérifier")
        details.append((label+ui_text(" · difference %.2f s (%s s / %s s)", " · écart de %.2f s (%s s / %s s)")%(delta,total,near)).replace(".",ui_text(".",",")))
    if year.isdigit() and years:
        details.append((ui_text("Same year", "Année identique") if points["year"] else ui_text("Different year", "Année différente"))+" · "+year+" / "+str(years[0]))
    if count:
        details.append(ui_text("Scenes · %s local / %s listed", "Scènes · %s locales / %s référencées")%(ctx["localCount"],count))
    if item["src"]=="tpdb_scene":
        details.append(ui_text("Check individual scene matches", "Correspondance individuelle des scènes à vérifier"))
    if excerpt:
        points["duration"] = 0
        details.append(ui_text("Likely excerpt · shared cast · local / published: ", "Extrait probable · distribution commune · fichier / film : ")
                       + "%d / %d s" % (total, item["duration"]))
        if near != item["duration"]:
            details.append(ui_text("Fingerprint duration only · verify the cut", "Durée d’empreinte uniquement · vérifier le montage"))
    score=sum(points.values())
    if base<.9 and known and not same:
        score*=.25
    weak=round(score/100,4)<.40
    item.update(score=round(score/100,4),base=base,points=points,evidence=details,weak=weak,
                probable=score>=75 and (not known or same) and base>=.9 and not partial and not independent,delta=delta)
    return item


def scene_choices(st, title):
    rows=st.tpdb("/scenes?q=%s&per_page=25&page=1"%urllib.parse.quote(title,safe="")) or []
    out=[]
    for row in rows:
        slug=row.get("slug") or ""
        if not re.fullmatch(r"[a-zA-Z0-9_-]+",slug) or title_score(title,row.get("title") or "")<.8:
            continue
        out.append({"src":"tpdb_scene","key":"tpdb_scene:"+slug,"url":"https://theporndb.net/scenes/"+slug,
                    "title":row["title"],"studio":(row.get("site") or {}).get("name") or "",
                    "date":row.get("date") or "","cover":row.get("poster") or row.get("image") or "",
                    "duration":parse_duration(row.get("duration")),"versions":versions(row),"_credits":row.get("performers"),
                    "performers":[x["name"] for x in row.get("performers") or [] if x and x.get("name")]})
    return out


def scene_supplement(st,cand,pick):
    match=re.fullmatch(r"https://theporndb\.net/scenes/([a-zA-Z0-9_-]+)", pick.get("url") or "")
    if not match or pick.get("auto"):
        raise ValueError(ui_text("Invalid scene source", "Source de scène invalide"))
    row=st.tpdb("/scenes/"+match[1])
    if not row or row.get("slug")!=match[1] or title_score(pick.get("title") or "",row.get("title") or "")<.9:
        raise ValueError(ui_text("Scene record changed", "Fiche de scène modifiée"))
    studio=(row.get("site") or {}).get("name") or ""
    sid,name=studio_ref(st,studio)
    ctx=evidence_context(st,cand,cand.get("title") or "")
    # Never use the duration, identifier or scene order of a single provider
    # scene as if it described every local part.
    return {"title":row["title"],"sceneSource":True,"studio":name or studio,"studio_id":sid,
            "date":row.get("date") or "","duration":round(ctx["total"]) if ctx["total"] else None,
            "url":pick["url"],"synopsis":row.get("description") or "",
            "director":", ".join(x["name"] for x in row.get("directors") or [] if x.get("name")),
            "front":row.get("poster") or row.get("image") or "","back":"","scenes":[],"markers":[]}


def iafd_by_year(st, cand, title):
    """Use a unique release year, never send a local path or accept a search URL."""
    years = {y for row in cand.get("scenes") or [] for f in row.get("files") or []
             for y in re.findall(r"(?<!\d)(?:19|20)\d\d(?!\d)", f.get("basename") or "")}
    if not years:
        years = {str(y) for y in context_of(cand)["years"]}
    if len(years) != 1 or not 2 <= len(title) <= 150:
        return None
    year = years.pop()
    url = "https://www.iafd.com/title.rme/title=%s/year=%s" % (urllib.parse.quote_plus(title.lower()), year)
    if not st.scraper_for(url):
        return None
    record = st.scrape_group(url) or {}
    if norm(record.get("name")) != norm(title) or str(record.get("date"))[:4] != year:
        return None
    for target in record.get("urls") or []:
        if re.fullmatch(r"https://(?:www\.)?iafd\.com/title\.rme/id=[a-fA-F0-9-]{36}", target):
            return dict(movie_key_of(target), title=record["name"], date=record["date"], cover="",
                        studio=(record.get("studio") or {}).get("name") or "",
                        duration=parse_duration(record.get("duration")))


def name_search(st, cand, title, notes):
    prefix, sep, rest = title.partition(" - ")
    known = norm(prefix) in {norm(x) for x in context_of(cand)["performers"]}
    # Strip a credited name first to avoid irrelevant searches and accidental auto-picks.
    if sep and known and len(rest.strip()) >= 2:
        _, choices, sites = edition_search(st, cand, rest.strip(), notes)
        choices = [x for x in choices if x.get("src") != "tpdb_scene" or norm(x["title"]) == norm(rest)
                   or x.get("castEvidence", {}).get("matches")]
        if choices:
            notes.append(ui_text("Searched without the performer prefix. Check the edition.",
                                 "Recherche sans le nom de l’interprète. Vérifiez l’édition."))
            return None, choices, sites
    use, choices, sites = edition_search(st, cand, title, notes)
    if sep and rest:
        choices = [x for x in choices if x.get("src") != "tpdb_scene"
                   or norm(x["title"]) in {norm(title), norm(rest)}
                   or x.get("castEvidence", {}).get("matches")]
    if use or not sep or len(rest.strip()) < 2 or norm(prefix) in {norm(x) for x in context_of(cand)["studios"]}:
        return use, choices, sites
    # A filename can start with a performer. Keep the volume and require a manual pick.
    if choices or known:
        return use, choices, sites
    _, extra, tried = edition_search(st, cand, rest.strip(), notes)
    # Never suggest an unrelated scene on a fuzzy title after dropping the prefix.
    extra = [x for x in extra if x.get("src") != "tpdb_scene" or norm(x["title"]) == norm(rest)
             or x.get("castEvidence", {}).get("matches")]
    if extra:
        notes.append(ui_text("Also searched without the prefix. Check the edition.", "Recherche aussi sans le préfixe. Vérifiez l’édition."))
        choices = list({x["key"]: x for x in extra + choices}.values())
        choices.sort(key=lambda x: (x.get("weak", False), -x["score"]))
    return None, choices, list(dict.fromkeys(sites + tried))


def edition_search(st, cand, title, notes):
    ctx = context_of(cand)
    # Keep the original grouping key. Split only known studio prefixes.
    prefix, sep, rest = title.partition(" - ")
    if sep and rest and (norm(prefix) in {norm(s) for s in ctx["studios"]}
                         or (isinstance(st, Stash) and st.find_one("studio", prefix))):
        title = rest
        ctx["studios"].append(prefix)
    if isinstance(st, Stash):
        context = evidence_context(st, cand, title)
        ctx = dict(context, studios=list(dict.fromkeys(ctx["studios"] + context["studios"])))
    sites = (["ade"] if st.ae_ready() else []) + (["tpdb"] if st.setup()["key"] else [])
    if isinstance(st, Stash):
        sites.append("adm")
    per = dict((s, decide_match(search_site(st, s, title, ctx, notes))) for s in sites)
    use = (per.get("ade") or {}).get("use") or (per.get("tpdb") or {}).get("use")
    choices = [c for p in per.values() for c in p["choices"]]
    if isinstance(st, Stash) and st.setup().get("stashdb") and (not use or any(r.get("stash_ids") for r in context["castRows"])):
        sites.append("stashdb")
        try:
            choices.extend(stashdb_hints(st, title, notes, context))
        except Exception as exc:
            notes.append("StashDB: " + type(exc).__name__)
    # Marketplace and scene-discovered DVDs always require confirmation.
    choices = sorted({x["key"]: x for x in reversed(choices)}.values(), key=lambda x: -x["score"])
    # Some first editions have no printed number. Require two independent cast clues.
    if not choices and title_norm(title)["vol"] == 1 and "adm" in sites:
        base = volume_queries(title)[-1]
        clues = set(norm(p) for p in ctx["performers"])
        for row in cand.get("scenes") or []:
            for file in row.get("files") or []:
                for names in re.findall(r"\(with ([^()]+)\)", file.get("basename") or "", re.I):
                    clues.update(norm(p) for p in names.split(","))
        if title_norm(base)["vol"] is None and len(clues) >= 2:
            for item in search_site(st, "adm", base, ctx, notes):
                if title_norm(item["title"]) != title_norm(base):
                    continue
                try:
                    details = st.scrape_group(item["url"])
                    cast = details["synopsis"].partition("Starring:")[2].rstrip(".").split(",")
                    if len({norm(p) for p in cast} & clues) >= 2:
                        choices.append(dict(item, score=0.85))
                        notes.append("Unnumbered first edition: check the cast before selecting.")
                except Exception:
                    continue
    if title_norm(title)["vol"] is not None and len(choices) > 1:
        use = None
    if isinstance(st, Stash):
        if st.setup()["key"]:
            sites.append("tpdb_scene")
            try:
                choices.extend(scene_choices(st,title))
            except Exception as exc:
                notes.append("ThePornDB Scenes · recherche indisponible ("+type(exc).__name__+")")
        # Only inspect shortlisted movie pages, never search by private cast names.
        if context["performers"]:
            for x in [c for c in choices if c["src"]=="tpdb" and not c.get("_scenes")][:3]:
                slug=x["key"].partition(":")[2]
                if not re.fullmatch(r"[a-z0-9_-]+",slug):
                    continue
                try:
                    movie=st.tpdb("/movies/"+slug)
                except (RuntimeError, OSError, ValueError):
                    continue
                if isinstance(movie,dict) and lc(movie.get("slug"))==slug:
                    x["_scenes"]=movie.get("scenes")
                    x["_credits"]=movie.get("performers") or x.get("_credits")
        if not any(x["src"] != "tpdb_scene" or norm(x["title"]) == norm(title) for x in choices):
            try:
                entry = iafd_by_year(st, cand, title)
                if entry:
                    sites.append("iafd")
                    choices.append(entry)
            except (RuntimeError, ValueError, OSError, TypeError):
                notes.append(ui_text("IAFD unavailable", "IAFD indisponible"))
        choices=list({x["key"]:rank_edition(title,x,context) for x in choices}.values())
        choices.sort(key=lambda x:(x["weak"],-x["score"],x["src"]=="tpdb_scene"))
        if use and (not choices or use["key"]!=choices[0]["key"] or not choices[0]["probable"]
                    or (len(choices)>1 and not choices[1]["weak"] and choices[0]["score"]-choices[1]["score"]<SURE_GAP)):
            use=None
    return use, choices, sites


def with_studio(st, movie):
    # ThePornDB names a studio ("site"); the one Stash has, by name or alias
    if movie and movie.get("studio") and not movie.get("studio_id"):
        try:
            movie["studio_id"] = studio_ref(st,movie["studio"])[0] if isinstance(st,Stash) else st.find_one("studio",movie["studio"])
        except Exception:
            pass
    return movie


def lookup(st, cand):
    """Everything known about one movie: Stash's group scraper on the best
    link it can read, ThePornDB, and a search by name when the links give
    nothing (a clear match is used, otherwise the closest few come back)."""
    notes, scraped, movie, choices, searched = [], None, None, [], []
    pick = cand.get("pick")
    if pick and pick.get("src")=="tpdb_scene":
        return {"movie":scene_supplement(st,cand,pick),"pick":pick,"scraped":None,"choices":[],
                "notes":[ui_text("TPDB Scenes · Files will not inherit the scene ID or cast.", "Source TPDB Scènes · les identifiants et la distribution ne sont pas attribués aux fichiers.")],
                "searched":["tpdb_scene"],"ae":None}
    links = sorted(links_of(cand, pick), key=lambda l: SRC_ORDER.index(l["src"]) if l["src"] in SRC_ORDER else 9)
    for l in links:
        if l["src"] == "tpdb" or not st.scraper_for(l["url"]):
            continue
        try:
            scraped = st.scrape_group(l["url"])
            if scraped and scraped.get("name"):
                break
        except Exception as e:
            notes.append("%s: %s" % (SRC_NAME[l["src"]], e))
    if not scraped:
        missing = sorted(set(SRC_NAME[l["src"]] for l in links if l["src"] != "tpdb" and not st.scraper_for(l["url"])))
        if missing:
            notes.append("No group scraper installed for %s" % ", ".join(missing))
    if st.setup()["key"]:
        try:
            movie = tpdb_for(st, cand, links)
        except Exception as e:
            notes.append("ThePornDB: %s" % e)
    with_studio(st, movie)
    if not scraped and not movie and not pick:
        use, choices, searched = name_search(st, cand, cand.get("title") or "", notes)
        if use:
            pick = {"src": use["src"], "url": use["url"], "title": use["title"], "score": use["score"], "auto": True}
            l = movie_key_of(pick["url"])
            try:
                if l and l["src"] == "tpdb":
                    movie = with_studio(st, tpdb_get_movie(st, l["key"][5:]))
                elif l:
                    scraped = st.scrape_group(pick["url"])
            except Exception as e:
                notes.append("%s: %s" % (SRC_NAME.get(l["src"] if l else "", "?"), e))
    if pick and pick.get("auto") and not (scraped or movie):
        pick = None
    # chapters: Adult Empire's scene times, from its movie page
    ae = None
    if cand.get("needMovie"):
        for l in links:
            if l["src"] == "ade":
                ae, err = ae_movie_scenes(l["url"])
                if err:
                    notes.append(err)
                if ae and ae["scenes"]:
                    break
    # chapters need ThePornDB's scene list even when another site gave the
    # details: find the movie there by name (a clear match only)
    if cand.get("needMovie") and not movie and not (ae and len(ae["scenes"]) >= 2) and st.setup()["key"]:
        title = (scraped or {}).get("name") or cand.get("title") or ""
        d = decide_match(search_site(st, "tpdb", title, context_of(cand), notes))
        if d["use"]:
            try:
                movie = with_studio(st, tpdb_get_movie(st, d["use"]["url"].rsplit("/", 1)[-1]))
            except Exception as e:
                notes.append("ThePornDB: %s" % e)
    return {"scraped": scraped, "movie": movie, "notes": notes, "pick": pick, "choices": choices, "searched": searched, "ae": ae}


# ═══ Saving one movie ═════════════════════════════════════════════════════════

def tpdb_scene_details(st, tsc):
    d = st.tpdb("/scenes/%s" % urllib.parse.quote(tsc["id"] or tsc["ids"][0], safe="")) or {}
    perf = []
    for p in d.get("performers") or []:
        nm = ((p.get("parent") or {}).get("name")) or p.get("name")
        if nm:
            perf.append(nm)
    return {"id": str(d.get("id") or tsc.get("id") or ""), "title": d.get("title") or tsc.get("title") or "", "description": d.get("description") or "",
            "date": d.get("date") or "", "performers": perf, "tags": [t.get("name") for t in d.get("tags") or [] if t.get("name")],
            "studio": (d.get("site") or {}).get("name") or "", "url": d.get("url") or "",
            "tpdb_url": "https://theporndb.net/scenes/%s" % d["slug"] if d.get("slug") else ""}


def parked_note(n):
    return "%d tag%s left out (parked in Tags Toolkit)" % (n, "" if n == 1 else "s")


# Audit & Repair: strict, independent from cached lookup results.
def audit_group(st, gid):
    if not re.fullmatch(r"[1-9]\d*", str(gid)):
        raise ValueError(ui_text("Invalid group ID", "ID de groupe invalide"))
    g = st.q("""query($id:ID!){findGroup(id:$id){id name aliases date duration rating100
        studio{id name} director synopsis urls tags{id} updated_at custom_fields
        containing_groups{group{id}} sub_groups{group{id}} front_image_path back_image_path
        scenes{id groups{group{id} scene_index}}}}""", {"id": str(gid)})["findGroup"]
    if not g:
        raise ValueError(ui_text("Group missing. Refresh the audit.", "Groupe absent. Actualiser l’audit."))
    members = {}
    for s in g.pop("scenes"):
        members[str(s["id"])] = next(x["scene_index"] for x in s["groups"] if str(x["group"]["id"]) == str(gid))
    g["members"] = members
    return g


def audit_digest(value):
    import hashlib
    return hashlib.sha256(json.dumps(value, sort_keys=True, ensure_ascii=True).encode()).hexdigest()


def audit_cover(st, g, side):
    import base64
    path = g.get(side + "_image_path")
    if not has_cover(path):
        return None
    # Never forward a Stash credential to a catalogue URL.
    url = st.url.rsplit("/graphql", 1)[0] + "/group/" + str(g["id"]) + "/" + side + "image"
    req = urllib.request.Request(url, headers={k: v for k, v in st.headers.items() if k.lower() in ("apikey", "cookie")})
    with urllib.request.urlopen(req, context=st.ctx, timeout=15) as response:
        data = response.read(16777217)
        if not data or len(data) > 16777216 or not response.headers.get("Content-Type", "").startswith("image/"):
            raise ValueError(ui_text("Could not back up the cover.", "Sauvegarde de jaquette impossible."))
        mime = response.headers.get_content_type()
    return "data:" + mime + ";base64," + base64.b64encode(data).decode("ascii")


def audit_merge_check(st, source, keep):
    if source["id"] == keep["id"] or not source["members"] or source["members"] != keep["members"]:
        raise ValueError(ui_text("Different scenes or scene numbers.", "Scènes ou numérotation différentes."))
    if not source["urls"] or sorted(source["urls"]) != sorted(keep["urls"]) or source["name"] != keep["name"]:
        raise ValueError(ui_text("Different titles or links. Merge blocked.", "Titre ou liens différents. Fusion refusée."))
    if any(source.get(k) for k in ("custom_fields", "sub_groups", "containing_groups")):
        raise ValueError(ui_text("Preserve custom fields or hierarchy.", "Champs personnalisés ou hiérarchie à préserver."))
    for key in ("aliases", "date", "duration", "rating100", "director", "synopsis", "studio"):
        if source.get(key) not in (None, "") and source[key] != keep.get(key):
            raise ValueError(ui_text("Value to preserve: ", "Valeur à préserver : ") + key + ui_text(". Reverse the choice or review the records.", ". Inverser le choix ou examiner les fiches."))
    if not {t["id"] for t in source["tags"]} <= {t["id"] for t in keep["tags"]}:
        raise ValueError(ui_text("The retained group lacks tags.", "Tags absents de la fiche conservée."))
    covers = {}
    for side in ("front", "back"):
        value = audit_cover(st, source, side)
        if value:
            if value != audit_cover(st, keep, side):
                raise ValueError(ui_text("Different covers. Merge blocked.", "Jaquettes différentes. Fusion refusée."))
            covers[side + "_image"] = value
    return covers


def audit_fields(g):
    return dict(name=g["name"], date=g["date"], urls=g["urls"], studio_id=(g["studio"] or {}).get("id"))


def audit_plan(st, cmd):
    import datetime
    old = audit_group(st, cmd["id"])
    if cmd["action"] == "merge":
        keep = audit_group(st, cmd["keep"])
        covers = audit_merge_check(st, old, keep)
        return {"old": old, "keep": keep, "images": covers, "action": "merge"}
    if cmd["action"] != "edit":
        raise ValueError(ui_text("Unknown action", "Action inconnue"))
    before = audit_fields(old)
    after = {**before, **cmd["patch"]}
    if set(after) != set(before) or not after["name"].strip():
        raise ValueError(ui_text("Invalid fields", "Champs invalides"))
    if after["date"] and before["date"] != after["date"]:
        datetime.date.fromisoformat(after["date"])
    if after["studio_id"] and after["studio_id"] != before["studio_id"]:
        if not st.q("query($id:ID!){findStudio(id:$id){id}}", {"id": after["studio_id"]})["findStudio"]:
            raise ValueError(ui_text("Studio not found", "Studio introuvable"))
    if not isinstance(after["urls"], list) or any(not re.match(r"^https?://[^\s]+$", u) for u in after["urls"] if u not in before["urls"]):
        raise ValueError(ui_text("Invalid URL", "URL invalide"))
    patch = {k: v for k, v in after.items() if before[k] != v}
    if not patch:
        raise ValueError(ui_text("No changes", "Aucune modification"))
    return {"old": old, "action": "edit", "patch": patch}


def audit_store(path, item):
    import tempfile
    with tempfile.NamedTemporaryFile(mode="w", dir=os.path.dirname(path), delete=False, encoding="utf-8") as f:
        json.dump(item, f, ensure_ascii=True)
        f.flush()
        os.fsync(f.fileno())
    os.replace(f.name, path)


def audit_list(folder):
    events = []
    if not os.path.isdir(folder):
        return []
    for name in sorted(os.listdir(folder), reverse=True):
        if not re.fullmatch(r"\d+\.json", name):
            continue
        with open(os.path.join(folder, name), encoding="utf-8") as f:
            rec = json.load(f)
        events.append({"key": name[:-5], "id": rec["old"]["id"], "name": rec["old"]["name"],
                       "keep": (rec.get("keep") or {}).get("id"), "state": rec["state"],
                       "action": rec["action"], "restored": rec.get("restored")})
    return events


def audit_undo(st, folder, key):
    if not re.fullmatch(r"\d+", key):
        raise ValueError(ui_text("Invalid history", "Historique invalide"))
    path = os.path.join(folder, key + ".json")
    with open(path, encoding="utf-8") as f:
        item = json.load(f)
    if item["state"] not in ("done", "restoring"):
        raise ValueError(ui_text("Undo unavailable", "Annulation indisponible"))
    old = item["old"]
    if item["action"] == "edit":
        if audit_digest(audit_group(st, old["id"])) != item["after"]:
            raise ValueError(ui_text("Record changed since correction. Undo blocked.", "Fiche modifiée depuis la correction. Annulation bloquée."))
        patch = {k: audit_fields(old)[k] for k in item["patch"]}
        st.q("mutation($i:GroupUpdateInput!){groupUpdate(input:$i){id}}", {"i": dict(patch, id=old["id"])})
    else:
        keep = audit_group(st, item["keep"]["id"])
        if keep["members"] != old["members"]:
            raise ValueError(ui_text("Membership of the retained group has changed.", "La composition du groupe conservé a changé."))
        if not item.get("restored"):
            data = {k: old[k] for k in ("aliases", "duration", "rating100", "director", "synopsis") if old.get(k) is not None}
            data.update(audit_fields(old))
            data.update(item["images"])
            data["tag_ids"] = [t["id"] for t in old["tags"]]
            item["state"] = "creating"
            audit_store(path, item)
            new = st.q("mutation($i:GroupCreateInput!){groupCreate(input:$i){id}}", {"i": data})["groupCreate"]
            item.update(restored=new["id"], state="restoring")
            audit_store(path, item)
        gid = item["restored"]
        for sid, n in old["members"].items():
            scene = st.scenes([sid])[sid]
            if any(x["group"]["id"] == gid for x in scene["groups"]):
                continue
            st.q("mutation($i:SceneUpdateInput!){sceneUpdate(input:$i){id}}",
                 {"i": {"id": sid, "groups": with_group(scene["groups"], gid, n)}})
        if audit_group(st, gid)["members"] != old["members"]:
            raise ValueError(ui_text("Incomplete restore. Check the restored group.", "Restauration incomplète. Vérifier la fiche restaurée."))
    item["state"] = "undone"
    audit_store(path, item)
    return {"ok": True, "restored": item.get("restored")}


def audit_operation(st, cmd):
    folder = os.path.join(st.plugin_dir, ".audit-repair")
    if cmd["action"] == "history":
        return {"events": audit_list(folder)}
    with MovieLock(st):
        if cmd["action"] == "undo":
            return audit_undo(st, folder, cmd["key"])
        plan = audit_plan(st, cmd)
        digest = audit_digest(plan)
        old = plan["old"]
        if not cmd.get("token"):
            return {"token": digest, "name": old["name"], "before": audit_fields(old),
                    "patch": plan.get("patch"), "count": len(old["members"])}
        if digest != cmd["token"]:
            raise ValueError(ui_text("Data changed since preview. Try again.", "Les données ont changé depuis l’aperçu. Recommencer."))
        os.makedirs(folder, mode=0o700, exist_ok=True)
        key = str(int(time.time() * 1000000))
        path = os.path.join(folder, key + ".json")
        plan["state"] = "pending"
        audit_store(path, plan)
        if plan["action"] == "merge":
            if not st.q("mutation($i:GroupDestroyInput!){groupDestroy(input:$i)}", {"i": {"id": old["id"]}})["groupDestroy"]:
                raise ValueError(ui_text("Stash did not confirm the merge.", "Fusion non confirmée par Stash."))
        else:
            st.q("mutation($i:GroupUpdateInput!){groupUpdate(input:$i){id}}", {"i": dict(plan["patch"], id=old["id"])})
            plan["after"] = audit_digest(audit_group(st, old["id"]))
        plan["state"] = "done"
        audit_store(path, plan)
        return {"ok": True, "key": key}


def movie_keys(urls):
    return {link["key"] for url in urls or [] for link in [movie_key_of(url)] if link}


def shared_movie(rows, groups):
    """A linked movie or a complete multi-file group, never a subset of a collection."""
    if not rows:
        return None
    ids = set.intersection(*[{str(g["group"]["id"]) for g in x.get("groups") or []} for x in rows])
    common = [g for g in groups if str(g["id"]) in ids]
    linked = next((g for g in common if movie_keys(g.get("urls"))), None)
    if linked or len(rows) < 2:
        return linked
    members = {str(r["id"]) for r in rows}
    return next((g for g in common if len(members) == len(rows) and
                 {str(s["id"]) for s in g.get("scenes") or []} == members), None)



class MovieLock:
    """Serialize the foreground and task processes on this installation."""
    def __init__(self, st):
        self.path = os.path.join(st.plugin_dir, ".movie-write.lock")

    def __enter__(self):
        self.f = open(self.path, "a+b")
        try:
            if os.name == "nt":
                import msvcrt
                self.f.seek(0)
                msvcrt.locking(self.f.fileno(), msvcrt.LK_LOCK, 1)
            else:
                import fcntl
                fcntl.flock(self.f.fileno(), fcntl.LOCK_EX)
        except Exception:
            self.f.close()
            raise

    def __exit__(self, *exc):
        self.f.close()


def edition_details(job, look, links, parked=None):
    sc, mv = look.get("scraped"), look.get("movie")
    result = merge_details(job["cand"].get("title"), links, sc, mv, parked)
    studio = (sc or {}).get("studio") or {}
    if studio.get("name") and not studio.get("stored_id") and lc(studio["name"]) != lc((mv or {}).get("studio")):
        result["studio_id"] = None
    fields = job.get("fields") or {}
    if not fields:
        return result
    extra = job.get("supplement") or {}
    sources = {"scraped": merge_details("", [], sc, None),
               "movie": merge_details("", [], None, mv),
               "extra": merge_details("", [], extra.get("scraped"), extra.get("movie"))}
    for key, source in fields.items():
        if key not in ("name", "date", "studio_name", "duration", "director", "synopsis", "front_image", "back_image"):
            raise ValueError(ui_text("Field not allowed", "Champ non autorisé"))
        value = sources.get(source, {}).get(key)
        if not value:
            raise ValueError(ui_text("Selected value unavailable: ", "Valeur sélectionnée indisponible : ") + key)
        result[key] = value
        if key == "studio_name":
            result["studio_id"] = sources[source]["studio_id"]
    return result


def restore_extra_art(st, job):
    extra = job.get("supplement") or {}
    sc = extra.get("scraped") or {}
    sides = [key for key in ("front_image", "back_image")
             if (job.get("fields") or {}).get(key) == "extra" and sc.get(key) == "1"]
    if not sides:
        return job
    url = extra.get("url") or ""
    parsed = urllib.parse.urlsplit(url)
    host = (parsed.hostname or "").removeprefix("www.")
    if (parsed.scheme not in ("https", "http") or host not in
            ("adultdvdmarketplace.com", "adultfilmdatabase.com", "iafd.com", "data18.com", "adultempire.com", "adultdvdempire.com")
            or not movie_key_of(url) or not st.scraper_for(url)):
        raise ValueError(ui_text("Unrecognized cover source", "Source de jaquette non reconnue"))
    fresh = st.scrape_group(url) or {}
    if fresh.get("name") != sc.get("name"):
        raise ValueError(ui_text("Edition changed. Compare again.", "Édition modifiée, relancer la comparaison"))
    return dict(job, supplement=dict(extra, scraped=dict(sc, **{k: fresh.get(k) for k in sides})))


def movie_guard(st, job, look):
    """Read fresh memberships and resolved keys before any studio/group write.
    Never silently redirect a stale job to another group."""
    cand = job["cand"]
    ids = [str(x["id"]) for x in cand["scenes"]]
    if not ids:
        return ui_text("No scenes to link.", "Aucune scène à rattacher.")
    if completion_key(cand["scenes"]) in manual_done(st):
        return ui_text("Already marked done.", "Déjà marqué comme fait.")
    fresh = st.scenes(ids)
    if set(fresh) != set(ids):
        return ui_text("Scene list changed. Reload the library.", "Liste de scènes modifiée. Relire la bibliothèque.")
    groups = st.q("{findGroups(filter:{per_page:-1}){groups{id name urls scenes{id}}}}")["findGroups"]["groups"]
    links = links_of(cand, cand.get("pick") or look.get("pick"))
    d = edition_details(job, look, links)
    # A title page on IAFD can describe a single streaming release.
    # Check the live scene, not only the cached discovery result.
    if len(fresh) == 1 and not job.get("group_id"):
        if (look.get("movie") or {}).get("sceneSource"):
            return ui_text("A single scene record cannot establish a movie.", "Une fiche de scène seule ne suffit pas pour créer un film.")
        scene = next(iter(fresh.values()))
        urls = scene.get("urls") or []
        web = any(re.match(r"^https?://(?:www\.)?(?:theporndb\.net|data18\.com)/scenes?/", u, re.I) for u in urls)
        film = any((movie_key_of(u) or {}).get("src") in {"adm", "ade", "afdb", "tpdb", "data18"}
                   for u in urls + d["urls"])
        if web and not film:
            movie = look.get("movie") or {}
            matched = len(movie.get("scenes") or []) > 1 and tpdb_index_of(scene, None, movie)
            if not matched:
                return ui_text("Web scene · confirm movie. Check related movies before creating this group.", "Scène web · film à confirmer. Vérifier les films associés avant de créer le groupe.")
    keys = movie_keys(d["urls"])
    names = {norm(n) for n in (cand.get("title"), d.get("name")) if norm(n)}
    linked = [g for g in groups if movie_keys(g["urls"]) & keys]
    named = [g for g in groups if norm(g["name"]) in names]
    target = str(job.get("group_id") or "")
    shared = shared_movie(list(fresh.values()), groups)
    if shared:
        return ui_text("Scenes already grouped (#%s). Check Audit.", "Scènes déjà regroupées (#%s). Vérifier dans Audit & Repair.") % shared["id"]
    if not target:
        existing = linked or named
        if existing:
            return ui_text("Existing movie (#%s). Reload and check Audit.", "Film existant (#%s). Relire puis vérifier dans Audit & Repair.") % existing[0]["id"]
        # A partial overlap with a movie is not permission to make another.
        if any(shared_movie([row], groups) for row in fresh.values()):
            return ui_text("Some scenes already belong to a movie. Check the groups.", "Certaines scènes appartiennent déjà à un film. Vérifier les groupes.")
    else:
        g = next((x for x in groups if str(x["id"]) == target), None)
        if not g or any(str(x["id"]) != target for x in linked + named):
            return ui_text("Ambiguous or outdated match. Check Audit.", "Correspondance ambiguë ou périmée. Vérifier dans Audit & Repair.")
        if keys and movie_keys(g["urls"]) and not (keys & movie_keys(g["urls"])):
            return ui_text("Different movie links. Check editions.", "Liens de films différents. Vérifier les éditions.")
        if not keys and norm(g["name"]) not in names:
            return ui_text("Title changed. Reload the library.", "Le titre a changé. Relire la bibliothèque.")
        for row in fresh.values():
            if not any(str(x["group"]["id"]) == target for x in row.get("groups") or []) and shared_movie([row], groups):
                return ui_text("A selected scene is already linked to another movie.", "Une scène à ajouter est déjà liée à un autre film.")
    return None


def guarded_apply(st, job, opts, batch_id):
    # A fill has an explicit group and cannot create one. Legacy plans may lack renumber.
    if job.get("group_id") and (job.get("renumber") is False or not job["cand"]["scenes"]):
        with MovieLock(st):
            return apply_movie(st, job, opts, batch_id)
    look = job.get("look") or lookup(st, job["cand"])
    if look.get("choices") and not (look.get("movie") or look.get("scraped") or look.get("pick") or job["cand"].get("pick")):
        return {"status": "skipped", "why": "needs your pick"}
    with MovieLock(st):
        why = movie_guard(st, job, look)
        if why:
            return {"status": "skipped", "why": why}
        return apply_movie(st, dict(job, look=look), opts, batch_id)


def save_group(st, query, fields, notes):
    data = dict(fields)
    while True:
        try:
            return st.q(query, {"i": data})
        except RuntimeError as err:
            # Retry only explicit image rejection. A timeout may already have committed.
            match = re.match(r"processing (front|back) image: unsupported image content type\b", str(err), re.I)
            if not match:
                raise
            side = match[1].lower()
            key = side + "_image"
            if not data.get(key):
                raise
            data = {k:v for k,v in data.items() if k != key}
            notes.append(ui_text("Invalid " + side + " cover skipped", "Jaquette ignorée · " + ("recto" if side == "front" else "verso")))
            if set(data) == {"id"}:
                return {}


def apply_movie(st, job, opts, batch_id):
    """Make (or fill in) one movie and put its scenes in it. Every change is
    logged in the batch before it is made."""
    cand = job["cand"]
    r = job.get("look") or lookup(st, cand)
    pick = cand.get("pick") or r.get("pick")
    if not r.get("scraped") and not r.get("movie") and r.get("choices") and not pick:
        return {"status": "skipped", "why": "needs your pick"}
    links = links_of(cand, pick)
    scraped = r.get("scraped")
    # a cached look-up has no covers: read them again
    if scraped and (scraped.get("front_image") == "1" or scraped.get("back_image") == "1"):
        l = next((x for x in sorted(links, key=lambda l: SRC_ORDER.index(l["src"]) if l["src"] in SRC_ORDER else 9)
                  if x["src"] != "tpdb" and st.scraper_for(x["url"])), None)
        try:
            refreshed = (st.scrape_group(l["url"]) if l else None) or {}
            if refreshed.get("name") == scraped.get("name"):
                scraped = dict(scraped, **{k: refreshed.get(k) for k in ("front_image", "back_image") if scraped.get(k) == "1"})
        except Exception:
            pass
        for k in ("front_image", "back_image"):
            if scraped.get(k) == "1":
                scraped[k] = ""
    movie = r.get("movie")
    job = restore_extra_art(st, job)
    d = edition_details(job, dict(r, scraped=scraped), links, st.parked())
    if any(d.get(k) == "1" for k in ("front_image", "back_image")):
        raise ValueError(ui_text("Cover unavailable. Search again.", "Jaquette indisponible, relancer la recherche"))
    studio_pending = False
    if d["studio_name"]:
        # Recheck stale lookup results under the movie write lock.
        st.cache.pop("studio_index",None)
        hits = studio_index(st).get(studio_key(d["studio_name"]),{})
        if hits or not d["studio_id"]:
            d["studio_id"] = next(iter(hits)) if len(hits)==1 else None
        elif str(d["studio_id"]) not in {sid for values in studio_index(st).values() for sid in values}:
            d["studio_id"] = None
        create = None
        if not d["studio_id"] and opts.get("makeStudios") and not (movie or {}).get("sceneSource"):
            current = st.group(job["group_id"]) if job.get("group_id") else None
            if not job.get("group_id") or (current and not current.get("studio")):
                d["studio_id"],create = verified_studio(st,d["studio_name"])
                studio_pending = not d["studio_id"] and not create
        if create:
            sid = str(st.q("mutation ($i: StudioCreateInput!) { studioCreate(input: $i) { id } }", {"i": create})["studioCreate"]["id"])
            st.cache.pop("studio_index",None)
            # 1.10.0 (audit 2026-12-10, D7): a studio History could not take in is deleted again
            log_into(st, batch_id, lambda b: dict(b, studios=(b.get("studios") or []) + [sid]),
                     undo=lambda: st.q("mutation ($i: StudioDestroyInput!) { studioDestroy(input: $i) }", {"i": {"id": sid}}))
            st.cache[("studio", lc(d["studio_name"]))] = sid
            d["studio_id"] = sid
    order = dict((str(k), int(v)) for k, v in (job.get("order") or {}).items()) or scene_order(cand, movie)
    fresh = st.scenes([x["id"] for x in cand["scenes"]])
    gid = job.get("group_id")
    made = False
    notes = []
    if gid:
        g = st.group(gid)
        if not g:
            return {"status": "failed", "why": "the movie is gone from Stash"}
        up, _ = gap_fill(g, d)
        # `after`: what this save writes, so Undo takes off only that (the
        # shared undo-by-difference rule, audit 2026-11-03)
        gb = group_before(g, up)
        log_into(st, batch_id, lambda b: dict(b, groups=b["groups"] + [{"id": gid, "made": False, "before": gb,
                                                                         "after": dict((k, up[k]) for k in gb)}]))
        if up:
            save_group(st, "mutation ($i: GroupUpdateInput!) { groupUpdate(input: $i) { id } }", dict(up, id=gid), notes)
        gstudio = str(g["studio"]["id"]) if g.get("studio") else None
    else:
        inp = {"name": d["name"] or cand.get("title") or "Untitled movie", "urls": d["urls"]}
        for k in ("aliases", "date", "director", "synopsis", "front_image", "back_image"):
            if d.get(k):
                inp[k] = d[k]
        if d.get("duration"):
            inp["duration"] = d["duration"]
        if d.get("studio_id"):
            inp["studio_id"] = d["studio_id"]
        if d.get("tag_ids"):
            inp["tag_ids"] = d["tag_ids"]
        gid = str(save_group(st, "mutation ($i: GroupCreateInput!) { groupCreate(input: $i) { id } }", inp, notes)["groupCreate"]["id"])
        made = True
        # 1.10.0 (audit 2026-12-10, D7): a movie History could not take in is deleted again
        log_into(st, batch_id, lambda b: dict(b, groups=b["groups"] + [{"id": gid, "made": True, "name": inp["name"]}]),
                 undo=lambda: st.q("mutation ($i: GroupDestroyInput!) { groupDestroy(input: $i) }", {"i": {"id": gid}}))
        gstudio = None
    endpoint = st.setup()["endpoint"]
    ups, log, scraped_n = [], [], 0
    if studio_pending:
        notes.append(ui_text("Studio left for review · ", "Studio à vérifier · ")+d["studio_name"])
    if d.get("parked_tags"):
        notes.append(parked_note(len(d["parked_tags"])))
    for x in cand["scenes"]:
        s = fresh.get(str(x["id"]))
        if not s:
            continue
        up = {}
        cur = next((g for g in s.get("groups") or [] if str(g["group"]["id"]) == gid), None)
        if job.get("renumber", True):
            # making: the numbers the user saw and could change
            want = order.get(str(x["id"]))
            if not cur or (want and cur.get("scene_index") != want):
                up["groups"] = with_group(s.get("groups"), gid, want)
        else:
            # filling in: a number already set stays; a missing one only from
            # the movie's scene list or the file name, never a guess
            known = tpdb_index_of(x, x.get("n"), movie) or x.get("n")
            want = cur.get("scene_index") if cur and cur.get("scene_index") else known
            if not cur or (cur.get("scene_index") is None and known):
                up["groups"] = with_group(s.get("groups"), gid, known)
        if opts.get("fillScenes", True) and not (movie or {}).get("sceneSource"):
            up.update(scene_fill(s, d, gstudio))
        if opts.get("movieTags") and d.get("tag_ids"):
            have = [str(t["id"]) for t in s.get("tags") or []]
            more = [t for t in d["tag_ids"] if t not in have]
            if more:
                up["tag_ids"] = have + more
        if opts.get("scrapeScenes") and movie and movie.get("scenes"):
            try:
                target = scrape_target(s, movie)
                if not target:
                    raise ValueError(ui_text("Check TPDB identity. Scene metadata skipped.", "Identité TPDB à vérifier. Métadonnées de scène ignorées."))
                tsc = tpdb_scene_details(st, target)
                tids = [i for i in (st.find_one("tag", n) for n in tsc["tags"]) if i]
                res = {"performer_ids": [i for i in (st.find_one("performer", n) for n in tsc["performers"]) if i],
                       "tag_ids": [i for i in tids if i not in st.parked()],
                       "studio_id": studio_ref(st, tsc["studio"])[0] if tsc["studio"] else None}
                merged = dict(s)
                if "tag_ids" in up:          # the movie's tags were added above
                    merged["tags"] = [{"id": t} for t in up["tag_ids"]]
                sup, what = scene_scrape_update(merged, tsc, res, d["name"], endpoint)
                if "studio_id" in up:
                    sup.pop("studio_id", None)
                up.update(sup)
                if what:
                    scraped_n += 1
                if len(tids) > len(res["tag_ids"]):
                    notes.append(parked_note(len(tids) - len(res["tag_ids"])))
                missing = len(tsc["performers"]) - len(res["performer_ids"])
                if missing > 0:
                    notes.append("%d performer%s not in Stash" % (missing, "" if missing == 1 else "s"))
            except Exception as e:
                notes.append("scene %s: %s" % (want, e))
        if up:
            log.append({"id": str(x["id"]), "before": scene_before(s), "fields": sorted(up.keys()), "after": dict((k, up[k]) for k in up)})
            ups.append(dict(up, id=str(x["id"])))
    if log:
        log_into(st, batch_id, lambda b: dict(b, scenes=b["scenes"] + log))
    for u in ups:
        st.q("mutation ($i: SceneUpdateInput!) { sceneUpdate(input: $i) { id } }", {"i": u})
    return {"status": "done", "made": made, "group_id": gid, "name": d["name"] or cand.get("title"), "scenes": len(ups),
            "scraped": scraped_n, "notes": sorted(set(notes))[:4]}


# ═══ The scan (1.3.0): every movie looked up, kept for the page ═══════════════

def completion_key(scenes):
    # Stable across title corrections and ordering. New members reopen review.
    return ",".join(sorted(str(x["id"]) for x in scenes))


def manual_done(st, args=None):
    path = os.path.join(st.plugin_dir, ".movies-done.json")
    def read():
        try:
            with open(path, encoding="utf8") as f:
                return set(json.load(f))
        except FileNotFoundError:
            return set()
    # Existing groups are done by default. Only persist explicit reopenings.
    if args and "group" in args:
        gid = str(args["group"])
        if ("ids" in args or not re.fullmatch("[0-9]{1,20}", gid)
                or args.get("done") not in ("yes", "no")):
            raise ValueError("Invalid group review state")
        if not st.q("query($id:ID!){findGroup(id:$id){id}}", {"id":gid}).get("findGroup"):
            raise ValueError("Unknown group")
        with MovieLock(st):
            marked = read()
            key = "review:" + gid
            if args["done"] == "yes":
                marked.discard(key)
            else:
                marked.add(key)
            audit_store(path, sorted(marked))
            return marked
    if not args or "ids" not in args:
        return read()
    ids = json.loads(args["ids"])
    if (not isinstance(ids,list) or not 1 <= len(ids) <= 5000
            or not all(isinstance(i,str) and re.fullmatch("[0-9]{1,20}",i) for i in ids)
            or len(set(ids)) != len(ids) or args.get("done") not in ("yes","no")):
        raise ValueError("Invalid review state")
    key = ",".join(sorted(ids))
    with MovieLock(st):
        marked = read()
        if args["done"] == "yes":
            marked.add(key)
        else:
            marked.discard(key)
        audit_store(path, sorted(marked))
        return marked


def results_path(st):
    return os.path.join(st.plugin_dir, RESULTS)


def read_results(path):
    # a look-up cache, not the user's data: an unreadable file starts over
    try:
        with open(path, encoding="utf-8") as f:
            d = json.load(f)
    except (OSError, ValueError):
        return {}
    return d["movies"] if isinstance(d, dict) and isinstance(d.get("movies"), dict) else {}


def write_results(path, movies):
    # whole or not at all: the page may read it at any moment
    tmp = "%s.%d.tmp" % (path, os.getpid())
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump({"v": 1, "movies": movies}, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


def results_since(scenes, since, ids=None, limit=300):
    """Entries changed after `since` (ms, the file's own clock), oldest
    first, at most `limit` (never cutting a group with one time in two).
    `next` is the `since` for the following call."""
    want = set(str(i) for i in ids) if ids else None
    items = sorted(((int(v.get("at") or 0), k) for k, v in scenes.items() if int(v.get("at") or 0) > since and (want is None or k in want)))
    more = False
    if len(items) > limit:
        cut = items[limit - 1][0]
        kept = [x for x in items if x[0] <= cut]
        more = len(kept) < len(items)
        items = kept
    return {"scenes": dict((k, scenes[k]) for _a, k in items), "next": items[-1][0] if items else since, "more": more}


def lean_look(r):
    """A look-up as the page keeps it (its leanLook): covers are data URLs
    of a few hundred KB, so only whether there is one; Adult Empire's scene
    times are read again when chapters need them."""
    sc = r.get("scraped")
    if sc:
        sc = dict(sc, front_image="1" if sc.get("front_image") else "", back_image="1" if sc.get("back_image") else "")
    return {"scraped": sc, "movie": r.get("movie"), "pick": r.get("pick"), "notes": r.get("notes") or [], "choices": r.get("choices") or [],
            "searched": r.get("searched") or []}


def scan_status(r):
    """The page's statusOf for a look-up: matched by name (a clear match the
    search chose), found (a link or ThePornDB gave the movie), a pick (the
    closest few), nothing found."""
    p = r.get("pick")
    if p and not p.get("none") and p.get("auto"):
        return "byname"
    if r.get("scraped") or r.get("movie"):
        return "found"
    if r.get("choices") and not p:
        return "pick"
    return "notfound"


def run_scan(st, plan):
    """Look every movie candidate up (`items`: the page's candPayload with
    its `sig`), one at a time, and keep each in the results file. Reads
    only: nothing in Stash is changed. A movie scanned in the last 14 days
    from the same reading is skipped unless `again`. As on the page,
    partial matches are retained with provider notes. A provider failure
    without usable results stays eligible for a retry. Progress in the config key `run` (kind "scan")."""
    run_id = plan["id"]
    items = [x for x in plan.get("items") or [] if isinstance(x, dict) and x.get("key")]
    again = bool(plan.get("again"))
    st.run_id = run_id
    status = {"id": run_id, "kind": "scan", "label": plan.get("label") or "", "total": len(items), "done": 0, "found": 0, "byname": 0, "pick": 0,
              "notfound": 0, "skipped": 0, "failed": 0, "now": "", "startedAt": int(time.time() * 1000), "results": []}
    path = results_path(st)
    store = read_results(path)
    clock = {"saved": 0.0, "stop": 0.0, "flushed": time.time(), "dirty": False}

    def save(stopped=False, finished=False):
        status["at"] = int(time.time() * 1000)
        if finished:
            status["finishedAt"] = status["at"]
            status["stopped"] = stopped
        clock["saved"] = time.time()

        def put(mine):
            mine["run"] = json.dumps(status)
            return mine
        st.update_config(put)

    def flush(force=False):
        if clock["dirty"] and (force or time.time() - clock["flushed"] >= 30):
            try:
                write_results(path, store)
            except Exception as e:
                say("w", "Could not write %s: %s" % (path, e))
            clock["flushed"] = time.time()
            clock["dirty"] = False

    save()
    for i, cand in enumerate(items):
        if time.time() - clock["stop"] >= STOP_EVERY:
            clock["stop"] = time.time()
            st.config()
            if run_id in st.stops:
                say("i", "Stopped by the user after %d of %d." % (i, len(items)))
                flush(True)
                save(stopped=True, finished=True)
                return status
        if completion_key(cand.get("scenes") or []) in manual_done(st):
            status["skipped"] += 1
            continue
        key, title = str(cand["key"]), cand.get("title") or "?"
        status["now"] = title
        status["done"] += 1
        say("p", "%.4f" % (float(i) / max(1, len(items))))
        old = store.get(key)
        now = int(time.time() * 1000)
        if (not again and old and old.get("v") == CACHE_V and old.get("sig") == cand.get("sig")
                and int(old.get("at") or 0) > now - LOOK_DAYS * 86400000):
            status["skipped"] += 1
            continue
        try:
            r = lookup(st, cand)
        except Exception as e:
            status["failed"] += 1
            status["results"] = (status["results"] + [{"key": key, "title": title, "status": "failed", "why": str(e)}])[-200:]
            continue
        k = scan_status(r)
        # A partial lookup may still have usable choices. Only retry if
        # there is no useful result. Never count an uncached error as a pick.
        if k == "notfound" and any(re.match(r"^(ThePornDB|Adult Empire|Adult DVD Marketplace|Adult Film Database)", n) for n in r.get("notes") or []):
            status["failed"] += 1
            status["results"] = (status["results"] + [{"key": key, "title": title, "status": "failed", "why": "; ".join(r["notes"])}])[-200:]
        else:
            status[k] += 1
            store[key] = dict(lean_look(r), v=CACHE_V, at=int(time.time() * 1000), sig=cand.get("sig") or "", status=k)
            clock["dirty"] = True
        if time.time() - clock["saved"] >= 5:
            save()
        flush()
    flush(True)
    status["now"] = ""
    say("p", "1")
    say("i", "Done: %d found, %d by name, %d to pick, %d not found." % (status["found"], status["byname"], status["pick"], status["notfound"]))
    save(finished=True)
    return status


# ═══ The scan planned here (1.6.0): the "Scan for movies" task ════════════════
# The page's scan (Find's Scan, the hub's scan()) builds its list in the
# browser. These are the page's rules, so a scan can also start from
# Stash's task list, a schedule or Tasks Toolkit with no page open:
# buildCandidates, candidateState, visible, statusFor, candPayloadOf,
# scanSig, scanList and scanPlanOf in Movies.js, rule for rule.

# the page's FINDERS: only the scenes that can belong to a movie
SCAN_FINDERS = [
    {"url": {"value": "iafd.com/title.rme", "modifier": "INCLUDES"}},
    {"url": {"value": "data18.com/movies/", "modifier": "INCLUDES"}},
    {"url": {"value": "adultdvdmarketplace.com/", "modifier": "INCLUDES"}},
    {"url": {"value": "adultfilmdatabase.com/video/", "modifier": "INCLUDES"}},
    {"url": {"value": "adultempire.com/", "modifier": "INCLUDES"}},
    {"url": {"value": "adultdvdempire.com/", "modifier": "INCLUDES"}},
    {"url": {"value": "theporndb.net/movies/", "modifier": "INCLUDES"}},
    {"path": {"value": "(?i)(scene|sc|szene|escena)[ ._#-]*0*[0-9]{1,2}([^0-9]|$)", "modifier": "MATCHES_REGEX"}},
    {"title": {"value": "(?i)(scene|sc|szene|escena)[ ._#-]*0*[0-9]{1,2}([^0-9]|$)", "modifier": "MATCHES_REGEX"}},
    {"duration": {"value": FULL_SEC, "modifier": "GREATER_THAN"}},
]
SCAN_SCENE = """id title date director studio { id name } urls files { basename duration path } groups { group { id name } scene_index }
    stash_ids { endpoint stash_id } performers { id name alias_list stash_ids { endpoint stash_id } }"""
SCAN_TASK = "Scan for movies"


def scene_name_of(s):
    for t in [s.get("title")] + [f.get("basename") for f in (s.get("files") or [])]:
        r = scene_number_of(t)
        if r:
            return r
    return None


def _loc(t):
    # near enough to the page's localeCompare for the list's order: case
    # folded first, lower case before upper on a tie
    t = str(t or "")
    return (t.lower(), t.swapcase())


def _title_from_scenes(scenes):
    s = scenes[0]["scene"] if scenes else None
    if not s:
        return ""
    t = s.get("title") or ((s.get("files") or [{}])[0].get("basename") if s.get("files") else "") or ""
    return re.sub(r"[._]+", " ", re.sub(r"\.[a-z0-9]{2,4}$", "", str(t), flags=re.I)).strip()


def build_candidates(scenes, groups):
    """Movies.js buildCandidates: scenes into movies by movie links, then
    by the title in their file names; existing groups by link or name."""
    parent = {}

    def add(k):
        if k not in parent:
            parent[k] = k

    def find(k):
        while parent[k] != k:
            parent[k] = parent[parent[k]]
            k = parent[k]
        return k

    def union(a, b):
        add(a)
        add(b)
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra
    rows = []
    for s in scenes or []:
        links = []
        for u in s.get("urls") or []:
            m = movie_key_of(u)
            if m and not any(x["key"] == m["key"] for x in links):
                links.append(m)
        nm = scene_name_of(s)
        if not links and not nm:
            continue
        for l in links:
            add(l["key"])
        for i in range(1, len(links)):
            union(links[0]["key"], links[i]["key"])
        rows.append({"s": s, "links": links, "nm": nm})
    by_name = {}
    for r in rows:
        if r["nm"]:
            by_name.setdefault("n:" + norm(r["nm"]["title"]), []).append(r)
    for k, lst in by_name.items():
        add(k)
        roots = set(find(r["links"][0]["key"]) for r in lst if r["links"])
        if len(roots) <= 1:
            for r in lst:
                union(k, r["links"][0]["key"] if r["links"] else k)
    out = {}
    for r in rows:
        root = find(r["links"][0]["key"] if r["links"] else "n:" + norm(r["nm"]["title"]))
        c = out.setdefault(root, {"key": root, "links": [], "names": [], "scenes": []})
        for l in r["links"]:
            if not any(x["key"] == l["key"] for x in c["links"]):
                c["links"].append(l)
        if r["nm"]:
            c["names"].append(r["nm"]["title"])
        c["scenes"].append({"id": str(r["s"]["id"]), "n": r["nm"]["n"] if r["nm"] else None, "scene": r["s"]})
    g_by_key, g_by_name = {}, {}
    for g in groups or []:
        for u in g.get("urls") or []:
            m = movie_key_of(u)
            if m:
                g_by_key[m["key"]] = g
        g_by_name[norm(g.get("name"))] = g
    lst = []
    for c in out.values():
        counts = {}
        for n in c["names"]:
            counts[n] = counts.get(n, 0) + 1
        best = sorted(counts.items(), key=lambda kv: -kv[1])
        c["title"] = best[0][0] if best else _title_from_scenes(c["scenes"])
        c["group"] = next((g_by_key[l["key"]] for l in c["links"] if g_by_key.get(l["key"])), None) or g_by_name.get(norm(c["title"]))
        common = shared_movie([x["scene"] for x in c["scenes"]], groups)
        if common:
            c["group"] = common
        for x in c["scenes"]:
            x["inGroup"] = bool(c["group"]) and any(str(((sg or {}).get("group") or {}).get("id")) == str(c["group"]["id"])
                                                   for sg in x["scene"].get("groups") or [])
        c["full"] = any(dur_of(x["scene"]) >= FULL_SEC for x in c["scenes"]) and (len(c["names"]) > 0 or any(l["src"] != "iafd" for l in c["links"]))
        c["byName"] = not c["links"]
        c["scenes"].sort(key=lambda x: (x["n"] if x["n"] is not None else 99, _loc(x["scene"].get("title"))))
        lst.append(c)
    lst.sort(key=lambda c: (-len(c["scenes"]), _loc(c["title"])))
    return lst


def candidate_state(c):
    if not [x for x in c["scenes"] if not x.get("inGroup")]:
        return "done"
    if c.get("group"):
        return "add"
    if len(c["scenes"]) >= 2:
        return "multi"
    if c.get("full"):
        return "full"
    return "single"


def visible(c):
    return candidate_state(c) not in ("done", "single")


def scan_sig(c):
    return "|".join([c.get("title") or "", ",".join(sorted(l["url"] for l in c.get("links") or []))])


def cand_payload(c, pick=None):
    def scn(x):
        s = x["scene"]
        return {"id": x["id"], "n": x["n"], "urls": s.get("urls") or [], "stash_ids": s.get("stash_ids") or [],
                "studio": {"name": s["studio"]["name"]} if s.get("studio") else None, "date": s.get("date") or "",
                "performers": [{k:p.get(k) for k in ("id","name","alias_list","stash_ids")} for p in s.get("performers") or []],
                "files": [{"duration": f.get("duration"), "basename": f.get("basename"), "folder":parent_name(f)} for f in s.get("files") or []]}
    g = c.get("group")
    return {"key": c["key"], "title": c["title"], "links": c["links"], "pick": pick or None,
            "group": {"studio": {"name": g["studio"]["name"]} if g.get("studio") else None} if g else None,
            "scenes": [scn(x) for x in c["scenes"]]}


def scanned(c, results):
    """The scan's result for this movie as the page takes it (mergeScan):
    this look-up's shape, made from the movie as it reads now, any age."""
    e = (results or {}).get(c["key"])
    return e if isinstance(e, dict) and e.get("v") == CACHE_V and e.get("sig") == scan_sig(c) else None


def server_plan(scenes, groups, results, now, again=False, marked=()):
    """The plan the page's scan would start: mirrored in Movies.js
    (scanList + scanPlanOf); scripts/fixtures/scanplan_movies.json keeps
    them aligned. The movies Find lists that are not scanned yet, or with
    `again` every one. "Scanned" is the results file (what the page pulls
    and merges); single look-ups kept in one browser are not on the
    server. run_scan still skips one scanned in the last 14 days unless
    `again`. None when there is nothing to scan."""
    cands = build_candidates(scenes, groups)
    lst = [c for c in cands if visible(c) and completion_key(c["scenes"]) not in marked and (again or scanned(c, results) is None)]
    if not lst:
        return None
    return {"id": "r%d" % now, "kind": "scan", "label": "Scan again" if again else "Movies in your scenes", "again": bool(again),
            "items": [dict(cand_payload(c), sig=scan_sig(c)) for c in lst]}


def run_busy(mine, queue):
    """The page's hubBusy after its pollRun: a run not finished whose task
    is still in Stash's queue. One whose task is gone (Stash restarted, or
    it was stopped from the task list) does not block."""
    try:
        r = json.loads(mine.get("run") or "null")
    except Exception:
        r = None
    job = str(mine.get("runJob") or "")
    if not isinstance(r, dict) or r.get("finishedAt") or not job:
        return ""
    if not any(str((j or {}).get("id")) == job or
               (job.startswith("Movies Toolkit · ") and str((j or {}).get("description") or "").endswith(job))
               for j in queue or []):
        return ""
    return "Another Movies Toolkit job is running: wait for it to finish, or stop it on its page."


# ═══ A background run (a Stash task) ══════════════════════════════════════════

def run_plan(st, plan):
    """A run started on the page: the scan (1.3.0, reads only), or making
    or filling in movies (writes, with undo)."""
    if plan.get("kind") == "scan":
        return run_scan(st, plan)
    run_id = plan["id"]
    jobs = plan.get("jobs") or []
    opts = plan.get("opts") or {}
    batch_id = plan.get("batch") or "b%d" % int(time.time() * 1000)
    st.run_id = run_id
    st.ensure_batch(batch_id, plan.get("kind") or "find", plan.get("label") or "Movies run")
    status = {"id": run_id, "kind": plan.get("kind") or "make", "total": len(jobs), "done": 0, "skipped": 0, "failed": 0, "scenes": 0, "scraped": 0,
              "now": "", "startedAt": int(time.time() * 1000), "results": [], "label": plan.get("label") or "",
              # 1.8.0 (audit 2026-11-10): the page's end card offers this batch's Undo
              "batch": batch_id}

    def save(stopped=False, finished=False):
        status["at"] = int(time.time() * 1000)
        if finished:
            status["finishedAt"] = status["at"]
            status["stopped"] = stopped

        def put(mine):
            mine["run"] = json.dumps(status)
            return mine
        st.update_config(put)
    save()
    for i, job in enumerate(jobs):
        mine = st.config()
        # any read that saw the Stop counts (Stash.config remembers it); an
        # Undo of this very run (from a page that missed it) is a Stop too
        if batch_undone(mine, batch_id):
            st.stops.add(run_id)
        if run_id in st.stops:
            say("i", "Stopped by the user after %d of %d." % (i, len(jobs)))
            save(stopped=True, finished=True)
            return status
        title = job["cand"].get("title") or "?"
        status["now"] = title
        say("p", "%.4f" % (float(i) / max(1, len(jobs))))
        say("i", "Movie %d of %d: %s" % (i + 1, len(jobs), title))
        try:
            r = guarded_apply(st, job, opts, batch_id)
        except Exception as e:
            r = {"status": "failed", "why": str(e)}
        key = {"done": "done", "skipped": "skipped"}.get(r["status"], "failed")
        status[key] += 1
        status["scenes"] += r.get("scenes") or 0
        status["scraped"] += r.get("scraped") or 0
        if r["status"] != "done" or r.get("notes"):
            status["results"] = (status["results"] + [{"key": job["cand"].get("key"), "title": title, "status": r["status"],
                                                       "why": r.get("why") or "; ".join(r.get("notes") or [])}])[-200:]
        if (i + 1) % 3 == 0 or r["status"] != "done":
            save()
    status["now"] = ""
    say("p", "1")
    save(finished=True)
    return status


def own_job(st, task):
    """This task's job id in Stash's queue, or "": a scan planned on the
    server writes it as runJob, so the toolkit's page sees the run alive."""
    try:
        q = (st.q("{ jobQueue { id status description } }") or {}).get("jobQueue") or []
    except Exception:
        return ""
    mine = [j for j in q if j.get("status") == "RUNNING" and str(j.get("description") or "").endswith(task)]
    return str(mine[0].get("id")) if len(mine) == 1 else ""


def scan_here(st, again=False):
    """The "Scan for movies" task: the plan the page's Scan would start
    (server_plan), then the same run_scan. Refused while another job of
    ours runs; nothing to scan is an answer, not an error."""
    mine = st.config()
    try:
        queue = (st.q("{ jobQueue { id status description } }") or {}).get("jobQueue") or []
    except Exception:
        queue = []
    busy = run_busy(mine, queue)
    if busy:
        return None, busy
    scenes = {}
    for f in SCAN_FINDERS:
        d = st.q("query ($f: SceneFilterType) { findScenes(scene_filter: $f, filter: {per_page: -1}) { scenes { %s } } }" % SCAN_SCENE, {"f": f})
        for s in (d.get("findScenes") or {}).get("scenes") or []:
            scenes[str(s["id"])] = s
    d = st.q('{ findGroups(filter: {per_page: -1, sort: "name", direction: ASC}) { groups { id name urls studio { id name } scenes { id } } } }')
    groups = [dict(g, id=str(g["id"])) for g in (d.get("findGroups") or {}).get("groups") or []]
    plan = server_plan(list(scenes.values()), groups, read_results(results_path(st)), int(time.time() * 1000), again, manual_done(st))
    if not plan:
        msg = ("Nothing to scan: every movie in your scenes is made." if again
               else "Nothing to scan: every movie in your scenes is scanned or made.")
        say("i", msg)
        return {"status": "nothing", "message": msg}, None
    n = len(plan["items"])
    say("i", "Scanning %d movie%s, planned on the server. It only reads: nothing is made." % (n, "" if n == 1 else "s"))
    # the page's startScan writes this before the task starts; here the
    # task is already running, so its own job id goes in at once
    blank = {"id": plan["id"], "label": plan["label"], "total": n, "done": 0, "skipped": 0, "failed": 0, "scenes": 0, "scraped": 0,
             "now": "", "results": [], "startedAt": int(time.time() * 1000), "here": False,
             "kind": "scan", "found": 0, "byname": 0, "pick": 0, "notfound": 0}
    job = own_job(st, SCAN_TASK)

    def put(m):
        return dict(m, run=json.dumps(blank), runStop="", runJob=job)
    st.update_config(put)
    status = run_scan(st, plan)
    return dict(status, planned="server"), None


def read_input():
    """The plugin's input from Stash. Stash writes UTF-8, but Python on
    Windows reads a pipe in the ANSI code page (cp1252), which garbled every
    non-Latin text that came in (forum, Performers Toolkit #68: Japanese
    aliases saved as mojibake). Logs go out as UTF-8 for the same reason: a
    Japanese name in a log line could not be written in cp1252."""
    for s in (sys.stdout, sys.stderr):
        try:
            s.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass
    try:
        raw = sys.stdin.buffer.read()
    except AttributeError:
        raw = sys.stdin.read()
    if isinstance(raw, bytes):
        raw = raw.decode("utf-8", "replace")
    return json.loads(raw or "{}")


def splitter_path():
    from pathlib import Path
    here = Path(__file__).resolve()
    # The catalog installer adds a source directory above the package.
    base = next((p.parent for p in here.parents if p.name == "plugins"), here.parents[3])
    return base / "mediaindexer" / "toolkit.py"


def media_indexer(args):
    """Optional Movie Splitter installation alongside the plugins directory."""
    import subprocess
    bridge=splitter_path()
    if not bridge.is_file():
        return {"reviews":{}, "available":False}
    data=json.dumps({k:args.get(k) for k in ("action","scene","request")}).encode()
    if len(data)>300000:
        raise ValueError("Review too large")
    run=subprocess.run([sys.executable,"-I","-B",str(bridge)],input=data,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=165)
    if run.returncode or len(run.stdout)>4000000:
        raise ValueError("Movie Splitter unavailable")
    return json.loads(run.stdout)


# Each Stash operation runs in its own plugin process.
_UI_LANGUAGE = "en"


def ui_text(en, fr):
    return fr if _UI_LANGUAGE == "fr" else en


def main():
    global _UI_LANGUAGE
    try:
        inp = read_input()
    except Exception:
        inp = {}
    args = inp.get("args") or {}
    _UI_LANGUAGE = args.get("uiLanguage", "en")
    mode = args.get("mode")
    try:
        if mode == "ping":
            out, err = {"ok": True, "python": sys.version.split()[0], "version": PLUGIN_VERSION, "splitter":splitter_path().is_file()}, None
        elif mode == "mediaIndexer":
            out, err = media_indexer(args), None
        elif mode == "tpdb":
            out, err = tpdb(args.get("path"), args.get("key"))
        elif mode == "aesearch":
            out, err = ae_search(args.get("q"))
        elif mode == "manualDone":
            out, err = {"marked":sorted(manual_done(Stash(inp.get("server_connection")),args))}, None
        elif mode == "results":
            st = Stash(inp.get("server_connection"))
            r = results_since(read_results(results_path(st)), int(args.get("since") or 0), None, int(args.get("limit") or 300))
            out, err = {"movies": r["scenes"], "next": r["next"], "more": r["more"], "v": CACHE_V}, None
        elif mode == "auditRepair":
            out, err = audit_operation(Stash(inp.get("server_connection")), json.loads(args["command"])), None
        elif mode == "checkAssociations":
            out, err = check_associations(Stash(inp.get("server_connection")), json.loads(args["command"])), None
        elif mode == "reconcile":
            out, err = reconcile(Stash(inp.get("server_connection")), json.loads(args["command"])), None
        elif mode == "sceneCatalog":
            st = Stash(inp.get("server_connection"))
            sid = str(args["scene"])
            out, err = scene_catalog(st, st.scenes([sid])[sid]), None
        elif mode == "editionReview":
            st = Stash(inp.get("server_connection"))
            out, err = cast_preview(st, review_edition(st, args)), None
        elif mode == "lookup":
            out, err = lookup(Stash(inp.get("server_connection")), json.loads(args["cand"])), None
        elif mode == "apply":
            st = Stash(inp.get("server_connection"))
            st.ensure_batch(args["batch"], args.get("kind") or "find", args.get("label") or "Movies")
            out, err = guarded_apply(st, json.loads(args["job"]), json.loads(args.get("opts") or "{}"), args["batch"]), None
        elif mode == "scan":
            out, err = scan_here(Stash(inp.get("server_connection")), str(args.get("again") or "") in ("1", "true", "True"))
        elif mode == "run":
            if not args.get("plan"):
                # started from Stash's task list rather than the Movies page
                say("i", "Nothing to do: start it from the Movies Toolkit page (Find: Scan, or Make the ready ones in the background), "
                    "or run the task Scan for movies.")
                out, err = {"status": "nothing to do"}, None
            else:
                out, err = run_plan(Stash(inp.get("server_connection")), json.loads(args["plan"])), None
        else:
            out, err = None, "unknown mode"
    except Exception as e:
        out, err = None, str(e)
    answer(out, err)


if __name__ == "__main__":
    main()
