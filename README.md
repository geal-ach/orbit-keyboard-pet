# Orbit Keyboard Pet (궤도 키보드 펫)

키보드와 마우스 입력에 반응하는 작은 데스크톱 펫입니다. Windows 전용 Tauri 앱입니다.

책상에 앉은 캐릭터가 타이핑에 맞춰 손을 움직이고, 마우스를 잡고, 졸고, 하품하고, 가끔 음료를 마십니다. 연타하면 화를 냅니다.

## 특징

- 어떤 키를 눌렀는지는 기록하지 않습니다. 눌렀다는 사실과 타이밍만 씁니다.
- 네트워크 기능이 없습니다.
- 그림은 PNG 프레임 교체 방식이라, 폴더째 갈아끼우면 스킨이 바뀝니다.
- 크기, 투명도, 좌우 반전, 항상 위에, 클릭 통과, 자동 실행을 설정 창에서 바꿀 수 있습니다.
- 클릭 통과는 Ctrl+Shift+P로도 켜고 끌 수 있습니다.

## 기본 프리셋

- 세일러 폴라리스: 북극성의 수호자. 실버펄 포션병이 책상 위에 있습니다.

## 내 스킨 만들기

`skins-local/presets/` 아래에 폴더를 만들면 프리셋 목록에 뜹니다. 폴더 이름이 곧 프리셋 이름입니다.

기본 네 장이 있어야 합니다.

- `frame_rest.png` 기본 자세
- `frame_tap_left.png` 왼손 타건
- `frame_tap_right.png` 오른손 타건
- `frame_mouse.png` 마우스 잡은 손

아래는 선택입니다. 없는 파일은 그 반응만 꺼집니다.

- `frame_blink.png` 눈 깜빡임
- `frame_happy.png` 웃음
- `frame_sleepy.png` 졸림
- `frame_yawn.png` 하품
- `frame_nod.png` 꾸벅임
- `frame_surprised.png` 깜짝
- `frame_gaze_left.png`, `frame_gaze_right.png` 시선 좌우
- `frame_angry_up.png`, `frame_angry_down.png` 화남 (두 장 다 있어야 합니다)
- `frame_pepsi1.png`, `frame_pepsi2.png` 음료 마시기 (두 장 다 있어야 합니다)
- `prop_pepsi.png` 책상 위 음료
- `prop_heart.png` 마실 때 떠오르는 하트
- `prop_zzz.png` 잘 때 Zzz 생각풍선
- `prop_bubble.png` 졸릴 때 방울
- `prop_exclaim.png` 놀랄 때 느낌표
- `prop_skull.png` 화날 때 해골 배지

책상 위 음료의 위치와 크기는 프리셋 폴더의 `preset.json`으로 정할 수 있습니다. 값은 창 크기 대비 퍼센트입니다.

```json
{ "prop": { "left": 2, "bottom": 0.5, "width": 30 } }
```

파일이 없으면 기본값(left 6.4, bottom 2.8, width 17.3)을 씁니다.

## 출처와 라이선스

- 이 앱은 봉고캣(BongoCat, ayangweb, https://github.com/ayangweb/BongoCat)의 코드를 변형해 만들었습니다. 원본 코드는 Apache License 2.0(LICENSE-APACHE)을 따르며, 이 프로젝트에서 변경·추가한 코드와 기본 프리셋은 MIT 라이선스(LICENSE)를 따릅니다.
- 하트 그림: DontMind8.blogspot.com, CC BY 4.0
- 설정 창 글꼴: 갈무리(Galmuri), OFL 라이선스
- 원본 저작권: Copyright 2025-present ayangweb
