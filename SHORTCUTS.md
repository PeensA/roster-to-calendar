# Setting up the two Shortcuts

The app uses two Shortcuts on the iPhone:

| Shortcut | What it does |
|---|---|
| **Scan Roster** | The Home Screen icon. Opens the camera, reads the roster with Apple's on-device text recognition and opens the web app with the text. |
| **Add Roster Shifts** *(optional)* | Only needed if the web app's Settings → *Add shifts using* is set to the Shortcut. Run by the web app after the shifts are checked. Adds them to the chosen calendar and replaces events it added earlier for the same dates. |

Build them in the **Shortcuts** app on the iPhone that will use them, or build them on your phone and share them (see the end).
Below, `https://YOUR-SITE` means the address the web app is hosted at.

---

## 1. Scan Roster

1. Open **Shortcuts**, tap **+**, and name it **Scan Roster**.
2. Add **Take Photo**. Leave **Show Camera Preview** on.
3. Add **Extract Text from Image**. Its input should be the *Photo* from step 2.
4. Add **URL Encode**. Set it to **Encode** the *Text from Image*.
5. Add **Text**. Type `https://YOUR-SITE/#ocr=` and, straight after it with no space, insert the *URL Encoded Text* variable.
6. Add **Open URLs**, with the *Text* from step 5.
7. Tap the shortcut's name at the top → **Add to Home Screen**. Choose the name and icon that appear on the Home Screen.

It should read: **Take Photo → Extract Text from Image → URL Encode → Text → Open URLs**.

Optional: to choose an existing photo, swap **Take Photo** for **Select Photos**.

## 2. Add Roster Shifts (optional)

Without it, the app adds shifts with a calendar file (iOS shows **Add All**). Build this only if you want to choose the calendar and have updated rosters replace old events.

The name must match the one in the web app's Settings, which is **Add Roster Shifts** by default.

1. Tap **+**, name it **Add Roster Shifts**.
2. Tap the shortcut's name → **Details**. Turn on **Show in Share Sheet**, then change the input types it receives to **Text** only. This lets it receive the text the web app sends it.
3. Add **Get Dictionary from Input**, with *Shortcut Input*.

**Remove the events this app added earlier for these dates.** Without this part, an updated roster would make duplicates.

4. Add **Get Dictionary Value**: Get *Value* for key `from` in *Dictionary*.
5. Add **Get Dates from Input**, with the *Dictionary Value* from step 4. Long-press its output → **Rename** → `From`.
6. Add **Get Dictionary Value** for key `to` in *Dictionary* (the one from step 3), then **Get Dates from Input** on it. Rename the output `To`.
7. Add **Find Calendar Events** and add these filters:
   - **Calendar** is *(the calendar to use, e.g. Work)*
   - **Start Date** is between *From* and *To*
   - **Notes** contains `@roster-to-calendar`
8. Add **Remove Events**, with the *Calendar Events* from step 7. If it offers **Confirm Before Deleting**, you can turn it off once you've seen it work.

**Add the new events.**

9. Add **Get Dictionary Value** for key `shifts` in *Dictionary* (from step 3).
10. Add **Repeat with Each**, with the *Dictionary Value* from step 9. Inside the repeat:
    1. **Get Dictionary Value** for key `title` in *Repeat Item*. Rename the output `Title`.
    2. **Get Dictionary Value** for key `start` in *Repeat Item*, then **Get Dates from Input** on it. Rename the output `Start`.
    3. **Get Dictionary Value** for key `end` in *Repeat Item*, then **Get Dates from Input** on it. Rename the output `End`.
    4. **Get Dictionary Value** for key `location` in *Repeat Item*. Rename the output `Location`.
    5. **Get Dictionary Value** for key `notes` in *Repeat Item*. Rename the output `Notes`.
    6. **Add New Event**: Title = *Title*, Calendar = *the same calendar as step 7*, Start Date = *Start*, End Date = *End*. Tap **Show More** and set Location = *Location*, Notes = *Notes*, and **Alert** = the reminder you want (e.g. 1 hour before).
11. After **End Repeat**, add **Get Dictionary Value** for key `count` in *Dictionary*, then **Show Notification**: `Added [Dictionary Value] shifts to your calendar`.

**Important:** the calendar in step 7 and step 10.6 must be the same. Otherwise old events won't be found and replaced.

## What the web app sends

For reference, the text sent to **Add Roster Shifts** looks like this:

```json
{
  "from": "6 Dec 2026 00:00",
  "to": "20 Dec 2026 12:00",
  "count": 9,
  "shifts": [
    { "title": "Work 1304-1305", "start": "11 Dec 2026 12:30", "end": "11 Dec 2026 21:00",
      "location": "", "notes": "Added by Roster to Calendar\nshift-20261211@roster-to-calendar" }
  ]
}
```

## First run

The first time, iOS will ask a few questions. All are one-off:
- Safari: "Open in Shortcuts?" → **Open**
- Shortcuts: allow access to the camera and to Calendars → **Allow**
- Shortcuts may ask to allow it to open the web page and to delete events → **Always Allow**

## Sharing the Shortcuts with someone else

In Shortcuts, long-press each one → **Share** → **Copy iCloud Link**, and send the links. After adding them, the other person must:
1. Open **Add Roster Shifts** and pick *their own* calendar in **Find Calendar Events** and **Add New Event**.
2. Add **Scan Roster** to their Home Screen (step 1.7).

## If something goes wrong

- **The web app opens but shows the start screen:** check step 5 of Scan Roster. There must be no space between `#ocr=` and the variable.
- **"Shortcut not found":** the name must match the web app's Settings → *Shortcut name* exactly.
- **Events appear twice:** check the three filters in step 7 and that both calendars are the same.
- **Wrong dates or times in the calendar:** check that steps 10.2 and 10.3 use **Get Dates from Input**.
