# Notespace for Android: plan and to-do

A phone app that opens from the phone, works offline, and keeps each person's notes in their own Google Drive. No server, no MongoDB.

Marks: `[ ]` to do · `[~]` built and tested in a browser on the PC, not yet on the phone · `[x]` done and checked · `[!]` waiting (reason beside it)

## Decisions (29 December 2026)

| Topic | Decision |
|---|---|
| Sign-in | Google, needed the first time and on a new phone |
| Daily opening | Fingerprint, or the phone's own PIN. No authenticator app |
| Normal notes | Come back with the Google account alone |
| Vault | Also needs the master password (or recovery key). Neither is ever stored |
| Storage | Phone first, then the app's hidden folder in the user's Google Drive |
| Left out | Sharing, AI solve, website, Windows. Sharing a note = exporting a file |
| Old data | Stays on the old website. The new app starts empty |

## Rules

1. An item is ticked only after it was tested. Tests never touch a real account's notes.
2. The old project and its backup are not changed. Deleting anything there needs the owner's yes.
3. The Android emulator is not used on this computer. Real tests run on the owner's phone.
4. Pushing, publishing and store releases need the owner's yes.

## 0. Backup

- [x] Old code committed (`62fdabd`)
- [x] Full copy in `~/Projects/Notes-app-backup-2026-12-29`, 758 files compared by checksum
- [ ] Owner: copy that folder and `~/.config/notespace-signing` to a USB drive or another private place

## 1. Google sign-in and Drive

- [x] New project, test app builds, signed with the app's key
- [x] Code for sign-in, renewing access, saving and reading a file
- [x] Tests against a stand-in for Drive
- [x] Google Cloud set up: project `notespace-519206`, Drive API, test user, `drive.appdata` (non-sensitive), Android client
- [x] On the phone: sign in, then Settings, Test Google Drive

| Case | Must happen |
|---|---|
| Person cancels, or refuses Drive access | Clear message, can try again |
| No internet at first sign-in | Says so, can try again |
| Google access expired | Renewed without asking |
| Person removed the app's access in Google | Asked to sign in again; notes on the phone stay |
| Reinstall | Test note comes back |

## 2. App lock

- [ ] Fingerprint or phone PIN at opening; at once, 1, 5 or 15 minutes (on the phone: asks after a restart, fingerprint opens it; the waiting times are not tested)
- [ ] Setting to turn it on and off (built, not tested on the phone)

| Case | Must happen |
|---|---|
| Airplane mode | Opens |
| Cancelled or wrong finger | Stays locked, can try again or use the PIN |
| Phone has no screen lock | App says so and opens without a lock |

## 3. Notes on the phone

- [~] Phone storage, with a waiting list of unsent changes
- [~] Simple notes: list, create, open, rename, delete
- [~] Sections: pages, sub-pages, move, reorder, rename, delete
- [~] Editor, autosave, search, dark and light
- [x] Back button

| Case | Must happen |
|---|---|
| Type and close at once | Nothing is lost |
| Open a note without changing it | Its date stays the same |
| Delete a page with sub-pages | Asks first, then removes all of them |
| Two Google accounts on one phone | Never see each other's notes |

## 4. Images, drawing, export

- [~] Images, kept on the phone. On the phone the camera and gallery open; adding a real photo is not tested
- [x] Drawing, also on the phone: create, edit, preview, delete
- [~] Export PDF, DOC, Markdown, TXT. On the phone all four reach the share sheet. DOC (RTF inside) opens in LibreOffice; Word itself not tested

| Case | Must happen |
|---|---|
| Offline | All of it works |
| Large photo | Made smaller first |
| No permission for the camera | Clear message, note stays as it was |

## 5. Drive sync

- [x] Remove the "Test Google Drive" button
- [x] Send changes in order; fetch what changed elsewhere
- [x] Images and drawings
- [x] Deletions remembered, so other devices remove them too
- [x] Offline bar, waiting count, last sync, Sync now
- [~] Conflict screen: keep mine, keep online, keep both, part by part
- [~] Sign out: warns about unsent changes, then clears the phone

| Case | Must happen |
|---|---|
| Internet cut in the middle | No loss, no duplicates |
| Same note changed on two devices | Merged when safe, otherwise the person chooses |
| Both send in the same second | Neither version is lost |
| Deleted here, changed there | The change is kept |
| Drive is full | Notes stay on the phone, clear message, tries again |
| New phone or reinstall | Everything comes back |

All cases above are tested on the PC with a stand-in for Google Drive (`tests/sync.test.js`, `tests/stress.test.js`).
On the phone with the real Google Drive: sending, pictures, a change from another phone (written into Drive by a script), offline, joining, choosing with keep both, deleting.
Signing out and in again on 2026-12-29: 1 note, 2 drawings and 3 pictures came back, all the same as before.
Not yet with the real Google Drive: two real phones, full storage.

Known limits: pictures no note uses any more stay in Drive; the version not chosen is deleted.

## 6. Vault

Checked on the computer with a stand-in for Google Drive and the fingerprint:

- [x] Set up: master password, recovery key, fingerprint
- [x] Items, categories, favourites, generator, health page, trash
- [x] Encrypted backup and import
- [x] Encrypted items in Drive; no readable password in Drive or in the app's storage
- [x] Changes from several phones: random runs, no password lost
- [x] Focused security review by Claude of the Vault code (not a full audit, no outside expert)

Still to check on the phone with the real Google Drive:

- [x] Set-up, and the Vault asks for the fingerprint after leaving the app (30 December)
- [x] Drive holds the item and the keys only in locked form
- [x] Screenshots blocked, copied password cleared, Vault locks when the app is left, wrong master password refused
- [ ] Copied password cleared while another app is in front; lock after the idle time
- [ ] Every case below on the phone
- [ ] Update over the version already on the phone keeps the notes: 1 note, 1 drawing, 3 pictures are there; owner to confirm

Known: leaving the app locks the Vault, and an item that is being typed and not saved yet is lost then.

| Case | Must happen |
|---|---|
| Offline, or after a restart | Fingerprint opens it |
| Fingerprints on the phone changed | Master password once, then set up again |
| New phone | Google brings the locked Vault, master password opens it |
| Master password forgotten | Recovery key sets a new one |
| Both lost | Clear warning at set-up that nobody can recover it |

## 6b. To-Do (decided 30 December 2026)

The home screen has Notes (Simple Mode and Section Mode inside), Vault and To-Do, one below the other. Only notifications of this app: no SMS, WhatsApp or server.

| Topic | Decision |
|---|---|
| Task | Name, date, time, details, important or not. Any date up to the year 2100 |
| Repeat | Every day · chosen weekdays · every month or year on a date (4 January) or a weekday (first or last Monday of January). The 31st becomes the last day of a shorter month |
| Reminders | At the time, and before it: 5 minutes unless changed (10, 15, 30, 60 or none) |
| In the notification | Done, +10 min, Change time. The first two work without opening the app |
| Postpone | One time only, or every time for a repeating task. The old time stays visible, struck through |
| List | Overdue, today, tomorrow, within a week, a month, a year, later, done |
| Missed repeats | Only the last missed one shows as overdue, and it goes when the next one is due |
| Clock | Tasks keep the time on the wall: 7:00 stays 7:00 in another time zone |
| Two phones | Each day's tick is stored on its own, so both count. Otherwise the last change of a field wins |

Steps:

- [x] Dates and repeats (`src/lib/tasks.js`), with tests
- [x] Storage and Google Drive sync, also for a phone that already has the older version
- [x] Screens: list, new and edit, change time
- [x] Android: alarms, sound, buttons, after a restart (`Reminders.java`). Owner: reminders work on the phone (30 December)
- [x] Tests on the PC, test app builds
- [ ] Every case below on the phone

| Case | Must happen |
|---|---|
| App closed, or phone restarted and unlocked once | Notifies |
| Phone was off at the time | Notifies when it is on again, with the time it was |
| 3:30 PM postponed to 6:00 PM | Nothing more at 3:30; notifies at 5:55 and 6:00 |
| Done or +10 min tapped with the app closed | Counts, and shows in the app when it is opened |
| Notifications not allowed | The To-Do screen says so, with a button to allow them |
| Exact alarms not allowed | Still notifies, maybe late; the screen says so |
| Silent mode or Do Not Disturb | The phone decides about the sound |
| Signed out | No more reminders on this phone |
| Same account on two phones | Both notify |

Known: a tick made in a notification goes to Google Drive when the app is next opened. A phone not opened for a year is
asked to open Notespace, because reminders are prepared one year ahead (rarer tasks: their next time, however far).

## 7. Release

- [ ] Every table above run again on the phone
- [ ] Update over an older version keeps notes and unsent changes
- [ ] Google sign-in opened to everyone, not only test users
- [ ] Findings of the store guard reviewed with the owner
- [ ] Privacy policy: draft in PRIVACY.md, needs a contact address
- [ ] Signed release app (the store guard stops the build until the owner decides); install guide is in INSTALL.md

## 8. Clean up (owner says yes again)

- [ ] Backup folder copied somewhere outside this computer
- [ ] Delete `~/Projects/Notes-app`

## Later

Windows version, sharing, AI solve.

## Commands

```
npm test              builds the pages and runs every test in a browser on the PC
sh build-apk.sh       builds the Android test app: Notespace.apk
sh update-apk.sh      the same, but only if something changed since the last APK; runs by itself in every commit, and the new APK goes into it
```
