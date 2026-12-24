//! Where a call of an assistant goes: to the open app, and when that is closed to whatever the person chose.
use crate::link::{Choice, WhenClosed, Window};
use crate::{Folders, Host};
use serde_json::Value;
use std::path::PathBuf;
use std::time::{Duration, Instant};

/// How long a starting app gets. An MCP client gives a call about a minute.
const LAUNCH: Duration = Duration::from_secs(45);
const POLL: Duration = Duration::from_millis(250);

type Launch = Box<dyn Fn() -> Result<(), String>>;
type Headless = Box<dyn Fn(Folders) -> Result<Box<dyn Host>, String>>;

/// Looks before every call where it goes, so the app may start and stop while the assistant stays connected:
///
/// - the person does not let assistants use the app: an error;
/// - the app is open: the call goes there;
/// - it is closed: `when_closed`, otherwise the choice of the person, decides. By default the app starts and the call
///   waits for it.
///
/// Once a session without a window is there, it stays: the document does not move away under the assistant.
pub struct Live {
    pub app: String,
    pub dir: PathBuf,
    pub when_closed: Option<WhenClosed>,
    /// The folders given on the command line; they go before the ones chosen in the app.
    pub folders: Folders,
    pub launch: Launch,
    pub launch_time: Duration,
    pub headless: Headless,
    session: Option<Box<dyn Host>>,
}

impl Live {
    pub fn new(app: &str, dir: PathBuf, launch: Launch, headless: Headless) -> Self {
        Self { app: app.into(), dir, when_closed: None, folders: Folders::default(), launch, launch_time: LAUNCH, headless, session: None }
    }

    fn start(&self) -> Result<Window, String> {
        (self.launch)().map_err(|e| format!("{} is closed and could not be started: {e}", self.app))?;
        let since = Instant::now();
        while since.elapsed() < self.launch_time {
            std::thread::sleep(POLL.min(self.launch_time));
            if let Some(window) = Window::open(&self.dir) {
                return Ok(window);
            }
        }
        Err(format!("{} was started but does not answer yet. Try again in a moment; if a question is open on the screen, the person has to answer it first.", self.app))
    }

    fn session(&mut self, chosen: Folders) -> Result<&mut dyn Host, String> {
        let own = |given: &Vec<PathBuf>, chosen: Vec<PathBuf>| if given.is_empty() { chosen } else { given.clone() };
        let folders = Folders::new(own(&self.folders.read, chosen.read), own(&self.folders.write, chosen.write));
        Ok(self.session.insert((self.headless)(folders)?).as_mut())
    }
}

impl Host for Live {
    fn execute(&mut self, id: &str, params: &Value) -> Result<Value, String> {
        let choice = Choice::now(&self.dir);
        choice.check()?;
        let settings = choice.settings;
        if let Some(session) = &mut self.session {
            return session.execute(id, params);
        }
        if let Some(mut window) = Window::open(&self.dir) {
            return window.execute(id, params);
        }
        match self.when_closed.unwrap_or(settings.when_app_closed) {
            WhenClosed::Launch => self.start()?.execute(id, params),
            WhenClosed::Headless => self.session(settings.folders())?.execute(id, params),
            WhenClosed::Error => Err(format!("{} is closed. Open it and try again.", self.app)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::link::{Server, Settings};
    use serde_json::json;
    use std::cell::RefCell;
    use std::rc::Rc;

    struct Session(Folders);
    impl Host for Session {
        fn execute(&mut self, id: &str, _: &Value) -> Result<Value, String> {
            Ok(json!([id, "headless", self.0.read, self.0.write]))
        }
    }

    #[test]
    fn a_call_goes_to_the_open_app_and_otherwise_to_what_the_person_chose() {
        let dir = std::env::temp_dir().join(format!("openaec-route-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let app: Rc<RefCell<Option<Server>>> = Rc::default();
        let start = {
            let (app, dir) = (app.clone(), dir.clone());
            move || *app.borrow_mut() = Some(Server::start(&dir, "1", |r| { let id = r.command.clone(); r.answer(Ok(json!([id, "window"]))) }).unwrap())
        };
        let live = |launch: Launch| Live { launch_time: Duration::from_millis(300), ..Live::new("Tool", dir.clone(), launch, Box::new(|folders| Ok(Box::new(Session(folders))))) };

        // Closed: it starts and the call waits. Closed again: it starts again.
        let mut calls = live({ let start = start.clone(); Box::new(move || { start(); Ok(()) }) });
        assert_eq!(calls.execute("a", &Value::Null), Ok(json!(["a", "window"])));
        app.take();
        assert_eq!(calls.execute("b", &Value::Null), Ok(json!(["b", "window"])));
        app.take();
        assert!(live(Box::new(|| Err("no such program".into()))).execute("a", &Value::Null).unwrap_err().contains("no such program"));
        assert!(live(Box::new(|| Ok(()))).execute("a", &Value::Null).unwrap_err().contains("does not answer yet"));

        // The choice in the app, and the one on the command line that goes before it.
        Settings { when_app_closed: WhenClosed::Error, read_folder: "/in".into(), write_folder: "/out".into(), ..Settings::default() }.save(&dir).unwrap();
        let never = || -> Launch { Box::new(|| panic!("not started")) };
        assert_eq!(live(never()).execute("a", &Value::Null), Err("Tool is closed. Open it and try again.".into()));
        let mut session = live(never());
        session.when_closed = Some(WhenClosed::Headless);
        session.folders.read = vec!["/given".into()];
        assert_eq!(session.execute("a", &Value::Null), Ok(json!(["a", "headless", ["/given"], ["/out"]])));
        // The session stays, also when the app opens.
        start();
        assert_eq!(session.execute("b", &Value::Null).unwrap()[1], "headless");
        app.take();

        // Assistants are not let in: nothing starts, and a session that is there stops.
        Settings { allow: false, ..Settings::default() }.save(&dir).unwrap();
        assert!(live(never()).execute("a", &Value::Null).unwrap_err().contains("does not let assistants"));
        assert!(session.execute("c", &Value::Null).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
