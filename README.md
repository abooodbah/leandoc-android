# LeanDoc for Android

A read-only viewer for Word documents (.docx, .dotx, .docm, .dotm) and
OpenDocument text files (.odt) on Android. It is the Android companion to the
desktop app at https://github.com/abooodbah/leandoc and shows documents with
the same reader page, equations included. The interface is in English,
Simplified Chinese, Japanese and Russian.

Work in progress. On Google Play it is in a closed test and not yet public.

## Try it (closed test)

LeanDoc for Android is in a closed test on Google Play before its public release.
To try it, follow the steps below or on the [LeanDoc for Android site](https://abooodbah.github.io/leandoc-android/):

1. Join the [Lean Apps testers group](https://groups.google.com/g/lean-apps-testers) with the Google account you use
   on your phone.
2. On your phone, open the [LeanDoc tester page](https://play.google.com/apps/testing/io.github.abooodbah.leandoc), tap
   **Become a tester**, then install LeanDoc from Google Play.

If the tester page says the app is not available yet, Google is still reviewing
the test; try again a day later. Google asks testers to keep the app installed
for 14 days. The APK is also attached to each
[Android release](https://github.com/abooodbah/leandoc-android/releases).

What changed in each version is in [CHANGELOG.md](CHANGELOG.md), and the
notes of each release from 0.3.0 on are in [docs/releases/](docs/releases/).
The current version is 0.5.0.

## Checking a download

Each file on a release page has a `.sha256` file beside it. Releases from
0.3.0 on also carry a build provenance attestation for the APK and the
bundle: a record, signed through GitHub, that the file was built by this
repository's release workflow from the tagged source. To check a
downloaded file with the GitHub CLI:

```sh
gh attestation verify <file> --repo abooodbah/leandoc-android
```

This shows where a file was built. It is not code signing: Android checks
the APK's own signature when it installs it, as before.

## Building

You need JDK 17 and the Android SDK (platform 36). Then:

```sh
./gradlew lint testDebugUnitTest assembleRelease bundleRelease
```

Instrumented tests need a running emulator or a connected device:

```sh
./gradlew connectedDebugAndroidTest
```

CI runs all of these on every pull request, with the instrumented tests on
API 26 and API 34 emulators.

## Privacy

The app requests no permissions, including no network permission. Files are
read with the access the opening app grants and are never changed. Macros
are never run. LeanDoc keeps two things in its own storage: your settings,
and where you stopped in each of the last 1,000 documents. A place is a
paragraph number, a character number and a short hash of that paragraph, kept
under a hash of the document's part list and one of its file name; no name or
text is in it. **Forget all reading positions** in the settings sheet removes
the places, and uninstalling removes both. The settings sheet's two links, "Source and issues" (this
repository) and "Other Lean apps", open in another app such as the browser;
nothing loads inside LeanDoc.

## Signing for Google Play

Release APKs attached to GitHub releases are signed with the maintainer's
release key, which stays the same from version to version. A local release
build without a key comes out unsigned. Google Play needs a bundle signed with
your own upload key. The
key stays on your computer: never commit it, and never put its password in
this repository. `.gitignore` already excludes `*.jks`, `*.keystore` and
`keystore.properties`.

1. Create the upload key once. `keytool` comes with the JDK:

   ```sh
   keytool -genkeypair -v -keystore ~/keys/leandoc-upload.jks \
     -alias upload -keyalg RSA -keysize 4096 -validity 10000
   ```

   Keep a backup of the file and its password somewhere safe. If you lose it,
   Google can reset the upload key, but that takes a support request.

2. Tell Gradle where it is. Create `keystore.properties` in the repository
   root (it is ignored by git):

   ```properties
   storeFile=/home/you/keys/leandoc-upload.jks
   storePassword=...
   keyAlias=upload
   keyPassword=...
   ```

3. Build the signed bundle:

   ```sh
   ./gradlew :app:bundleRelease
   ```

   The file is `app/build/outputs/bundle/release/app-release.aab`.

4. In Play Console, create the app, accept Play App Signing, and upload that
   bundle. Google keeps the app signing key; your key only proves uploads come
   from you.

The bundle attached to a GitHub release is signed with the release key, not
with your upload key, so build the one for Play yourself as above.

## Store listing

`store/` holds what Play Console asks for: the short and full
descriptions, the data safety and content rating answers, the closed-test
plan (`store/closed-test.md`), and light and dark screenshots taken on an
emulator by the `screenshots` CI job (`scripts/screenshots.sh`).
