# Living Score — Where Does Creation Happen?

토마토 생리 데이터(Zenodo 12800065)와 관객의 결정으로 연주되는 인터랙티브 전시.

## 실행
이 폴더를 그대로 정적 호스팅(GitHub Pages 등)하거나 로컬 서버로 엽니다.
    python3 -m http.server 8000   →  http://localhost:8000

## 구조
    index.html · style.css · app.js     화면
    engine.js                           작곡 규칙 + Web Audio 엔진 (외부 라이브러리 없음)
    data.js                             측정일·처리군별 집계값
    assets/fonts/                       고운바탕, IBM Plex Sans KR (OFL, woff2 서브셋)
    assets/EditorialSerif*.otf          P052 (URW Base35)

## 피아노 음원
1. `assets/piano/` 에 Salamander 샘플 mp3(C2, Ds2, Fs2, A2 … C7)가 있으면 사용
2. 없으면 온라인 Salamander 샘플(tonejs.github.io) 시도
3. 둘 다 안 되면 내장 합성 피아노 — 완전 오프라인 동작
실제로 사용된 음원은 화면에 표시됩니다.

## 라이선스
고운바탕·IBM Plex Sans KR: SIL OFL 1.1 (assets/fonts/OFL-*.txt)
P052: URW Base35 (assets/URW-Base35.txt)
Salamander Grand Piano: Alexander Holm, CC BY 3.0
