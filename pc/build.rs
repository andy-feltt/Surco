use std::{env, fs, path::PathBuf, process::Command};
fn main() {
    println!("cargo:rerun-if-changed=surco.ico");
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    let rc = out.join("surco.rc");
    fs::write(
        &rc,
        r#"1 ICON "surco.ico"
1 VERSIONINFO
FILEVERSION 1,9,0,0
PRODUCTVERSION 1,9,0,0
FILEOS 0x40004
FILETYPE 1
BEGIN
 BLOCK "StringFileInfo"
 BEGIN
  BLOCK "040904b0"
  BEGIN
   VALUE "FileDescription", "Surco - Reproductor Opus"
   VALUE "FileVersion", "1.9.0"
   VALUE "ProductName", "Surco"
   VALUE "ProductVersion", "1.9.0"
   VALUE "OriginalFilename", "Surco.exe"
  END
 END
 BLOCK "VarFileInfo"
 BEGIN
  VALUE "Translation", 0x409, 1200
 END
END
"#,
    )
    .unwrap();
    let gnu = env::var("CARGO_CFG_TARGET_ENV").unwrap() == "gnu";
    let dest = out.join(if gnu { "surco.o" } else { "surco.res" });
    let mut compiler = if gnu {
        let mut cmd = Command::new("windres");
        // Only literal RC data, no C preprocessor or GCC needed.
        cmd.args(["--preprocessor=more.com", "-O", "coff", "-o"])
            .arg(&dest);
        cmd
    } else {
        let mut cmd = Command::new("rc.exe");
        cmd.args(["/nologo", "/fo"]).arg(&dest);
        cmd
    };
    fs::copy("surco.ico", out.join("surco.ico")).unwrap();
    assert!(
        compiler
            .current_dir(&out)
            .arg("surco.rc")
            .status()
            .unwrap()
            .success(),
        "No fue posible preparar el icono"
    );
    println!("cargo:rustc-link-arg={}", dest.display());
}
