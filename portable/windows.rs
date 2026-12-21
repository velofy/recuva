//! Windows: listing and opening disks.

use std::ffi::c_void;
use std::fs::File;
use std::os::windows::fs::{FileExt, OpenOptionsExt};
use std::os::windows::io::AsRawHandle;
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

#[link(name = "kernel32")]
unsafe extern "system" {
    fn DeviceIoControl(
        device: *mut c_void, code: u32, input: *const c_void, input_len: u32, output: *mut c_void, output_len: u32,
        returned: *mut u32, overlapped: *mut c_void,
    ) -> i32;
    fn GetLogicalDrives() -> u32;
    fn GetDriveTypeW(root: *const u16) -> u32;
    fn GetVolumeInformationW(
        root: *const u16, name: *mut u16, name_len: u32, serial: *mut u32, component: *mut u32, flags: *mut u32,
        fs: *mut u16, fs_len: u32,
    ) -> i32;
}

#[link(name = "shell32")]
unsafe extern "system" {
    fn IsUserAnAdmin() -> i32;
}

#[link(name = "bcrypt")]
unsafe extern "system" {
    fn BCryptGenRandom(algorithm: *mut c_void, buffer: *mut u8, len: u32, flags: u32) -> i32;
}

const BCRYPT_USE_SYSTEM_PREFERRED_RNG: u32 = 2;
const IOCTL_DISK_GET_DRIVE_GEOMETRY_EX: u32 = 0x0007_00A0;
const IOCTL_DISK_GET_LENGTH_INFO: u32 = 0x0007_405C;
const IOCTL_STORAGE_QUERY_PROPERTY: u32 = 0x002D_1400;
const IOCTL_STORAGE_GET_DEVICE_NUMBER: u32 = 0x002D_1080;
const SHARE_ALL: u32 = 7;

fn control(file: &File, code: u32, input: &[u8], output: &mut [u8]) -> Option<usize> {
    let mut n = 0u32;
    // SAFETY: both buffers are live for the call, and their real lengths are passed.
    let ok = unsafe {
        DeviceIoControl(
            file.as_raw_handle() as *mut c_void, code, input.as_ptr() as *const c_void, input.len() as u32,
            output.as_mut_ptr() as *mut c_void, output.len() as u32, &mut n, std::ptr::null_mut(),
        )
    };
    if ok != 0 { Some(n as usize) } else { None }
}

fn le32(b: &[u8], o: usize) -> u32 {
    u32::from_le_bytes(b[o..o + 4].try_into().unwrap())
}

fn le64(b: &[u8], o: usize) -> u64 {
    u64::from_le_bytes(b[o..o + 8].try_into().unwrap())
}

/// Opens with no access, which is enough to ask about a device without being an administrator.
fn query(path: &str) -> Option<File> {
    std::fs::OpenOptions::new().access_mode(0).share_mode(SHARE_ALL).open(path).ok()
}

/// Asks a storage property that has a yes or no answer at byte 8.
fn flag(file: &File, property: u32) -> Option<bool> {
    let mut input = [0u8; 12];
    input[..4].copy_from_slice(&property.to_le_bytes());
    let mut out = [0u8; 16];
    control(file, IOCTL_STORAGE_QUERY_PROPERTY, &input, &mut out).filter(|n| *n >= 9).map(|_| out[8] != 0)
}

fn model(file: &File) -> (String, bool) {
    let input = [0u8; 12];
    let mut out = [0u8; 1024];
    if control(file, IOCTL_STORAGE_QUERY_PROPERTY, &input, &mut out).is_none() {
        return (String::new(), false);
    }
    let removable = out[10] != 0;
    let text = |at: u32| {
        let at = at as usize;
        if at == 0 || at >= out.len() {
            return String::new();
        }
        let end = out[at..].iter().position(|x| *x == 0).map(|n| at + n).unwrap_or(out.len());
        String::from_utf8_lossy(&out[at..end]).trim().to_string()
    };
    let (vendor, product) = (text(le32(&out, 12)), text(le32(&out, 16)));
    (format!("{vendor} {product}").trim().to_string(), removable)
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain([0]).collect()
}

fn unwide(b: &[u16]) -> String {
    let end = b.iter().position(|x| *x == 0).unwrap_or(b.len());
    String::from_utf16_lossy(&b[..end])
}

pub fn devices() -> Vec<Device> {
    let mut out = Vec::new();
    for i in 0..64 {
        let path = format!("\\\\.\\PhysicalDrive{i}");
        let Some(file) = query(&path) else { continue };
        let mut geometry = [0u8; 256];
        if control(&file, IOCTL_DISK_GET_DRIVE_GEOMETRY_EX, &[], &mut geometry).is_none() {
            continue;
        }
        let (model, removable) = model(&file);
        out.push(Device {
            path,
            name: format!("Disk {i}"),
            model,
            size: le64(&geometry, 24),
            kind: "disk".into(),
            removable,
            // StorageDeviceSeekPenaltyProperty and StorageDeviceTrimProperty.
            ssd: flag(&file, 7) == Some(false),
            trim: flag(&file, 8) == Some(true),
            ..Device::default()
        });
    }
    // SAFETY: it takes nothing.
    let mask = unsafe { GetLogicalDrives() };
    for i in 0..26u8 {
        if mask & (1 << i) == 0 {
            continue;
        }
        let letter = (b'A' + i) as char;
        let root = wide(&format!("{letter}:\\"));
        // SAFETY: `root` ends in a zero.
        let kind = unsafe { GetDriveTypeW(root.as_ptr()) };
        if kind != 2 && kind != 3 {
            continue;
        }
        let path = format!("\\\\.\\{letter}:");
        let Some(file) = query(&path) else { continue };
        let mut geometry = [0u8; 256];
        let mut number = [0u8; 12];
        let has_number = control(&file, IOCTL_STORAGE_GET_DEVICE_NUMBER, &[], &mut number).is_some();
        let mut size = 0;
        if control(&file, IOCTL_DISK_GET_LENGTH_INFO, &[], &mut geometry).is_some() {
            size = le64(&geometry, 0);
        } else if control(&file, IOCTL_DISK_GET_DRIVE_GEOMETRY_EX, &[], &mut geometry).is_some() {
            size = le64(&geometry, 24);
        }
        let mut name = [0u16; 261];
        let mut fs = [0u16; 261];
        // SAFETY: the buffers are live, and their lengths are passed in characters.
        unsafe {
            GetVolumeInformationW(
                root.as_ptr(), name.as_mut_ptr(), 260, std::ptr::null_mut(), std::ptr::null_mut(),
                std::ptr::null_mut(), fs.as_mut_ptr(), 260,
            );
        }
        let label = unwide(&name);
        out.push(Device {
            path,
            name: if label.is_empty() { format!("{letter}:") } else { format!("{label} ({letter}:)") },
            size,
            kind: "partition".into(),
            fs: unwide(&fs),
            mount: format!("{letter}:\\"),
            parent: if has_number { format!("\\\\.\\PhysicalDrive{}", le32(&number, 4)) } else { String::new() },
            removable: kind == 2,
            ssd: flag(&file, 7) == Some(false),
            trim: flag(&file, 8) == Some(true),
            ..Device::default()
        });
    }
    out
}

pub fn open(path: &str) -> Result<(File, u64, u32), String> {
    let file = std::fs::OpenOptions::new().read(true).share_mode(SHARE_ALL).open(path).map_err(|e| {
        if e.kind() == std::io::ErrorKind::PermissionDenied {
            format!("can't open {path}: {e}. {}", elevation_hint())
        } else {
            format!("can't open {path}: {e}")
        }
    })?;
    if !path.starts_with("\\\\.\\") {
        let size = file.metadata().map_err(|e| e.to_string())?.len();
        return Ok((file, size, 512));
    }
    let mut geometry = [0u8; 256];
    let has_geometry = control(&file, IOCTL_DISK_GET_DRIVE_GEOMETRY_EX, &[], &mut geometry).is_some();
    let sector = if has_geometry { le32(&geometry, 20) } else { 512 };
    let mut length = [0u8; 8];
    let size = if control(&file, IOCTL_DISK_GET_LENGTH_INFO, &[], &mut length).is_some() {
        le64(&length, 0)
    } else {
        le64(&geometry, 24)
    };
    Ok((file, size, sector))
}

pub fn read_at(file: &File, off: u64, buf: &mut [u8]) -> Result<usize, String> {
    match file.seek_read(buf, off) {
        Ok(n) => Ok(n),
        // ERROR_HANDLE_EOF, at the end of an image.
        Err(e) if e.raw_os_error() == Some(38) => Ok(0),
        Err(e) => Err(e.to_string()),
    }
}

fn drive_of(path: &str) -> Option<u32> {
    let mut out = [0u8; 12];
    control(&query(path)?, IOCTL_STORAGE_GET_DEVICE_NUMBER, &[], &mut out)?;
    Some(le32(&out, 4))
}

pub fn on_source(dir: &str, source: &str) -> bool {
    if !source.starts_with("\\\\.\\") {
        return false;
    }
    let full = std::fs::canonicalize(dir).map(|p| p.to_string_lossy().into_owned()).unwrap_or_else(|_| dir.into());
    let full = full.trim_start_matches("\\\\?\\");
    let b = full.as_bytes();
    if b.len() < 2 || b[1] != b':' {
        return false;
    }
    match (drive_of(&format!("\\\\.\\{}:", b[0] as char)), drive_of(source)) {
        (Some(a), Some(b)) => a == b,
        _ => false,
    }
}

pub fn elevated() -> bool {
    // SAFETY: it takes nothing.
    unsafe { IsUserAnAdmin() != 0 }
}

pub fn elevation_hint() -> &'static str {
    "Run it as administrator to read disks directly."
}

pub fn open_url(url: &str) -> bool {
    Command::new("rundll32").args(["url.dll,FileProtocolHandler", url]).status().map(|s| s.success()).unwrap_or(false)
}

pub fn home() -> String {
    std::env::var("USERPROFILE").unwrap_or_else(|_| "C:\\".into())
}

pub fn system() -> &'static str {
    "windows"
}

pub fn set_modified(file: &File, secs: i64) {
    if secs > 0 {
        let _ = file.set_modified(std::time::UNIX_EPOCH + std::time::Duration::from_secs(secs as u64));
    }
}

pub fn random_bytes(buf: &mut [u8]) -> bool {
    // SAFETY: the buffer is live, and its real length is passed.
    unsafe {
        BCryptGenRandom(std::ptr::null_mut(), buf.as_mut_ptr(), buf.len() as u32, BCRYPT_USE_SYSTEM_PREFERRED_RNG) == 0
    }
}

/// A file that an administrator makes belongs to the group of them, and the person can use it.
pub fn hand_over(_path: &str) {}
