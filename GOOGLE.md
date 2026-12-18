# Setting up Google Calendar

The web app writes to Google Calendar straight from the phone. Google needs to know the app exists first.
This takes about 10 minutes, on a computer, once. It's free.

## 1. Create a Google Cloud project

1. Go to <https://console.cloud.google.com/> and sign in with a Google account (any; yours is fine).
2. At the top, click the project picker → **New project** → name it `Roster to Calendar` → **Create**. Make sure it's selected.

## 2. Turn on the Calendar API

1. Go to **APIs & Services → Library**, search **Google Calendar API**, open it and click **Enable**.

## 3. Set up the sign-in screen

1. Go to **APIs & Services → OAuth consent screen** (it may be called **Google Auth Platform → Branding**) and click **Get started**.
2. App name `Roster to Calendar`, your email as support and contact email. Audience: **External**. Finish.
3. Under **Audience** (or **Test users**), click **Add users** and add the Gmail address of **everyone who will use the app**,
   e.g. yours and your family member's. Only these accounts can sign in.
4. Leave the app in **Testing**. You don't need to publish or verify it for a few people.

## 4. Create the client ID

1. Go to **APIs & Services → Credentials** (or **Google Auth Platform → Clients**) → **Create credentials / Create client** → **OAuth client ID**.
2. Application type: **Web application**. Name: `Roster to Calendar`.
3. Under **Authorised JavaScript origins**, add: `https://peensa.github.io`
4. Click **Create** and copy the **Client ID** (it ends in `.apps.googleusercontent.com`).

The client ID isn't a secret. Google only accepts it from `https://peensa.github.io`.

## 5. Give it to the app

Either:
- **Recommended:** send the client ID to whoever maintains the app to put in `app/config.js`, so every phone has it automatically; or
- on each phone, open the web app → **cog** → **Google Calendar** → **Google set-up** → paste it.

## 6. Choose the calendar (on the phone)

Cog → **Google Calendar** → **Sign in to Google** → choose the account → allow access → pick the calendar → **Save**.

While the app is in Testing, Google shows a warning screen ("Google hasn't verified this app"): tap **Continue**.
Google may ask you to sign in again from time to time. That's normal.

## What the app can do with your Google account

Only two things: see the list of your calendars, and add, change or remove events. Each roster's events carry a
hidden tag, and the app only ever removes events with that tag, in that roster's dates.
