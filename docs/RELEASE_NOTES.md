Recuva is now an app with its own window on every system, and it runs on Android.

**New**

- **Windows:** `Recuva App.exe` in `recuva-windows-x64.zip`. It no longer needs a browser.
- **Linux:** `recuva-linux-app-amd64.deb` for Ubuntu 22.04, Debian 12 and later. The engine inside is the one that Rattle
  proved memory safe.
- **Android 10 and later:** `recuva-android.apk`. It restores photos, videos and other files from the phone's hidden
  trash, and scans disk images. On a rooted phone it also scans memory cards and USB drives.
- A layout for phones and narrow windows

**macOS** keeps its app: `recuva-macos-app.zip`. The command line files are there as before. Check what you take against
`SHA256SUMS`.

**Good to know**

- Nothing is signed with a paid certificate yet, so each system warns on the first start. The README says how to go on.
- This APK has a key of its own. The next version may ask you to uninstall this one first.
- Without root, Android lets no app read a card or the phone's storage directly. Use a computer for cards.
- The apps were started and photographed on test machines, and Android on an emulator. They haven't been tried on
  many real disks. If a file matters, copy the disk to an image first.
- Don't install Recuva on the disk that you want files back from. It can't bring back overwritten blocks, or what an SSD
  dropped after TRIM.
