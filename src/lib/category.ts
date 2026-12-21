import { CATEGORY_SUGGESTIONS } from '../types'

type Category = (typeof CATEGORY_SUGGESTIONS)[number]

interface KeywordRule {
  /** 키워드 패턴 — 전역 매칭 횟수만큼 점수를 더한다 */
  pattern: RegExp
  /** 한 번 매칭될 때 더하는 점수 (강한 단서 3, 약한 단서 1) */
  score: number
}

/**
 * 자유 텍스트(링크 제목·설명·가게명 힌트)에서 코코플레이스 카테고리(CATEGORY_SUGGESTIONS)를 추론하는 규칙.
 * 앱에 실제로 있는 8개 카테고리(카페·맛집·여행지·숙소·전시·문화·쇼핑·체험·기타)에만 매핑하고,
 * 단서가 없으면 빈 문자열을 돌려줘 '기타'를 억지로 채우지 않는다.
 * 같은 점수일 때는 배열 앞쪽(더 구체적인 장소 유형)이 이긴다.
 */
const CATEGORY_RULES: [Category, KeywordRule[]][] = [
  [
    '카페',
    [
      {
        pattern:
          /카페|커피|라떼|아메리카노|디저트|베이커리|빵집|제과|제빵|케이크|케익|소금빵|크루아상|마카롱|도넛|와플|젤라또|아이스크림|빙수|찻집|티하우스|로스터리|로스팅|브런치/g,
        score: 3,
      },
      { pattern: /\b(cafe|coffee|bakery|dessert|latte|brunch)\b/gi, score: 3 },
    ],
  ],
  [
    '맛집',
    [
      {
        pattern:
          /떡볶이|막창|국밥|분식|초밥|파스타|라멘|스시|스테이크|치킨|피자|삼겹살|갈비|곱창|순대|냉면|칼국수|우동|돈까스|돈가스|햄버거|버거|횟집|회집|백반|한정식|뷔페|주점|술집|이자카야|포차|레스토랑|다이닝|고깃집|밥집|마라탕|쌀국수|덮밥|비빔밥|김밥|만두|족발|보쌈|닭갈비|감자탕|설렁탕|곰탕|부대찌개|오마카세|국물|해장|맛집/g,
        score: 3,
      },
      {
        pattern: /식당|고기|양식|한식|중식|일식|음식|매콤|매운|얼큰|맛있는|정식|안주|구이|찌개|전골|볶음|튀김|조림|코스요리/g,
        score: 1,
      },
      { pattern: /\b(restaurant|dining|food|tteokbokki|ramen|pasta|sushi|pizza|chicken|steak)\b/gi, score: 3 },
    ],
  ],
  [
    '숙소',
    [
      {
        pattern:
          /숙소|호텔|펜션|리조트|모텔|게스트하우스|민박|숙박|독채|풀빌라|글램핑|캠핑장|호스텔|스테이(?!크)|체크인/g,
        score: 3,
      },
      { pattern: /\b(hotel|pension|resort|guesthouse|villa|stay)\b/gi, score: 3 },
    ],
  ],
  [
    '전시·문화',
    [
      {
        pattern:
          /전시|박물관|미술관|공연|극장|영화관|도서관|갤러리|서점|책방|독립서점|그림책|콘서트|뮤지컬|연극|유물|아트센터|문화회관|전시관|기념관|과학관|천문대|오페라|발레|축제|페스티벌/g,
        score: 3,
      },
      { pattern: /문화|아트|예술|역사|공예/g, score: 1 },
      { pattern: /\b(museum|gallery|exhibition|theater|theatre|cinema|concert|bookstore|bookshop|library|art)\b/gi, score: 3 },
    ],
  ],
  [
    '여행지',
    [
      {
        pattern:
          /여행지|관광지|관광|명소|공원|산책|호수|해변|해수욕장|바다|계곡|유적|사찰|등산|국립공원|휴양림|전망대|데크|벚꽃|단풍|드라이브|수목원|식물원|동굴|폭포|해안|일출|일몰|야경|캠핑|하이킹|트레킹|둘레길|억새|유채꽃|장미원|생태|조망|여행/g,
        score: 3,
      },
      { pattern: /\b(travel|tour|park|lake|beach|hiking|trail|garden|mountain|sunset)\b/gi, score: 2 },
    ],
  ],
  [
    '쇼핑',
    [
      {
        pattern:
          /쇼핑|쇼핑몰|백화점|아울렛|면세점|소품|소품샵|편집숍|편집샵|팝업|팝업스토어|플리마켓|벼룩시장|특산품|기념품|상점|스토어/g,
        score: 3,
      },
      { pattern: /마트|시장/g, score: 2 },
      { pattern: /\b(shopping|mall|outlet|market|shop|store|boutique)\b/gi, score: 3 },
    ],
  ],
  [
    '체험',
    [
      {
        pattern:
          /체험|키즈카페|놀이터|놀이방|방탈출|원데이클래스|공방|목공|도예|도자기|농장|목장|낚시|서핑|스키|스케이트|테니스|골프|클라이밍|동물원|아쿠아리움|수족관|트램폴린|승마|카트|래프팅|패러글라이딩/g,
        score: 3,
      },
      { pattern: /키즈|어린이|유아|아기(?!스)|아이(?!스)|아동|놀이|학원|스포츠|레저|운동|수영|볼링|만들기|클래스/g, score: 1 },
      { pattern: /\b(kids?|children|playground|experience|class|workshop)\b/gi, score: 1 },
    ],
  ],
]

function countMatches(pattern: RegExp, text: string): number {
  const global = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`)
  return text.match(global)?.length ?? 0
}

/**
 * 링크에서 뽑은 제목·설명·가게명 힌트 텍스트로 가장 알맞은 코코플레이스 카테고리를 고릅니다.
 * primary(제목·가게명 힌트 등 핵심 단서)에는 3배, secondary(설명글 등 보조 단서)에는 1배 가중치를 줍니다.
 * 매칭되는 카테고리가 없으면 빈 문자열.
 */
export function suggestCategoryFromText(
  primary: Array<string | null | undefined>,
  secondary: Array<string | null | undefined> = [],
): string {
  const primaryText = primary
    .filter((v): v is string => Boolean(v && v.trim()))
    .join(' ')
    .replace(/\s+/g, ' ')
  const secondaryText = secondary
    .filter((v): v is string => Boolean(v && v.trim()))
    .join(' ')
    .replace(/\s+/g, ' ')

  if (!primaryText && !secondaryText) return ''

  let bestCategory = ''
  let bestScore = 0
  for (const [category, rules] of CATEGORY_RULES) {
    let score = 0
    for (const rule of rules) {
      if (primaryText) score += countMatches(rule.pattern, primaryText) * rule.score * 3
      if (secondaryText) score += countMatches(rule.pattern, secondaryText) * rule.score
    }
    if (score > bestScore) {
      bestScore = score
      bestCategory = category
    }
  }
  return bestCategory
}
