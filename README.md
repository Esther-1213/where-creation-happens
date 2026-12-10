# Plantune — Where does creation happen?

토마토 한 그루의 14일(실제 실험 데이터)이 음악이 되는 인터랙티브 전시.
관객은 질문에 하나씩 답하며 곡의 속도·화음·악기·데이터를 소리로 바꾸는 방법·해석을 정하고,
완성된 곡의 파형과 "무엇이 왜 바뀌었는지" 해설을 본 뒤 자기 페이지로 저장합니다.

- 사이트: `sonification/` (정적 파일, 빌드 없음)
- 배포: `main`에 머지되면 GitHub Actions가 GitHub Pages로 자동 배포 (`.github/workflows/pages.yml`)
  - 처음 한 번: 저장소 **Settings → Pages → Source: GitHub Actions** 선택
- 응답·내 페이지·갤러리 저장: 구글 시트 + Apps Script → [docs/SETUP-google-sheet.md](docs/SETUP-google-sheet.md)
  - 연결 전에는 이 기기(브라우저)에만 저장되고, 내 페이지 링크에 선택이 담깁니다.

## 로컬에서 보기
    cd sonification && python3 -m http.server 8000   # → http://localhost:8000

## 파일
| 파일 | 역할 |
|---|---|
| `config.js` | 운영 설정 (구글 시트 주소) |
| `content.js` | 질문·선택지·쉬운 용어 설명 (한/영) |
| `engine.js` | 작곡 규칙 + Web Audio 엔진 + 파형 분석 (외부 라이브러리 없음, 생성형 AI 없음) |
| `app.js` | 화면 흐름: 첫 화면 → 질문 11개 → 나의 악보 → 저장 → 내 페이지 / 갤러리 |
| `store.js` | 구글 시트 저장·불러오기, 연결 실패 시 기기 저장 |
| `visuals.js` | 픽셀 토마토와 데이터 오버레이, 재생 중 시기별 화면 색 |
| `data.js` | Zenodo 12800065 토마토 생리 데이터 집계값 |

## 피아노 음원
`sonification/assets/piano/`에 Salamander 샘플(mp3, C2·Ds2·Fs2·A2 … C7)을 넣으면 오프라인에서도 녹음 피아노를 씁니다.
없으면 온라인 Salamander → 내장 합성 피아노 순으로 사용합니다.

## 서체
Unbounded(영문 제목), Black Han Sans(한글 제목), IBM Plex Sans KR(본문), IBM Plex Mono(라벨)를
jsDelivr(fontsource)에서 불러옵니다. 모두 SIL OFL. 인터넷 없는 전시장에서 쓰려면 woff2 파일을
`sonification/assets/fonts/`에 넣고 `style.css`에 `@font-face`로 연결하면 됩니다.

## 라이선스
Unbounded·Black Han Sans·IBM Plex: SIL OFL 1.1 · qrcode-generator: MIT (Kazuhiko Arase) · Salamander Grand Piano: Alexander Holm, CC BY 3.0
