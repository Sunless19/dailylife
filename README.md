# DailyLife

A to-do app for today's tasks and the ones months away. It runs on your desktop and phone
from one codebase and syncs between them through Supabase.

## Get it

- **Windows and Linux:** download the installer from
  [Releases](https://github.com/Sunless19/dailylife/releases/latest). It's a real desktop app
  that lives in the system tray, so reminders pop up while its window is closed.
- **Android:** install `DailyLife-<version>.apk` from the same Releases page. Reminders are
  scheduled on the phone, so they arrive even when the app is closed.
- **iPhone:** open <https://sunless19.github.io/dailylife/> in Safari and add it to your home
  screen. It's a PWA (progressive web app), so it gets its own icon and opens offline.

Sign in with the same account everywhere to sync.

## What's in it

- **My Day**: today's focus list. It also suggests tasks that are due today or overdue.
- **Important**, **Planned**, **All**, **Completed**, **Tasks**, plus your own lists. To give a
  list an icon, start its name with an emoji, for example `🏠 Home`.
- **Planned timeline**: grouped as Overdue, Today, Tomorrow, Later this week, Next week,
  Later this month, then one group per month. Tasks due far out show how long until they're
  due, such as "in 4 months".
- **Priority** (None/Low/Medium/High), shown as a coloured edge and a flag. There's also a
  separate **Important** star.
- **Steps** (a checklist inside a task), **notes** and **links**.
- **Due dates**, with quick picks: Today, Tomorrow, Next week, Next month, In 3 months, Next year.
- **Reminders**, with quick picks: on the due date at 9:00, 1 day, 1 week or 1 month before.
- **Repeat** daily, on weekdays, weekly, monthly or yearly, every N units. When you complete a
  repeating task, the next one is created with its due date and reminder moved forward.
- **Password lock**: encrypt a task's title, notes, steps and links with a password
  (AES-256, key derived with PBKDF2; the password is never stored). Locked tasks can't be
  deleted or completed until you unlock them and remove the lock. Needs
  [supabase/lock.sql](supabase/lock.sql) run once. A forgotten password can't be recovered.
- **Time needed**: set how long a task should take (quick picks from 5 minutes to 8 hours, or
  type any amount such as `1h 30m`). Each view shows the total for its open tasks. Needs
  [supabase/estimate.sql](supabase/estimate.sql) run once.
- **Notes on hover**: on the desktop, rest the mouse on a task to preview its notes.
- **Search** across titles, notes and steps. **Sort** each view by Smart, Due date, Priority,
  Newest or A–Z.
- Keyboard: `n` adds a task, `/` searches, `Esc` closes the open panel.
- Light and dark themes follow your system setting.

## How sync works

Every change is saved on the device first, so the app works offline. It's then pushed to
Supabase. Other devices get it right away through Supabase Realtime, and they also re-check
whenever they open or come back online. If two devices edit the same task, the newer edit wins.

Without Supabase set up, the app runs in **local-only** mode: it works, but data stays on that
one device. Any tasks you created in local-only mode are uploaded the first time you sign in.

## Setup (about 10 minutes)

### 1. Create the Supabase backend (free)

1. Sign up at <https://supabase.com> and create a new project. Pick any name and a region near you.
2. Open **SQL Editor**, click **New query**, paste the contents of [supabase/schema.sql](supabase/schema.sql)
   and click **Run**. This creates the tables, the security rules (each user sees only their
   own tasks) and turns on Realtime.
3. Go to **Project Settings → API Keys**. Copy the Project URL and the **publishable** key into
   [js/config.js](js/config.js). The publishable key is designed to be public, so it's safe in
   the page. Never put a secret key in the page.

### 2. Put it online (HTTPS is required for installing on a phone)

Use any free static host. The simplest is **Netlify Drop**:

1. Go to <https://app.netlify.com/drop> and drag the whole `DailyLife` folder onto the page.
2. You get a URL like `https://something.netlify.app`. Rename it in the site settings if you want.

GitHub Pages, Cloudflare Pages and Vercel also work. There's no build step: upload the folder
as it is.

Then in Supabase, go to **Authentication → URL Configuration** and set **Site URL** to that
address, so the confirmation email links back to your app.

### 3. Install it

- **iPhone:** open the URL in Safari, tap **Share → Add to Home Screen**.
- **Android:** open it in Chrome, tap **Install app** (or ⋮ → Add to Home screen).
- **Windows:** open it in Edge or Chrome and click the install icon in the address bar.

Open the installed app on each device, click **Sign in to sync**, create an account once, then
sign in with the same account everywhere.

### 4. Reminders that arrive when the app is closed

Every minute, Supabase runs a small server function. It finds reminders that have come due and
pushes them to each of your signed-in devices. No keys or secrets are typed in anywhere: on its
first run, the function creates its own push keys and stores them in the database. The app
reads only the public half.

1. Deploy [supabase/functions/send-reminders/index.ts](supabase/functions/send-reminders/index.ts)
   as an Edge Function named `send-reminders`, with **Verify JWT turned off**. The function
   checks a secret that the database creates instead.
2. Run [supabase/push.sql](supabase/push.sql) in the SQL Editor. It creates the tables, the
   cron secret and the every-minute schedule. The URL in it points at this project.
3. On each device, sign in and click **Enable reminders**. The sidebar should then say
   *Reminders arrive even when the app is closed*.

To check it works, set a reminder two minutes from now, close the app and wait. If nothing
arrives, open **Edge Functions → send-reminders → Logs** in Supabase. Each run logs how many
reminders it found and how many it sent.

## Reminders: how they behave

- When push is set up, each reminder is sent once to every device signed in to your account,
  even when the app is closed.
- Changing a reminder's time makes it eligible to be sent again. Completing or deleting the
  task cancels it.
- Reminders more than 6 hours late are skipped, for example after the Supabase project was
  paused. That way you don't get a flood of old notifications.
- While the app is open, it also checks reminders itself. That covers local-only mode and the
  time before push is set up. If both fire, you get one notification, because the second
  replaces the first.
- **iPhone:** notifications only work in the installed home-screen app (iOS 16.4 or later), not
  in a Safari tab.
- Signing out removes that device from push.

## Desktop app

The desktop app ([desktop/app.py](desktop/app.py)) shows the same web app in a native window
(Edge WebView2 on Windows, WebKitGTK on Linux). It serves the files to itself on
`127.0.0.1:47821`, which other machines can't reach, and keeps an icon in the system tray. From
the tray menu you can open it, add a task, turn start-at-login on or off, and quit.

- Run from source: `python desktop/app.py` (needs `pip install pywebview pystray pillow`).
- Build: `python desktop/build.py`. On Windows this makes `DailyLife.exe` and, when Inno
  Setup 6 is installed, `DailyLife-Setup-<version>.exe`. On Linux it makes a `.deb`.
- Release: set the version in `desktop/VERSION`, commit, then push a tag such as `v1.0.1`.
  [The Release workflow](.github/workflows/release.yml) builds both installers and publishes them.
- Icon and installer artwork come from `python desktop/make_art.py`.

## Run it locally

```powershell
python -m http.server 5173
```

Then open <http://localhost:5173>.

## Files

| Path | What it does |
| --- | --- |
| `index.html`, `styles.css` | Page layout and styling (desktop sidebar, phone drawer) |
| `js/app.js` | Views, task list and detail panel |
| `js/store.js` | Local cache plus Supabase sync, auth and Realtime |
| `js/dates.js` | Due-date labels, Planned grouping, repeat rules |
| `js/notify.js` | Reminder notifications |
| `js/config.js` | Your Supabase URL and anon key |
| `sw.js`, `manifest.webmanifest`, `icons/` | Offline support and app install |
| `supabase/schema.sql` | Database tables, security rules, Realtime |
| `supabase/push.sql` | Push subscription tables and the once-a-minute schedule |
| `supabase/functions/send-reminders/index.ts` | Server function that sends due reminders |
| `desktop/` | Desktop app, build script, installer script and artwork |
| `mobile/` | Android app shell (Capacitor) and its build preparation |
| `.github/workflows/release.yml` | Builds the Windows installer and Linux package for each release |

## Notes

- A free Supabase project pauses after about a week with no activity. Using the app regularly
  keeps it awake. If it does pause, un-pause it from the Supabase dashboard; your data is kept.
- Signing out removes the tasks from that device. They stay in the cloud and come back when
  you sign in again.
