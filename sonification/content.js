/*
 * 화면에 나오는 모든 말: 질문, 선택지, 쉬운 용어 설명.
 * 원칙: 일상어를 먼저, 정확한 과학 용어는 작게 뒤에.
 * 각 항목은 { ko, en } 입니다.
 */

window.CONTENT = (() => {
  "use strict";

  const L = (ko, en) => ({ ko, en });


  /* ── 식물 용어: 쉬운 말 → 정확한 말 ─────── */

  const TERMS = {
    photo: {
      plain: L("잎이 일하는 힘", "How hard the leaf is working"),
      term: L("순광합성률", "Net photosynthesis rate"),
      unit: "µmol CO₂ m⁻² s⁻¹",
      what: L(
        "잎이 햇빛과 이산화탄소로 양분을 만드는 속도. 값이 클수록 잎이 바쁘게 일합니다.",
        "How fast the leaf turns sunlight and carbon dioxide into food. A bigger number means the plant is busy working."
      ),
      why: L(
        "물이나 영양이 모자라면 잎은 일을 줄입니다. 가뭄 토마토는 7일째에 처음의 3분의 1까지 느려졌습니다.",
        "Short of water or nutrients, the leaf slows down. The drought tomato fell to a third of its day-0 pace by day 7."
      )
    },
    cond: {
      plain: L("잎의 숨구멍이 열린 정도", "How open the leaf's pores are"),
      term: L("기공전도도", "Stomatal conductance"),
      unit: "mol m⁻² s⁻¹",
      what: L(
        "잎 뒷면의 작은 숨구멍, 기공. 이곳으로 공기가 들어오고 수증기가 나갑니다.",
        "The underside of a leaf is covered in tiny pores called stomata. Air comes in and water vapour goes out through them."
      ),
      why: L(
        "가물면 식물은 물을 아끼려고 기공을 닫습니다. 대신 이산화탄소도 덜 들어와 양분을 덜 만듭니다.",
        "In drought the plant closes its pores to save water. Less carbon dioxide gets in, so it makes less food."
      )
    },
    water: {
      plain: L("줄기와 잎이 머금은 물", "Water held in stems and leaves"),
      term: L("지상부 수분 질량 비율", "Shoot water mass fraction"),
      unit: "(FW − DW) / FW",
      what: L(
        "줄기와 잎 무게 중 물의 비율. 생 무게와 말린 무게를 비교해 구합니다.",
        "The share of a shoot's weight that is water, found by comparing its fresh and dried weight."
      ),
      why: L(
        "토마토의 줄기와 잎은 90% 가까이가 물입니다. 이 실험에서는 14일 동안 7% 안쪽으로만 움직였습니다.",
        "Tomato shoots are nearly 90% water. In this experiment it moved by less than 7% over 14 days."
      )
    },
    pigment: {
      plain: L("잎의 색을 만드는 물질", "What gives the leaf its colour"),
      term: L("엽록소 a·b, β카로틴", "Chlorophyll a, b and β-carotene"),
      unit: "nmol cm⁻²",
      what: L(
        "엽록소 a는 햇빛을 받는 청록색 색소, 엽록소 b는 그것을 돕는 연두색 색소, β카로틴은 강한 빛을 막는 주황색 색소입니다.",
        "Chlorophyll a catches sunlight (blue-green), chlorophyll b helps it (yellow-green), and β-carotene shields the leaf from strong light (orange)."
      ),
      why: L(
        "질소가 모자라면 엽록소가 먼저 줄어 잎이 옅어집니다. 소리에는 엽록소 a만 쓰며, 현악기 화음의 두께가 됩니다.",
        "Short of nitrogen, chlorophyll drops first and the leaf turns pale. Only chlorophyll a is used in the sound, as the thickness of the string chords."
      )
    },
    npq: {
      plain: L("남는 빛을 열로 버리는 힘", "Shedding spare light as heat"),
      term: L("비광화학적 소광 (NPQ)", "Non-photochemical quenching (NPQ)"),
      unit: "NPQ",
      what: L(
        "받은 빛을 다 쓰지 못한 잎은 남는 빛을 열로 흘려보내 스스로를 지킵니다. NPQ는 그 보호 장치가 얼마나 세게 도는지 보여 줍니다.",
        "When a leaf can't use all the light it receives, it sheds the extra as heat so it isn't damaged. NPQ shows how hard that safety valve is working."
      ),
      why: L(
        "광합성이 줄어 빛이 남을수록 NPQ가 오릅니다. 소리에서는 높은 유리음의 반짝임이 됩니다.",
        "The less light photosynthesis can use, the higher NPQ climbs. In the sound it becomes the shimmer of the high glass."
      )
    },
    root: {
      plain: L("뿌리에 쓴 몫", "Share invested in roots"),
      term: L("뿌리 건조중량 비율", "Root dry mass ratio"),
      unit: "root DW / total DW",
      what: L(
        "식물 전체의 마른 무게 중 뿌리의 비율.",
        "The share of the plant's dry weight that is root."
      ),
      why: L(
        "물이 모자라면 식물은 뿌리에 더 투자하기도 합니다. 이 값은 첼로의 세기가 됩니다. 작가가 고정한 연결입니다.",
        "When water is short, plants may invest more in roots to find it. The author fixed this value to the cello's volume."
      )
    }
  };


  /* ── 처리군 ─────────────────────────── */

  const GROUPS = {
    drought: {
      label: L("가뭄을 겪은 토마토", "The tomato that went through drought"),
      short: L("가뭄", "Drought"),
      story: L(
        "7일 동안 물을 받지 못했습니다. 7일째부터 다시 물을 주었습니다.",
        "No water for seven days, then watered again from day 7."
      )
    },
    nitrogen: {
      label: L("영양이 부족했던 토마토", "The tomato that lacked nutrients"),
      short: L("질소 결핍", "Nitrogen deficiency"),
      story: L(
        "자라는 데 필요한 질소가 모자랐습니다. 7일째부터 다시 채웠습니다.",
        "It lacked nitrogen, a nutrient it needs to grow. From day 7 it was restored."
      )
    },
    control: {
      label: L("평소처럼 돌본 토마토", "The tomato cared for as usual"),
      short: L("대조군", "Control"),
      story: L(
        "물과 영양을 평소대로 받았습니다. 나머지 두 그루와 비교하는 기준입니다.",
        "Normal water and nutrients. The baseline for the other two."
      )
    }
  };


  /* ── 순서대로 묻는 질문들 ─────────────── */

  // kind: "vote" 창작 질문 / "group" 식물 선택 / "explain" 설명 화면 / "choice" 음악 결정
  // preview: 미리듣기 구간 (일). focus: 미니 그래프에 보여줄 데이터
  const STEPS = [
    {
      id: "before",
      kind: "vote",
      chapter: L("시작하기 전에", "Before you begin"),
      question: L(
        "AI도 음악을 만드는 지금, 창작에서 가장 중요한 건 무엇일까요?",
        "Now that AI can make music for you, what matters most to you in creating something?"
      ),
      help: L(
        "먼저 떠오르는 것 하나. 끝에서 같은 질문을 한 번 더 합니다.",
        "Pick the first one that comes to mind. The same question returns at the end."
      )
    },
    {
      id: "group",
      kind: "group",
      chapter: L("식물 고르기", "Choose a plant"),
      question: L("어느 토마토의 14일을 들을까요?", "Whose fourteen days would you like to hear?"),
      help: L(
        "실제 실험에서 세 그루의 토마토를 14일 동안 쟀습니다. 고른 토마토의 기록이 곡의 재료가 됩니다.",
        "In a real experiment, tomatoes under three conditions were measured for 14 days. The one you pick becomes the material of your piece."
      )
    },
    {
      id: "meet",
      kind: "explain",
      chapter: L("식물 만나기", "Meet the plant"),
      question: L("이 토마토의 14일", "What happened to this plant over 14 days?"),
      help: L(
        "곡을 만들기 전에 기록부터. 이 숫자들이 다음 질문에서 소리가 됩니다.",
        "The record first. In the next questions these numbers become sound."
      )
    },
    {
      id: "tempo",
      kind: "choice",
      chapter: L("곡의 뼈대", "The frame"),
      question: L("14일을 어떤 속도로 지나갈까요?", "At what pace should the 14 days pass?"),
      help: L(
        "하루가 한 마디. 속도가 곡의 길이를 정합니다.",
        "Each day is one bar. The pace sets the length and breathing of the whole piece."
      ),
      preview: [0, 3],
      options: {
        slow: { label: L("느린 숨", "A slow breath"), detail: L("60 BPM, 약 60초.", "60 BPM, about 60 s.") },
        walk: { label: L("걷는 걸음", "Walking pace"), detail: L("72 BPM, 약 50초.", "72 BPM, about 50 s.") },
        flow: { label: L("흐르는 물", "Running water"), detail: L("86 BPM, 약 42초.", "86 BPM, about 42 s.") }
      }
    },
    {
      id: "mode",
      kind: "choice",
      chapter: L("곡의 뼈대", "The frame"),
      question: L("화음의 빛깔은?", "What colour of harmony should it have?"),
      help: L(
        "같은 데이터도 음계가 바뀌면 다르게 들립니다. 어느 음계도 회복을 밝은 결말로 정해 두지 않았습니다.",
        "The same data sounds different in another scale. None of them makes recovery a happy ending."
      ),
      preview: [0, 3],
      options: {
        dusk: { label: L("어스름", "Dusk"), detail: L("D 에올리안. 그늘진 빛.", "D Aeolian. Calm, shaded light.") },
        dawn: { label: L("새벽", "Dawn"), detail: L("D 도리안. 어두운 쪽에 빛이 조금.", "D Dorian. Dark, with a little light.") },
        clear: { label: L("맑음", "Clear sky"), detail: L("F 리디안. 땅에서 떠 있는 밝음.", "F Lydian. Bright, slightly off the ground.") }
      }
    },
    {
      id: "harmony",
      kind: "choice",
      chapter: L("곡의 뼈대", "The frame"),
      question: L("화음은 누가 고를까요?", "Who should decide how the harmony moves?"),
      help: L(
        "데이터에 맡기면 스트레스 지수가 높은 날일수록 긴장된 화음이, 나아지는 날에는 풀리는 화음이 옵니다. '긴장 = 힘듦'은 음악이 만든 관습이라, 데이터를 그대로 듣는다기보다 은유에 가깝습니다.",
        "Left to the data, higher-stress days get tenser chords and recovering days resolve. 'Tension = hardship' is a musical convention, so this is closer to metaphor than to hearing the data itself."
      ),
      preview: [5, 8],
      options: {
        data: { label: L("데이터", "The tomato's data"), detail: L("편한 날은 안정, 힘든 날은 sus와 ♭9, 나아지는 날은 해결.", "Stable on calm days, sus and ♭9 on hard days, resolving as it recovers.") },
        author: { label: L("작가의 진행", "The author's progression"), detail: L("데이터와 무관하게, 미리 쓴 15개의 화음.", "15 chords written in advance, whatever the data does.") }
      }
    },
    {
      id: "photo",
      kind: "choice",
      term: "photo",
      chapter: L("데이터를 소리로", "Data into sound"),
      question: L("잎이 일하는 힘은 어떤 소리로?", "How should we hear the leaf working?"),
      preview: [4, 4],
      options: {
        pitch: { label: L("음의 높이로", "As pitch"), detail: L("바쁠수록 높게. 지친 날 선율이 내려앉습니다.", "Busier is higher. On tired days the melody sinks.") },
        invert: { label: L("거꾸로 된 높이로", "As inverted pitch"), detail: L("바쁠수록 낮게. 힘든 날 오히려 떠오릅니다. 흔히 기대하는 방향의 반대.", "Busier is lower. Hard days rise instead, the opposite of what most people expect.") },
        density: { label: L("음의 개수로", "As number of notes"), detail: L("바쁠수록 피아노 음이 촘촘하게.", "Busier means denser piano.") }
      }
    },
    {
      id: "cond",
      kind: "choice",
      term: "cond",
      chapter: L("데이터를 소리로", "Data into sound"),
      question: L("숨구멍이 열리고 닫히는 것은?", "How should we hear the pores opening and closing?"),
      preview: [4, 4],
      options: {
        filter: { label: L("소리의 밝기로", "As brightness"), detail: L("열리면 맑게, 닫히면 먹먹하게.", "Open sounds clear; closed sounds muffled.") },
        space: { label: L("숨소리로", "As breath"), detail: L("열린 만큼 공기 소리가 커지고, 닫히면 잦아듭니다.", "Open pores, louder breath of air. Closed, it fades.") },
        distance: { label: L("소리의 거리로", "As distance"), detail: L("닫힐수록 멀어지고 울림이 커집니다.", "As they close, the sound moves away and echoes more.") }
      }
    },
    {
      id: "water",
      kind: "choice",
      term: "water",
      chapter: L("데이터를 소리로", "Data into sound"),
      question: L("머금은 물은?", "How should we hear the water the plant holds?"),
      preview: [4, 4],
      options: {
        sustain: { label: L("음이 남는 길이로", "As how long notes ring"), detail: L("촉촉할수록 길게. 물은 14일 동안 7% 안쪽으로만 변해서, 차이도 그만큼 작습니다.", "Moister, longer. Water moved less than 7% in 14 days, so the difference is just as small.") },
        fixed: { label: L("쓰지 않기", "Leave it out"), detail: L("음을 짧게 끊습니다.", "Notes are kept short.") }
      }
    },
    {
      id: "pigment",
      kind: "choice",
      term: "pigment",
      chapter: L("데이터를 소리로", "Data into sound"),
      question: L("잎의 색소를 소리에 넣을까요?", "Should the leaf's colours colour the sound?"),
      preview: [0, 4],
      options: {
        on: { label: L("현악기의 두께로", "As thickness of the strings"), detail: L("엽록소 a가 많을수록 현악기 화음이 두껍고 따뜻합니다. 줄면 얇아집니다.", "More chlorophyll a, thicker and warmer strings. Less, thinner.") },
        off: { label: L("쓰지 않기", "Leave it out"), detail: L("현악기는 늘 같은 두께.", "The strings keep the same thickness.") }
      }
    },
    {
      id: "lead",
      kind: "choice",
      chapter: L("목소리 고르기", "Choose a voice"),
      question: L("선율은 어떤 악기로?", "Who should sing the plant's melody?"),
      help: L(
        "선율의 리듬과 높이는 잎이 일하는 힘을 따라갑니다.",
        "The melody's rhythm and height follow the leaf's work."
      ),
      preview: [0, 4],
      options: {
        piano: { label: L("피아노", "Piano"), detail: L("한 음씩 또렷하게.", "Each note clear.") },
        strings: { label: L("현악기", "Strings"), detail: L("음을 이어서, 길게.", "Notes joined, long.") },
        glass: { label: L("유리 종", "Glass bells"), detail: L("한 옥타브 위에서, 투명하게.", "An octave up, transparent.") }
      }
    },
    {
      id: "story",
      kind: "choice",
      chapter: L("나의 해석", "Your reading"),
      question: L("이 변화를 어떻게 읽을까요?", "What story would you give this plant's change?"),
      help: L(
        "식물이 실제로 그렇게 느꼈다는 뜻은 아닙니다. 고른 해석이 곡의 흐름을 바꿉니다.",
        "This doesn't claim the plant felt this way. The reading you pick reshapes the piece."
      ),
      preview: [5, 6],
      options: {
        protect: { label: L("자신을 지키는 중", "Protecting itself"), detail: L("힘든 시기엔 작고 멀게. 회복은 천천히.", "Small and distant in hard times; recovery comes slowly, carefully."), title: L("거리를 두는 방식", "A way of keeping distance") },
        pause: { label: L("잠시 쉬어 가는 중", "Taking a pause"), detail: L("힘든 시기엔 쉼표가 늘었다가 다시 움직입니다.", "Hard times fill with rests, then it starts moving again."), title: L("멈춤에도 리듬이 있습니다", "Even a pause has rhythm") },
        return: { label: L("다른 길로 돌아오는 중", "Coming back another way"), detail: L("회복기의 선율이 처음과 다른, 더 높은 길로 갑니다.", "In recovery the melody climbs by a different path than before."), title: L("돌아오는 다른 길", "Another way back") }
      }
    }
  ];

  const VOTE = [
    { label: L("결과", "Outcome"), detail: L("완성된 작품 자체", "The finished work itself") },
    { label: L("과정", "Process"), detail: L("만들어 가는 경험", "The experience of making") },
    { label: L("의도", "Intention"), detail: L("무엇을 표현하고 싶은가", "What you want to express") },
    { label: L("해석", "Interpretation"), detail: L("어떤 의미를 발견하는가", "The meaning you discover") }
  ];

  const PHASES = {
    start: { label: L("처음 (기준)", "Start (baseline)"), name: L("처음", "Start") },
    stress: { label: L("힘든 시기 (데이터로 정해요)", "Hard days (set by the data)"), name: L("힘든 시기", "Hard days") },
    recovery: { label: L("다시 나아지는 시기 (데이터로 정해요)", "Getting better (set by the data)"), name: L("회복기", "Recovery") }
  };

  // 날짜별로 식물에게 일어난 일 (처리 일정)
  const EVENTS = {
    drought: {
      0: L("시작 · 물 끊기", "Start · water withheld"),
      7: L("다시 물 주기", "Rewatered"),
      14: L("마지막 측정", "Final measurement")
    },
    nitrogen: {
      0: L("시작 · 질소 부족", "Start · nitrogen withheld"),
      7: L("질소 다시 공급", "Nitrogen restored"),
      14: L("마지막 측정", "Final measurement")
    },
    control: {
      0: L("시작 · 평소대로", "Start · normal care"),
      7: L("계속 평소대로", "Still normal care"),
      14: L("마지막 측정", "Final measurement")
    }
  };

  // 처리군별로 생리 반응이 일어나는 까닭
  const CAUSE = {
    drought: L(
      "뿌리로 들어오는 물이 줄면, 잎은 물이 새지 않게 기공부터 닫습니다.",
      "With less water reaching the roots, the leaf first closes its pores (stomata) to stop water escaping."
    ),
    nitrogen: L(
      "질소는 엽록소와 광합성 효소의 재료입니다. 모자라면 잎이 일할 도구가 줄어듭니다.",
      "Nitrogen is the raw material of chlorophyll and photosynthetic enzymes. Without it, the leaf has fewer tools to work with."
    ),
    control: L(
      "평소처럼 돌본 토마토도 잎이 나이 들고 환경이 바뀌며 조금씩 달라집니다.",
      "Even a normally cared-for tomato shifts a little as leaves age and conditions change."
    )
  };

  return { TERMS, GROUPS, STEPS, VOTE, PHASES, EVENTS, CAUSE };
})();
