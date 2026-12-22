//! Starts the `recuva` executable that is beside this one, with the rights to read disks.
//!
//! The engine serves the interface on 127.0.0.1 and prints its address, which has a secret
//! token. It ends when its standard input does. So nothing is left running, even if this
//! window crashes: the system closes the pipe.

use std::io::{BufRead, BufReader};
#[cfg(target_os = "macos")]
use std::path::Path;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

const ARGS: [&str; 5] = ["ui", "--no-open", "--port", "0", "--print-url"];

pub struct Engine {
    pub url: String,
    /// What keeps the engine alive. Dropping it ends the engine.
    _hold: Hold,
}

#[allow(dead_code)]
enum Hold {
    Child(Child),
    /// The writing end of the engine's input, and the folder that it is in.
    Pipe(std::fs::File, PathBuf),
}

impl Drop for Hold {
    fn drop(&mut self) {
        match self {
            Hold::Child(child) => {
                drop(child.stdin.take());
                let began = Instant::now();
                while began.elapsed() < Duration::from_secs(6) {
                    if !matches!(child.try_wait(), Ok(None)) {
                        return;
                    }
                    std::thread::sleep(Duration::from_millis(30));
                }
                let _ = child.kill();
            }
            Hold::Pipe(_, dir) => {
                let _ = std::fs::remove_dir_all(dir);
            }
        }
    }
}

/// Why the engine isn't running.
pub enum Trouble {
    /// The person closed the question for a password.
    Refused,
    Failed(String),
}

fn beside() -> Result<PathBuf, Trouble> {
    let me = std::env::current_exe().map_err(|e| Trouble::Failed(e.to_string()))?;
    let name = if cfg!(windows) { "recuva.exe" } else { "recuva" };
    let path = me.with_file_name(name);
    if path.is_file() {
        return Ok(path);
    }
    Err(Trouble::Failed(format!("The engine should be at {}, and it isn't there.", path.display())))
}

/// Takes only what the engine is known to print.
fn address(line: &str) -> Option<String> {
    let line = line.trim();
    (line.starts_with("http://127.0.0.1:") && line.contains("/?token=")).then(|| line.to_string())
}

/// Starts a command whose input and output are pipes to this program.
fn child(mut command: Command) -> Result<Engine, Trouble> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NO_WINDOW: the engine is a console program.
        command.creation_flags(0x0800_0000);
    }
    let mut child = command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .map_err(|e| Trouble::Failed(format!("The engine can't be started: {e}.")))?;
    let mut line = String::new();
    if let Some(out) = child.stdout.take() {
        let _ = BufReader::new(out).read_line(&mut line);
    }
    match address(&line) {
        Some(url) => Ok(Engine { url, _hold: Hold::Child(child) }),
        None => {
            let code = child.wait().ok().and_then(|s| s.code());
            // pkexec gives 126 when the question is closed, and 127 when it can't ask.
            if cfg!(target_os = "linux") && matches!(code, Some(126 | 127)) {
                return Err(Trouble::Refused);
            }
            Err(Trouble::Failed("The engine ended before it was ready.".into()))
        }
    }
}

/// Starts the engine as this user. It can open disk images, and not much more.
pub fn plain() -> Result<Engine, Trouble> {
    let mut command = Command::new(beside()?);
    command.args(ARGS);
    child(command)
}

/// Runs the engine with its interface in the browser, until the person quits it there.
pub fn browser() -> Result<(), Trouble> {
    let done = Command::new(beside()?).arg("ui").status();
    done.map(|_| ()).map_err(|e| Trouble::Failed(e.to_string()))
}

/// Windows: the manifest of this program asks for an administrator, so the engine is one too.
#[cfg(windows)]
pub fn elevated() -> Result<Engine, Trouble> {
    plain()
}

/// Linux: polkit asks for the password. `env` keeps the home folder, which pkexec clears.
#[cfg(all(unix, not(target_os = "macos")))]
pub fn elevated() -> Result<Engine, Trouble> {
    let home = std::env::var("HOME").unwrap_or_else(|_| "/".into());
    let mut command = Command::new("pkexec");
    command.arg("/usr/bin/env").arg(format!("HOME={home}")).arg(beside()?).args(ARGS);
    child(command)
}

/// macOS: the system's own question for an administrator, through `osascript`.
#[cfg(target_os = "macos")]
pub fn elevated() -> Result<Engine, Trouble> {
    piped(&beside()?, &|line| {
        let asked = Command::new("/usr/bin/osascript")
            .args(["-e", "on run argv", "-e"])
            .arg("do shell script (item 1 of argv) with prompt (item 2 of argv) with administrator privileges")
            .args(["-e", "end run"])
            .arg(line)
            .arg("Recuva needs an administrator to read disks directly. It never writes to the disk that it scans.")
            .output()
            .map_err(|e| Trouble::Failed(e.to_string()))?;
        if asked.status.success() {
            return Ok(());
        }
        let said = String::from_utf8_lossy(&asked.stderr).to_string();
        // -128 is a person who pressed Cancel.
        Err(if said.contains("-128") { Trouble::Refused } else { Trouble::Failed(said) })
    })
}

/// Starts the engine with a line of shell that `run` gets. That can't pass pipes on, so the
/// engine reads a named pipe and writes its address to a file. Both are in a folder that only
/// this user can open.
#[cfg(target_os = "macos")]
fn piped(engine: &Path, run: &dyn Fn(&str) -> Result<(), Trouble>) -> Result<Engine, Trouble> {
    use std::hash::{BuildHasher, Hasher};
    use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};
    let fail = |e: std::io::Error| Trouble::Failed(e.to_string());

    let unique = std::collections::hash_map::RandomState::new().build_hasher().finish();
    let dir = std::env::temp_dir().join(format!("recuva-{unique:016x}"));
    std::fs::DirBuilder::new().mode(0o700).create(&dir).map_err(fail)?;
    let (input, output) = (dir.join("in"), dir.join("out"));
    let made = Command::new("/usr/bin/mkfifo").args(["-m", "600"]).arg(&input).status().map_err(fail)?;
    if !made.success() {
        return Err(Trouble::Failed("The pipe to the engine can't be made.".into()));
    }
    // This user makes the file, so root's shell writes into it and the user can read it.
    std::fs::OpenOptions::new().write(true).create_new(true).mode(0o600).open(&output).map_err(fail)?;
    // Open for both, so that neither side waits for the other.
    let pipe = std::fs::OpenOptions::new().read(true).write(true).open(&input).map_err(fail)?;
    let hold = Hold::Pipe(pipe, dir);

    let id = |flag: &str| {
        let out = Command::new("/usr/bin/id").arg(flag).output().map(|o| o.stdout).unwrap_or_default();
        String::from_utf8_lossy(&out).trim().to_string()
    };
    // As under sudo, so that the engine knows whose folders to show.
    run(&format!(
        "SUDO_UID={} SUDO_USER={} {} {} < {} > {} 2>/dev/null &",
        quoted(&id("-u")),
        quoted(&id("-un")),
        shell(engine),
        ARGS.join(" "),
        shell(&input),
        shell(&output),
    ))?;
    let began = Instant::now();
    while began.elapsed() < Duration::from_secs(15) {
        let said = std::fs::read_to_string(&output).unwrap_or_default();
        if said.ends_with('\n') {
            if let Some(url) = address(&said) {
                return Ok(Engine { url, _hold: hold });
            }
        }
        std::thread::sleep(Duration::from_millis(40));
    }
    Err(Trouble::Failed("The engine started, and didn't say where it is.".into()))
}

/// Quotes a word for the shell, whatever is in it.
#[cfg(target_os = "macos")]
fn quoted(word: &str) -> String {
    format!("'{}'", word.replace('\'', "'\\''"))
}

#[cfg(target_os = "macos")]
fn shell(path: &Path) -> String {
    quoted(&path.to_string_lossy())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_engines_own_address() {
        assert!(address("http://127.0.0.1:5123/?token=ab\n").is_some());
        assert!(address("http://evil.example/?token=ab").is_none());
        assert!(address("recuva: can't listen").is_none());
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn quotes() {
        let path = Path::new("/Applications/It's $HOME `x`.app/recuva");
        let out = Command::new("/bin/sh").arg("-c").arg(format!("printf %s {}", shell(path))).output().unwrap();
        assert_eq!(String::from_utf8_lossy(&out.stdout), path.to_string_lossy());
    }

    /// The whole way of the Mac version, with a shell in place of the administrator.
    #[cfg(target_os = "macos")]
    #[test]
    fn ends_with_its_window() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("recuva window's test {}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let fake = dir.join("recuva");
        let ended = dir.join("ended");
        let script = format!("#!/bin/sh\necho \"http://127.0.0.1:1/?token=$SUDO_USER\"\ncat > /dev/null\necho $5 > {}\n", shell(&ended));
        std::fs::write(&fake, script).unwrap();
        std::fs::set_permissions(&fake, std::fs::Permissions::from_mode(0o755)).unwrap();
        let run = |line: &str| {
            Command::new("/bin/sh").arg("-c").arg(line).status().map(|_| ()).map_err(|e| Trouble::Failed(e.to_string()))
        };
        let Ok(engine) = piped(&fake, &run) else { panic!("it didn't start") };
        assert!(engine.url.len() > "http://127.0.0.1:1/?token=".len());
        std::thread::sleep(Duration::from_millis(100));
        assert!(!ended.exists());
        drop(engine);
        let began = Instant::now();
        while !ended.exists() && began.elapsed() < Duration::from_secs(5) {
            std::thread::sleep(Duration::from_millis(10));
        }
        assert_eq!(std::fs::read_to_string(&ended).unwrap(), "--print-url\n");
        std::fs::remove_dir_all(dir).unwrap();
    }
}
