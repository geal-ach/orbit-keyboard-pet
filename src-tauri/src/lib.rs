mod autostart;
mod input;
mod settings;

use settings::{Settings, DEFAULT_PRESET, PUBLIC_PRESET};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::image::Image;
use tauri::ipc::Response;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, Submenu};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, WebviewUrl, WebviewWindowBuilder, Wry, WindowEvent};
use tauri_plugin_global_shortcut::{Code, Modifiers, Shortcut, ShortcutState};

const SIZES: [(u32, &str); 3] = [(200, "작게 (200)"), (280, "보통 (280)"), (360, "크게 (360)")];
const OPACITIES: [(u32, &str); 3] = [(60, "60%"), (80, "80%"), (100, "100%")];

struct AppState {
    settings: Mutex<Settings>,
    path: PathBuf,
    dirty: AtomicBool,
}

struct Menus {
    sizes: Vec<CheckMenuItem<Wry>>,
    opacities: Vec<CheckMenuItem<Wry>>,
    flip: CheckMenuItem<Wry>,
    always_on_top: CheckMenuItem<Wry>,
    click_through: CheckMenuItem<Wry>,
}

#[tauri::command]
fn get_settings(state: tauri::State<AppState>) -> Settings {
    state.settings.lock().unwrap().clone()
}

// 설정 창에서 오는 변경. 값은 범위를 맞춰 저장하고 즉시 펫에 반영한다.
#[tauri::command]
fn update_setting(app: AppHandle, key: String, value: serde_json::Value) {
    if key == "autostart" {
        if let Some(b) = value.as_bool() {
            autostart::set(b);
        }
    }
    change(&app, |s| match key.as_str() {
        "size" => {
            if let Some(v) = value.as_u64() {
                s.size = (v as u32).clamp(200, 360);
            }
        }
        "opacity" => {
            if let Some(v) = value.as_u64() {
                s.opacity = (v as u32).clamp(60, 100);
            }
        }
        "flip" => s.flip = value.as_bool().unwrap_or(s.flip),
        "always_on_top" => s.always_on_top = value.as_bool().unwrap_or(s.always_on_top),
        "click_through" => s.click_through = value.as_bool().unwrap_or(s.click_through),
        "autostart" => s.autostart = value.as_bool().unwrap_or(s.autostart),
        "skin_preset" => {
            if let Some(v) = value.as_str().filter(|v| preset_dir(&app, v).is_some()) {
                s.skin_preset = v.to_string();
            }
        }
        _ => {}
    });
}

// 프레임이 들어 있는 skins-local 폴더를 탐색기로 연다 (없으면 앱 데이터 쪽을 만들어서 연다).
#[tauri::command]
fn open_skin_folder(app: AppHandle) {
    let dirs = skin_dirs(&app);
    let target = dirs.iter().find(|d| d.join("frames").is_dir()).or_else(|| dirs.iter().find(|d| d.is_dir())).or(dirs.last()).cloned();
    if let Some(dir) = target {
        let _ = std::fs::create_dir_all(&dir);
        let _ = std::process::Command::new("explorer.exe").arg(dir).spawn();
    }
}

// 펫을 기본 위치(화면 가운데)로 되돌린다.
#[tauri::command]
fn reset_position(app: AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.center();
    }
}

fn open_settings(app: &AppHandle) {
    // 윈도우에서는 이벤트 루프 스레드에서 창을 만들면 멈출 수 있어 별도 스레드에서 처리한다.
    let app = app.clone();
    std::thread::spawn(move || {
        if let Some(w) = app.get_webview_window("settings") {
            let _ = w.unminimize();
            let _ = w.show();
            let _ = w.set_focus();
            return;
        }
        let _ = WebviewWindowBuilder::new(&app, "settings", WebviewUrl::App("settings.html".into()))
            .title("설정")
            .inner_size(360.0, 520.0)
            .resizable(false)
            .maximizable(false)
            .minimizable(false)
            .always_on_top(true)
            .center()
            .build();
    });
}
// 스킨 폴더 후보: 실행 파일 옆 skins-local 우선, 없으면 앱 데이터 폴더의 같은 경로.
fn skin_dirs(app: &AppHandle) -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Some(dir) = std::env::current_exe().ok().and_then(|p| p.parent().map(|d| d.to_path_buf())) {
        dirs.push(dir.join("skins-local"));
    }
    if let Ok(dir) = app.path().app_data_dir() {
        dirs.push(dir.join("skins-local"));
    }
    dirs
}

// 프리셋 폴더 후보. 앞쪽이 우선이다: 개인용 skins-local → (개발 실행) 레포의 presets → 설치본에 동봉된 presets.
fn preset_roots(app: &AppHandle) -> Vec<PathBuf> {
    let mut roots: Vec<PathBuf> = skin_dirs(app).into_iter().map(|d| d.join("presets")).collect();
    // 빌드 때 복사된 사본보다 레포 원본을 먼저 본다. 릴리스 실행 파일에는 레포 경로가 들어가지 않는다.
    #[cfg(debug_assertions)]
    roots.push(Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join("presets"));
    if let Ok(dir) = app.path().resource_dir() {
        roots.push(dir.join("presets"));
    }
    roots
}

// 프리셋 이름은 폴더 이름 하나여야 한다 (경로 구분자나 ".."는 거절). "."으로 시작하는 폴더는 쓰지 않는다.
fn preset_dir(app: &AppHandle, name: &str) -> Option<PathBuf> {
    if name.starts_with('.') || Path::new(name).file_name() != Some(name.as_ref()) {
        return None;
    }
    preset_roots(app).into_iter().map(|d| d.join(name)).find(|d| d.is_dir())
}

#[tauri::command]
fn list_presets(app: AppHandle) -> Vec<String> {
    let mut names: Vec<String> = preset_roots(&app)
        .iter()
        .filter_map(|d| std::fs::read_dir(d).ok())
        .flatten()
        .filter_map(|e| e.ok())
        .filter(|e| e.path().is_dir())
        .filter_map(|e| e.file_name().into_string().ok())
        .filter(|n| !n.starts_with('.'))
        .collect();
    names.sort();
    names.dedup();
    names
}

// 프레임·소품을 읽을 폴더. 선택한 프리셋 폴더가 있으면 그곳만 쓰고(빠진 파일은 그 기능만 꺼진다),
// 없으면 기존처럼 skins-local/frames 를 쓴다.
fn frame_dirs(app: &AppHandle) -> Vec<PathBuf> {
    let name = app.state::<AppState>().settings.lock().unwrap().skin_preset.clone();
    match preset_dir(app, &name) {
        Some(dir) => vec![dir],
        None => skin_dirs(app).into_iter().map(|d| d.join("frames")).collect(),
    }
}

// 기본 프리셋이 없으면 지금 쓰는 frames/ 를 복사해 만든다. 원본은 건드리지 않는다.
// 임시 폴더에 다 복사한 뒤 이름을 바꿔, 중간에 실패해도 반쪽짜리 프리셋이 남지 않게 한다.
fn ensure_default_preset(app: &AppHandle) {
    if preset_dir(app, DEFAULT_PRESET).is_some() {
        return;
    }
    let Some(root) = skin_dirs(app).into_iter().find(|d| FRAME_FILES.iter().all(|n| d.join("frames").join(n).is_file())) else {
        return;
    };
    let presets = root.join("presets");
    let tmp = presets.join(".copying");
    let copy = || -> std::io::Result<()> {
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp)?;
        for entry in std::fs::read_dir(root.join("frames"))? {
            let entry = entry?;
            if entry.file_type()?.is_file() {
                std::fs::copy(entry.path(), tmp.join(entry.file_name()))?;
            }
        }
        std::fs::rename(&tmp, presets.join(DEFAULT_PRESET))
    };
    if let Err(e) = copy() {
        eprintln!("preset copy failed: {e}");
        let _ = std::fs::remove_dir_all(&tmp);
    }
}

// 저장된 프리셋이 없고 개인 스킨(frames/, skin.png)도 없으면 동봉된 공개 프리셋을 고른다. 새로 설치한 경우가 여기에 해당한다.
fn fall_back_to_public_preset(app: &AppHandle) {
    let state = app.state::<AppState>();
    let name = state.settings.lock().unwrap().skin_preset.clone();
    let has_own_skin = skin_dirs(app).iter().any(|d| d.join("frames").join(FRAME_FILES[0]).is_file() || d.join("skin.png").is_file());
    if preset_dir(app, &name).is_none() && !has_own_skin && preset_dir(app, PUBLIC_PRESET).is_some() {
        state.settings.lock().unwrap().skin_preset = PUBLIC_PRESET.into();
    }
}

// 없으면 빈 응답.
#[tauri::command]
fn get_skin(app: AppHandle) -> Response {
    for dir in skin_dirs(&app) {
        if let Ok(bytes) = std::fs::read(dir.join("skin.png")) {
            return Response::new(bytes);
        }
    }
    Response::new(Vec::<u8>::new())
}

const FRAME_FILES: [&str; 4] = ["frame_rest.png", "frame_tap_left.png", "frame_tap_right.png", "frame_mouse.png"];

// frames/ 의 4장이 모두 있는 첫 폴더만 사용한다. 하나라도 없으면 빈 응답(= 단일 스킨 모드).
// 응답 형식: 4장 각각 [길이 u32 LE][PNG 바이트], 순서는 FRAME_FILES와 같다.
const PROP_FILES: [&str; 6] = ["prop_zzz.png", "prop_pepsi.png", "prop_heart.png", "prop_exclaim.png", "prop_bubble.png", "prop_skull.png"];

// 소품 그림(수면 말풍선, 펩시 캔, 하트). 허용 목록의 이름만 읽고, 없으면 빈 응답(그 기능만 꺼진다).
#[tauri::command]
fn get_prop(app: AppHandle, name: String) -> Response {
    if PROP_FILES.contains(&name.as_str()) {
        for dir in frame_dirs(&app) {
            if let Ok(bytes) = std::fs::read(dir.join(&name)) {
                return Response::new(bytes);
            }
        }
    }
    Response::new(Vec::<u8>::new())
}

// 프리셋별 설정(preset.json). 프레임·소품과 같은 폴더에서 읽고, 없으면 빈 문자열(= 기본값).
#[tauri::command]
fn get_preset_config(app: AppHandle) -> String {
    frame_dirs(&app).iter().find_map(|d| std::fs::read_to_string(d.join("preset.json")).ok()).unwrap_or_default()
}

const EXTRA_FILES: [&str; 12] = [
    "frame_blink.png",
    "frame_sleepy.png",
    "frame_happy.png",
    "frame_angry_up.png",
    "frame_angry_down.png",
    "frame_pepsi1.png",
    "frame_pepsi2.png",
    "frame_gaze_left.png",
    "frame_gaze_right.png",
    "frame_yawn.png",
    "frame_surprised.png",
    "frame_nod.png",
];

// 선택 프레임(깜빡임·졸음·웃음). 기존 4장과 독립적으로, 파일마다 첫 번째로 찾은 폴더에서 읽는다.
// 응답 형식: 3장 각각 [길이 u32 LE][PNG 바이트], 없는 파일은 길이 0.
#[tauri::command]
fn get_extra_frames(app: AppHandle) -> Response {
    let dirs = frame_dirs(&app);
    let mut out = Vec::new();
    for name in EXTRA_FILES {
        let bytes = dirs.iter().find_map(|d| std::fs::read(d.join(name)).ok()).unwrap_or_default();
        out.extend_from_slice(&(bytes.len() as u32).to_le_bytes());
        out.extend_from_slice(&bytes);
    }
    Response::new(out)
}

#[tauri::command]
fn get_frames(app: AppHandle) -> Response {
    for frames_dir in frame_dirs(&app) {
        let files: Option<Vec<Vec<u8>>> = FRAME_FILES.iter().map(|n| std::fs::read(frames_dir.join(n)).ok()).collect();
        if let Some(files) = files {
            let mut out = Vec::new();
            for f in files {
                out.extend_from_slice(&(f.len() as u32).to_le_bytes());
                out.extend_from_slice(&f);
            }
            return Response::new(out);
        }
    }
    Response::new(Vec::<u8>::new())
}

fn update_center(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        if let (Ok(p), Ok(s)) = (w.outer_position(), w.outer_size()) {
            input::CENTER_X.store(p.x + s.width as i32 / 2, Ordering::Relaxed);
            input::CENTER_Y.store(p.y + s.height as i32 / 2, Ordering::Relaxed);
        }
    }
}

// 설정 상태를 창, 메뉴 체크 표시, 프론트에 반영한다.
fn apply(app: &AppHandle) {
    let state = app.state::<AppState>();
    let s = state.settings.lock().unwrap().clone();
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_size(LogicalSize::new(s.size as f64, s.size as f64));
        let _ = w.set_always_on_top(s.always_on_top);
        let _ = w.set_ignore_cursor_events(s.click_through);
    }
    let menus = app.state::<Menus>();
    for (item, (v, _)) in menus.sizes.iter().zip(SIZES) {
        let _ = item.set_checked(s.size == v);
    }
    for (item, (v, _)) in menus.opacities.iter().zip(OPACITIES) {
        let _ = item.set_checked(s.opacity == v);
    }
    let _ = menus.flip.set_checked(s.flip);
    let _ = menus.always_on_top.set_checked(s.always_on_top);
    let _ = menus.click_through.set_checked(s.click_through);
    let _ = app.emit("settings", &s);
    update_center(app);
    state.dirty.store(true, Ordering::Relaxed);
}

fn change(app: &AppHandle, f: impl FnOnce(&mut Settings)) {
    f(&mut app.state::<AppState>().settings.lock().unwrap());
    apply(app);
}

fn save_now(app: &AppHandle) {
    let state = app.state::<AppState>();
    state.settings.lock().unwrap().save(&state.path);
    state.dirty.store(false, Ordering::Relaxed);
}

fn tray_icon_image() -> Image<'static> {
    // 캐릭터와 무관한 단색 원형 아이콘
    let n = 32u32;
    let mut rgba = Vec::with_capacity((n * n * 4) as usize);
    for y in 0..n {
        for x in 0..n {
            let (dx, dy) = (x as f32 - 15.5, y as f32 - 15.5);
            let inside = dx * dx + dy * dy <= 14.0 * 14.0;
            rgba.extend_from_slice(if inside { &[107, 114, 128, 255] } else { &[0, 0, 0, 0] });
        }
    }
    Image::new_owned(rgba, n, n)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let toggle = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyP);

    tauri::Builder::default()
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, shortcut, event| {
                    if shortcut == &toggle && event.state() == ShortcutState::Pressed {
                        change(app, |s| s.click_through = !s.click_through);
                    }
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![get_settings, get_skin, get_frames, get_extra_frames, get_prop, get_preset_config, list_presets, update_setting, open_skin_folder, reset_position])
        .setup(move |app| {
            use tauri_plugin_global_shortcut::GlobalShortcutExt;
            let handle = app.handle().clone();
            let path = app.path().app_data_dir()?.join("settings.json");
            let loaded = Settings::load(&path);

            let sizes = SIZES
                .iter()
                .map(|(v, label)| CheckMenuItem::with_id(app, format!("size_{v}"), *label, true, loaded.size == *v, None::<&str>))
                .collect::<Result<Vec<_>, _>>()?;
            let opacities = OPACITIES
                .iter()
                .map(|(v, label)| CheckMenuItem::with_id(app, format!("opacity_{v}"), *label, true, loaded.opacity == *v, None::<&str>))
                .collect::<Result<Vec<_>, _>>()?;
            let flip = CheckMenuItem::with_id(app, "flip", "좌우 반전", true, loaded.flip, None::<&str>)?;
            let aot = CheckMenuItem::with_id(app, "always_on_top", "항상 위", true, loaded.always_on_top, None::<&str>)?;
            let ct = CheckMenuItem::with_id(app, "click_through", "클릭 통과", true, loaded.click_through, None::<&str>)?;
            let settings_item = MenuItem::with_id(app, "settings", "설정", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "종료", true, None::<&str>)?;
            let size_sub = Submenu::with_items(app, "크기", true, &sizes.iter().map(|i| i as &dyn tauri::menu::IsMenuItem<Wry>).collect::<Vec<_>>())?;
            let opacity_sub = Submenu::with_items(app, "투명도", true, &opacities.iter().map(|i| i as &dyn tauri::menu::IsMenuItem<Wry>).collect::<Vec<_>>())?;
            let menu = Menu::with_items(app, &[&size_sub, &opacity_sub, &flip, &aot, &ct, &settings_item, &quit])?;

            app.manage(Menus { sizes, opacities, flip, always_on_top: aot, click_through: ct });
            app.manage(AppState { settings: Mutex::new(loaded.clone()), path, dirty: AtomicBool::new(false) });

            TrayIconBuilder::new()
                .icon(Image::from_bytes(include_bytes!("../icons/tray.png")).unwrap_or_else(|_| tray_icon_image()))
                .tooltip("Orbit Keyboard Pet")
                .menu(&menu)
                .on_menu_event(|app, event| {
                    let id = event.id().as_ref();
                    if id == "quit" {
                        save_now(app);
                        app.exit(0);
                    } else if id == "settings" {
                        open_settings(app);
                    } else if let Some(v) = id.strip_prefix("size_").and_then(|v| v.parse().ok()) {
                        change(app, |s| s.size = v);
                    } else if let Some(v) = id.strip_prefix("opacity_").and_then(|v| v.parse().ok()) {
                        change(app, |s| s.opacity = v);
                    } else if id == "flip" {
                        change(app, |s| s.flip = !s.flip);
                    } else if id == "always_on_top" {
                        change(app, |s| s.always_on_top = !s.always_on_top);
                    } else if id == "click_through" {
                        change(app, |s| s.click_through = !s.click_through);
                    }
                })
                .build(app)?;

            // 펫 창이 프레임을 읽기 전에 준비한다
            ensure_default_preset(&handle);
            fall_back_to_public_preset(&handle);

            // 자동 실행 등록은 시작할 때마다 현재 실행 파일 경로로 다시 맞춘다
            autostart::set(loaded.autostart);

            app.global_shortcut().register(toggle)?;

            // 저장된 위치 복원 후 표시
            if let Some(w) = app.get_webview_window("main") {
                if let (Some(x), Some(y)) = (loaded.x, loaded.y) {
                    let _ = w.set_position(PhysicalPosition::new(x, y));
                }
                apply(&handle);
                let _ = w.show();
            }

            // 변경이 있으면 0.5초 간격으로 저장 (드래그 중 과도한 쓰기 방지)
            let saver = handle.clone();
            std::thread::spawn(move || loop {
                std::thread::sleep(Duration::from_millis(500));
                if saver.state::<AppState>().dirty.swap(false, Ordering::Relaxed) {
                    save_now(&saver);
                }
            });

            input::start(handle);
            Ok(())
        })
        .on_window_event(|window, event| match event {
            WindowEvent::Moved(pos) => {
                let app = window.app_handle();
                let state = app.state::<AppState>();
                {
                    let mut s = state.settings.lock().unwrap();
                    s.x = Some(pos.x);
                    s.y = Some(pos.y);
                }
                state.dirty.store(true, Ordering::Relaxed);
                update_center(app);
            }
            WindowEvent::Resized(_) => update_center(window.app_handle()),
            _ => {}
        })
        .run(tauri::generate_context!())
        .expect("error while running desktop-pet");
}

