import type { ExtraName, FrameName } from "./frames";
import type { InputEvent, InputHandler } from "./input";

type Subscribe = (handler: InputHandler) => Promise<unknown>;
type Hand = "rest" | "tap_left" | "tap_right" | "mouse";
type Mode = "active" | "sleepy" | "sleep";

const KEY_HOLD_MS = 120;
const MOUSE_HOLD_MS = 150;
const BLINK_MIN_MS = 2800;
const BLINK_MAX_MS = 5500;
const BLINK_HOLD_MS = 130;
const START_HAPPY_MS = 700;
const WAKE_HAPPY_MS = 700;
const RANDOM_HAPPY_MS = 600;
const RECENT_KEY_MS = 3000;
const ANGRY_WINDOW_MS = 1000;
const ANGRY_KEYS = 15;
const ANGRY_SWAP_MS = 110;
const ANGRY_END_GAP_MS = 300;
const DRINK_UP_MS = 350;
const DRINK_SIP_MS = 1100;
const YAWN_MS = 1400;
const NOD_UP_MS = 2200; // 졸린 얼굴을 보이는 시간
const NOD_DOWN_MS = 700; // 고개 숙인 프레임을 보이는 시간
const SURPRISE_MS = 600;
const EXCLAIM_ANGRY_MS = 400;
const SKULL_FLY_MS = 220; // 정면에서 커지며 다가와 닿기까지
const SKULL_FROM_SCALE = 0.2; // 나타날 때 크기
const SKULL_IMPACT_MS = 80; // 닿는 순간 찌그러졌다 돌아오는 시간
const SKULL_SHAKE_MS = 120; // 이어지는 충격 흔들림
const SKULL_STACK_MS = 300; // 화남이 이어질 때 다음 배지가 날아오는 간격
const SKULL_LINGER_MS = 500; // 화남이 끝난 뒤 남아 있는 시간
// 캐릭터를 둘러싼 네 귀퉁이 [왼쪽%, 위%] (창 기준, 채우는 순서): 머리 위 왼쪽·오른쪽, 어깨 옆 왼쪽·오른쪽.
// 배지 폭 25%(style.css)라 서로 겹치지 않고 얼굴을 비운다. 좌우 대칭이라 반전해도 같은 자리를 쓴다.
const SKULL_SLOTS = [
  [8, 8],
  [67, 8],
  [2, 55],
  [73, 55],
];
const GAZE_IDLE_MS = 600; // 마우스가 이 시간 넘게 멈추면 시선을 거둔다
const GAZE_DEAD_ZONE = 0.12; // 창 폭 대비 중심 근처 비율
const DIRECTION_RANGE_PX = 400; // input.rs 의 방향 정규화 폭과 같다

// VITE_FAST=1 로 빌드한 시험용 빌드에서만 졸음·수면·랜덤 웃음·마시기 시간을 줄인다. 최종 빌드는 아래 기본값.
const FAST = import.meta.env.VITE_FAST === "1";
const SLEEPY_AFTER_MS = FAST ? 6_000 : 60_000;
const SLEEP_AFTER_MS = FAST ? 15_000 : 120_000;
const HAPPY_CHECK_MIN_MS = FAST ? 3_000 : 5_000;
const HAPPY_CHECK_MAX_MS = FAST ? 5_000 : 10_000;
const HAPPY_COOLDOWN_MS = FAST ? 5_000 : 10_000;
const DRINK_CHECK_MIN_MS = FAST ? 3_000 : 25_000;
const DRINK_CHECK_MAX_MS = FAST ? 5_000 : 45_000;
const DRINK_COOLDOWN_MS = FAST ? 6_000 : 45_000;

const rand = (min: number, max: number) => min + Math.random() * (max - min);

export interface Props {
  bubble: HTMLElement | null; // 수면 말풍선
  heart: HTMLElement | null; // 마시는 동안 뜨는 하트
  can: HTMLElement | null; // 책상 위 펩시 캔
  exclaim: HTMLElement | null; // 머리 위 느낌표
  nose: HTMLElement | null; // 졸음·수면 방울 묶음
  skull: HTMLElement | null; // 화남 해골 배지
}

// 프레임 모드 반응: 입력에 맞춰 프레임 그림을 통째로 교체한다. 같은 입력 구독 위에서 동작한다.
// 우선순위: 웃음(깜짝) > 수면 > 졸음 > 하품 > 마시기 > 화남 > 드래그 손 > 입력(손) 프레임 > 시선 > 깜빡임. 유휴 판정과 연타 판정에는 입력 시각만 쓴다.
export function attachFrameReactions(
  frames: Record<FrameName, HTMLElement>,
  extras: Partial<Record<ExtraName, HTMLElement>>,
  props: Props,
  subscribe: Subscribe,
  greet = true, // 시작 인사 웃음. 프리셋을 바꿔 다시 읽을 때는 끄고 기본 자세로 시작한다
): void {
  const all: Record<string, HTMLElement | undefined> = { ...frames, ...extras };
  const canAngry = !!(extras.angry_up && extras.angry_down);
  const canDrink = !!(extras.pepsi1 && extras.pepsi2);
  let shown = "";
  let hand: Hand = "rest";
  let nextSide: "tap_left" | "tap_right" = "tap_left";
  let mode: Mode = "active";
  let blinking = false;
  let happyActive = false;
  let happyFrame: "happy" | "surprised" = "happy";
  let yawning = false;
  let nodDown = false;
  let dragging = false;
  let gaze: "gaze_left" | "gaze_right" | null = null;
  let angryOn = false;
  let angryUp = true;
  let drinkStage: 0 | 1 | 2 = 0;
  let pending: { name: Hand; ms: number } | null = null;
  let keyTimes: number[] = [];
  let lastKeyAt = -Infinity;
  let lastHappyAt = -Infinity;
  let lastDrinkEndAt = -Infinity;
  let handTimer: number | undefined;
  let sleepyTimer: number | undefined;
  let sleepTimer: number | undefined;
  let angrySwapTimer: number | undefined;
  let angryEndTimer: number | undefined;
  let drinkTimer: number | undefined;
  let yawnTimer: number | undefined;
  let nodTimer: number | undefined;
  let gazeTimer: number | undefined;
  let exclaimTimer: number | undefined;
  const view = document.getElementById("view");
  const flipped = () => !!view && view.style.transform.includes("-1");

  const render = () => {
    // 말풍선은 수면 상태일 때만. 입력으로 mode가 active가 되면 같은 렌더에서 꺼진다.
    props.bubble?.classList.toggle("on", mode === "sleep");
    // 방울은 하품·졸음·수면 동안 뜬다
    props.nose?.classList.toggle("on", mode !== "active" || yawning);
    let name: string;
    if (happyActive) name = happyFrame;
    else if (mode === "sleep") name = extras.blink ? "blink" : extras.sleepy ? "sleepy" : "rest";
    else if (mode === "sleepy") name = nodDown && extras.nod ? "nod" : extras.sleepy ? "sleepy" : "rest";
    else if (yawning && extras.yawn) name = "yawn";
    else if (drinkStage === 1) name = "pepsi1";
    else if (drinkStage === 2) name = "pepsi2";
    else if (angryOn) name = angryUp ? "angry_up" : "angry_down";
    else if (dragging) name = "mouse";
    else if (hand !== "rest") name = hand;
    else if (gaze && extras[gaze]) name = gaze;
    else if (blinking) name = "blink";
    else name = "rest";
    // 마시는 프레임이 보이는 동안만 하트가 뜨고, 손에 든 캔과 겹치지 않게 책상 캔을 숨긴다.
    const drinking = name === "pepsi1" || name === "pepsi2";
    props.heart?.classList.toggle("on", drinking);
    props.can?.classList.toggle("hidden", drinking);
    if (name === shown) return;
    if (shown) all[shown]?.classList.remove("on");
    all[name]?.classList.add("on");
    shown = name;
  };

  const hold = (name: Hand, ms: number) => {
    if (happyActive) {
      // 웃는 동안은 손 프레임 교체를 멈추고, 끝나면 마지막 입력 반응을 이어서 보인다
      pending = { name, ms };
      return;
    }
    hand = name;
    blinking = false;
    render();
    window.clearTimeout(handTimer);
    handTimer = window.setTimeout(() => {
      hand = "rest";
      render();
    }, ms);
  };

  const showExclaim = (ms: number) => {
    if (!props.exclaim) return;
    props.exclaim.classList.add("on");
    window.clearTimeout(exclaimTimer);
    exclaimTimer = window.setTimeout(() => props.exclaim?.classList.remove("on"), ms);
  };

  const startHappy = (ms: number, frame: "happy" | "surprised" = "happy") => {
    if (!extras[frame]) return;
    happyFrame = frame;
    happyActive = true;
    lastHappyAt = performance.now();
    window.clearTimeout(handTimer);
    hand = "rest";
    render();
    window.setTimeout(() => {
      happyActive = false;
      const p = pending;
      pending = null;
      if (p) hold(p.name, p.ms);
      else render();
    }, ms);
  };

  // 해골 배지: 좌우에서 번갈아 날아와 머리에 쌓이고, 화남이 끝나면 잠시 뒤 전부 사라진다
  const badges = props.skull ? (Array.from(props.skull.children) as HTMLElement[]) : [];
  let skullCount = 0;
  let skullStackTimer: number | undefined;
  let skullHideTimer: number | undefined;
  const still = "translate(0%, 0%) scale(1, 1)";
  const jolt = (x: number, y: number) => `translate(${x}%, ${y}%) scale(1, 1)`;

  // 다음 자리에 한 개를 날려 보낸다. 다 찼으면 붙어 있는 배지들이 맞은 듯 흔들리기만 한다.
  // 배지 묶음(.badge)은 다가오는 확대만, 안의 그림은 충돌 뒤 찌그러짐과 흔들림만 맡는다.
  const throwSkull = () => {
    if (skullCount >= badges.length) {
      const frames = [still, jolt(-4, 2), jolt(4, -2), jolt(-2, 1), still].map((transform) => ({ transform }));
      for (const b of badges) b.firstElementChild?.animate(frames, SKULL_SHAKE_MS);
      return;
    }
    const i = skullCount++;
    const [left, top] = SKULL_SLOTS[i];
    const b = badges[i];
    b.style.left = `${left}%`;
    b.style.top = `${top}%`;
    b.classList.add("on");
    // 제자리에서 작게 나타나 등속으로 커지고 감속 없이 멈춘다
    b.animate([{ transform: `scale(${SKULL_FROM_SCALE})` }, { transform: "scale(1)" }], SKULL_FLY_MS);
    b.firstElementChild?.animate(
      [still, "translate(0%, 0%) scale(1.14, 0.84)", still, jolt(-4, 2), jolt(4, -2), jolt(-2, 1), still].map((transform, k) => ({
        transform,
        offset: [0, 0.2, 0.4, 0.55, 0.7, 0.85, 1][k],
      })),
      { duration: SKULL_IMPACT_MS + SKULL_SHAKE_MS, delay: SKULL_FLY_MS },
    );
  };

  const clearSkulls = () => {
    for (const b of badges) b.classList.remove("on");
    skullCount = 0;
  };

  const startSkulls = () => {
    window.clearTimeout(skullHideTimer);
    window.clearInterval(skullStackTimer);
    if (!badges.length) return;
    clearSkulls();
    throwSkull();
    skullStackTimer = window.setInterval(throwSkull, SKULL_STACK_MS);
  };

  const stopSkulls = () => {
    window.clearInterval(skullStackTimer);
    skullHideTimer = window.setTimeout(clearSkulls, SKULL_LINGER_MS);
  };

  const endAngry = () => {
    if (!angryOn) return;
    angryOn = false;
    window.clearInterval(angrySwapTimer);
    window.clearTimeout(angryEndTimer);
    stopSkulls();
    render();
  };

  const startAngry = () => {
    angryOn = true;
    angryUp = true;
    showExclaim(EXCLAIM_ANGRY_MS);
    startSkulls();
    window.clearInterval(angrySwapTimer);
    angrySwapTimer = window.setInterval(() => {
      angryUp = !angryUp;
      render();
    }, ANGRY_SWAP_MS);
    render();
  };

  const endDrink = () => {
    if (!drinkStage) return;
    window.clearTimeout(drinkTimer);
    drinkStage = 0;
    lastDrinkEndAt = performance.now();
    render();
  };

  const startDrink = () => {
    drinkStage = 1;
    window.clearTimeout(handTimer);
    hand = "rest";
    render();
    // 눈 뜬 채 캔을 드는 프레임은 짧게, 곧바로 눈을 감고 마시는 프레임으로 넘어간다
    drinkTimer = window.setTimeout(() => {
      drinkStage = 2;
      render();
      drinkTimer = window.setTimeout(endDrink, DRINK_SIP_MS);
    }, DRINK_UP_MS);
  };

  // 졸린 동안 졸린 얼굴과 고개 숙인 프레임을 번갈아 보인다. 프레임 교체뿐이고 움직임은 없다.
  const stopNod = () => {
    window.clearTimeout(nodTimer);
    nodDown = false;
  };

  const startNod = () => {
    stopNod();
    if (!extras.nod || !extras.sleepy) return;
    const step = (down: boolean) => {
      if (mode !== "sleepy") return;
      nodDown = down;
      render();
      nodTimer = window.setTimeout(() => step(!down), down ? NOD_DOWN_MS : NOD_UP_MS);
    };
    step(false);
  };

  const armIdleTimers = () => {
    stopNod();
    window.clearTimeout(sleepyTimer);
    window.clearTimeout(sleepTimer);
    window.clearTimeout(yawnTimer);
    yawning = false;
    // 하품은 졸음 판정 시각(SLEEPY_AFTER_MS)의 앞부분을 차지한다
    if (extras.yawn) {
      yawnTimer = window.setTimeout(() => {
        if (mode !== "active") return;
        endDrink();
        yawning = true;
        render();
      }, SLEEPY_AFTER_MS - YAWN_MS);
    }
    if (extras.sleepy || extras.yawn) {
      sleepyTimer = window.setTimeout(() => {
        yawning = false;
        if (extras.sleepy) mode = "sleepy";
        render();
        if (mode === "sleepy") startNod();
      }, SLEEPY_AFTER_MS);
    }
    if (extras.blink) {
      sleepTimer = window.setTimeout(() => {
        stopNod();
        mode = "sleep";
        render();
      }, SLEEP_AFTER_MS);
    }
  };

  const scheduleBlink = () => {
    window.setTimeout(() => {
      if (extras.blink && mode === "active" && hand === "rest" && !happyActive && !drinkStage && !angryOn && !yawning && !gaze && !dragging) {
        blinking = true;
        render();
        window.setTimeout(() => {
          blinking = false;
          render();
        }, BLINK_HOLD_MS);
      }
      scheduleBlink();
    }, rand(BLINK_MIN_MS, BLINK_MAX_MS));
  };

  const scheduleRandomHappy = () => {
    window.setTimeout(() => {
      const now = performance.now();
      if (
        mode === "active" &&
        !drinkStage &&
        now - lastKeyAt <= RECENT_KEY_MS &&
        now - lastHappyAt >= HAPPY_COOLDOWN_MS
      ) {
        startHappy(RANDOM_HAPPY_MS);
      }
      scheduleRandomHappy();
    }, rand(HAPPY_CHECK_MIN_MS, HAPPY_CHECK_MAX_MS));
  };

  const scheduleDrink = () => {
    window.setTimeout(() => {
      const now = performance.now();
      if (
        mode === "active" &&
        !yawning &&
        !happyActive &&
        !angryOn &&
        !drinkStage &&
        hand === "rest" &&
        now - lastDrinkEndAt >= DRINK_COOLDOWN_MS
      ) {
        startDrink();
      }
      scheduleDrink();
    }, rand(DRINK_CHECK_MIN_MS, DRINK_CHECK_MAX_MS));
  };

  const onInput = (name: Hand, ms: number, isKey: boolean) => {
    const now = performance.now();
    if (isKey) {
      lastKeyAt = now;
      keyTimes.push(now);
      keyTimes = keyTimes.filter((t) => now - t <= ANGRY_WINDOW_MS);
    }
    endDrink(); // 마시는 도중 입력이 오면 즉시 끝내고 입력 반응을 보인다
    blinking = false;
    const wasAsleep = mode !== "active" || yawning;
    const fromSleep = mode === "sleep";
    mode = "active";
    armIdleTimers();
    if (wasAsleep) {
      // 자다 깰 때는 놀란 얼굴과 느낌표, 졸음·하품에서 깰 때는 기존대로 웃는 얼굴
      if (fromSleep && extras.surprised) {
        startHappy(SURPRISE_MS, "surprised");
        showExclaim(SURPRISE_MS);
      } else startHappy(WAKE_HAPPY_MS);
    }
    hold(name, ms);
    if (isKey && canAngry) {
      if (angryOn) {
        window.clearTimeout(angryEndTimer);
        angryEndTimer = window.setTimeout(endAngry, ANGRY_END_GAP_MS);
      } else if (!wasAsleep && !happyActive && keyTimes.length >= ANGRY_KEYS) {
        startAngry();
        angryEndTimer = window.setTimeout(endAngry, ANGRY_END_GAP_MS);
      }
    }
  };

  frames.rest.classList.add("on");
  shown = "rest";
  if (greet) startHappy(START_HAPPY_MS);
  armIdleTimers();
  if (extras.blink) scheduleBlink();
  if (extras.happy) scheduleRandomHappy();
  if (canDrink) scheduleDrink();

  void subscribe((ev: InputEvent) => {
    if (ev.kind === "key") {
      const side = nextSide;
      nextSide = side === "tap_left" ? "tap_right" : "tap_left";
      onInput(side, KEY_HOLD_MS, true);
    } else if (ev.kind === "mouse_down") {
      // 왼쪽 버튼: 어디서 눌렀든 뗄 때까지 마우스 손을 유지한다 (고정 시간 없음)
      dragging = true;
      onInput("rest", 0, false);
    } else if (ev.kind === "mouse_other") {
      onInput("mouse", MOUSE_HOLD_MS, false);
    } else if (ev.kind === "mouse_up") {
      if (dragging) {
        dragging = false;
        render();
      }
    } else if (ev.kind === "mouse_move") {
      // 커서가 창 중심 기준 어느 쪽인지만 본다. 중심 근처에서는 기본 자세, 방향이 바뀔 때만 교체한다.
      const dead = (GAZE_DEAD_ZONE * window.innerWidth * window.devicePixelRatio) / DIRECTION_RANGE_PX;
      let next: "gaze_left" | "gaze_right" | null = null;
      if (Math.abs(ev.dx) >= dead) {
        const screenLeft = ev.dx < 0;
        next = screenLeft !== flipped() ? "gaze_left" : "gaze_right";
      }
      // 움직이는 동안만 시선을 보인다: 마지막 이동 후 GAZE_IDLE_MS 지나면 정면으로 돌아간다
      window.clearTimeout(gazeTimer);
      if (next) {
        gazeTimer = window.setTimeout(() => {
          gaze = null;
          render();
        }, GAZE_IDLE_MS);
      }
      if (next !== gaze) {
        gaze = next;
        render();
      }
    }
  });

  // 펫 위에서 왼쪽 버튼을 누른 채인 동안이 드래그 상태다. 창 이동 여부는 보지 않고, 떼는 것은 mouse_up 으로 안다.
  document.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    dragging = true;
    blinking = false;
    render();
  });
}
// 합본 1장용 임시 반응. 레이어 단계에서 이 모듈만 교체한다.
export function attachReactions(el: HTMLElement, subscribe: Subscribe): void {
  let tiltSign = 1;
  let current: Animation | null = null;

  const play = (keyframes: Keyframe[], duration: number) => {
    current?.cancel();
    current = el.animate(keyframes, { duration, easing: "ease-out" });
  };

  const onKey = () => {
    const sign = tiltSign;
    tiltSign = -tiltSign;
    play(
      [
        { transform: "rotate(0deg) translateY(0px)" },
        { transform: `rotate(${2 * sign}deg) translateY(-2px)`, offset: 0.4 },
        { transform: "rotate(0deg) translateY(0px)" },
      ],
      80,
    );
  };

  const onMouseDown = () => {
    play([{ transform: "scale(1)" }, { transform: "scale(0.97)", offset: 0.4 }, { transform: "scale(1)" }], 100);
  };

  void subscribe((ev: InputEvent) => {
    if (ev.kind === "key") onKey();
    else if (ev.kind === "mouse_down" || ev.kind === "mouse_other") onMouseDown();
  });
}

