# The "Scan Roster" Shortcut

One Shortcut does two jobs:

- **Tapped on the Home Screen:** takes a photo, reads it with Apple's on-device text recognition, and opens the web app.
- **Run by the web app** (when you tap **Add to Calendar** with *iPhone Calendar* chosen): adds the shifts to your calendar,
  replacing the ones it added before for the same dates.

If you use **Google Calendar**, only the photo half is used, but build the whole thing anyway. It does no harm.

Web app address: **https://peensa.github.io/roster-to-calendar/**

---

## Build it

In the **Shortcuts** app tap **+** and name it **Scan Roster** (the name must match the web app's setting, which is *Scan Roster* by default).

### 1. Let it receive text

1. Add the action **If**. Shortcuts shows a **Receive … input** line at the top. Tap it:
   - input type: **Text** only; tap **Nowhere** and turn on **Share Sheet**
   - **If there's no input:** **Continue**
2. Set the If to **If** *Shortcut Input* **has any value**.

### 2. The "add events" half (between If and Otherwise)

**About the names below (From, To, Title …):** you don't need to rename anything. When a field needs one of these,
tap the field → **Select Variable** → tap the result of the exact action above that you want.

All of these go *inside* the If, before **Otherwise**.

1. **Get Dictionary from Input**, with *Shortcut Input*.
2. **Get Dictionary Value**: *Value* for `from` in *Dictionary* → then **Get Dates from Input** on it. Rename the result `From`.
3. **Get Dictionary Value**: *Value* for `to` in *Dictionary* → then **Get Dates from Input** on it. Rename the result `To`.
4. **Get Dictionary Value**: *Value* for `calendar` in *Dictionary*. Rename the result `Calendar Name`.
5. **Find Calendar Events** with two filters:
   - **Start Date** is between *From* and *To*
   - **Notes** contains `@roster-to-calendar`
6. **Remove Events**, with the *Calendar Events* from step 5. If it offers **Confirm Before Deleting**, turn it off once you've seen it work.
7. **Get Dictionary Value**: *Value* for `shifts` in *Dictionary*.
8. **Repeat with Each** item in that value. Inside the repeat:
   1. **Get Dictionary Value** `title` in *Repeat Item* → rename `Title`
   2. **Get Dictionary Value** `start` in *Repeat Item* → **Get Dates from Input** → rename `Start`
   3. **Get Dictionary Value** `end` in *Repeat Item* → **Get Dates from Input** → rename `End`
   4. **Get Dictionary Value** `location` in *Repeat Item* → rename `Location`
   5. **Get Dictionary Value** `notes` in *Repeat Item* → rename `Notes`
   6. **Add New Event**:
      - Title: *Title*
      - Calendar: long-press (or tap and choose **Select Variable**) → *Calendar Name*
      - Start Date: *Start*, End Date: *End*
      - **Show More** → Location: *Location*, Notes: *Notes*, **Alert**: the reminder you want (e.g. 1 hour before)
9. After **End Repeat**: **Show Notification** `Shifts added to your calendar`.

> **If Shortcuts won't take the variable for Calendar** in step 8.6, pick the calendar directly there instead.
> It will then always use that calendar, and the calendar name in the web app's settings is ignored.

### 3. The "take photo" half (between Otherwise and End If)

1. **Take Photo**. Leave **Show Camera Preview** on.
2. **Extract Text from Image**, with the *Photo*.
3. **URL Encode**, **Encode** the *Text from Image*.
4. **Text**: `https://peensa.github.io/roster-to-calendar/#ocr=` and, straight after with **no space**, the *URL Encoded Text* variable.
5. **Open URLs**, with that *Text*.

### 4. Put it on the Home Screen

Tap the Shortcut's name at the top → **Add to Home Screen** → **Add**.

### Overview

```
If Shortcut Input has any value
    Get Dictionary from Input
    From / To / Calendar Name from the dictionary
    Find Calendar Events (start between From and To, notes contain @roster-to-calendar)
    Remove Events
    Repeat with each shift
        Title / Start / End / Location / Notes
        Add New Event (Calendar = Calendar Name)
    End Repeat
    Show Notification
Otherwise
    Take Photo
    Extract Text from Image
    URL Encode
    Text  https://peensa.github.io/roster-to-calendar/#ocr=[URL Encoded Text]
    Open URLs
End If
```

---

## Set up the web app

1. Tap the icon once and take any photo, so the web app opens.
2. Tap the **cog** → **iPhone Calendar** → type the calendar's name exactly as the Calendar app shows it (e.g. `Work`) → **Save**.

## First run

iOS asks a few one-off questions: allow the camera, "Open in Shortcuts?" → **Open**, allow Calendars → **Always Allow**,
and allow deleting events.

## Putting it on someone else's iPhone

1. On your phone: long-press **Scan Roster** → **Share** → **Copy iCloud Link**, and send it.
2. On their phone: open the link → **Add Shortcut** → open it → **Add to Home Screen**.
3. Open the web app on their phone (tap the icon, take a photo) and set their calendar in the cog.
4. Do one test scan together so the "Allow" questions get answered.

## What the web app sends back

```json
{
  "calendar": "Work",
  "from": "6 Dec 2026 00:00",
  "to": "20 Dec 2026 12:00",
  "count": 9,
  "shifts": [
    { "title": "Work 1304-1305", "start": "11 Dec 2026 12:30", "end": "11 Dec 2026 21:00",
      "location": "", "notes": "Added by Roster to Calendar\nshift-20261211@roster-to-calendar" }
  ]
}
```

## If something goes wrong

- **Tapping the icon opens the web app empty:** check there's no space after `#ocr=` (photo half, step 4).
- **Tapping Add to Calendar takes a photo instead of adding:** the If isn't seeing the input. Check part 1 (input type Text).
- **"Shortcut not found":** the web app's cog → iPhone Calendar → *Without the Shortcut* → *Shortcut name* must match.
- **Events appear twice:** check the two filters in step 5.
- **Wrong times:** check steps 8.2 and 8.3 use **Get Dates from Input**.
