//! Puts the manifest into the Windows executable, which makes Windows ask for an administrator.
fn main() {
    println!("cargo:rerun-if-changed=windows.manifest");
    if std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc") {
        let dir = std::env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR");
        println!("cargo:rustc-link-arg-bins=/MANIFEST:EMBED");
        println!("cargo:rustc-link-arg-bins=/MANIFESTINPUT:{dir}\\windows.manifest");
        println!("cargo:rustc-link-arg-bins=/MANIFESTUAC:NO");
        #[cfg(windows)]
        winresource::WindowsResource::new()
            .set_icon("../assets/app-icon.ico")
            .set("ProductName", "Recuva")
            .set("FileDescription", "Recuva")
            .set("CompanyName", "Velofy")
            .compile()
            .expect("the icon");
    }
}
