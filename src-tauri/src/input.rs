//! 윈도우 저수준 훅으로 앱 바깥 입력을 감지한다.
//! 프론트로 나가는 값은 입력 종류, 시각, (이동일 때) 펫 중심 기준 방향뿐이다.
//! 키보드 훅 콜백은 KBDLLHOOKSTRUCT를 아예 읽지 않으므로 어떤 키인지 알 수 없다.

use serde::Serialize;
use std::sync::atomic::{AtomicI32, AtomicU64, Ordering};
use std::sync::{mpsc, OnceLock};
use std::time::{Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};
use windows::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, GetMessageW, SetWindowsHookExW, HC_ACTION, MSG, MSLLHOOKSTRUCT, WH_KEYBOARD_LL,
    WH_MOUSE_LL, WM_LBUTTONDOWN, WM_LBUTTONUP, WM_MBUTTONDOWN, WM_MOUSEMOVE, WM_RBUTTONDOWN, WM_KEYDOWN,
    WM_SYSKEYDOWN,
};

const MOVE_INTERVAL_MS: u64 = 50;
const DIRECTION_RANGE_PX: f32 = 400.0;

// 펫 창 중심(물리 픽셀). 방향 계산에만 쓰고 저장하지 않는다.
pub static CENTER_X: AtomicI32 = AtomicI32::new(0);
pub static CENTER_Y: AtomicI32 = AtomicI32::new(0);

static LAST_MOVE_MS: AtomicU64 = AtomicU64::new(0);
static START: OnceLock<Instant> = OnceLock::new();
static TX: OnceLock<mpsc::Sender<InputEvent>> = OnceLock::new();

#[derive(Clone, Serialize)]
pub struct InputEvent {
    kind: &'static str,
    t: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    dx: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    dy: Option<f32>,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn send(kind: &'static str, dx: Option<f32>, dy: Option<f32>) {
    if let Some(tx) = TX.get() {
        let _ = tx.send(InputEvent { kind, t: now_ms(), dx, dy });
    }
}

unsafe extern "system" fn keyboard_proc(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 {
        let msg = wparam.0 as u32;
        if msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN {
            send("key", None, None);
        }
    }
    CallNextHookEx(None, code, wparam, lparam)
}

unsafe extern "system" fn mouse_proc(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 {
        let msg = wparam.0 as u32;
        if msg == WM_LBUTTONDOWN {
            send("mouse_down", None, None);
        } else if msg == WM_RBUTTONDOWN || msg == WM_MBUTTONDOWN {
            send("mouse_other", None, None);
        } else if msg == WM_LBUTTONUP {
            send("mouse_up", None, None);
        } else if msg == WM_MOUSEMOVE {
            let elapsed = START.get_or_init(Instant::now).elapsed().as_millis() as u64;
            let last = LAST_MOVE_MS.load(Ordering::Relaxed);
            if elapsed.saturating_sub(last) >= MOVE_INTERVAL_MS {
                LAST_MOVE_MS.store(elapsed, Ordering::Relaxed);
                let info = &*(lparam.0 as *const MSLLHOOKSTRUCT);
                let dx = (info.pt.x - CENTER_X.load(Ordering::Relaxed)) as f32 / DIRECTION_RANGE_PX;
                let dy = (info.pt.y - CENTER_Y.load(Ordering::Relaxed)) as f32 / DIRECTION_RANGE_PX;
                send("mouse_move", Some(dx.clamp(-1.0, 1.0)), Some(dy.clamp(-1.0, 1.0)));
            }
        }
    }
    CallNextHookEx(None, code, wparam, lparam)
}

pub fn start(app: AppHandle) {
    let (tx, rx) = mpsc::channel::<InputEvent>();
    let _ = TX.set(tx);
    START.get_or_init(Instant::now);

    // 훅 콜백은 빨리 돌아와야 하므로 emit은 별도 스레드에서 한다.
    std::thread::spawn(move || {
        for ev in rx {
            let _ = app.emit("input", ev);
        }
    });

    // 훅은 설치한 스레드에서 메시지 루프를 돌려야 동작한다.
    std::thread::spawn(|| unsafe {
        let module = GetModuleHandleW(None).ok();
        let hinst = module.map(Into::into);
        if let Err(e) = SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard_proc), hinst, 0) {
            eprintln!("keyboard hook failed: {e}");
        }
        if let Err(e) = SetWindowsHookExW(WH_MOUSE_LL, Some(mouse_proc), hinst, 0) {
            eprintln!("mouse hook failed: {e}");
        }
        let mut msg = MSG::default();
        while GetMessageW(&mut msg, None, 0, 0).as_bool() {}
    });
}
