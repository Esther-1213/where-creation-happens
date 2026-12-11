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
        "잎이 햇빛과 이산화탄소로 양분을 만드는 속도예요. 숫자가 클수록 식물이 활발하게 일하고 있다는 뜻이에요.",
        "How fast the leaf turns sunlight and carbon dioxide into food. A bigger number means the plant is busy working."
      ),
      why: L(
        "물이나 영양이 모자라면 잎은 일을 줄여요. 예를 들어 가뭄을 겪은 토마토는 7일째에 처음의 3분의 1 정도로 느려졌어요.",
        "Short of water or nutrients, the leaf slows down. The drought tomato, for example, fell to about a third of its day-0 pace by day 7."
      )
    },
    cond: {
      plain: L("잎의 숨구멍이 열린 정도", "How open the leaf's pores are"),
      term: L("기공전도도", "Stomatal conductance"),
      unit: "mol m⁻² s⁻¹",
      what: L(
        "잎 뒷면에는 눈에 보이지 않는 작은 숨구멍(기공)이 수없이 있어요. 이 구멍으로 공기를 들이마시고 물을 내보내요.",
        "The underside of a leaf is covered in tiny pores called stomata. Air comes in and water vapour goes out through them."
      ),
      why: L(
        "가물면 식물은 물을 아끼려고 숨구멍을 닫아요. 숨을 참는 것과 비슷하지만, 그러면 양분도 덜 만들게 돼요.",
        "In drought the plant closes its pores to save water — a little like holding its breath — and so it also makes less food."
      )
    },
    water: {
      plain: L("줄기와 잎이 머금은 물", "Water held in stems and leaves"),
      term: L("지상부 수분 질량 비율", "Shoot water mass fraction"),
      unit: "(FW − DW) / FW",
      what: L(
        "줄기와 잎의 무게 가운데 물이 차지하는 비율이에요. 생 무게와 말린 무게를 비교해서 구해요.",
        "The share of a shoot's weight that is water, found by comparing its fresh and dried weight."
      ),
      why: L(
        "토마토 잎은 원래 90% 가까이가 물이에요. 그래서 몇 퍼센트만 줄어도 식물에게는 큰 변화예요.",
        "Tomato shoots are nearly 90% water, so a drop of a few percent is a big change for the plant."
      )
    },
    pigment: {
      plain: L("잎의 색을 만드는 물질", "What gives the leaf its colour"),
      term: L("엽록소 a·b, β카로틴", "Chlorophyll a, b and β-carotene"),
      unit: "nmol cm⁻²",
      what: L(
        "엽록소 a는 햇빛을 받는 주인공(청록색), 엽록소 b는 그 조수(연두색), β카로틴은 강한 빛으로부터 잎을 지키는 보호막(주황색)이에요.",
        "Chlorophyll a catches sunlight (blue-green), chlorophyll b helps it (yellow-green), and β-carotene shields the leaf from strong light (orange)."
      ),
      why: L(
        "스트레스를 받으면 세 색소의 비율이 달라져요. 그 비율의 변화가 소리의 결을 바꿔요.",
        "Under stress the balance of the three pigments shifts, and that shift changes the texture of the sound."
      )
    },
    npq: {
      plain: L("남는 빛을 열로 버리는 힘", "Shedding spare light as heat"),
      term: L("비광화학적 소광 (NPQ)", "Non-photochemical quenching (NPQ)"),
      unit: "NPQ",
      what: L(
        "잎이 받은 햇빛을 다 쓰지 못하면, 남는 빛을 열로 흘려보내 잎이 다치지 않게 해요. 그 보호 장치가 얼마나 세게 돌아가는지를 나타내요.",
        "When a leaf can't use all the light it receives, it sheds the extra as heat so it isn't damaged. NPQ shows how hard that safety valve is working."
      ),
      why: L(
        "광합성이 줄어 빛이 남을수록 NPQ가 올라가요. 소리로는 쓰지 않고, 해설에서 참고해요.",
        "The less light photosynthesis can use, the higher NPQ climbs. It isn't turned into sound; it's used in the explanations."
      )
    },
    root: {
      plain: L("뿌리에 쓴 몫", "Share invested in roots"),
      term: L("뿌리 건조중량 비율", "Root dry mass ratio"),
      unit: "root DW / total DW",
      what: L(
        "식물 전체의 마른 무게 가운데 뿌리가 차지하는 비율이에요.",
        "The share of the plant's dry weight that is root."
      ),
      why: L(
        "물이 모자라면 식물은 물을 찾으려고 뿌리에 더 투자하기도 해요. 이 값은 작가가 정한 대로 첼로의 크기가 돼요.",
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
        "7일 동안 물을 받지 못했어요. 7일째부터 다시 물을 주었어요.",
        "No water for seven days, then watered again from day 7."
      )
    },
    nitrogen: {
      label: L("영양이 부족했던 토마토", "The tomato that lacked nutrients"),
      short: L("질소 결핍", "Nitrogen deficiency"),
      story: L(
        "자라는 데 꼭 필요한 질소 비료가 모자랐어요. 7일째부터 다시 채워 주었어요.",
        "It lacked nitrogen, a nutrient it needs to grow. From day 7 it was restored."
      )
    },
    control: {
      label: L("평소처럼 돌본 토마토", "The tomato cared for as usual"),
      short: L("대조군", "Control"),
      story: L(
        "물과 영양을 평소대로 받았어요. 다른 두 식물과 비교하는 기준이에요.",
        "Normal water and nutrients — the baseline the other two are compared with."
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
        "AI가 음악을 만들어 줄 수 있는 시대에, 당신은 창작에서 무엇이 가장 중요하다고 생각하나요?",
        "Now that AI can make music for you, what matters most to you in creating something?"
      ),
      help: L(
        "지금 떠오르는 생각 하나를 골라 주세요. 정답은 없어요. 마지막에 한 번 더 물어볼게요.",
        "Pick whatever comes to mind first. There is no right answer. We'll ask once more at the end."
      )
    },
    {
      id: "group",
      kind: "group",
      chapter: L("식물 고르기", "Choose a plant"),
      question: L("어떤 토마토의 14일을 들어 볼까요?", "Whose fourteen days would you like to hear?"),
      help: L(
        "실제 실험에서 세 그루의 토마토를 14일 동안 관찰했어요. 하나를 고르면 그 식물의 기록이 곡의 재료가 돼요.",
        "In a real experiment, tomatoes under three conditions were measured for 14 days. The one you pick becomes the material of your piece."
      )
    },
    {
      id: "meet",
      kind: "explain",
      chapter: L("식물 만나기", "Meet the plant"),
      question: L("이 식물에게 14일 동안 무슨 일이 있었을까요?", "What happened to this plant over 14 days?"),
      help: L(
        "곡을 만들기 전에 기록을 먼저 읽어 봐요. 다음 질문들에서 이 숫자들이 소리로 바뀌어요.",
        "Before composing, take a look at the record. In the next questions, these numbers become sound."
      )
    },
    {
      id: "tempo",
      kind: "choice",
      chapter: L("곡의 뼈대", "The frame"),
      question: L("14일은 어떤 속도로 흘러갈까요?", "At what pace should the 14 days pass?"),
      help: L(
        "하루가 한 마디예요. 속도가 곡 전체의 길이와 숨결을 정해요.",
        "Each day is one bar. The pace sets the length and breathing of the whole piece."
      ),
      preview: [0, 3],
      options: {
        slow: { label: L("느린 숨", "A slow breath"), detail: L("1분에 60박 · 약 60초. 한 음 한 음이 오래 머물러요.", "60 beats a minute · about 60 s. Every note lingers.") },
        walk: { label: L("걷는 걸음", "Walking pace"), detail: L("1분에 72박 · 약 50초. 차분하게 흘러가요.", "72 beats a minute · about 50 s. Calm and steady.") },
        flow: { label: L("흐르는 물", "Running water"), detail: L("1분에 86박 · 약 42초. 하루하루가 빠르게 지나가요.", "86 beats a minute · about 42 s. The days slip by.") }
      }
    },
    {
      id: "mode",
      kind: "choice",
      chapter: L("곡의 뼈대", "The frame"),
      question: L("어떤 빛깔의 화음으로 들려줄까요?", "What colour of harmony should it have?"),
      help: L(
        "같은 데이터라도 음계가 바뀌면 전혀 다른 분위기가 돼요. 어떤 음계도 '회복 = 밝음'처럼 결말을 정해 두지 않았어요.",
        "The same data feels completely different in another scale. None of them decides that recovery must sound happy."
      ),
      preview: [0, 3],
      options: {
        dusk: { label: L("어스름", "Dusk"), detail: L("D 에올리안. 차분하고 그늘진 빛.", "D Aeolian. Calm, shaded light.") },
        dawn: { label: L("새벽", "Dawn"), detail: L("D 도리안. 쓸쓸하지만 빛이 스며드는.", "D Dorian. Wistful, with light seeping in.") },
        clear: { label: L("맑음", "Clear sky"), detail: L("F 리디안. 공중에 떠 있는 듯 밝은.", "F Lydian. Bright and weightless.") }
      }
    },
    {
      id: "harmony",
      kind: "choice",
      chapter: L("곡의 뼈대", "The frame"),
      question: L("화음의 흐름은 누가 정할까요?", "Who should decide how the harmony moves?"),
      help: L(
        "토마토가 힘들수록(스트레스 지수가 높을수록) 긴장된 화음을, 다시 나아질 때는 풀리는 화음을 고를 수 있어요. 단, '긴장된 화음 = 힘듦'은 음악에서 배운 약속이라 데이터를 직접 듣는 것보다는 은유에 가까워요.",
        "The harder the tomato's day (the higher its stress index), the tenser the chord; as it recovers, the chords resolve. Note that 'tense chord = hardship' is a learned musical convention, closer to a metaphor than hearing the data directly."
      ),
      preview: [5, 8],
      options: {
        data: { label: L("토마토의 데이터가", "The tomato's data"), detail: L("편한 날엔 안정된 화음, 힘든 날엔 sus·♭9 같은 긴장된 화음, 나아지는 날엔 풀리는 화음.", "Calm days get stable chords, hard days tense ones like sus and ♭9, recovering days resolve.") },
        author: { label: L("작가가 쓴 진행으로", "The author's progression"), detail: L("데이터와 상관없이 작가가 미리 쓴 15개 화음을 따라가요.", "Follows 15 chords the author wrote, whatever the data does.") }
      }
    },
    {
      id: "photo",
      kind: "choice",
      term: "photo",
      chapter: L("데이터를 소리로", "Data into sound"),
      question: L("잎이 일하는 힘을 어떻게 들려줄까요?", "How should we hear the leaf working?"),
      preview: [4, 4],
      options: {
        pitch: { label: L("음의 높이로", "As pitch"), detail: L("활발할수록 높은 음. 지친 날엔 선율이 내려앉아요.", "Busier means higher. On tired days the melody sinks.") },
        invert: { label: L("거꾸로 된 높이로", "As inverted pitch"), detail: L("활발할수록 낮은 음. 힘든 날 오히려 높이 떠올라요.", "Busier means lower. On hard days it rises instead.") },
        density: { label: L("음의 개수로", "As number of notes"), detail: L("활발할수록 음이 촘촘하게. 지친 날엔 쉼표가 늘어요.", "Busier means more notes. Tired days leave more silence.") }
      }
    },
    {
      id: "cond",
      kind: "choice",
      term: "cond",
      chapter: L("데이터를 소리로", "Data into sound"),
      question: L("숨구멍이 열리고 닫히는 것을 어떻게 들려줄까요?", "How should we hear the pores opening and closing?"),
      preview: [4, 4],
      options: {
        filter: { label: L("소리의 밝기로", "As brightness"), detail: L("열릴수록 맑고 또렷하게, 닫힐수록 먹먹하게.", "Open sounds clear; closed sounds muffled.") },
        space: { label: L("숨소리로", "As breath"), detail: L("열릴수록 공기가 드나드는 숨소리가 커지고, 닫히면 잦아들어요. 폰 스피커에서도 들려요.", "The more open, the louder the breath of air; closing pores fade it. Works on phone speakers too.") },
        distance: { label: L("소리의 거리로", "As distance"), detail: L("닫힐수록 소리가 멀어지고 울림이 커져요.", "As they close, the sound moves away and echoes more.") }
      }
    },
    {
      id: "water",
      kind: "choice",
      term: "water",
      chapter: L("데이터를 소리로", "Data into sound"),
      question: L("식물이 머금은 물을 어떻게 들려줄까요?", "How should we hear the water the plant holds?"),
      preview: [4, 4],
      options: {
        sustain: { label: L("음이 남는 길이로", "As how long notes ring"), detail: L("촉촉할수록 음이 길게 이어져요. 물은 14일 동안 최대 7%만 변해서, 차이도 그만큼 작게 들려요.", "The moister it is, the longer each note rings. Water changes by at most 7% over 14 days, so the difference sounds just as small.") },
        fixed: { label: L("쓰지 않기", "Leave it out"), detail: L("모든 음을 같은 길이로 연주해요.", "Every note keeps the same length.") }
      }
    },
    {
      id: "pigment",
      kind: "choice",
      term: "pigment",
      chapter: L("데이터를 소리로", "Data into sound"),
      question: L("잎의 색을 만드는 물질을 소리에 섞을까요?", "Should the leaf's colours colour the sound?"),
      preview: [0, 4],
      options: {
        on: { label: L("현악기의 두께로", "As thickness of the strings"), detail: L("햇빛을 받는 엽록소 a가 많을수록 현악기 화음이 두껍고 따뜻해져요. 엽록소가 줄면 소리가 얇아져요.", "More chlorophyll a (the light-catcher) makes the string chords thicker and warmer; less makes them thin.") },
        off: { label: L("쓰지 않기", "Leave it out"), detail: L("현악기는 늘 같은 두께로 연주해요.", "The strings keep the same thickness.") }
      }
    },
    {
      id: "lead",
      kind: "choice",
      chapter: L("목소리 고르기", "Choose a voice"),
      question: L("누가 식물의 목소리가 되어 선율을 노래할까요?", "Who should sing the plant's melody?"),
      help: L(
        "선율은 '잎이 일하는 힘'의 흐름을 따라 움직여요. 어떤 악기가 그 선을 노래할지 골라 주세요.",
        "The melody follows how hard the leaf is working. Choose the instrument that carries it."
      ),
      preview: [0, 4],
      options: {
        piano: { label: L("피아노", "Piano"), detail: L("또렷하고 담담하게.", "Clear and composed.") },
        strings: { label: L("현악기", "Strings"), detail: L("떨림이 있는 긴 숨으로.", "Long, trembling breaths.") },
        glass: { label: L("유리 종", "Glass bells"), detail: L("높고 투명하게, 멀리서.", "High, transparent, from afar.") }
      }
    },
    {
      id: "story",
      kind: "choice",
      chapter: L("나의 해석", "Your reading"),
      question: L("이 식물의 변화에 어떤 이야기를 붙이고 싶나요?", "What story would you give this plant's change?"),
      help: L(
        "식물이 정말 그렇게 느꼈다는 뜻은 아니에요. 당신의 해석이 곡의 흐름을 바꿔요.",
        "This doesn't claim the plant felt this way. Your reading reshapes the flow of the piece."
      ),
      preview: [5, 6],
      options: {
        protect: { label: L("자신을 지키는 중", "Protecting itself"), detail: L("힘든 시기엔 작고 멀게, 회복은 조심스럽게 천천히.", "Small and distant in hard times; recovery comes slowly, carefully."), title: L("거리를 두는 방식", "A way of keeping distance") },
        pause: { label: L("잠시 쉬어 가는 중", "Taking a pause"), detail: L("힘든 시기엔 쉼표가 많아지고, 다시 움직이기 시작해요.", "Hard times fill with rests, then it starts moving again."), title: L("멈춤에도 리듬이 있다", "Even a pause has rhythm") },
        return: { label: L("다른 길로 돌아오는 중", "Coming back another way"), detail: L("회복기의 선율이 처음과 다른 길로 높이 올라가요.", "In recovery the melody climbs by a different path than before."), title: L("돌아오는 다른 길", "Another way back") }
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
      "뿌리로 들어오는 물이 줄면, 잎은 물이 새지 않게 숨구멍(기공)부터 닫아요.",
      "With less water reaching the roots, the leaf first closes its pores (stomata) to stop water escaping."
    ),
    nitrogen: L(
      "질소는 엽록소와 광합성 효소의 재료예요. 질소가 모자라면 잎이 일할 도구가 줄어요.",
      "Nitrogen is the raw material of chlorophyll and photosynthetic enzymes. Without it, the leaf has fewer tools to work with."
    ),
    control: L(
      "평소처럼 돌본 토마토도 잎이 나이 들고 날씨가 바뀌면서 조금씩 달라져요.",
      "Even a normally cared-for tomato shifts a little as leaves age and conditions change."
    )
  };

  return { TERMS, GROUPS, STEPS, VOTE, PHASES, EVENTS, CAUSE };
})();
