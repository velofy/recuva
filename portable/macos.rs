//! macOS: listing and opening disks.

use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::os::fd::AsRawFd;
use std::os::unix::fs::{FileExt, FileTypeExt, MetadataExt};
use std::process::Command;

#[derive(Clone, Debug, Default)]
pub struct Device {
    pub path: String,
    pub name: String,
    pub model: String,
    pub size: u64,
    pub kind: String,
    pub fs: String,
    pub mount: String,
    pub parent: String,
    pub removable: bool,
    pub ssd: bool,
    pub trim: bool,
}

unsafe extern "C" {
    fn ioctl(fd: i32, request: u64, ...) -> i32;
    fn geteuid() -> u32;
}

const DKIOCGETBLOCKSIZE: u64 = 0x4004_6418;
const DKIOCGETBLOCKCOUNT: u64 = 0x4008_6419;

/// The text between `<key>name</key>` and the value's end, in a property list that
/// `diskutil` wrote. Its layout is flat enough for that.
fn value(plist: &str, name: &str) -> String {
    let mark = format!("<key>{}</key>", name);
    let Some(at) = plist.find(&mark) else { return String::new() };
    let rest = plist[at + mark.len()..].trim_start();
    if rest.starts_with("<true/>") {
        return "true".into();
    }
    if rest.starts_with("<false/>") {
        return "false".into();
    }
    let Some(open) = rest.find('>') else { return String::new() };
    let Some(close) = rest.find("</") else { return String::new() };
    if close <= open {
        return String::new();
    }
    rest[open + 1..close].replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
}

fn diskutil(args: &[&str]) -> String {
    match Command::new("/usr/sbin/diskutil").args(args).output() {
        Ok(o) => String::from_utf8_lossy(&o.stdout).into_owned(),
        Err(_) => String::new(),
    }
}

pub fn devices() -> Vec<Device> {
    let list = diskutil(&["list", "-plist"]);
    let mut names = Vec::new();
    if let Some(at) = list.find("<key>AllDisks</key>") {
        let rest = &list[at..];
        let end = rest.find("</array>").unwrap_or(rest.len());
        for part in rest[..end].split("<string>").skip(1) {
            if let Some(stop) = part.find('<') {
                names.push(part[..stop].to_string());
            }
        }
    }
    let threads: Vec<_> = names
        .into_iter()
        .map(|name| {
            std::thread::spawn(move || {
                let info = diskutil(&["info", "-plist", &name]);
                let whole = value(&info, "WholeDisk") == "true";
                let ssd = value(&info, "SolidState") == "true";
                let parent = value(&info, "ParentWholeDisk");
                // macOS shows an APFS container as a disk of its own. It is on a partition.
                let store = if whole { value(&info, "APFSPhysicalStore") } else { String::new() };
                Device {
                    path: format!("/dev/r{}", name),
                    name: match value(&info, "VolumeName") {
                        n if n.is_empty() => name.clone(),
                        n => n,
                    },
                    model: value(&info, "MediaName"),
                    size: value(&info, "Size").parse().unwrap_or(0),
                    kind: match (whole, store.is_empty()) {
                        (true, true) => "disk".into(),
                        (true, false) => "container".into(),
                        _ => "partition".into(),
                    },
                    fs: if store.is_empty() { value(&info, "FilesystemName") } else { "APFS".into() },
                    mount: value(&info, "MountPoint"),
                    parent: match (whole, store.is_empty(), parent.is_empty()) {
                        (true, false, _) => format!("/dev/r{store}"),
                        (false, _, false) => format!("/dev/r{parent}"),
                        _ => String::new(),
                    },
                    removable: value(&info, "RemovableMediaOrExternalDevice") == "true"
                        || value(&info, "Internal") == "false",
                    ssd,
                    trim: ssd && value(&info, "Internal") == "true",
                }
            })
        })
        .collect();
    let mut out: Vec<Device> = threads.into_iter().filter_map(|t| t.join().ok()).collect();
    out.retain(|d| d.size > 0);
    out
}

pub fn open(path: &str) -> Result<(File, u64, u32), String> {
    let mut file = File::open(path).map_err(|e| {
        if e.kind() == std::io::ErrorKind::PermissionDenied && path.starts_with("/dev/") {
            format!("can't open {path}: {e}. {}", elevation_hint())
        } else {
            format!("can't open {path}: {e}")
        }
    })?;
    let kind = file.metadata().map_err(|e| e.to_string())?.file_type();
    if kind.is_block_device() || kind.is_char_device() {
        let mut sector = 0u32;
        let mut count = 0u64;
        // SAFETY: each request writes one integer of the size that its number encodes.
        let ok = unsafe {
            ioctl(file.as_raw_fd(), DKIOCGETBLOCKSIZE, &mut sector as *mut u32) == 0
                && ioctl(file.as_raw_fd(), DKIOCGETBLOCKCOUNT, &mut count as *mut u64) == 0
        };
        if !ok {
            return Err(format!("can't find the size of {path}: {}", std::io::Error::last_os_error()));
        }
        return Ok((file, count * sector as u64, sector));
    }
    let size = file.seek(SeekFrom::End(0)).map_err(|e| e.to_string())?;
    Ok((file, size, 512))
}

pub fn read_at(file: &File, off: u64, buf: &mut [u8]) -> Result<usize, String> {
    file.read_at(buf, off).map_err(|e| e.to_string())
}

/// The physical disk that a `/dev` node is on, through any APFS container.
fn physical(node: &str) -> String {
    let info = diskutil(&["info", "-plist", node.trim_start_matches("/dev/").trim_start_matches('r')]);
    let stores = info.find("<key>APFSPhysicalStores</key>").map(|at| value(&info[at..], "APFSPhysicalStore"));
    match stores {
        Some(store) if !store.is_empty() => {
            let info = diskutil(&["info", "-plist", &store]);
            value(&info, "ParentWholeDisk")
        }
        _ => value(&info, "ParentWholeDisk"),
    }
}

pub fn on_source(dir: &str, source: &str) -> bool {
    if !source.starts_with("/dev/") {
        return false;
    }
    let Ok(out) = Command::new("/bin/df").args(["-P", dir]).output() else { return false };
    let text = String::from_utf8_lossy(&out.stdout).into_owned();
    let node = text.lines().nth(1).and_then(|l| l.split_whitespace().next()).unwrap_or("").to_string();
    if !node.starts_with("/dev/") {
        return false;
    }
    let (a, b) = (physical(&node), physical(source));
    !a.is_empty() && a == b
}

pub fn elevated() -> bool {
    // SAFETY: it takes nothing and can't fail.
    unsafe { geteuid() == 0 }
}

pub fn elevation_hint() -> &'static str {
    "Run it with sudo, and give your terminal Full Disk Access in System Settings > Privacy & Security."
}

pub fn open_url(url: &str) -> bool {
    // As root, open it in the browser of the user who called sudo.
    let user = std::env::var("SUDO_UID").ok().filter(|u| !u.is_empty() && u.bytes().all(|b| b.is_ascii_digit()));
    let status = match (elevated(), user) {
        (true, Some(uid)) => Command::new("/bin/launchctl").args(["asuser", &uid, "/usr/bin/open", url]).status(),
        _ => Command::new("/usr/bin/open").arg(url).status(),
    };
    status.map(|s| s.success()).unwrap_or(false)
}

pub fn home() -> String {
    if let (true, Ok(user)) = (elevated(), std::env::var("SUDO_USER")) {
        let dir = format!("/Users/{user}");
        if fs::metadata(&dir).map(|m| m.uid() != 0).unwrap_or(false) {
            return dir;
        }
    }
    std::env::var("HOME").unwrap_or_else(|_| "/".into())
}

pub fn system() -> &'static str {
    "macos"
}

pub fn set_modified(file: &File, secs: i64) {
    if secs > 0 {
        let _ = file.set_modified(std::time::UNIX_EPOCH + std::time::Duration::from_secs(secs as u64));
    }
}

pub fn random_bytes(buf: &mut [u8]) -> bool {
    File::open("/dev/urandom").and_then(|mut f| f.read_exact(buf)).is_ok()
}

pub fn hand_over(path: &str) {
    let uid = std::env::var("SUDO_UID").ok().and_then(|x| x.parse().ok());
    if let (true, Some(uid)) = (elevated(), uid) {
        // The group stays, since a new file has its folder's.
        let _ = std::os::unix::fs::lchown(path, Some(uid), None);
    }
}
