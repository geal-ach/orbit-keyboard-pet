import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { applyPropLayout, loadExtraFrames, loadFrames, loadProp } from "./frames";
import { subscribeInput, type InputHandler } from "./input";
import { attachFrameReactions, attachReactions } from "./reactions";

interface Settings {
  size: number;
  opacity: number;
  flip: boolean;
  always_on_top: boolean;
  click_through: boolean;
  skin_preset: string;
}

const view = document.getElementById("view") as HTMLElement;
const skin = document.getElementById("skin") as HTMLImageElement;
const framesBox = document.getElementById("frames") as HTMLElement;
const react = document.getElementById("react") as HTMLElement;
const prop = document.getElementById("prop") as HTMLElement;
const heartBox = document.getElementById("hprop") as HTMLElement;
const content = document.getElementById("content") as HTMLElement;
const exclaimBox = document.getElementById("xprop") as HTMLElement;
const bubblesBox = document.getElementById("nprop") as HTMLElement;
const skullBox = document.getElementById("sprop") as HTMLElement;

// 스킨 파일이 없을 때 쓰는 단색 실루엣 (캐릭터 이미지 아님)
const PLACEHOLDER =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g fill="#6b7280"><circle cx="50" cy="32" r="18"/><path d="M20 92c0-22 12-38 30-38s30 16 30 38z"/></g></svg>`,
  );

// 투명도와 좌우 반전은 표시 전체(단일 스킨, 프레임 모두)에 걸어 손 프레임도 함께 뒤집힌다.
function applySettings(s: Settings): void {
  view.style.opacity = String(s.opacity / 100);
  view.style.transform = s.flip ? "scaleX(-1)" : "none";
  // 말풍선은 #view 바깥이라 뒤집히지 않는다. 투명도만 맞추고 위치만 반대쪽으로 옮긴다.
  prop.style.opacity = String(s.opacity / 100);
  prop.classList.toggle("flipped", s.flip);
  // 하트는 뒤집지 않고 배치도 반전과 무관하다. 투명도만 함께 건다.
  heartBox.style.opacity = String(s.opacity / 100);
  exclaimBox.style.opacity = String(s.opacity / 100);
  bubblesBox.style.opacity = String(s.opacity / 100);
  // 해골 배지는 글자가 있어 뒤집지 않는다. flipped 표시를 보고 reactions 가 자리와 날아오는 방향을 바꾼다
  skullBox.style.opacity = String(s.opacity / 100);
  skullBox.classList.toggle("flipped", s.flip);
}

async function loadSkin(): Promise<void> {
  const buf = await invoke<ArrayBuffer>("get_skin");
  skin.src = buf.byteLength > 0 ? URL.createObjectURL(new Blob([buf], { type: "image/png" })) : PLACEHOLDER;
}

// 프리셋을 바꾼 뒤의 다시 읽기임을 새 화면에 알리는 표시
const SWITCHED = "preset-switched";

async function main(): Promise<void> {
  const switched = sessionStorage.getItem(SWITCHED) !== null;
  sessionStorage.removeItem(SWITCHED);
  // 다시 읽는 동안에도 크기·투명도·반전이 그대로 보이게 먼저 적용한다
  const loaded = await invoke<Settings>("get_settings");
  applySettings(loaded);

  const unlisteners: Promise<UnlistenFn>[] = [];
  const subscribe = (handler: InputHandler) => {
    const p = subscribeInput(handler);
    unlisteners.push(p);
    return p;
  };
  // 프리셋이 바뀌면 앱은 그대로 두고 펫 화면만 새로 읽는다. 반응 상태와 타이머가 모두 처음으로 돌아간다.
  let reloading = false;
  const onSettings = async (s: Settings) => {
    applySettings(s);
    if (s.skin_preset === loaded.skin_preset || reloading) return;
    reloading = true;
    for (const un of await Promise.all(unlisteners)) un();
    sessionStorage.setItem(SWITCHED, "1");
    window.location.reload();
  };

  const frames = await loadFrames();
  if (frames) {
    // 프레임 모드: 손 프레임 교체만 쓰고 전체 기울기 반응은 끈다
    skin.hidden = true;
    framesBox.hidden = false;
    const extras = await loadExtraFrames();
    for (const img of [...Object.values(frames), ...Object.values(extras)]) framesBox.appendChild(img);
    const [bubble, heart, can, exclaim, nose, skull] = await Promise.all([
      loadProp("prop_zzz.png"),
      loadProp("prop_heart.png"),
      loadProp("prop_pepsi.png"),
      loadProp("prop_exclaim.png"),
      loadProp("prop_bubble.png"),
      loadProp("prop_skull.png"),
    ]);
    if (bubble) {
      bubble.id = "bubble";
      prop.appendChild(bubble);
    }
    if (heart) {
      // 크기가 다른 하트 여러 개: [왼쪽%, 위%, 폭%, 주기 s, 지연 s] (창 기준, 얼굴과 캔을 피한 가장자리·머리 위 공간)
      const spots = [
        [6, 14, 12, 1.5, 0],
        [82, 12, 13, 1.7, -0.6],
        [20, 2, 7, 1.3, -0.3],
        [70, 3, 9, 1.6, -1.0],
        [3, 38, 8, 1.4, -0.8],
        [89, 36, 7, 1.5, -0.2],
        [88, 56, 6, 1.2, -0.5],
      ];
      for (const [l, t, w, dur, delay] of spots) {
        const h = heart.cloneNode() as HTMLImageElement;
        h.className = "h";
        h.style.cssText = `left:${l}%;top:${t}%;width:${w}%;animation-duration:${dur}s;animation-delay:${delay}s`;
        heartBox.appendChild(h);
      }
    }
    if (can) {
      // 책상 캔은 프레임과 같은 #view 안(#content)에 두어 반전·투명도가 함께 걸린다
      can.id = "can";
      await applyPropLayout(can);
      content.appendChild(can);
    }
    if (exclaim) exclaimBox.appendChild(exclaim);
    if (skull) {
      // 자리 네 개
      for (let i = 0; i < 4; i++) {
        const badge = document.createElement("div");
        badge.className = "badge";
        badge.appendChild(skull.cloneNode());
        skullBox.appendChild(badge);
      }
    }
    if (nose) {
      // 크기가 다른 방울 여러 개: [왼쪽%, 위%, 폭%, 주기 s, 지연 s]. 머리 옆쪽에서 떠오르다 끝에서 터진다.
      const spots = [
        [14, 46, 6, 5.2, 0],
        [6, 60, 4, 4.4, -1.8],
        [21, 56, 3.5, 6.0, -3.1],
        [82, 50, 5, 4.8, -0.9],
        [90, 62, 3.5, 5.6, -2.6],
      ];
      for (const [l, t, w, dur, delay] of spots) {
        const b = nose.cloneNode() as HTMLImageElement;
        b.className = "b";
        b.style.cssText = `left:${l}%;top:${t}%;width:${w}%;animation-duration:${dur}s;animation-delay:${delay}s`;
        bubblesBox.appendChild(b);
      }
    }
    attachFrameReactions(
      frames,
      extras,
      { bubble, heart: heart ? heartBox : null, can, exclaim: exclaim ? exclaimBox : null, nose: nose ? bubblesBox : null, skull: skull ? skullBox : null },
      subscribe,
      !switched,
    );
  } else {
    await loadSkin();
    attachReactions(react, subscribe);
  }
  const settingsListener = listen<Settings>("settings", (e) => void onSettings(e.payload));
  unlisteners.push(settingsListener);
  await settingsListener;
  // 읽는 사이에 바뀐 값(프리셋 포함)을 놓치지 않는다
  await onSettings(await invoke<Settings>("get_settings"));

  // 클릭 통과가 꺼져 있을 때만 이 이벤트가 도착하므로 곧바로 드래그를 시작한다
  document.addEventListener("pointerdown", (e) => {
    if (e.button === 0) void getCurrentWindow().startDragging();
  });
}

void main();

