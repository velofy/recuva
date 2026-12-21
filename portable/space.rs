//! Free space on macOS and Windows, and on Linux without the Rattle toolchain.

/// The bytes that a program may still write to the file system of a folder, and its size.
#[cfg(unix)]
pub fn free(dir: &str) -> Option<(u64, u64)> {
    use std::ffi::{CString, c_char, c_int};

    #[cfg(target_os = "macos")]
    unsafe extern "C" {
        // The version with 64-bit inode numbers, which is the only one on arm64.
        #[cfg_attr(target_arch = "x86_64", link_name = "statfs$INODE64")]
        fn statfs(path: *const c_char, out: *mut u64) -> c_int;
    }
    #[cfg(not(target_os = "macos"))]
    unsafe extern "C" {
        fn statfs(path: *const c_char, out: *mut u64) -> c_int;
    }
    let path = CString::new(dir).ok()?;
    // More than `struct statfs` takes: 2168 bytes on macOS, 120 on Linux.
    let mut out = [0u64; 512];
    // SAFETY: the path ends in a zero, and `out` is larger than the structure.
    if unsafe { statfs(path.as_ptr(), out.as_mut_ptr()) } != 0 {
        return None;
    }
    if cfg!(target_os = "macos") {
        // f_bsize is 32 bits. f_blocks, f_bfree and f_bavail follow at 8, 16 and 24.
        let block = out[0] & 0xFFFF_FFFF;
        Some((out[3].saturating_mul(block), out[1].saturating_mul(block)))
    } else {
        Some((out[4].saturating_mul(out[1]), out[2].saturating_mul(out[1])))
    }
}

#[cfg(windows)]
pub fn free(dir: &str) -> Option<(u64, u64)> {
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetDiskFreeSpaceExW(dir: *const u16, mine: *mut u64, total: *mut u64, all: *mut u64) -> i32;
    }
    let wide: Vec<u16> = dir.encode_utf16().chain([0]).collect();
    let (mut mine, mut total, mut all) = (0u64, 0u64, 0u64);
    // SAFETY: the path ends in a zero, and each pointer is to a live integer.
    let ok = unsafe { GetDiskFreeSpaceExW(wide.as_ptr(), &mut mine, &mut total, &mut all) };
    if ok != 0 { Some((mine, total)) } else { None }
}

#[cfg(test)]
mod tests {
    #[test]
    fn some_space() {
        let dir = std::env::temp_dir();
        let (free, total) = super::free(&dir.to_string_lossy()).unwrap();
        assert!(free <= total && total > 1 << 20, "{free} of {total}");
        assert!(super::free("/no/such/folder").is_none());
    }
}
