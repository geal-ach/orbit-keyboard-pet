import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

interface Settings {
  size: number;
  opacity: number;
  flip: boolean;
  always_on_top: boolean;
  click_through: boolean;
  autostart: boolean;
  skin_preset: string;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const range = (id: string) => $<HTMLInputElement>(id);

const preset = $<HTMLSelectElement>("skin_preset");
let selected = "";

// presets/ 아래 폴더 이름으로 선택지를 채운다. 저장된 이름이 없으면 빈 칸으로 둔다.
async function fillPresets(): Promise<void> {
  const names = await invoke<string[]>("list_presets");
  preset.replaceChildren(...names.map((n) => new Option(n, n)));
  preset.value = selected;
}

function show(s: Settings): void {
  selected = s.skin_preset;
  preset.value = selected;
  for (const k of ["size", "opacity"] as const) {
    range(k).value = String(s[k]);
    $(k + "_v").textContent = k === "opacity" ? s[k] + "%" : String(s[k]);
  }
  for (const k of ["flip", "always_on_top", "click_through", "autostart"] as const) {
    range(k).checked = s[k];
  }
}

for (const k of ["size", "opacity"]) {
  range(k).addEventListener("input", () => {
    $(k + "_v").textContent = range(k).value + (k === "opacity" ? "%" : "");
    void invoke("update_setting", { key: k, value: Number(range(k).value) });
  });
}
for (const k of ["flip", "always_on_top", "click_through", "autostart"]) {
  range(k).addEventListener("change", () => void invoke("update_setting", { key: k, value: range(k).checked }));
}
preset.addEventListener("change", () => void invoke("update_setting", { key: "skin_preset", value: preset.value }));
// 창을 다시 띄웠을 때 새로 넣은 폴더가 보이게 한다
window.addEventListener("focus", () => void fillPresets());
$("open_skin").addEventListener("click", () => void invoke("open_skin_folder"));
$("reset_pos").addEventListener("click", () => void invoke("reset_position"));

void (async () => {
  show(await invoke<Settings>("get_settings"));
  await fillPresets();
  // 트레이 메뉴나 단축키로 바뀐 값도 따라간다
  await listen<Settings>("settings", (e) => show(e.payload));
})();
