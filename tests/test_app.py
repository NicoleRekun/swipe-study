"""End-to-end checks for Swipe Study v2 with Playwright. Run: python test_app.py"""
import pathlib, json, sys
from playwright.sync_api import sync_playwright

HERE = pathlib.Path(__file__).parent.parent
URL = (HERE / "index.html").resolve().as_uri()
SHOTS = HERE / "shots"; SHOTS.mkdir(exist_ok=True)
results = []

def check(name, cond, detail=""):
    results.append((name, bool(cond), detail))
    print(("PASS " if cond else "FAIL ") + name + (f"  [{detail}]" if detail else ""))

def overflow(page):
    return page.evaluate("()=>{const v=document.querySelector('.view:not([hidden])');return [document.documentElement.scrollWidth>innerWidth+1, v? v.scrollWidth>v.clientWidth+1:false]}")

with sync_playwright() as p:
    b = p.chromium.launch()
    errors = []
    ctx = b.new_context(viewport={"width": 1280, "height": 800})
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" and "fonts.g" not in m.text else None)

    # migration from v1 state
    page.goto(URL)
    page.evaluate("""()=>{localStorage.clear();localStorage.setItem('swipestudy.v1',JSON.stringify({v:1,ts:5,saved:['s0','s3'],gone:['s5'],w:{py:1.3},off:{},ans:{n:4,ok:3},gen:[]}))}""")
    page.reload()
    st = page.evaluate("()=>JSON.parse(localStorage.getItem('swipestudy.v2')||'null')")
    page.wait_for_timeout(300)
    check("Today renders", page.locator("#t-h").is_visible(), page.locator("#t-h").inner_text())
    check("Review box has New + 5 slots", page.locator(".box .slot").count() == 6)
    check("No horizontal overflow (desktop, Today)", overflow(page) == [False, False], str(overflow(page)))
    page.screenshot(path=str(SHOTS / "today-desktop.png"))

    # start a session
    page.click("[data-start=today]")
    page.wait_for_selector("#v-swipe .card")
    check("Session starts in Swipe", page.locator("#v-swipe .card").is_visible())
    check("Book page shows beside the card (desktop)", page.locator(".bookcol .page").is_visible())
    st = page.evaluate("()=>JSON.parse(localStorage.getItem('swipestudy.v2'))")
    check("v1 saved cards migrated", st and st["saved"] == ["s0", "s3"], str(st and st.get("saved")))
    # answer cards: MC via key 1 or flashcard via reveal
    answered = 0
    for i in range(4):
        card = page.locator("#v-swipe .card")
        if card.locator(".opt").count():
            page.keyboard.press("1")
            page.wait_for_selector(".fb")
            fb = page.locator(".fb .v").inner_text()
            answered += 1
        else:
            card.locator(".reveal").click()
            page.click("[data-r='1']")
            answered += 1
        if i == 0:
            page.screenshot(path=str(SHOTS / "swipe-answered-desktop.png"))
        page.keyboard.press("Enter")
        page.wait_for_timeout(350)
    prog = page.locator(".sess span").nth(1).inner_text()
    check("Four cards answered and advanced", prog.startswith("5 /") or prog.startswith("6 /"), prog)
    st = page.evaluate("()=>JSON.parse(localStorage.getItem('swipestudy.v2'))")
    check("Answers stored in review box", len(st["box"]) >= 3 and st["ans"]["n"] >= 7, f"box={len(st['box'])} ans={st['ans']}")

    # drag right to save
    card = page.locator("#v-swipe .card"); bb = card.bounding_box()
    qid_before = page.evaluate("()=>document.querySelector('#v-swipe .card h2').textContent")
    page.mouse.move(bb["x"] + bb["width"] / 2, bb["y"] + 40)
    page.mouse.down(); page.mouse.move(bb["x"] + bb["width"] / 2 + 80, bb["y"] + 42, steps=5); page.mouse.move(bb["x"] + bb["width"] / 2 + 200, bb["y"] + 45, steps=5); page.mouse.up()
    page.wait_for_timeout(450)
    check("Drag right saves", "Saved" in page.locator("#tmsg").inner_text(), page.locator("#tmsg").inner_text())
    check("Drag advanced to a new card", page.evaluate("()=>document.querySelector('#v-swipe .card h2').textContent") != qid_before)
    # left arrow = fewer
    page.keyboard.press("ArrowLeft"); page.wait_for_timeout(400)
    check("Left arrow = fewer like this", "Fewer" in page.locator("#tmsg").inner_text())
    page.click("#tundo"); page.wait_for_timeout(100)
    st = page.evaluate("()=>JSON.parse(localStorage.getItem('swipestudy.v2'))")
    check("Undo restores skipped card", st["gone"] == ["s5"], str(st["gone"]))
    # end session
    page.click("#endS"); page.wait_for_selector("#d-h")
    check("End shows summary", page.locator(".score").count() == 1, page.locator("#d-h").inner_text())

    # Book
    page.goto(URL + "#book"); page.wait_for_selector("#reader h1")
    page.click("[data-ch='2']"); page.wait_for_timeout(200)
    check("Chapter 2 opens", "SQL" in page.locator("#reader h1").inner_text(), page.locator("#reader h1").inner_text())
    nsec = page.locator("#reader .sec").count()
    check("Chapter 2 has its sections", nsec >= 8, str(nsec))
    check("Code blocks have Copy", page.locator("#reader .codewrap .copy").count() >= 1)
    ck = page.locator("#reader .check").first
    check("Check-yourself quiz inside the book", ck.is_visible())
    if ck.locator(".opt").count():
        ck.locator(".opt").first.click()
    else:
        ck.locator(".reveal").click(); ck.locator("[data-r='1']").click()
    check("Inline check gives feedback", ck.locator(".fb").count() == 1)
    pq = page.locator("[data-pq]").first; pq.scroll_into_view_if_needed()
    pq.locator("[data-show]").click(); pq.locator("[data-pr='1']").click()
    st = page.evaluate("()=>JSON.parse(localStorage.getItem('swipestudy.v2'))")
    check("Practice answer recorded", any(v == 1 for v in st["prac"].values()), str(st["prac"]))
    # scroll to bottom to mark sections read
    page.evaluate("()=>{const v=document.querySelector('#v-book');v.scrollTop=v.scrollHeight}"); page.wait_for_timeout(400)
    st = page.evaluate("()=>JSON.parse(localStorage.getItem('swipestudy.v2'))")
    check("Reading marks sections read", len(st["read"]) >= 1, str(list(st["read"])[:5]))
    page.screenshot(path=str(SHOTS / "book-desktop.png"))
    # search
    page.fill("#q", "window function"); page.wait_for_timeout(150)
    nres = page.locator("#res .results li").count()
    check("Search finds sections and cards", nres >= 2, page.locator("#res .note").inner_text())
    page.locator("#res [data-open]").first.click(); page.wait_for_timeout(300)
    check("Search result opens a section", page.locator("#reader .sec").count() > 0)
    # practise a section from the book
    page.locator("#reader [data-psec]").first.click(); page.wait_for_selector("#v-swipe .card")
    check("Practise section starts a focused session", "§" in page.locator(".sess span").first.inner_text(), page.locator(".sess span").first.inner_text())
    # deep link
    page.goto(URL + "#sec-2-4"); page.wait_for_timeout(300)
    check("Deep link #sec-2-4 opens NULL section", "NULL" in page.locator("#h-2-4").inner_text())
    # extras
    page.click("[data-ch='x']"); page.wait_for_timeout(200)
    check("Extras show news and books", page.locator(".xcard").count() >= 20 and page.locator("#reader table").count() >= 1, str(page.locator(".xcard").count()))
    page.locator("[data-kw]").first.click(); page.wait_for_timeout(300)
    check("Quiz me on this starts a session", page.locator("#v-swipe .card").count() == 1 or "Nothing" in page.locator("#tmsg").inner_text())

    # Progress
    page.goto(URL + "#progress"); page.wait_for_selector("#p-h")
    check("Progress renders", page.locator(".heat i").count() == 112 and page.locator(".crow").count() == 8)
    check("Saved list shows migrated cards", page.locator("[data-rm]").count() >= 2, str(page.locator("[data-rm]").count()))
    page.click("[data-sw='career']")
    st = page.evaluate("()=>JSON.parse(localStorage.getItem('swipestudy.v2'))")
    check("Topic toggle works", st["off"].get("career") is True)
    page.screenshot(path=str(SHOTS / "progress-desktop.png"), full_page=True)
    page.goto(URL + "#today"); page.wait_for_timeout(200)
    page.screenshot(path=str(SHOTS / "today-after-desktop.png"))
    check("Due badge / streak shown", page.locator("#streak b").count() == 1, page.locator("#streak").inner_text())
    ctx.close()

    # other viewports
    for name, vp in [("tablet", {"width": 768, "height": 1024}), ("phone", {"width": 390, "height": 844}), ("small", {"width": 360, "height": 740})]:
        ctx = b.new_context(viewport=vp, has_touch=name != "tablet")
        pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(f"{name}: {e}"))
        pg.goto(URL); pg.wait_for_timeout(250)
        for v in ["today", "swipe", "book", "progress"]:
            pg.goto(URL + "#" + v); pg.wait_for_timeout(250)
            ov = overflow(pg)
            check(f"No sideways scroll: {name} {v}", ov == [False, False], str(ov))
            pg.screenshot(path=str(SHOTS / f"{v}-{name}.png"))
        # tab bar reachable and all four tabs visible
        tabs_ok = all(pg.locator(f".tab[data-v='{t}']").is_visible() for t in ["today", "swipe", "book", "progress"])
        check(f"All tabs visible: {name}", tabs_ok)
        if name == "phone":
            pg.goto(URL + "#swipe"); pg.wait_for_selector("#v-swipe .card")
            card = pg.locator("#v-swipe .card")
            if card.locator(".opt").count(): card.locator(".opt").first.click()
            else: card.locator(".reveal").click()
            link = pg.locator("#v-swipe .fb [data-open]")
            if link.count():
                link.first.click(); pg.wait_for_timeout(200)
                check("Phone: book section opens in a sheet without losing the session", pg.locator("#sheet[open]").count() == 1 and pg.locator("#v-swipe .card").count() == 1)
                pg.screenshot(path=str(SHOTS / "sheet-phone.png"))
                pg.click("#sheet-x")
            tb = pg.locator(".acts .btn").first.bounding_box()
            check("Phone: buttons at least 44px tall", tb["height"] >= 44, str(tb["height"]))
        ctx.close()

    # dark theme
    ctx = b.new_context(viewport={"width": 1280, "height": 800}, color_scheme="dark")
    pg = ctx.new_page(); pg.goto(URL + "#swipe"); pg.wait_for_timeout(300); pg.screenshot(path=str(SHOTS / "swipe-dark.png"))
    pg.goto(URL + "#book"); pg.wait_for_timeout(300); pg.screenshot(path=str(SHOTS / "book-dark.png"))
    ctx.close()
    b.close()

    check("No script errors", not errors, "; ".join(errors[:5]))

fails = [r for r in results if not r[1]]
print(f"\n{len(results) - len(fails)}/{len(results)} passed")
sys.exit(1 if fails else 0)
