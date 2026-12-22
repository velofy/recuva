//! A native window for Recuva by Velofy. The engine is a program of its own, which runs with
//! the rights to read disks. This window doesn't: it only shows the engine's pages.
#![cfg_attr(windows, windows_subsystem = "windows")]

mod engine;

use engine::{Engine, Trouble};
use tao::dpi::LogicalSize;
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy};
use tao::window::WindowBuilder;
use wry::{NewWindowResponse, WebContext, WebViewBuilder};

enum Happened {
    Started(Result<Engine, Trouble>),
    /// A button of the first page.
    Asked(String),
}

/// Starts the engine on another thread. A person can take a while to type a password.
fn start(proxy: &EventLoopProxy<Happened>, elevate: bool) {
    let proxy = proxy.clone();
    std::thread::spawn(move || {
        let engine = if elevate { engine::elevated() } else { engine::plain() };
        let _ = proxy.send_event(Happened::Started(engine));
    });
}

/// A string literal for a script. JSON's are JavaScript's too.
fn literal(text: &str) -> String {
    let mut out = String::from("\"");
    for c in text.chars() {
        match c {
            '"' | '\\' => out.extend(['\\', c]),
            c if c.is_control() || matches!(c, '<' | '\u{2028}' | '\u{2029}') => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

/// Where the web view keeps its settings. Beside the program, which is its own choice on
/// Windows, is often a folder that can't be written.
fn data() -> Option<std::path::PathBuf> {
    let base = if cfg!(windows) {
        std::env::var_os("LOCALAPPDATA").map(std::path::PathBuf::from)
    } else if cfg!(target_os = "macos") {
        None
    } else {
        std::env::var_os("XDG_DATA_HOME")
            .map(std::path::PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|h| std::path::PathBuf::from(h).join(".local/share")))
    };
    base.map(|b| b.join("Recuva"))
}

/// The menu that a Mac program has to have. Without it, Cmd-Q and Cmd-C do nothing.
#[cfg(target_os = "macos")]
fn menu() -> muda::Result<muda::Menu> {
    use muda::{Menu, PredefinedMenuItem as Item, Submenu};
    let app = Submenu::with_items("Recuva", true, &[
        &Item::about(None, None), &Item::separator(), &Item::hide(None), &Item::hide_others(None),
        &Item::show_all(None), &Item::separator(), &Item::quit(None),
    ])?;
    let edit = Submenu::with_items("Edit", true, &[
        &Item::undo(None), &Item::redo(None), &Item::separator(), &Item::cut(None), &Item::copy(None),
        &Item::paste(None), &Item::select_all(None),
    ])?;
    let window = Submenu::with_items("Window", true, &[&Item::minimize(None), &Item::fullscreen(None), &Item::close_window(None)])?;
    let all = Menu::with_items(&[&app, &edit, &window])?;
    all.init_for_nsapp();
    Ok(all)
}

fn main() {
    // WebKitGTK shares its picture with the window through the graphics card. With some drivers, and
    // without one, that gives a black window.
    #[cfg(all(unix, not(target_os = "macos")))]
    if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
        // SAFETY: no other thread runs yet.
        unsafe { std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1") };
    }
    if let Err(e) = run() {
        // Without a web view (an old Windows, or Linux without WebKitGTK), the browser does.
        eprintln!("recuva: {e}");
        if let Err(Trouble::Failed(text)) = engine::browser() {
            eprintln!("recuva: {text}");
        }
    }
}

fn run() -> Result<(), Box<dyn std::error::Error>> {
    let events = EventLoopBuilder::<Happened>::with_user_event().build();
    let proxy = events.create_proxy();
    let window = WindowBuilder::new()
        .with_title("Recuva")
        .with_inner_size(LogicalSize::new(1280.0, 800.0))
        .with_min_inner_size(LogicalSize::new(900.0, 600.0))
        .build(&events)?;
    #[cfg(windows)]
    {
        use tao::platform::windows::IconExtWindows;
        window.set_window_icon(tao::window::Icon::from_resource(1, None).ok());
    }
    #[cfg(target_os = "macos")]
    let _menu = menu()?;

    let asked = proxy.clone();
    let mut context = WebContext::new(data());
    let view = WebViewBuilder::new_with_web_context(&mut context)
        .with_html(include_str!("start.html"))
        .with_ipc_handler(move |r| {
            let _ = asked.send_event(Happened::Asked(r.body().clone()));
        })
        // The engine's pages, and the first page. Nothing else opens in this window.
        .with_navigation_handler(|url| url.starts_with("http://127.0.0.1:") || url.starts_with("about:") || url.starts_with("data:"))
        .with_new_window_req_handler(|_, _| NewWindowResponse::Deny);
    #[cfg(any(windows, target_os = "macos"))]
    let view = view.build(&window)?;
    #[cfg(not(any(windows, target_os = "macos")))]
    let view = {
        use tao::platform::unix::WindowExtUnix;
        use wry::WebViewBuilderExtUnix;
        view.build_gtk(window.default_vbox().ok_or("the window has no room for a page")?)?
    };

    // For development, and for a Mac where nobody can type a password.
    start(&proxy, std::env::var_os("RECUVA_PLAIN").is_none());
    let mut running: Option<Engine> = None;
    events.run(move |event, _, flow| {
        *flow = ControlFlow::Wait;
        match event {
            Event::UserEvent(Happened::Started(Ok(engine))) => {
                let _ = view.load_url(&engine.url);
                running = Some(engine);
            }
            Event::UserEvent(Happened::Started(Err(trouble))) => {
                let (title, text) = match trouble {
                    Trouble::Refused => ("Recuva can\u{2019}t read disks yet", "It needs an administrator\u{2019}s password for that. Without one, it can only look into disk images.".to_string()),
                    Trouble::Failed(text) => ("Recuva didn\u{2019}t start", text),
                };
                let _ = view.evaluate_script(&format!("trouble({}, {})", literal(title), literal(&text)));
            }
            Event::UserEvent(Happened::Asked(what)) if running.is_none() => start(&proxy, what == "again"),
            Event::WindowEvent { event: WindowEvent::CloseRequested, .. } => {
                // The engine ends with its input.
                running = None;
                *flow = ControlFlow::Exit;
            }
            Event::LoopDestroyed => running = None,
            _ => {}
        }
        let _ = &window;
    });
}

#[cfg(test)]
mod tests {
    #[test]
    fn literals() {
        assert_eq!(super::literal("a\"b\\\n</script>"), "\"a\\\"b\\\\\\u000a\\u003c/script>\"");
    }
}
