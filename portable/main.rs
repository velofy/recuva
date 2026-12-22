//! The Cargo root for macOS and Windows (and Linux without the Rattle toolchain).
//!
//! It lists the same `.rt` files as `src/main.rt`. They are ordinary Rust text,
//! so rustc reads them unchanged. The one exception is `kernel.rt`, which has
//! contracts: `build.rs` erases those, as the Rattle compiler does after it
//! has proved them.
#![allow(dead_code)]

#[path = "../src/amr.rt"]
mod amr;
#[path = "../src/apfs.rt"]
mod apfs;
#[path = "../src/apfs_container.rt"]
mod apfs_container;
#[path = "../src/apfs_files.rt"]
mod apfs_files;
#[path = "../src/apfs_grade.rt"]
mod apfs_grade;
#[path = "../src/apfs_node.rt"]
mod apfs_node;
#[path = "../src/apfs_old.rt"]
mod apfs_old;
#[path = "../src/apfs_records.rt"]
mod apfs_records;
#[path = "../src/apfs_sweep.rt"]
mod apfs_sweep;
#[path = "../src/api.rt"]
mod api;
#[path = "../src/asf.rt"]
mod asf;
#[path = "../src/bmff.rt"]
mod bmff;
#[path = "../src/carve.rt"]
mod carve;
#[path = "../src/carve_doc.rt"]
mod carve_doc;
#[path = "../src/carve_image.rt"]
mod carve_image;
#[path = "../src/carve_media.rt"]
mod carve_media;
#[path = "../src/carve_text.rt"]
mod carve_text;
#[path = "../src/claims.rt"]
mod claims;
#[path = "../src/cli.rt"]
mod cli;
#[path = "../src/compose.rt"]
mod compose;
#[path = "../src/content.rt"]
mod content;
#[path = "../src/crc32.rt"]
mod crc32;
#[path = "../src/decmpfs.rt"]
mod decmpfs;
#[path = "../src/disk.rt"]
mod disk;
#[path = "../src/ebml.rt"]
mod ebml;
#[path = "../src/entropy.rt"]
mod entropy;
#[path = "../src/exfat.rt"]
mod exfat;
#[path = "../src/exfat_boot.rt"]
mod exfat_boot;
#[path = "../src/exfat_dir.rt"]
mod exfat_dir;
#[path = "../src/exfat_lost.rt"]
mod exfat_lost;
#[path = "../src/exfat_tree.rt"]
mod exfat_tree;
#[path = "../src/ext.rt"]
mod ext;
#[path = "../src/ext_crc.rt"]
mod ext_crc;
#[path = "../src/ext_dir.rt"]
mod ext_dir;
#[path = "../src/ext_fast.rt"]
mod ext_fast;
#[path = "../src/ext_fs.rt"]
mod ext_fs;
#[path = "../src/ext_inode.rt"]
mod ext_inode;
#[path = "../src/ext_jbd.rt"]
mod ext_jbd;
#[path = "../src/ext_lost.rt"]
mod ext_lost;
#[cfg(test)]
#[path = "../src/ext_make.rt"]
mod ext_make;
#[path = "../src/ext_map.rt"]
mod ext_map;
#[path = "../src/ext_old.rt"]
mod ext_old;
#[path = "../src/ext_orphan.rt"]
mod ext_orphan;
#[path = "../src/ext_sb.rt"]
mod ext_sb;
#[path = "../src/ext_scan.rt"]
mod ext_scan;
#[path = "../src/fat.rt"]
mod fat;
#[path = "../src/fat_boot.rt"]
mod fat_boot;
#[path = "../src/fat_dir.rt"]
mod fat_dir;
#[path = "../src/fat_guess.rt"]
mod fat_guess;
#[path = "../src/fat_lost.rt"]
mod fat_lost;
#[path = "../src/fat_space.rt"]
mod fat_space;
#[path = "../src/fat_table.rt"]
mod fat_table;
#[path = "../src/fat_tree.rt"]
mod fat_tree;
#[path = "../src/flac.rt"]
mod flac;
#[path = "../src/flate.rt"]
mod flate;
#[path = "../src/flv.rt"]
mod flv;
#[path = "../src/frames.rt"]
mod frames;
#[path = "../src/gif.rt"]
mod gif;
#[path = "../src/gzip.rt"]
mod gzip;
#[path = "../src/heif.rt"]
mod heif;
#[path = "../src/hfs.rt"]
mod hfs;
#[path = "../src/hfs_files.rt"]
mod hfs_files;
#[path = "../src/hfs_journal.rt"]
mod hfs_journal;
#[path = "../src/hfs_lost.rt"]
mod hfs_lost;
#[path = "../src/hfs_node.rt"]
mod hfs_node;
#[path = "../src/hfs_old.rt"]
mod hfs_old;
#[path = "../src/hfs_records.rt"]
mod hfs_records;
#[path = "../src/http.rt"]
mod http;
#[path = "../src/iff.rt"]
mod iff;
#[path = "../src/image.rt"]
mod image;
#[path = "../src/inflate.rt"]
mod inflate;
#[path = "../src/join.rt"]
mod join;
#[path = "../src/join_head.rt"]
mod join_head;
#[path = "../src/jpeg.rt"]
mod jpeg;
#[path = "../src/json.rt"]
mod json;
mod kernel {
    include!(concat!(env!("OUT_DIR"), "/kernel.rs"));
}
#[path = "../src/layout.rt"]
mod layout;
#[path = "../src/lzbitmap.rt"]
mod lzbitmap;
#[path = "../src/lzfse.rt"]
mod lzfse;
#[path = "../src/lznt1.rt"]
mod lznt1;
#[path = "../src/lzvn.rt"]
mod lzvn;
#[path = "../src/midi.rt"]
mod midi;
#[path = "../src/model.rt"]
mod model;
#[path = "../src/moof.rt"]
mod moof;
#[path = "../src/movie.rt"]
mod movie;
#[path = "../src/mpeg.rt"]
mod mpeg;
#[path = "../src/ntfs.rt"]
mod ntfs;
#[path = "../src/ntfs_bin.rt"]
mod ntfs_bin;
#[path = "../src/ntfs_claims.rt"]
mod ntfs_claims;
#[path = "../src/ntfs_folders.rt"]
mod ntfs_folders;
#[path = "../src/ntfs_guests.rt"]
mod ntfs_guests;
#[path = "../src/ntfs_journal.rt"]
mod ntfs_journal;
#[path = "../src/ntfs_lost.rt"]
mod ntfs_lost;
#[cfg(test)]
#[path = "../src/ntfs_make.rt"]
mod ntfs_make;
#[path = "../src/ntfs_mft.rt"]
mod ntfs_mft;
#[path = "../src/ntfs_names.rt"]
mod ntfs_names;
#[path = "../src/ntfs_parts.rt"]
mod ntfs_parts;
#[path = "../src/ntfs_record.rt"]
mod ntfs_record;
#[path = "../src/ntfs_start.rt"]
mod ntfs_start;
#[path = "../src/ntfs_tree.rt"]
mod ntfs_tree;
#[path = "../src/ogg.rt"]
mod ogg;
#[path = "../src/ole.rt"]
mod ole;
#[path = "../src/packed.rt"]
mod packed;
#[path = "../src/parts.rt"]
mod parts;
#[path = "../src/pdf.rt"]
mod pdf;
#[path = "../src/photo.rt"]
mod photo;
#[path = "../src/pictures.rt"]
mod pictures;
#[cfg(any(target_os = "linux", target_os = "android"))]
#[path = "../src/platform.rt"]
mod platform;
#[cfg(target_os = "macos")]
#[path = "macos.rs"]
mod platform;
#[cfg(windows)]
#[path = "windows.rs"]
mod platform;
#[path = "../src/png.rt"]
mod png;
#[path = "../src/ranges.rt"]
mod ranges;
#[path = "../src/raw.rt"]
mod raw;
#[path = "../src/recover.rt"]
mod recover;
#[path = "../src/reel.rt"]
mod reel;
#[path = "../src/riff.rt"]
mod riff;
#[path = "../src/rtf.rt"]
mod rtf;
#[path = "../src/scan.rt"]
mod scan;
#[path = "../src/seam.rt"]
mod seam;
#[path = "../src/sha256.rt"]
mod sha256;
mod space;
#[path = "../src/sqlite.rt"]
mod sqlite;
#[path = "../src/tape.rt"]
mod tape;
#[path = "../src/tar.rt"]
mod tar;
#[path = "../src/text.rt"]
mod text;
#[path = "../src/tiff.rt"]
mod tiff;
#[path = "../src/view.rt"]
mod view;
#[path = "../src/volume.rt"]
mod volume;
#[path = "../src/zipfile.rt"]
mod zipfile;

fn main() {
    cli::run();
}
