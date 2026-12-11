import { invoke } from "@tauri-apps/api/core";

export const FRAME_NAMES = ["rest", "tap_left", "tap_right", "mouse"] as const;
export type FrameName = (typeof FRAME_NAMES)[number];

export const EXTRA_NAMES = ["blink", "sleepy", "happy", "angry_up", "angry_down", "pepsi1", "pepsi2", "gaze_left", "gaze_right", "yawn", "surprised", "nod"] as const;
export type ExtraName = (typeof EXTRA_NAMES)[number];

function makeImg(bytes: ArrayBuffer): HTMLImageElement {
  const img = document.createElement("img");
  img.alt = "";
  img.draggable = false;
  img.src = URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
  return img;
}

// 4장이 모두 있을 때만 이미지 요소 4개를 돌려준다. 하나라도 없거나 디코딩에 실패하면 null.
export async function loadFrames(): Promise<Record<FrameName, HTMLImageElement> | null> {
  const buf = await invoke<ArrayBuffer>("get_frames");
  if (buf.byteLength === 0) return null;

  const view = new DataView(buf);
  const imgs: HTMLImageElement[] = [];
  let off = 0;
  for (let i = 0; i < FRAME_NAMES.length; i++) {
    if (off + 4 > buf.byteLength) return null;
    const len = view.getUint32(off, true);
    off += 4;
    if (off + len > buf.byteLength) return null;
    imgs.push(makeImg(buf.slice(off, off + len)));
    off += len;
  }
  try {
    await Promise.all(imgs.map((img) => img.decode()));
  } catch {
    return null;
  }
  return { rest: imgs[0], tap_left: imgs[1], tap_right: imgs[2], mouse: imgs[3] };
}

export type PropName = "prop_zzz.png" | "prop_pepsi.png" | "prop_heart.png" | "prop_exclaim.png" | "prop_bubble.png" | "prop_skull.png";

// 소품 그림. 없거나 깨졌으면 null (그 소품 기능만 꺼진다).
export async function loadProp(name: PropName): Promise<HTMLImageElement | null> {
  const buf = await invoke<ArrayBuffer>("get_prop", { name });
  if (buf.byteLength === 0) return null;
  const img = makeImg(buf);
  try {
    await img.decode();
  } catch {
    return null;
  }
  return img;
}

// preset.json 의 prop 값(#content 기준 %)을 소품에 덮어쓴다. 파일이나 항목이 없거나 숫자가 아니면 CSS 기본값이 남는다.
export async function applyPropLayout(el: HTMLElement): Promise<void> {
  const text = await invoke<string>("get_preset_config");
  if (!text) return;
  try {
    // 메모장이 붙이는 BOM 은 JSON.parse 가 거절하므로 뗀다
    const layout = JSON.parse(text.replace(/^\uFEFF/, ""))?.prop;
    for (const key of ["left", "bottom", "width"] as const) {
      const value: unknown = layout?.[key];
      if (typeof value === "number" && Number.isFinite(value)) el.style[key] = `${value}%`;
    }
  } catch (e) {
    console.warn("preset.json", e);
  }
}

// 선택 프레임은 파일마다 따로 판단한다. 없거나 깨진 것은 결과에서 빠진다.
export async function loadExtraFrames(): Promise<Partial<Record<ExtraName, HTMLImageElement>>> {
  const buf = await invoke<ArrayBuffer>("get_extra_frames");
  const view = new DataView(buf);
  const result: Partial<Record<ExtraName, HTMLImageElement>> = {};
  let off = 0;
  for (const name of EXTRA_NAMES) {
    if (off + 4 > buf.byteLength) break;
    const len = view.getUint32(off, true);
    off += 4;
    if (len > 0 && off + len <= buf.byteLength) {
      const img = makeImg(buf.slice(off, off + len));
      try {
        await img.decode();
        result[name] = img;
      } catch {
        // 깨진 파일은 그 기능만 끈다
      }
    }
    off += len;
  }
  return result;
}
