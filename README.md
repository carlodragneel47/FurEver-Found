# FurEver Found: Web-Based Pet Adoption System with Rule-Based Matching

Thesis system for *"A Web-Based Pet Adoption System with Rule-Based Matching"*
(BSIT, PUP Santa Maria Bulacan Campus). Built with **HTML, CSS, JavaScript, Express.js and
Supabase** (PostgreSQL database, Auth and Storage), hosted on **Vercel**.

FurEver Found is a community platform: **every member can adopt, and every member can post pets** that
need a new home. Whoever posts a pet reviews the adoption requests for it and chooses the adopter.
There are no administrator accounts.

| Part | Where it runs |
|---|---|
| CSS, JavaScript and images (`public/`) | Vercel's CDN |
| Pages (`views/`) and REST API (Express, `src/`) | A Vercel serverless function (`api/index.js`) |
| Database (profiles, pets, applications, reports, email codes, logs) | Supabase PostgreSQL |
| Accounts and passwords | Supabase Auth |
| Email confirmation and password reset codes | Sent by the API over SMTP (for example Gmail) |
| Uploaded pet photos | Supabase Storage (bucket `pet-photos`) |

## 1. Set up Supabase (once)

1. Create a free account at [supabase.com](https://supabase.com) and click **New project**.
   Pick a name (e.g. `furever-found`), set a database password and choose the region closest to you.
2. When the project is ready, open **SQL Editor → New query**, paste the whole of
   [database/schema.sql](database/schema.sql) and click **Run**. This creates the tables and the
   `pet-photos` storage bucket.
3. Copy two values for the next steps:
   - **Project URL**: on the project's home page or under **Project Settings → Data API**
     (looks like `https://abcdefgh.supabase.co`).
   - **Secret key**: **Project Settings → API Keys** → *Secret keys* (starts with `sb_secret_`).
     Older projects show it as the `service_role` key under *Legacy API keys*.
     Keep this key private: it has full access to the database.
4. Set up email sending (next section). Nothing needs to change in Supabase's own email
   settings: the site sends its emails itself.

**Already set up?** After pulling a new version, run [database/schema.sql](database/schema.sql)
again. It only adds what is missing (for example the `email_codes` table) and keeps your data.

### Email (confirmation and password reset codes)

New members confirm their email with a **6-digit code** before they can log in, and **Forgot
password** emails a code too. The codes are sent by the API over SMTP:

| Where | What happens |
|---|---|
| Your computer, no SMTP settings | The email is **printed in the terminal** running `npm run dev` / `npm start` (look for `[email]`), so you can try sign up and password reset without an email account |
| Your computer or Vercel, with SMTP settings | The email is really sent |
| Vercel, no SMTP settings | Sign up and Forgot password answer "Email sending is not set up" |

**Gmail** (free, up to about 500 emails a day, fine for a thesis demo):

1. Use a Gmail account for the site (a new one such as `fureverfound.adoptions@gmail.com` is best).
2. Turn on **2-Step Verification**: Google Account → Security.
3. Create an **App Password**: [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords),
   name it "FurEver Found". Google shows a 16-letter password once.
4. Put these in `.env` (and later in Vercel):

   ```
   SMTP_HOST=smtp.gmail.com
   SMTP_PORT=465
   SMTP_USER=fureverfound.adoptions@gmail.com
   SMTP_PASS=abcd efgh ijkl mnop
   MAIL_FROM=FurEver Found <fureverfound.adoptions@gmail.com>
   ```

Any other SMTP provider works the same way, for example **Brevo** (`smtp-relay.brevo.com`, port
587) or **Resend** (`smtp.resend.com`, port 465, user `resend`, password = API key; needs your own
domain). Restart the server after changing `.env`.

How the codes work: 6 random digits, valid for 15 minutes, 5 tries, a new code at most once a
minute, and only a keyed hash of each code is stored (`email_codes` table). Entering a correct
reset code also confirms the email, so the real owner of an address can always recover it.

**Upgrading from the earlier shelter/admin version?** In the SQL Editor, run
[database/upgrade-from-v1.sql](database/upgrade-from-v1.sql), then
[database/schema.sql](database/schema.sql), then `npm run reset-data` on your computer.
This replaces all data with the new sample data.

## 2. Run it on your computer

Requires Node.js 22 or newer.

```bash
npm install
cp .env.example .env      # then put SUPABASE_URL and SUPABASE_SECRET_KEY in .env
npm run seed              # loads the sample members, pets and applications
npm start
```

Open http://localhost:3000.

On Windows PowerShell, if `npm` is blocked with "running scripts is disabled", run this once:
`Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` (or use `npm.cmd start`).

Your computer and the Vercel site use the same Supabase database, so data you add locally
also appears online.

## 3. Deploy to Vercel

1. Push this repository to GitHub.
2. Create a free account at [vercel.com](https://vercel.com) by signing in with GitHub.
3. **Add New → Project**, then import the repository. Leave the build settings as they are
   ([vercel.json](vercel.json) configures everything).
4. Under **Environment Variables**, add `SUPABASE_URL` and `SUPABASE_SECRET_KEY` with the
   values from step 1.3, and the `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` and
   `MAIL_FROM` values from the Email section.
5. Click **Deploy**. Every later push to GitHub deploys automatically.

If you add or change environment variables later, redeploy (Deployments → ⋯ → Redeploy) for
them to take effect.

### Or deploy to Render

[Render](https://render.com) runs the app as a normal Node.js server (`npm start`).

1. Create an account at [render.com](https://render.com) by signing in with GitHub.
2. **New → Web Service**, connect the repository, and set:
   - **Language:** Node · **Branch:** `main`
   - **Build Command:** `npm install` · **Start Command:** `npm start`
3. Under **Environment Variables**, add `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `SUPABASE_BUCKET`
   and `MAIL_FROM`, plus `NODE_ENV` = `production` and `NODE_VERSION` = `22`.
4. **Email.** Render's **free** plan blocks SMTP, so Gmail cannot send from it. Use
   [Brevo](https://www.brevo.com) instead (free, 300 emails a day):
   - Sign up, then **Senders, Domains & Dedicated IPs → Senders → Add a sender** with the
     Gmail address in `MAIL_FROM`, and confirm it from the email Brevo sends.
   - **SMTP & API → API Keys → Generate a new API key**, and add it on Render as
     `BREVO_API_KEY`.

   On a **paid** Render plan, the Gmail `SMTP_*` settings work as they do on Vercel instead.
5. Click **Deploy Web Service**. Every later push to GitHub deploys automatically.

The free plan sleeps after 15 minutes without visitors; the first visit after that takes about a
minute to wake it up.

### Sample accounts

Every sample account uses the password `furever123`. Their emails are already confirmed (the
`@furever.local` and `example.com` addresses cannot receive email).

| Account | What it shows |
|---|---|
| `juan@furever.local` | Both sides: Juan applied for Bantay, and Maria applied for Juan's cat Tisoy |
| `liza@furever.local` | A community rescuer with eight listings, a request waiting and one completed adoption |
| `maria.santos@example.com`, `paolo.reyes@example.com`, `andrea.villanueva@example.com`, `miguel.garcia@example.com` | Other members with listings and applications |
| `admin@furever.local` | The **admin**: logs in to the admin dashboard (`/admin/`) instead of the member dashboard |

### Admin accounts

Admin accounts cannot be made by signing up. Create one (or turn an existing account into an
admin and set its password) with:

```
npm run create-admin -- admin@example.com "a-strong-password" "Your Name"
```

Then log in on the normal Log in page: an admin account always opens the admin dashboard.

**The Vercel site is public**, so change these passwords (or run `npm run reset-data` and delete
the sample accounts in Supabase) before sharing it. Members can change their password and delete
their account under **Profile and Security**. All accounts are listed in the Supabase dashboard
under **Authentication → Users**.

### Commands

| Command | What it does |
|---|---|
| `npm start` | Start the local server |
| `npm run dev` | Start and restart automatically when files change |
| `npm run seed` | Load the sample data into an empty database |
| `npm run create-admin -- <email> <password> ["Name"]` | Create an admin account, or make an existing account an admin |
| `npm test` | End-to-end test of every feature against your Supabase project. It uses temporary accounts and pets, then deletes them, so the sample data is untouched |
| `npm run reset-data` | Delete **everything** (all accounts, pets, applications, reports, email codes, logs and uploaded photos) and reload the sample data |
| `npm run clear-data` | Delete **everything** like `reset-data`, but leave the database empty (no sample accounts or pets) |

## Website and dashboard

| Who | Where they are | What they can open |
|---|---|---|
| Guest | Public website: Home, Adopt a Pet, Find a Match, How It Works, Rehome a Pet, Log in, Sign up (then Confirm email), Reset password | Website pages only. `/account/` sends them to Log in |
| Member | **Dashboard** (`/account/`): Dashboard; *Adopt*: Browse Pets, Find a Match, My Applications; *Rehome*: My Listings, Adoption Requests; How Matching Works; Profile and Security | The dashboard only |
| Admin | **Admin dashboard** (`/admin/`): Dashboard (pets posted and adopted, with averages, per day, week, month or year, for any date range, with the pets listed below, where each post can be viewed or deleted), Reports (reported members and listings), Members (search, ban and unban) | The admin dashboard only. Members who open `/admin/` are sent to their own dashboard |

After logging in, or confirming their email after signing up, members go straight to the dashboard and stay there. Opening a
website address while logged in redirects on the server, before any page is sent: `/pets` goes
to `/account/pets`, a pet profile to the same profile inside the dashboard, `/rehome` to My
Listings, and the home, log in and sign up pages to the dashboard.

The website and the dashboard share the same page content (for example the pet filters and the
match questionnaire) through small HTML pieces in `views/partials`, inserted with
`<!-- @include name.html -->` by [src/lib/views.js](src/lib/views.js), so each page is written once.

### Who can do what

| Action | Rule (enforced by the API) |
|---|---|
| Post a pet | Any member. New listings are always *available*; up to 20 available listings per member. The poster confirms the pet is free to adopt. |
| Edit, mark adopted, remove a listing | Only the member who posted it |
| Apply for a pet | Any member, except for their own pets; one pending application per pet |
| Approve or decline a request | Only the member who posted the pet. Approving marks the pet adopted, declines the other waiting requests, and shares both members' contact details |
| Report a listing | Any member except the owner, once per listing. **3 reports from different members hide the listing** (only its owner still sees it) until an admin reviews it |
| Report a member | Any member, from the ⋮ menu of a conversation or the "Posted by" card of a pet's profile: rude or abusive messages, scams, spam, posts unrelated to pet adoption, fake accounts. One open report per member they report |
| Review reports | Admins only. For a member: ban them or dismiss the reports (and read the reported conversation). For a listing: show it again, hide it, delete it, or ban its owner |
| View and delete any post | Admins only, from the pets listed on the admin dashboard or from Reports. A reason is required, and it is sent to the member who posted it (under the bell, and by email if their notification emails are on). Deleting also removes the pet's photo, adoption requests and chats |
| Ban and unban | Admins only, with a reason. A banned member is logged out, cannot log in (they see the reason), their listings are hidden from everyone, and their waiting adoption requests are closed. Unbanning lets them back in and shows their listings again |
| See contact details | The owner sees the applicant's mobile number and address from the application; emails are shared only after approval. Visitors see the owner as first name and initial. |

Hidden listings stay in the database. Admins review them on the admin **Reports** page.

## How it uses Supabase

- **Database**: Express reads and writes the tables through [src/db/store.js](src/db/store.js) using
  the secret key. Row Level Security is on for every table with no policies, so the public key
  cannot read anything; all access goes through the API, which enforces the rules above.
- **Auth**: [src/services/accounts.js](src/services/accounts.js) creates accounts, checks passwords
  (stored hashed with bcrypt by Supabase), confirms emails, resets passwords and deletes accounts.
  A new account stays unconfirmed (Supabase refuses to log it in) until the member enters the
  code from [src/services/email-codes.js](src/services/email-codes.js).
  After logging in, the access and refresh tokens are kept in httpOnly cookies, and an expired
  access token is refreshed automatically. Each member's name, contact details and saved
  questionnaire answers are in the `profiles` table.
- **Storage**: photos uploaded in **Post a pet** go to the `pet-photos` bucket
  ([src/services/photos.js](src/services/photos.js)), and are deleted with their listing or account.
  The sample photos stay in `public/img/pets`.
  Before uploading, members move and resize the photo in the browser
  ([public/js/core/photo-editor.js](public/js/core/photo-editor.js)); a profile photo also has a
  confirm step that shows the current and the new photo.

## Features, mapped to the Statement of the Problem

| SOP | Where it is in the system |
|---|---|
| 1. Managing pets for adoption | **My Listings**: members post pets with photos, behaviour and health details, edit them, mark them adopted or remove them. |
| 2. Rule-based matching | **Find a Match** questionnaire → [src/services/rules-engine.js](src/services/rules-engine.js). Eligibility rules (E1 to E6) exclude unsuitable pets; compatibility rules (C1 to C12) add or subtract points from a base score of 50. Every result lists the rules that fired, and a member's own listings are never recommended to them. All rules are shown on the **How It Works** page. |
| 3. Streamlined applications | Members apply from a pet's profile; the rule-based score is attached to the application. The owner reviews it under **Adoption Requests** (with the applicant's questionnaire answers) and approves or declines; the applicant follows progress under **My Applications**. |
| 4. Tracking pet status and health | Every listing has a status (available or adopted) and a **health checklist** from rules H1 to H5 (healthy, vaccinated, dewormed, spayed or neutered, behaviour with children known), shown to adopters as "4/5" with each check listed. |

**Real-time updates**: open pages refresh their data on their own when a pet is posted, edited,
adopted or removed, or an adoption request is sent, withdrawn, approved or declined. For example,
an owner's **Adoption Requests** list shows a new request a few seconds after it is sent, without
reloading the page. Each open page checks `GET /api/live` every 4 seconds (paused while the tab
is hidden) and reloads only when something changed; an update waits while a dialog is open, so
nothing being typed is lost. See [public/js/core/live.js](public/js/core/live.js).

**Notifications**: the bell in the dashboard's top bar tells an owner when someone sends an
adoption request for one of their pets, and tells an applicant when their request is approved or
declined (including when the pet went to another applicant or found a home elsewhere). New ones
pop up as a toast within a few seconds; opening one marks it read and goes to the page where the
member can act on it. Each notification is also emailed, with a button to that page, unless the
member turned **Notification emails** off on their Profile page (on by default). Stored in
the `notifications` table; see [src/services/notifications.js](src/services/notifications.js) and
[public/js/core/notifications.js](public/js/core/notifications.js). Set `SITE_URL` to the public
address (for example `https://furever-found.onrender.com`) if the links in the emails should
point somewhere other than the address the request came in on.

**Messages (chat)**: every adoption request is also a conversation between the applicant and
the member who posted the pet, under **Messages** in the dashboard. It opens with the applicant's
reason for adopting, shows the pet and its status, and records what happens to the request
(approved, declined, withdrawn) as short update lines. Declined and withdrawn conversations become
read-only. The open conversation checks for new messages every 2 seconds. New messages show as
an unread count in the top bar (with a toast on other pages), one bell notification per
conversation until it is read, and one email per conversation if it is still unread 3 minutes
later (`MESSAGE_EMAIL_DELAY_SECONDS`; members can turn emails off on their Profile page).
Your messages show **Sent**, **Delivered** (the other person's open page received it) or **Seen**.
The ⋮ menu of a conversation can **ignore** the other person (their messages arrive without any
notification or unread count), **block** them (neither can message the other, and they cannot
request the member's pets), or **delete** the conversation: it disappears for that member and a
waiting request is cancelled (withdrawn by the applicant, declined by the owner). An approved
adoption cannot be deleted this way.
See [src/services/messages.js](src/services/messages.js) and
[public/js/pages/account/messages.js](public/js/pages/account/messages.js).

**Walkthrough**: a new member's first visit to the dashboard opens a short guided tour. It lights
up each part of the top bar in turn (Browse Pets, Find a Match, My Applications, My Listings,
Requests, Messages, the bell and the account menu) with a sentence on what it is for, and ends
with buttons to Find a Match or Browse Pets. Finishing or skipping it is saved on the account
(`profiles.tour_done_at`), so it does not come back on another device; **Take the tour** in the
account menu replays it. On phones the menu items are inside the menu button, so the tour points
there. See [public/js/core/tour.js](public/js/core/tour.js).

**System log records** (Chapter 3, Research Instrument): log ins, registrations, profile views,
searches and filters, matching runs, listings, applications, decisions and reports are recorded
in the `logs` table. View or export them in the Supabase dashboard (**Table Editor → logs →
Export to CSV**).

## Project structure

```
├── api/index.js              Vercel serverless function entry (wraps the Express app)
├── server.js                 Local development server (npm start / npm run dev)
├── vercel.json               Vercel config: routing, security headers, caching
│
├── src/                      Back end (Express REST API)
│   ├── app.js                Builds the Express app: middleware, API, pages
│   ├── config.js             All settings, read from environment variables
│   ├── routes/               One file per feature area
│   │   ├── pages.routes.js           The HTML pages, and who may open which
│   │   ├── index.js                  Mounts the API routers below under /api
│   │   ├── auth.routes.js            /api/auth: sign up, confirm email, log in/out, profile, password, reset, delete account
│   │   ├── public.routes.js          /api/stats, /api/rules
│   │   ├── pets.routes.js            /api/pets: browse, post and manage listings, report
│   │   ├── match.routes.js           /api/match: rule-based matching
│   │   ├── applications.routes.js    /api/applications: apply, track, withdraw; review requests
│   │   ├── reports.routes.js         /api/reports: members report other members
│   │   └── admin.routes.js           /api/admin: dashboard figures, reports, ban and unban (admins only)
│   ├── middleware/
│   │   ├── auth.js           Loads the logged-in member; login guards for the API and dashboard
│   │   ├── upload.js         Pet photo upload (type and size checks)
│   │   └── errors.js         404 and error responses
│   ├── services/             Business logic
│   │   ├── rules-engine.js   Rule-based matching and health checklist (IF THEN rules)
│   │   ├── listings.js       What other members may see of a listing and its owner
│   │   ├── moderation.js     Admin decisions: banning (and what it closes), hiding and removing listings
│   │   ├── accounts.js       Accounts (Supabase Auth + profiles), email confirmation, password reset, deletion
│   │   ├── email-codes.js    6-digit email codes: create, check, expiry, tries, resend limit
│   │   ├── verification.js   Emails a confirmation or reset code
│   │   ├── mailer.js         Sends email over SMTP (printed in the terminal when SMTP is not set up)
│   │   ├── email-templates.js The confirmation and password reset emails
│   │   ├── session.js        Login sessions (Supabase tokens in httpOnly cookies)
│   │   ├── photos.js         Pet photos (Supabase Storage)
│   │   └── activity-log.js   System log records
│   ├── db/
│   │   ├── store.js          Database access (Supabase PostgreSQL)
│   │   ├── seed.js           Loads the sample data
│   │   └── seed-data.js      The sample members, pets and applications
│   └── lib/                  Small shared helpers
│       ├── supabase.js       Supabase clients
│       ├── validation.js     Input validation
│       ├── views.js          Renders pages from views/ (with shared partials)
│       ├── http-error.js     Error with an HTTP status
│       └── async-handler.js  Async route wrapper
│
├── views/                    HTML pages, sent by the server after the access check
│   ├── site/                 Public website: home, pets, pet, match, rules, rehome, login, register, verify-email, reset-password, 404
│   ├── account/              Member dashboard: dashboard, pets, pet, match, applications, listings, requests, rules, profile
│   ├── admin/                Admin dashboard: dashboard (figures and charts), reports, members
│   └── partials/             Shared pieces: page head, dashboard frame, pet filters, match questionnaire, rules
├── public/                   Static assets served by Vercel's CDN
│   ├── css/                  base.css (design tokens), components.css, layout.css, pages/*.css
│   ├── js/core/              Shared modules: api, dom, format, icons, ui, components, layout, links, validate
│   ├── js/pages/             One script per page (pages/account/* for the dashboard, pages/admin/* for the admin dashboard)
│   └── img/                  icons.svg (Lucide icon sprite), pets/ and site/ photos
│
├── database/
│   ├── schema.sql            PostgreSQL schema (run once in the Supabase SQL Editor)
│   └── upgrade-from-v1.sql   Clears the old shelter/admin tables before running schema.sql
├── scripts/                  seed.js (npm run seed), reset.js (npm run reset-data / clear-data), create-admin.js
└── tests/api.test.js         End-to-end feature test (npm test)
```

## Credits

Pet and site photos are from [Unsplash](https://unsplash.com) and used under the Unsplash License.
Icons are from [Lucide](https://lucide.dev) (ISC License).
