import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export type InputEvent =
  | { kind: "key"; t: number }
  | { kind: "mouse_down"; t: number }
  | { kind: "mouse_other"; t: number }
  | { kind: "mouse_up"; t: number }
  | { kind: "mouse_move"; t: number; dx: number; dy: number };

export type InputHandler = (ev: InputEvent) => void;

// 전역 입력 이벤트 구독. 반응 모듈은 이 함수만 알면 된다.
export function subscribeInput(handler: InputHandler): Promise<UnlistenFn> {
  return listen<InputEvent>("input", (e) => handler(e.payload));
}
