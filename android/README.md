# Amir & Sara Android (test)
The existing RTL web UI is bundled into an Android WebView; receiving bank SMS, secure local configuration, background work, offline queue are implemented in Android Java. No third-party automation apps, no notification listener, no inbox-history read permission and no SMS sending permission.
- The browser/PWA uses the same ledger and UI but never mounts bank SMS settings. Only the trusted native bridge activates this module. The backend remains shared and no legacy connectors are revoked by this UI change.
- Connect the APK as a new device to the existing shared sheet (no new database).
- Settings → ثبت خودکار پیامک بانکی. Choose Blu/Saman and the existing source account; Saman uses the complete account number shown in SMS. Enter the verified bank sender or approve the first detected sender. Android asks once for RECEIVE_SMS. No copy/paste of connector keys is needed.
- The receiver accepts only new SMS with complete, supported transaction formats. Personal message text is discarded; only canonical required fields are submitted to the existing Apps Script. Sensitive login/OTP messages are rejected. Queue and bank-scoped credentials are encrypted via Android Keystore.
- Network constraints and exponential backoff handle temporary offline/server errors. If the device is force-stopped, the permission is restricted, or the message arrives during reset, Android may not deliver it. Review/rejected indicators are visible in settings. The server rejects stale or duplicate messages; historic SMS aren't imported. A sender filter is not cryptographic proof of a bank's identity.
- One active connector per bank per role is supported. Re-enabling rotates its previous key; other roles retain their independent keys. Disabling locally and on the server stops future intake.
- This is a separate sideload test package, not a Play Store release. A new APK built with a different debug signing key cannot update an old APK in place. Keep your synced data, and use only the trusted release download from the project's repository.
- Android 8 (API 26) or newer, recent Android System WebView. Some installers may restrict RECEIVE_SMS; the app cannot bypass that restriction.
## Build
Requires JDK 17, Android SDK 35, Gradle 8.9.
```sh
cd android
gradle :app:testDebugUnitTest :app:assembleDebug
```
CI builds, tests, verifies the APK signature and uploads a test prerelease if the workflow is allowed to create releases. No private signing credentials or user financial data are committed. The initial test APK uses the same web UI, but file exports are available through the web version rather than the native SMS bridge. The bridge is restricted to local APK assets; the reserved AndroidX host cannot fall back to network, and only the existing Apps Script endpoint is allowed for API traffic.
