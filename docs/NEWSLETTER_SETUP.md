# Newsletter (Phase 1 and 2): setup and testing

No new packages. No database migration.

## Local `.env` (backend)
    FRONTEND_URL=http://localhost:3000
    # Leave EMAIL_USER / EMAIL_PASS unset to skip real sending. Links are printed in the terminal.
    # For real emails:
    # SMTP_HOST=...
    # SMTP_PORT=587
    # SMTP_SECURE=false
    # EMAIL_USER=...
    # EMAIL_PASS=...
    # EMAIL_FROM=hello@yourdomain.com
    # EMAIL_FROM_NAME=The Velvet Tails
    BACKEND_URL=http://localhost:5000

Frontend: `VITE_API_URL` must point to the backend (default `http://localhost:5000`).

## Production
- `NODE_ENV=production` (stops links being logged and turns rate limits on)
- `FRONTEND_URL` = your real store address
- SMTP settings as above, with SPF, DKIM and DMARC set up for your domain
- `JWT_ACCESS_SECRET` also signs the email links: changing it breaks links already sent
- Optional `RATE_LIMIT_NEWSLETTER` (default 10 requests per 15 minutes per IP)
- Deploy the backend first, then the frontend

## Test checklist
1. Logged out: subscribe, see "Check your inbox", open the CONFIRM link from the terminal, press Confirm.
2. Subscribe again with that email: "already subscribed".
3. Open the UNSUBSCRIBE link from the terminal, press Unsubscribe.
4. Under the box: Unsubscribe, enter a subscribed email, use the link sent.
5. Logged in: locked email, one click, then Unsubscribe from the box and from Account > Profile.
6. Admin > Newsletter: counts, search, filters, Resend, Unsubscribe, Delete, Export CSV.
7. Old signups: press "Ask them to confirm" (check the list for junk first).

## Good to know
- On/off switch: `FEATURES.newsletter` in the frontend `src/config/storeRules.js` hides the box.
  It does not switch off the API.
- Automated tests: `TEST_MONGO_URI=mongodb://127.0.0.1:27017/velvet_tails_test npm test -- newsletter`
  (the test database is wiped).
- Switching mail provider means changing SMTP_HOST, SMTP_PORT, EMAIL_USER, EMAIL_PASS, EMAIL_FROM and restarting.

## Gmail (current choice)
`SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, `SMTP_SECURE=false`, `EMAIL_PASS` = a Google App Password.

## Sending newsletters (Admin > Newsletter > Write / History)
- Limit: Store settings > Newsletter (default 300 per rolling 24 hours, 0 pauses). Test sends are not counted.
- The backend sends about 20 a minute and must be running. It continues after a restart.
- If the mail server refuses (limit, login, network), sending pauses and retries after 30 minutes.
- An email interrupted by a restart is marked failed rather than risk sending it twice.
- Run one backend instance: several could go slightly over the limit.
- `BACKEND_URL` (public in production) powers the inbox app's one-click unsubscribe.
- Image upload needs your existing Cloudinary settings.
- Bounces that arrive later in the Gmail inbox are not processed: delete those subscribers by hand.

### Test
1. Set the limit to 2 with three subscribers. Send a test to yourself first.
2. Send: History shows 2 sent, 1 remaining. Raise the limit: the last one goes within a minute.

## Drafts
- Saved automatically while writing, in the database. Admin > Newsletter > Drafts lists them.
- Drafts are shared by all admins. If two people edit the same one, the last save wins.
- Sending a draft removes it from Drafts.

## Write screen and History
- Formatting: bold, heading, list, link. Live preview (desktop / phone view); on tablet and phone use Edit / Preview.
- History: tap a title for counts, the email, recipients, "Use again" and "Retry failed".
- Pictures: up to 10 per newsletter (JPG, PNG or WebP). Banner (2:1, 3:1 or original), a group above the text
  (stacked, two, three, or one + two) and pictures inside the text. Large photos are shrunk before upload.
- Cropping is done by Cloudinary, so it needs your real Cloudinary settings. Keep: top, centre or bottom.
