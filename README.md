# Roster to Calendar

Turns a photo of a printed KiwiRail "Mini Roster – Te Rapa LE Rosters" sheet into calendar events on an iPhone.
Nothing is uploaded and no AI is used: the photo is read on the phone by Apple's text recognition.

## How it's used

1. Tap **Scan Roster** on the Home Screen and photograph the roster.
2. The web app lists the shifts, each showing just its date and times. Tap one to change it with date and time
   wheels, or to leave it out (e.g. a crossed-out shift). An amber dot marks shifts worth checking.
3. Tap **Add to Calendar**. Where the shifts go is set once under the cog:
   - **iPhone Calendar:** the app hands the shifts back to the Scan Roster Shortcut, which adds them to the named calendar
     ([SHORTCUTS.md](SHORTCUTS.md)).
   - **Google Calendar:** the app writes them directly, after a one-off Google set-up ([GOOGLE.md](GOOGLE.md)).

   Either way, scanning an updated roster replaces that roster's earlier events instead of duplicating them.

## Files

| Path | |
|---|---|
| `app/index.html`, `app/app.js`, `app/style.css` | The web app: check screen, settings, hand-off to the Shortcut or an .ics file. |
| `app/roster.js` | Pure parsing and output functions, tested in Node. |
| `app/google.js` | Google Calendar sync (add, update, remove), tested in Node with a pretend Google. |
| `app/config.js` | The Google OAuth client ID. |
| `app/sw.js` | Lets the page open offline. |
| `test/*.test.js` | Tests against the expected result for the sample roster, and the Google sync. |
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

## Settings (the cog)

Where to add shifts (iPhone Calendar + calendar name, or Google Calendar + calendar), event title prefix
(default "Work"), location and reminder. For iPhone Calendar the reminder is set in the Shortcut. Under
*Without the Shortcut* there is a fallback that opens a calendar file instead.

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
