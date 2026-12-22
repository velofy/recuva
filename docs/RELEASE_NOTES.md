Made for hard disks, where the first versions could read for hours before they showed a single photo.

- **Files appear while the disk is being read.** Until now they were rebuilt only after the last sector. You can look at them
  and copy them while the scan runs.
- **Hard disks are read in one straight pass.** Twelve readers made the head jump from place to place. SSDs still get many.
- **Damaged areas no longer hold up a scan.** Recuva leaps over them, reads the healthy parts, and comes back at the end.
- **Files that aren't deleted are offered.** On a disk that doesn't open any more, those are the ones you want. Recuva said
  that it had found nothing.
- A rebuilt file now takes its name and folder when an old record of it turns up.

If an older version is still scanning a hard disk, stop it and start again with this one.

**Files:** `recuva-macos-app.zip`, `recuva-windows-x64.zip`, `recuva-linux-app-amd64.deb`, `recuva-android.apk`, and the command
line for each system. Nothing is signed with a paid certificate yet, so each system warns on the first start, and Android
asks you to uninstall 0.2.0 first. Don't install Recuva on the disk that you want files back from.

The hard disk changes were tested on disk images with simulated damage. If a disk makes noises, stop, and ask a
recovery lab.
