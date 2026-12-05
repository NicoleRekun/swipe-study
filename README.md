# Swipe Study

A swipe-to-learn study app for entry-level data analyst and AI analyst interviews in Toronto: Python, SQL, statistics, machine learning, GenAI, Power BI and DAX, industry terms and career prep.

**v1:** a vertical feed of quiz cards and reads. Swipe right to save, left for fewer like it. Claude can write new cards based on what you save and skip.

## Run it

It's a static site. Serve the folder and open it:

```
python -m http.server 8765
```

Then go to http://localhost:8765. Opening `index.html` straight from disk won't load the card files in some browsers.

Saving progress to your Claude account and Claude-written cards only work when the page runs as a Claude artifact. Everywhere else, progress stays in the browser.
