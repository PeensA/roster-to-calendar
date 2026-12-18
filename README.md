# Roster to Calendar

Turns a photo of a printed KiwiRail "Mini Roster – Te Rapa LE Rosters" sheet into calendar events on an iPhone.
Nothing is uploaded and no AI is used: the photo is read on the phone by Apple's text recognition.

## How it's used

1. Tap **Scan Roster** on the Home Screen and photograph the roster.
2. The web app opens with the shifts. Check each day against the paper: untick anything crossed out, fix times,
   place handwritten changes, add shifts by hand.
3. Tap **Add to Calendar**. By default the app opens a calendar file and iOS offers **Add All**; the events go
   into the iPhone's default calendar (Settings → Apps → Calendar → Default Calendar).
   Optionally, switch Settings → *Add shifts using* to the **Add Roster Shifts** Shortcut: it adds to a chosen
   calendar and replaces that fortnight's events instead of duplicating them.

Setting up the Shortcuts: see [SHORTCUTS.md](SHORTCUTS.md).

## Files

| Path | |
|---|---|
| `app/index.html`, `app/app.js`, `app/style.css` | The web app: check screen, settings, hand-off to the Shortcut or an .ics file. |
| `app/roster.js` | Pure parsing and output functions, tested in Node. |
| `app/sw.js` | Lets the page open offline. |
| `test/roster.test.js` | Tests against the expected result for the sample roster. |
| `fixtures/sample-*.txt` | **Made-up** OCR text in three possible orders. Replace or extend with real text from an iPhone. |

## How the reading works

`parseRoster` takes the text and works out whether it came out row by row (`lines` mode) or column by column
(`columns` mode). It then:
- dates each row, taking the year from "Date/Time stamp" and rolling into the next year when needed; unreadable dates are filled in from neighbouring rows;
- treats RDO as a day off (unticked);
- checks Off − On against the Hrs column and fixes a single misread digit, or flags the row;
- spots handwritten changes (`EXTRA`, times written as `09:15-17:05`) and flags them;
- marks shifts whose Off is earlier than On as overnight.

Struck-through rows can't be seen in the text, so the person unticks them on the check screen.

## Settings

Event title prefix (default "Work"), location, reminder (used for .ics; with the Shortcut the reminder is set inside
the Shortcut), add method (.ics file by default, or the Shortcut) and the Shortcut's name.

## Developing

```sh
npm test                       # parser tests (run in NZ time)
python3 -m http.server -d app  # then open http://localhost:8000/
```

To try the check screen without a phone, open `http://localhost:8000/#ocr=` followed by URL-encoded roster text,
or use **Paste roster text** on the start screen.

## Hosting

Any static HTTPS host works (GitHub Pages, Netlify). Serve the `app/` folder. The roster text travels in the
`#ocr=` part of the address, which browsers never send to the server, and the app clears it from the address bar
after reading it.
