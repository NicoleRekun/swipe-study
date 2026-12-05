import pathlib, json
from playwright.sync_api import sync_playwright
u=(pathlib.Path(__file__).parent.parent/"index.html").resolve().as_uri()
AXE="https://cdnjs.cloudflare.com/ajax/libs/axe-core/4.10.2/axe.min.js"
with sync_playwright() as p:
    b=p.chromium.launch()
    for scheme in ["light","dark"]:
        c=b.new_context(viewport={"width":1280,"height":800},color_scheme=scheme);pg=c.new_page()
        for v in ["today","swipe","book","progress"]:
            pg.goto(u+"#"+v);pg.wait_for_timeout(400)
            if v=="swipe":
                o=pg.locator("#v-swipe .opt")
                if o.count(): o.first.click()
            pg.add_script_tag(url=AXE)
            r=pg.evaluate("async()=>{const r=await axe.run(document.querySelector('.view:not([hidden])'),{runOnly:['wcag2a','wcag2aa','wcag21aa','wcag22aa']});return r.violations.map(v=>({id:v.id,impact:v.impact,n:v.nodes.length,ex:v.nodes.slice(0,2).map(n=>n.target.join(' ')+' :: '+(n.failureSummary||'').split(String.fromCharCode(10))[1])}))}")
            print(scheme,v,"violations:",len(r))
            for x in r: print("  ",x["id"],x["impact"],x["n"],x["ex"])
        c.close()
    b.close()
