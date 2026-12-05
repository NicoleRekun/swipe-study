"""Build book.js from the textbook doc export (doc.json) and link cards to sections.

Usage: python build_book.py doc.json cards.json reads.json book.js
cards.json / reads.json are window.CARDS / window.READS dumped by node.
"""
import sys, json, re, math, html
from xml.etree import ElementTree as ET
from collections import Counter

doc_path, cards_path, reads_path, out_path = sys.argv[1:5]
raw = open(doc_path, encoding="utf-8").read()
xml = json.JSONDecoder().raw_decode(raw)[0]["data"]["xml"]
root = ET.fromstring(xml)
E = html.escape

def inl(el):
    """Render a text element's inline content (marks are child elements) to HTML."""
    s = E(el.text or "")
    for ch in el:
        inner = inl(ch)
        if ch.tag == "code": s += f"<code>{inner}</code>"
        elif ch.tag == "bold": s += f"<b>{inner}</b>"
        elif ch.tag == "italic": s += f"<i>{inner}</i>"
        elif ch.tag == "link":
            href = ch.attrib.get("href", "")
            s += f'<a href="{E(href)}" target="_blank" rel="noopener">{inner}</a>' if href.startswith("https://") else inner
        elif ch.tag == "mention": s += E(ch.attrib.get("name", ""))
        elif ch.tag == "date": s += E(ch.attrib.get("value", ""))
        else: s += inner
        s += E(ch.tail or "")
    return s

def para(p):
    return "".join(inl(t) if t.tag == "text" else (E(t.attrib.get("name","")) if t.tag=="mention" else E(t.attrib.get("value","")) if t.tag=="date" else inl(t)) for t in p)

def block(el):
    """Return (kind, html, plain) for a top-level block."""
    tg = el.tag
    if tg == "paragraph":
        h = para(el)
        return ("h" + el.attrib["heading"] if el.attrib.get("heading") else "p", h)
    if tg == "list":
        tag = "ol" if el.attrib.get("kind") == "ordered" else "ul"
        items = []
        for li in el:
            parts = []
            for c in li:
                k, h = block(c)
                parts.append(h if k == "p" else render(k, h))
            items.append("<li>" + "".join(parts) + "</li>")
        return (tag, "".join(items))
    if tg == "codeBlock":
        code = "".join(el.itertext())
        return ("code", E(code), el.attrib.get("language", ""))
    if tg == "table":
        rows = list(el)
        out = []
        for i, r in enumerate(rows):
            cells = []
            for c in r:
                inner = "".join(para(p) if p.tag == "paragraph" else inl(p) for p in c)
                cells.append(f"<{'th' if i == 0 else 'td'}>{inner}</{'th' if i == 0 else 'td'}>")
            out.append("<tr>" + "".join(cells) + "</tr>")
        return ("table", "".join(out))
    return ("p", E(" ".join(el.itertext())))

def render(k, h, lang=""):
    if k == "p": return f"<p>{h}</p>"
    if k in ("ul", "ol"): return f"<{k}>{h}</{k}>"
    if k == "code": return f'<div class="codewrap"><button class="copy" type="button">Copy</button><pre tabindex="0"><code data-lang="{E(lang)}">{h}</code></pre></div>'
    if k == "table": return f'<div class="scroll" tabindex="0" role="region" aria-label="Table"><table>{h}</table></div>'
    if k.startswith("h"): return f"<h{int(k[1])+1}>{h}</h{int(k[1])+1}>"
    return h

def plain(h):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", h))).strip()

TOPIC = {1: "py", 2: "sql", 3: "stats", 4: "ml", 5: "ai", 6: "bi", 7: "terms", 8: "career"}

intro, books_html, chapters, keys = [], "", [], {}
cur_ch = cur_sec = None
mode = "intro"
for el in root:
    b = block(el)
    k, h = b[0], b[1]
    lang = b[2] if len(b) > 2 else ""
    if k == "h1":
        continue
    if k == "h2":
        txt = plain(h)
        m = re.match(r"Chapter (\d+): (.+)", txt)
        if m:
            mode = "chapter"
            cur_ch = {"n": int(m.group(1)), "t": TOPIC[int(m.group(1))], "title": m.group(2), "lead": "", "secs": []}
            chapters.append(cur_ch); cur_sec = None
        elif txt.startswith("Answer key"):
            mode = "key"
        elif txt.startswith("Recommended books"):
            mode = "books"
        else:
            mode = "intro"; intro.append(render(k, h))
        continue
    if k == "h3":
        txt = plain(h)
        if mode == "key":
            m = re.match(r"Chapter (\d+)", txt); cur_key = int(m.group(1)); keys[cur_key] = []
            continue
        m = re.match(r"(\d+\.\d+) (.+)", txt)
        sid, title = (m.group(1), m.group(2)) if m else (f"{cur_ch['n']}.{len(cur_ch['secs'])+1}", txt)
        kind = "practice" if title.lower().startswith("practice") else "example" if title.lower().startswith("worked example") else "text"
        cur_sec = {"id": sid, "title": title, "kind": kind, "html": "", "items": []}
        cur_ch["secs"].append(cur_sec)
        continue
    if mode == "intro":
        if k == "p" and re.match(r"^\d{4}-\d{2}-\d{2}", plain(h)): continue
        intro.append(render(k, h, lang))
    elif mode == "books":
        books_html += render(k, h, lang)
    elif mode == "key":
        if k in ("ul", "ol"):
            keys[cur_key] += [m for m in re.findall(r"<li>(.*?)</li>", h, re.S)]
    elif mode == "chapter":
        if cur_sec is None:
            cur_ch["lead"] += render(k, h, lang)
        elif cur_sec["kind"] == "practice" and k in ("ul", "ol"):
            for item in re.findall(r"<li>(.*?)</li>", h, re.S):
                item = re.sub(r"^\s*P\d+\.\d+\s*", "", item)
                cur_sec["items"].append({"q": item.strip()})
        else:
            cur_sec["html"] += render(k, h, lang)

# Attach answers to practice items, in order.
for ch in chapters:
    ans = keys.get(ch["n"], [])
    i = 0
    for s in ch["secs"]:
        for it in s["items"]:
            it["a"] = re.sub(r"^\s*(<b>)?\s*P\d+\.\d+\s*(</b>)?\s*", "", ans[i]).strip() if i < len(ans) else ""
            i += 1

# ---------- link cards and reads to sections (TF-IDF cosine within the chapter) ----------
STOP = set("a an the of to in and or is are be for on with by as at it its this that what which when why how does do you your from than then into not no can will would should".split())
def toks(s):
    s = s.lower()
    return [w for w in re.findall(r"[a-z_][a-z0-9_]+|\d+", s) if w not in STOP and len(w) > 1]

cards = json.load(open(cards_path, encoding="utf-8"))
reads = json.load(open(reads_path, encoding="utf-8"))
secs = [(ch, s) for ch in chapters for s in ch["secs"] if s["kind"] != "practice"]
docs = [toks(s["title"] + " " + s["title"] + " " + plain(s["html"])) for _, s in secs]
df = Counter(w for d in docs for w in set(d))
N = len(docs)
def vec(ws):
    tf = Counter(ws)
    v = {w: (1 + math.log(c)) * math.log((N + 1) / (df.get(w, 0) + 1)) for w, c in tf.items()}
    n = math.sqrt(sum(x * x for x in v.values())) or 1
    return {w: x / n for w, x in v.items()}
svec = [vec(d) for d in docs]

def best(text, topic):
    v = vec(toks(text))
    cands = [(sum(v.get(w, 0) * x for w, x in svec[i].items()), i) for i, (ch, s) in enumerate(secs) if ch["t"] == topic]
    if not cands: return None, 0
    sc, i = max(cands)
    return secs[i][1]["id"], sc

link = {}
for i, c in enumerate(cards):
    text = " ".join(str(c.get(k, "")) for k in ("q", "c", "x")) + " " + " ".join(c.get("o", []) or []) + (" " + str(c["a"]) if isinstance(c.get("a"), str) else "")
    sid, sc = best(text, c.get("t"))
    if sid: link["s" + str(i)] = sid
for i, r in enumerate(reads):
    text = " ".join(str(r.get(k, "")) for k in ("q", "a", "x")) + " " + " ".join(r.get("k", []) or [])
    sid, sc = best(text, r.get("t"))
    if sid and sc > 0.08: link["r" + str(i)] = sid

book = {"intro": "".join(intro), "books": books_html, "chapters": chapters, "link": link}
js = "// Generated by build_book.py from the Study Book doc. Do not hand-edit.\nwindow.BOOK = " + json.dumps(book, ensure_ascii=False, separators=(",", ":")) + ";\n"
open(out_path, "w", encoding="utf-8").write(js)

print("chapters", len(chapters), "sections", sum(len(c["secs"]) for c in chapters),
      "practice", sum(len(s["items"]) for c in chapters for s in c["secs"]),
      "answers missing", sum(1 for c in chapters for s in c["secs"] for it in s["items"] if not it["a"]),
      "links", len(link), "bytes", len(js))
per = Counter(v for v in link.values())
print("cards per section:", dict(sorted(per.items(), key=lambda kv: [int(x) for x in kv[0].split('.')])))
