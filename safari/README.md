# Stylus for Safari on Mac

Safari only installs extensions that come inside a Mac app, so this folder has a tiny app that
contains the regular Stylus code built with `pnpm build-safari`.
Requires macOS 14 and Safari 18.4 or newer.

## Build it on your Mac

A free Apple account is enough. No capability used here needs a paid membership.

1. In Xcode, open Settings → Accounts and add your Apple account.
2. Create `safari/Config/Local.xcconfig`, which git ignores:

   ```
   DEVELOPMENT_TEAM = ABCDE12345
   APP_BUNDLE_ID = com.example.stylus-safari
   ```

   Pick any unique bundle ID. To find the team ID, open the "Apple Development" certificate in
   Keychain Access: it's the Organizational Unit. Alternatively, choose the team
   under Signing & Capabilities for both targets in Xcode.
3. Build the extension, then open the project and run it:

   ```
   pnpm install
   pnpm build-safari
   open safari/Stylus.xcodeproj
   ```

4. In the app, click "Open Safari Extension Settings", enable Stylus,
   and choose "Always Allow on Every Website".

After changing the code, run `pnpm build-safari` and build the app again.

## Signing

| Certificate | Account | What to expect |
|---|---|---|
| Apple Development | free or paid | Meant for your own Macs. A downloaded copy isn't notarized, so macOS blocks it until you run `xattr -dr com.apple.quarantine /Applications/Stylus.app`. Expires after a year. |
| Developer ID Application | paid | Can be notarized, so it opens normally on any Mac. |
| none (ad hoc) | none | Works only while "Allow unsigned extensions" is on in Safari's Developer settings, which Safari turns off each time it quits. |

`safari/build.sh` builds a zip with the app. It signs with the certificate in `SIGN_IDENTITY`:

```
SIGN_IDENTITY="Apple Development" safari/build.sh
```

### Release workflow

Run `safari-release` in the Actions tab. It signs with whichever certificate is in the secrets:

| Secret | Value |
|---|---|
| `SAFARI_CERTIFICATE_P12` | The certificate exported from Keychain Access as .p12, then `base64 -i cert.p12 \| pbcopy` |
| `SAFARI_CERTIFICATE_PASSWORD` | The password you chose when exporting |
| `SAFARI_NOTARY_KEY` | Optional, paid accounts with Developer ID only: the text of an App Store Connect API key (.p8) |
| `SAFARI_NOTARY_KEY_ID`, `SAFARI_NOTARY_ISSUER_ID` | Optional, the IDs shown next to that key |

A signed app contains the name of its certificate: an Apple Development one usually shows the email or name
of the Apple account, a Developer ID one shows the legal name. In a public repository anyone can
download the app from a release or from the workflow run and see that.

To create the certificate, open Xcode → Settings → Accounts → Manage Certificates and click +.
To use another bundle ID, set the repository variable `SAFARI_BUNDLE_ID`.

## Differences from other browsers

* No instant injection and no CSP patching, because Safari can't change response headers.
  If a page's CSP forbids inline styles, Stylus switches to `adoptedStyleSheets`, where `@import` is ignored.
  Images and fonts that the CSP forbids stay blocked.
* No side panel.
* Hotkeys can't be changed inside Stylus. Safari 26 and newer has its own setting for that.
* Sync works only with WebDAV and GitHub-compatible servers. Dropbox, Google Drive, OneDrive,
  and publishing to userstyles.world need a sign-in flow that isn't implemented yet.
* `.user.css` links are recognized by their address and contents after the page has loaded,
  so its text may be visible for a moment.

## Test

`node safari/test/e2e.mjs` loads the built extension in Safari and checks the main features.
Run `sudo safaridriver --enable` once first, and allow Accessibility for your terminal in
System Settings, because the test has to click "Always Allow" when Safari asks about site access.
