# Usage counter – one-time setup (about 3 minutes)

The app now silently reports one small event each time it is launched. Nothing is shown on screen.
A Google Sheet cannot be written to directly from a desktop app using only its share link, so the
data goes through a tiny Google Apps Script "receiver" that you own and that writes into your sheet.

## 1. Create the receiver
1. Open the spreadsheet: https://docs.google.com/spreadsheets/d/1dkC60BYhE72Bh7RcGUTaOacNgSXTozxiMBUPFKXynrQ/edit
2. Menu **Extensions → Apps Script**.
3. Delete the sample code, paste the full contents of `desktop/google-apps-script/Code.gs`, click **Save**.
4. (Optional) choose the function **setup** in the toolbar and click **Run** once; approve the permission
   prompt. This creates the "Usage Log", "Users" and "Summary" sheets.
5. **Deploy → New deployment → ⚙ Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
   - Click **Deploy**, approve permissions, and copy the **Web app URL** (ends in `/exec`).

## 2. Put the URL in the app
Edit `desktop/tracking-config.json`:

```json
{
  "endpoint": "https://script.google.com/macros/s/AKfycbxUjL1dLJXx7oT5-LzPTk2aaEtQEvp2lU5rhajTwmA/dev",
  "token": ""
}
```
(Optional) set `SHARED_TOKEN` in Code.gs and the same text as `"token"` here to reject random posts.

## 3. Rebuild
Run `BUILD-EXE.bat` as before. Until `endpoint` is filled in, the counter does nothing.

## Updating an existing deployment (District / Mandal / Village tracking)
The `/exec` URL keeps running the OLD code until you publish a new version:
1. Paste the new `Code.gs` over the old one and **Save**.
2. Run the function **setup** once (adds the new columns and the "Villages" sheet).
3. **Deploy -> Manage deployments -> pencil icon -> Version: New version -> Deploy.**
   (The `/dev` "Test deployment" URL always runs the latest code but only works for you while signed in;
   the app must use the `/exec` URL.)
4. Rebuild the EXE. Each time someone clicks **Run Reconciliation Audit** with District / Mandal / Village
   filled in, one "audit" row is added.

## What you will see in the sheet
- **Summary** – Unique users (installs), Total launches, Active in last 30 days
- **Users** – one row per anonymous install: first seen, last seen, version, launch count
- **Usage Log** – one row per launch and one row per audit run (District, Mandal, Village columns)
- **Villages** – one row per District + Mandal + Village audited: first/last audited, audit count
- **Users** also shows each install's last District / Mandal / Village

## What is (and is not) collected
Collected: a random anonymous install ID (stored in the user's app-data folder), session ID, event name
("launch"), app version, "win32", Windows build number, time.
Also collected on each audit run: the District, Mandal and Village names the user typed in.
Not collected: name, username, computer name, IP address (the sheet does not record it), files, or any
land records / audit results.
"Persons" = distinct install IDs, so one person on two PCs counts twice, and a reinstall that wipes the
app-data folder counts as a new person.
If the PC is offline, events are kept (max 200) and sent on the next launch.
It is good practice to tell users that anonymous launch counts are collected.


## v6 additions
- **Username:** on the very first start after installation the app shows a window that asks for a username
  (required, 2-40 characters; the app will not open without it). It is saved in the user's app-data folder and
  sent with every event ("Username" column in Usage Log, Users and Villages). Users can change it under
  **Settings -> Change Username**.
- **District / Mandal / Village** are sent when **Run Reconciliation Audit** is clicked.
- **Check that it works:** in the app choose **Settings -> Check Usage Tracking**. It sends a test row and tells you
  whether your Google Apps Script is the new version. If it says "OLD version", paste the new Code.gs and use
  Deploy -> Manage deployments -> Edit -> New version -> Deploy (the /exec URL does not update by itself).
