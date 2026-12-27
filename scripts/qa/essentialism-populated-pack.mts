/**
 * @file scripts/qa/essentialism-populated-pack.mts
 * @description Stage 1 Populated-State 24-Cell (4-Sheet) Hyper-Essentialism Multimodal Evidence Pack
 *              + 3 Orthogonal Frontier LLM Prompts (Claude / ChatGPT / Gemini).
 *
 * - Strictly isolated disposable broker (`e2e-ess-r2-<ts>@credeal.test`).
 * - 100% fictionalized building/contact data (`CC-05` compliant, zero real PII).
 * - Captures 24 populated cells across 4 contact sheets (Desktop 5-Space, Overlays/Transitions,
 *   Mobile 390x844 17px vs 21px, Customer Outbound 390x760 & PPTX slide cards).
 * - Guaranteed `finally` cleanup asserting `residualRows === 0`.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import dotenv from "dotenv";
import sharp from "sharp";
import { createClient } from "@supabase/supabase-js";
import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { composeContactSheetPng } from "./council-pack/contact-sheet";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

const ROOT = process.cwd();
const BASE = (process.env.CREDEAL_BASE_URL || "https://www.credeal.net").replace(/\/$/, "");
const OUT_DIR = path.resolve(ROOT, ".data/qa-essentialism-r2-pack");
const FORBIDDEN_UI_WORDS = ["포스처", "필터", "발행", "티저", "게이트", "트랙"] as const;
const DEALCARD_BLIND_NEEDLES = ["395-12", "청림빌딩", "010-9999-8888"] as const;
// Domain Constitution §1 v1.1: IM defaults to full disclosure (owner contact from memo is disclosed unless hidden);
// permanent secrets are internal canary / private broker notes.
const IM_PERMANENT_SECRET_NEEDLES = ["TEST-PRIVATE-", "QA-SECRET-"] as const;

async function computePixelDiffPct(pathA: string, pathB: string): Promise<number> {
  const [imgA, imgB] = await Promise.all([
    sharp(pathA).resize(480, 480, { fit: "fill" }).raw().toBuffer(),
    sharp(pathB).resize(480, 480, { fit: "fill" }).raw().toBuffer(),
  ]);
  const pixels = 480 * 480;
  const channels = Math.max(3, Math.floor(imgA.length / pixels));
  let diffPixels = 0;
  for (let i = 0; i < pixels; i++) {
    const off = i * channels;
    const dr = Math.abs((imgA[off] ?? 0) - (imgB[off] ?? 0));
    const dg = Math.abs((imgA[off + 1] ?? 0) - (imgB[off + 1] ?? 0));
    const db = Math.abs((imgA[off + 2] ?? 0) - (imgB[off + 2] ?? 0));
    if (dr + dg + db > 24) diffPixels += 1;
  }
  return Math.round((diffPixels / pixels) * 1000) / 10;
}

interface CellMetric {
  cellId: string;
  sheet: "A" | "B" | "C" | "D";
  title: string;
  url: string;
  viewport: string;
  fontScale: string;
  file: string;
  overflowPx: number;
  rootFontPx: number;
  blueCtaCount: number;
  primaryCtaMinH: number | null;
  primaryCtaY: number | null;
  firstActionY: number | null;
  smallTargets: number;
  charsNoSpace: number;
  forbiddenHits: string[];
  blindLeakHits: string[];
  note?: string;
}

async function waitSettled(page: Page, loops = 14): Promise<void> {
  for (let i = 0; i < loops; i++) {
    const busy = await page
      .evaluate(() => /불러오는 중|목록 확인 중|확인 중\.\.\./.test(document.body?.innerText || ""))
      .catch(() => false);
    if (!busy) break;
    await page.waitForTimeout(450);
  }
  await page.waitForTimeout(550);
}

async function measureAndCapture(params: {
  page: Page;
  cellId: string;
  sheet: "A" | "B" | "C" | "D";
  title: string;
  fontScale: string;
  checkBlindLeaks?: boolean;
  blindNeedles?: readonly string[];
  blindScopeSelector?: string;
  note?: string;
  metrics: CellMetric[];
}): Promise<string> {
  const fileName = `${params.cellId}.png`;
  const fullPath = path.join(OUT_DIR, fileName);
  await params.page.screenshot({ path: fullPath, fullPage: false });

  const vp = params.page.viewportSize() || { width: 0, height: 0 };
  const m = await params.page.evaluate(
    ({ words, needles, checkBlind, blindSelector }) => {
      const overflowPx = Math.max(
        0,
        Math.round(document.documentElement.scrollWidth - window.innerWidth),
      );
      const rootFontPx =
        Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

      const openModals = Array.from(
        document.querySelectorAll<HTMLElement>(
          '[role="dialog"][aria-modal="true"], [data-testid="presend-confirmation-sheet"]',
        ),
      ).filter((el) => {
        const rect = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return rect.width > 0 && rect.height > 0 && cs.display !== "none" && cs.visibility !== "hidden";
      });
      const activeRoot: ParentNode =
        openModals.length > 0 ? openModals[openModals.length - 1] : document;

      const buttons = Array.from(
        activeRoot.querySelectorAll("button, a[role='button'], a[href]"),
      );
      const blueButtons = buttons.filter((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return false;
        const cs = getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") {
          return false;
        }
        const bg = cs.backgroundColor.replace(/\s+/g, "");
        return bg === "rgb(29,78,216)" || bg === "rgb(30,64,175)";
      });
      const heights = blueButtons.map((el) => Math.round(el.getBoundingClientRect().height));
      const primaryCtaMinH = heights.length > 0 ? Math.min(...heights) : null;
      const primaryCtaY =
        blueButtons.length > 0 ? Math.round(blueButtons[0].getBoundingClientRect().top) : null;

      const mainRoot: ParentNode =
        openModals.length > 0
          ? openModals[openModals.length - 1]
          : document.querySelector("main") || document.body;
      const taskControls = Array.from(
        mainRoot.querySelectorAll(
          "textarea, input:not([type='hidden']), [data-testid='approve-gate-primary-btn'], [data-testid='approve-grace-undo-btn'], [data-testid^='home-door-'], [data-testid^='broker-home-door-'], [data-testid='home-doors-grid'] a, [data-testid='im-4line-accordion'] button, [data-testid='magazine-quick-draft-card'] button, [data-testid='dealcard-memo-collapse-btn']",
        ),
      ).filter((el) => {
        if (el.closest("[data-testid='workspace-topbar'], [data-testid='workspace-bottom-nav'], header, nav")) {
          return false;
        }
        const tid = el.getAttribute("data-testid") || "";
        if (/back|rail|collapse-rail|open-trends-drawer|mobile-home-pill|nav-/i.test(tid)) {
          return false;
        }
        const txt = (el.textContent || "").replace(/\s+/g, " ").trim();
        if (/^(?:‹\s*)?목록(?:으로)?$|^보관함|^시장동향/.test(txt)) {
          return false;
        }
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return false;
        const cs = getComputedStyle(el);
        return cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0";
      });
      const fallbackActionEls = Array.from(
        mainRoot.querySelectorAll("textarea, input[type='text'], button, a[href]"),
      ).filter((el) => {
        if (el.closest("[data-testid='workspace-topbar'], [data-testid='workspace-bottom-nav'], header, nav")) {
          return false;
        }
        const tid = el.getAttribute("data-testid") || "";
        if (/back|rail|collapse-rail|open-trends-drawer|mobile-home-pill|nav-/i.test(tid)) {
          return false;
        }
        const txt = (el.textContent || "").replace(/\s+/g, " ").trim();
        if (/^(?:‹\s*)?목록(?:으로)?$|^보관함|^시장동향/.test(txt)) {
          return false;
        }
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return false;
        const cs = getComputedStyle(el);
        return cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0";
      });
      const firstActionY =
        taskControls.length > 0
          ? Math.round(taskControls[0].getBoundingClientRect().top)
          : fallbackActionEls.length > 0
            ? Math.round(fallbackActionEls[0].getBoundingClientRect().top)
            : null;

      const smallTargets = Array.from(mainRoot.querySelectorAll("button, a[href]")).filter((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return false;
        const cs = getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") {
          return false;
        }
        return rect.height > 0 && rect.height < 44;
      }).length;

      const bodyText = (document.body?.innerText || "").trim();
      const charsNoSpace = bodyText.replace(/\s+/g, "").length;
      const forbiddenHits = words.filter((w) => bodyText.includes(w));

      let blindLeakHits: string[] = [];
      if (checkBlind) {
        const blindEl = blindSelector
          ? document.querySelector<HTMLElement>(blindSelector)
          : document.documentElement;
        const blindText = blindEl ? blindEl.innerText || "" : "";
        const blindHtml = blindEl
          ? blindSelector
            ? blindEl.innerHTML
            : document.documentElement.innerHTML
          : "";
        blindLeakHits = needles.filter((n) => blindText.includes(n) || blindHtml.includes(n));
      }

      return {
        overflowPx,
        rootFontPx,
        blueCtaCount: blueButtons.length,
        primaryCtaMinH,
        primaryCtaY,
        firstActionY,
        smallTargets,
        charsNoSpace,
        forbiddenHits,
        blindLeakHits,
      };
    },
    {
      words: FORBIDDEN_UI_WORDS,
      needles: params.blindNeedles ?? DEALCARD_BLIND_NEEDLES,
      checkBlind: Boolean(params.checkBlindLeaks),
      blindSelector: params.blindScopeSelector || "",
    },
  );

  params.metrics.push({
    cellId: params.cellId,
    sheet: params.sheet,
    title: params.title,
    url: params.page.url(),
    viewport: `${vp.width}x${vp.height}`,
    fontScale: params.fontScale,
    file: fileName,
    ...m,
    ...(params.note ? { note: params.note } : {}),
  });

  console.log(
    `📸 [${params.cellId}] ${params.title} | vp=${vp.width}x${vp.height} scale=${params.fontScale} overflow=${m.overflowPx}px blueCTA=${m.blueCtaCount} chars=${m.charsNoSpace} forbidden=[${m.forbiddenHits.join(",")}] leaks=[${m.blindLeakHits.join(",")}]`,
  );
  return fullPath;
}

function writePrompts(outDir: string, evaluatedAt: string): void {
  const sharedHeader = `# CREDEAL 초에센셜리즘(Hyper-Essentialism) Round 2 실물 24셀 심의 의뢰
- 기준 시각: ${evaluatedAt}
- 첨부 파일 (5개):
  1. \`sheet-A-desktop-5spaces-populated.png\` (PC 1440×900 · 실제 매물·뉴스·요청이 채워진 5대 공간)
  2. \`sheet-B-overlays-airlock-drawer-grace.png\` (PC 1440×900 · 법정 Just-in-Time 시트 · \`#0F172A\` 다크 에어락 · \`[시장동향]\` 서랍 · 10초 승인 취소 바 · \`[다시 올리기]\`)
  3. \`sheet-C-mobile-390-17px-vs-21px.png\` (모바일 390×844 · \`17px\` 표준 vs \`21px\` 시니어 아주크게 비교)
  4. \`sheet-D-customer-outbound-390x760-and-slides.png\` (고객 수신 카톡 인앱 390×760 공개 딜카드 · Web IM 표지/전세 렌트롤 · 부동산뉴스 · PPTX 발표자료 지면)
  5. \`evidence-populated.md\` (24개 셀 전체 실측 DOM 수치: 글자 수, 가로 넘침, 주행동 수·높이, 첫 작업 Y좌표, 금지어·블라인드 누출 검사)

## 최상위 설계 헌장 (서교석 대표 스케치 + 도메인 헌법 v1.1 + 3모델 3/3 합의 기준)
1. **네 가지 업무(\`부동산뉴스 · 딜카드 · 제안서(IM) · 고객 소통\`)는 언제나 같은 자리에 둔다.**
2. **지금 처리할 일은 한 자리만 사용한다** (\`1-Drawer-at-a-Time\`, 화면당 \`#1D4ED8\` 56px 파란 주행동 최대 1개).
3. **왼쪽은 내 것(비공개 메모·먹칠 금고), 오른쪽은 고객 것(실제 받을 화면)** — 설명 부제 0, 고객에게 영향을 미치는 순간에만 \`#0F172A\` 다크 에어락에서 대조한다.
4. **도메인 헌법 §1·§2 v1.1 (대표 승인 정본 — 오판 주의)**:
   - **딜카드(\`D1 /dc/[id]\` · 카톡 OG)**는 불특정 1차 매수자 대상이므로 지번·건물명·소유주 연락처·임차 상호·단일가를 **100% 블라인드**(가격대·면적대 표기)합니다.
   - **제안서(\`A5\` 미리보기 · \`D2·D3 /im-lite/[id]?token=…\` · \`D5·D6 PPTX Basic IM\`)**는 승인된 검토 고객 대상이므로 지번(\`395-12\`)·건물명(\`청림빌딩\`)·지적도·정밀 면적·임차 상호·소유주 연락처가 **기본 상세 공개**되는 것이 정상 사양입니다(\`고객 공개 범위 [설정 ▾]\`에서 비공개를 선택한 경우에만 마스킹; AI 핵심 장점 서술문에만 지번 반복 금지). 기본 상세 공개 상태의 IM에 건물명·지번·지적도가 노출된 것을 블라인드 유출로 감점하지 마십시오.
   - 수익률 명칭은 대표 수익률 **\`실투자 수익률\`** + 보조 1줄 **\`렌트프리 반영 시 X%\`**가 헌법 §2 정본입니다.
`;

  const jsonSchemaBlock = `
## 필수 공통 출력 1 — 정량 채점 JSON 블록
응답 맨 마지막에 아래 JSON 스키마를 정확히 출력해 주세요:
\`\`\`json
{
  "schemaVersion": "cre-essentialism-r2/1.0",
  "provider": "<claude|chatgpt|gemini>",
  "scores5": {
    "E1_subtractiveCopyAndWhitespace": 0.0,
    "E2_fourSpaceConstancyAndOneDrawer": 0.0,
    "E3_airlockBlindAndDataHonesty": 0.0,
    "E4_mobileSenior390x844_17_21px": 0.0,
    "E5_customerDeliverableEditorialCraft": 0.0
  },
  "nonCompensatoryMin5": 0.0,
  "readyForHuman10BrokerUat": false,
  "topSubtractions": [
    {
      "rank": 1,
      "cellId": "A3-newsletter-populated",
      "surface": "/broker/w/newsletter",
      "severity": "critical|major|minor",
      "currentElementOrCopyQuote": "화면에 실제 보이는 문구·박스 인용",
      "whyRedundantKo": "왜 군더더기이거나 오인을 유발하는지 1~2문장",
      "exactAction": "DELETE | MERGE | REPLACE_COPY | MOVE_TO_DRAWER | FIX_GEOMETRY",
      "replacementCopyOrSpecKo": "삭제 또는 2~6자 대체 문구 / 정확한 기하 수정 규격"
    }
  ]
}
\`\`\`
`;

  const claudePrompt = `${sharedHeader}
---

## 귀하의 전담 역할: **Claude — 수석 감산 편집장 & 한국 중개 마이크로카피 집도의**

홈 화면(\`A1\`, \`A2\`)은 이미 약 60자 수준으로 감산되었습니다. 반면 **작업실 내부(\`A3 뉴스\`, \`A4 딜카드\`, \`A5 IM\`, \`A6 고객 소통\`)와 오버레이(\`B1~B6\`), 고객 화면(\`D1~D6\`)**에는 아직 덜 깎인 안내 문장, 중복 제목, 불필요한 테두리/박스, 어색한 번역투가 남아 있습니다.

### 집중 감사 과제
1. **작업실 내부 고정 문구 대수술**: \`A3(뉴스)\`·\`A4(딜카드)\`·\`A5(IM)\`·\`A6(고객 소통)\`에서 **지워도 업무가 100% 가능한 설명문·부제·중복 라벨·박스**를 최소 10건 이상 찾아 \`현재 문구 → 삭제 또는 2~6자 명사/동사구 치환안\` 표로 제시하십시오.
2. **설명 부제 0 검증**: 제목·카드·버튼 바로 아래 둘째 줄에 데이터 대신 고정 안내문이 남아 있는 곳을 전수 색출하십시오.
3. **고객 산출물(\`Sheet D\`) 문장 품격**: 50~60대 빌딩 매수인·법인이 카톡으로 받았을 때 어색하거나 기계적인 표현, 불필요한 안내 배너를 집도하십시오.
${jsonSchemaBlock}`;

  const chatgptPrompt = `${sharedHeader}
---

## 귀하의 전담 역할: **ChatGPT — 행동경제학 · 상태전이 · 블라인드/법정표시 감사관**

### 집중 감사 과제
1. **2단계 공간 에어락 & 5대 외부 사건 분리(\`Sheet A\` ↔ \`Sheet B\`)**:
   - Stage 1(밝은 편집실)에서 외부 발송으로 오인될 단추나 문구가 남아 있는지, Stage 2(\`B2 #0F172A 다크 에어락\`, \`B1 법정 보완 시트\`, \`B5 10초 승인 유예 바\`, \`B6 다시 올리기\`)에서 **공개 / 열람 허용 / 링크 복사 / 카톡 전달 / 고객 열람** 경계가 행동경제학적으로 오해 없이 분리되었는지 감사하십시오.
2. **먹칠 블라인드 & 데이터 정직성(\`A4\` → \`B2\` → \`D1~D6\`)**:
   - 다필지·전세·렌트프리·공실 조건이 딜카드·Web IM(\`D2\`, \`D3\`)·PPTX(\`D5\`, \`D6\`)로 이어질 때 과장/누락/모순이나 미확인 호실의 허위 합산 위험이 없는지 대조하십시오.
   - \`B3\`, \`B4 [시장동향]\` 서랍의 수치·기준시점·\`자료 없음\` 표기가 과잉 확신 없이 정직한지 검증하십시오.
3. **법정 표시 & 실무 리스크**: 중개인이 실제 매수인에게 링크를 전달할 때 법적·영업적 분쟁 소지가 남는 지점을 짚어 주십시오.
${jsonSchemaBlock}`;

  const geminiPrompt = `${sharedHeader}
---

## 귀하의 전담 역할: **Gemini — 인지인체공학 · 시각 위계(Figure-Ground) · 시니어 모바일 & 산출물 아트디렉터**

### 집중 감사 과제
1. **Figure-Ground 시각 위계 & 단일 주행동 독점성(\`Sheet A\`, \`Sheet B\`)**:
   - \`#E9EEF5\` 슬레이트 배경 위 \`#FFFFFF\` 카드 분리, 테두리 과밀(Box-in-Box), 한 화면 내 시선을 뺏는 경쟁 버튼(파란색/보라색/경고색 경합)을 픽셀 단위로 진단하십시오.
2. **모바일 \`390×844\` \`17px\` vs \`21px\` 인지·조작 기하(\`Sheet C\`)**:
   - \`C1~C3(17px)\`와 \`C4~C6(21px 시니어)\`를 나란히 비교해 상단 헤더·본문 첫 입력 시작점(\`FirstY\`)·하단 주행동/탭바 사이에서 답답하거나 줄바꿈이 어색한 지점을 찾아 정확한 CSS/레이아웃 처방을 제시하십시오.
3. **고객 수신 산출물(\`Sheet D\`: \`390×760\` 카톡 인앱 & PPTX 슬라이드) 아트디렉션**:
   - \`D1(/dc)\`, \`D2~D3(/im-lite)\`, \`D4(/magazine)\`, \`D5~D6(PPTX)\`이 고액 자산가에게 보내는 프라이빗 뱅킹/기관급 제안서 수준의 타이포그래피·여백·정보 밀도를 갖췄는지 평가하고 시각 완성도를 4.5+로 끌어올릴 핵심 처방을 주십시오.
${jsonSchemaBlock}`;

  const howTo = `# 3대 프론티어 웹앱(Claude · ChatGPT · Gemini) Round 2 업로드 가이드

## 1. 공통 첨부 파일 (각 웹앱에 동일하게 5개 첨부)
폴더 경로: \`.data/qa-essentialism-r2-pack/\`
1. \`sheet-A-desktop-5spaces-populated.png\`
2. \`sheet-B-overlays-airlock-drawer-grace.png\`
3. \`sheet-C-mobile-390-17px-vs-21px.png\`
4. \`sheet-D-customer-outbound-390x760-and-slides.png\`
5. \`evidence-populated.md\`

## 2. 모델별 전용 프롬프트 붙여넣기
- **Claude 웹앱**: \`prompt-claude.md\` 전문 복사 → 붙여넣기
- **ChatGPT 웹앱**: \`prompt-chatgpt.md\` 전문 복사 → 붙여넣기
- **Gemini 웹앱**: \`prompt-gemini.md\` 전문 복사 → 붙여넣기

## 3. 회신 수거
3개 모델의 응답(마크다운 표 + 하단 JSON)을 그대로 채팅창에 붙여넣어 주시면 **2/3 합의 + P-Score 우선순위 교차 합성 → Wave E5 마감 패치**를 즉시 수행합니다.
`;

  fs.writeFileSync(path.join(outDir, "prompt-claude.md"), claudePrompt, "utf8");
  fs.writeFileSync(path.join(outDir, "prompt-chatgpt.md"), chatgptPrompt, "utf8");
  fs.writeFileSync(path.join(outDir, "prompt-gemini.md"), geminiPrompt, "utf8");
  fs.writeFileSync(path.join(outDir, "HOW_TO_UPLOAD_3LLMS.md"), howTo, "utf8");
}

async function loginFreshContext(params: {
  browser: Browser;
  sb: ReturnType<typeof createClient>;
  email: string;
  viewport: { width: number; height: number };
  fontScale: "normal" | "xlarge";
  isMobile?: boolean;
}): Promise<{ ctx: BrowserContext; page: Page }> {
  const { data: linkData, error: linkErr } = await params.sb.auth.admin.generateLink({
    type: "magiclink",
    email: params.email,
    options: { redirectTo: `${BASE}/auth/callback?next=/broker` },
  });
  if (linkErr || !linkData?.properties?.hashed_token) {
    throw new Error(`generateLink failed: ${linkErr?.message || "no hashed_token"}`);
  }
  const callbackUrl = `${BASE}/auth/callback?token_hash=${encodeURIComponent(
    linkData.properties.hashed_token,
  )}&type=magiclink&next=/broker`;

  const ctx = await params.browser.newContext({
    viewport: params.viewport,
    locale: "ko-KR",
    ...(params.isMobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}),
  });
  const page = await ctx.newPage();
  await page.addInitScript((s) => {
    try {
      window.localStorage.setItem("credeal-workspace-font-scale-v1", s);
      window.localStorage.setItem("cre-font-scale", s);
    } catch {
      // ignore
    }
    if (document.documentElement) {
      document.documentElement.dataset.fontScale = s;
    }
  }, params.fontScale);

  await page.goto(callbackUrl, { waitUntil: "networkidle", timeout: 45_000 }).catch(() => {});
  await waitSettled(page);
  if (page.url().includes("/login")) {
    throw new Error(`Login failed on ${page.url()}`);
  }
  await page.evaluate((s) => {
    document.documentElement.dataset.fontScale = s;
  }, params.fontScale);
  return { ctx, page };
}

async function main() {
  const sbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!sbUrl || !sbKey) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const sb = createClient(sbUrl, sbKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const ts = Date.now();
  const testEmail = `e2e-ess-r2-${ts}@credeal.test`;
  const testPassword = `EssR2!${ts}Aa`;
  let userId = "";
  let brokerSlug = "";
  const createdBuildingIds = new Set<string>();
  let browser: Browser | null = null;
  const metrics: CellMetric[] = [];

  try {
    const { data: created, error: createErr } = await sb.auth.admin.createUser({
      email: testEmail,
      password: testPassword,
      email_confirm: true,
      user_metadata: { role: "broker" },
    });
    if (createErr || !created?.user?.id) {
      throw new Error(`createUser failed: ${createErr?.message || "no id"}`);
    }
    userId = created.user.id;
    console.log(`🆕 Created disposable R2 pack broker: ${testEmail} (${userId})`);

    // Start with 4/5 statutory fields filled and ONLY office_reg_number missing so B1 reliably triggers Just-in-Time Statutory Disclosure Modal!
    await sb.from("profiles").upsert(
      {
        id: userId,
        role: "broker",
        display_name: "박서준",
        company: "가상성산빌딩중개법인",
        phone: "02-555-0199",
      },
      { onConflict: "id" },
    );

    browser = await chromium.launch({ headless: true });
    const { ctx: deskCtx, page } = await loginFreshContext({
      browser,
      sb,
      email: testEmail,
      viewport: { width: 1440, height: 900 },
      fontScale: "normal",
    });

    const partialProfPayload = {
      display_name: "박서준",
      company: "가상성산빌딩중개법인",
      representative_name: "박서준",
      office_reg_number: "",
      office_address: "서울특별시 마포구 양화로 45",
      phone: "02-555-0199",
      tagline: "마포·강남 중소형 빌딩 전담",
    };
    let partialRes = await page.request.put(`${BASE}/api/broker/profile`, { data: partialProfPayload });
    if (partialRes.status() === 405) {
      partialRes = await page.request.patch(`${BASE}/api/broker/profile`, { data: partialProfPayload });
    }
    if (partialRes.status() >= 400) {
      await page.request.post(`${BASE}/api/broker/profile`, { data: partialProfPayload });
    }

    // ------------------------------------------------------------------
    // 1. DealCard Memo -> Redaction Chips (A4) -> B1 Statutory Just-in-Time -> Save Profile -> B2 Dark Airlock -> Publish
    // ------------------------------------------------------------------
    const fictionalMemo =
      "서울시 마포구 서교동 395-12 외 1필지 청림빌딩 / 매매 95억 / 대지 132평 연면적 518평 / 1층 카페 보증금 1억 월세 600만 렌트프리 1개월 / 2층 소매점 보증금 5천 월세 400만 / 3층 치과의원 전세 3억5천 / 4층 공실 / 소유주 010-9999-8888 급매";

    await page.goto(`${BASE}/broker/w/dealcards`, { waitUntil: "networkidle", timeout: 45_000 }).catch(() => {});
    await waitSettled(page);
    const ta = page.locator('[data-testid="dealcard-top-memo-textarea"], textarea').first();
    await ta.waitFor({ state: "visible", timeout: 12_000 });
    await ta.click();
    await ta.fill(fictionalMemo);
    await page.waitForTimeout(500);

    const genBtn = page
      .locator('[data-testid="dealcard-generate-from-memo-btn"], button:has-text("메모로 딜카드 초안 만들기")')
      .first();
    if (await genBtn.isDisabled().catch(() => false)) {
      await ta.press("End");
      await page.keyboard.type(" ");
      await page.waitForTimeout(500);
    }
    await genBtn.click();
    await page
      .waitForFunction(
        () => {
          const t = document.body?.innerText || "";
          if (/만드는 중/.test(t)) return false;
          return Array.from(document.querySelectorAll("button")).some(
            (b) =>
              /카톡으로 보낼 카드 확인하기|보내기 전에 확인하기/.test((b.textContent || "").trim()) &&
              !b.hasAttribute("disabled"),
          );
        },
        { timeout: 35_000 },
      )
      .catch(() => {});
    // Wait for initial DealCard autosave to settle so PreSend doesn't hit transient save lock
    await page
      .waitForFunction(
        () => !/저장 중/.test(document.body?.innerText || ""),
        { timeout: 10_000 },
      )
      .catch(() => {});
    await page.waitForTimeout(2600);

    // Reset scroll containers so PairedMemoTopCard + memo-redaction-chips are visibly in frame at the top of A4
    await page.evaluate(() => {
      window.scrollTo(0, 0);
      for (const el of Array.from(document.querySelectorAll<HTMLElement>("*"))) {
        if (el.scrollTop > 0) el.scrollTop = 0;
      }
    });
    const redactChipsLoc = page.locator('[data-testid="memo-redaction-chips"]').first();
    if (!(await redactChipsLoc.isVisible().catch(() => false))) {
      const expandMemoBtn = page.locator('[data-testid="dealcard-memo-collapse-btn"]').first();
      if (await expandMemoBtn.isVisible().catch(() => false)) {
        await expandMemoBtn.click();
        await page.waitForTimeout(300);
      }
    }
    await redactChipsLoc.scrollIntoViewIfNeeded().catch(() => {});
    await page.waitForTimeout(250);
    const visibleChipCount = await page.locator('[data-testid^="memo-redaction-chip-"]').count();
    if (visibleChipCount < 2) {
      throw new Error(`[A4] Invalid evidence cell: expected >= 2 memo-redaction-chip elements, got ${visibleChipCount}`);
    }

    // Capture A4: Populated DealCard with Memo Redaction Vault + Preview
    const cellA4 = await measureAndCapture({
      page,
      cellId: "A4-dealcard-memo-vault",
      sheet: "A",
      title: "PC · 딜카드 (메모 먹칠 칩 금고 + 카톡 카드)",
      fontScale: "normal",
      metrics,
    });

    // Open PreSend Dark Airlock BEFORE statutory profile is complete -> trigger B1 Statutory Modal
    const openAirlockBtn = page
      .getByRole("button", { name: /카톡으로 보낼 카드 확인하기|보내기 전에 확인하기/ })
      .first();
    await openAirlockBtn.waitFor({ state: "visible", timeout: 10_000 });
    await openAirlockBtn.click();
    await page
      .locator('[data-testid="presend-confirmation-sheet"]')
      .waitFor({ state: "visible", timeout: 10_000 });

    // Wait for PreSend async flush to settle into either statutory block, retry save, or auto-mask
    for (let attempt = 0; attempt < 5; attempt++) {
      await page.waitForTimeout(1000);
      const retrySaveInAirlock = page.locator('[data-testid="presend-confirmation-sheet"] button:has-text("다시 저장")').first();
      if (await retrySaveInAirlock.isVisible().catch(() => false)) {
        await retrySaveInAirlock.click().catch(() => {});
        await page.waitForTimeout(1800);
        continue;
      }
      const autoMaskInAirlock = page.locator('[data-testid="presend-confirmation-sheet"] button:has-text("안전한 문구로 바꾸기")').first();
      if (await autoMaskInAirlock.isVisible().catch(() => false)) {
        await autoMaskInAirlock.click().catch(() => {});
        await page.waitForTimeout(900);
        continue;
      }
      const statReady = await page
        .locator(
          '[data-testid="presend-inline-statutory-form"] input:visible, [data-testid="presend-footer-open-statutory-btn"], [data-testid="presend-top-open-statutory-btn"]',
        )
        .first()
        .isVisible()
        .catch(() => false);
      if (statReady) break;
    }

    const inlineStatInput = page
      .locator('[data-testid="presend-inline-statutory-form"] input:visible')
      .first();
    if (!(await inlineStatInput.isVisible().catch(() => false))) {
      const statBtn = page
        .locator(
          '[data-testid="presend-footer-open-statutory-btn"], [data-testid="presend-top-open-statutory-btn"], button:has-text("법정 표시사항 바로 확인하기")',
        )
        .first();
      await statBtn.waitFor({ state: "visible", timeout: 10_000 });
      await statBtn.scrollIntoViewIfNeeded().catch(() => {});
      await statBtn.click();
      await page
        .locator('[data-testid="statutory-recovery-modal"] input:visible')
        .first()
        .waitFor({ state: "visible", timeout: 12_000 });
    }
    await page.waitForTimeout(350);

    const b1Check = await page.evaluate(() => {
      const inlineForm = document.querySelector<HTMLElement>('[data-testid="presend-inline-statutory-form"]');
      if (inlineForm) {
        const inputs = inlineForm.querySelectorAll("input").length;
        const text = (inlineForm.innerText || "").replace(/\s+/g, " ").trim().slice(0, 200);
        return {
          ok: Boolean(inputs >= 1 && /등록번호|법정 표시/.test(text)),
          inputs,
          text,
        };
      }
      const modal = document.querySelector<HTMLElement>('[data-testid="statutory-recovery-modal"]');
      const inputs = modal ? modal.querySelectorAll("input").length : 0;
      const text = (modal?.innerText || "").replace(/\s+/g, " ").trim().slice(0, 200);
      return { ok: Boolean(modal && inputs >= 1 && /등록번호|개설등록|대표자/.test(text)), inputs, text };
    });
    if (!b1Check.ok) {
      throw new Error(
        `[B1] Invalid evidence cell: Just-in-Time statutory disclosure form did not open (inputs=${b1Check.inputs}, text="${b1Check.text}")`,
      );
    }

    const cellB1 = await measureAndCapture({
      page,
      cellId: "B1-statutory-just-in-time",
      sheet: "B",
      title: "PC · 외부 공개 직전 법정 표시사항 Just-in-Time 보완",
      fontScale: "normal",
      metrics,
    });

    // Now save complete fictional statutory profile via official API
    const profPayload = {
      display_name: "박서준",
      company: "가상성산빌딩중개법인",
      representative_name: "박서준",
      office_reg_number: "11440-2026-99999",
      office_address: "서울특별시 마포구 양화로 45",
      phone: "02-555-0199",
      tagline: "마포·강남 중소형 빌딩 전담",
    };
    let profRes = await page.request.put(`${BASE}/api/broker/profile`, { data: profPayload });
    if (profRes.status() === 405) {
      profRes = await page.request.patch(`${BASE}/api/broker/profile`, { data: profPayload });
    }
    if (profRes.status() >= 400) {
      await page.request.post(`${BASE}/api/broker/profile`, { data: profPayload });
    }
    const { data: bpRow } = await sb
      .from("broker_profiles")
      .select("slug")
      .eq("user_id", userId)
      .maybeSingle();
    brokerSlug = bpRow?.slug || userId;

    // Reload DealCards with statutory profile complete -> open clean #0F172A Dark Airlock (B2) & publish!
    await page.goto(`${BASE}/broker/w/dealcards`, { waitUntil: "networkidle", timeout: 45_000 }).catch(() => {});
    await waitSettled(page);
    await page.waitForTimeout(1200);
    const openAirlockBtn2 = page
      .getByRole("button", { name: /카톡으로 보낼 카드 확인하기|보내기 전에 확인하기/ })
      .first();
    if (await openAirlockBtn2.isVisible().catch(() => false)) {
      await openAirlockBtn2.click();
      await page.waitForTimeout(1000);
    }

    const cellB2 = await measureAndCapture({
      page,
      cellId: "B2-dealcard-dark-airlock",
      sheet: "B",
      title: "PC · #0F172A 다크 에어락 (먹칠 토큰 대조 + 정직한 채널 라벨)",
      fontScale: "normal",
      metrics,
    });

    // Unlock blind/autosave guard inside Airlock ONLY if presend-copy-btn is still disabled, scoped strictly inside the Airlock dialog
    let copyBtn = page
      .locator('[data-testid="presend-confirmation-sheet"] [data-testid="presend-copy-btn"]:not([disabled])')
      .first();
    for (let attempt = 0; attempt < 2; attempt++) {
      if (await copyBtn.isVisible().catch(() => false)) break;
      const safeRewriteBtn = page
        .locator(
          '[data-testid="presend-confirmation-sheet"] button:has-text("다시 저장"), [data-testid="presend-confirmation-sheet"] button:has-text("안전한 문구로 바꾸기")',
        )
        .first();
      if (await safeRewriteBtn.isVisible().catch(() => false)) {
        await safeRewriteBtn.click().catch(() => {});
        await page.waitForTimeout(1500);
      } else {
        await page.waitForTimeout(800);
      }
      copyBtn = page
        .locator('[data-testid="presend-confirmation-sheet"] [data-testid="presend-copy-btn"]:not([disabled])')
        .first();
    }

    if (await copyBtn.isVisible().catch(() => false)) {
      await copyBtn.click().catch(() => {});
      await page
        .locator('[data-testid="presend-published-url-box"]')
        .first()
        .waitFor({ state: "visible", timeout: 15_000 })
        .catch(() => {});
      await page.waitForTimeout(1200);
    }

    const { data: dcRow } = await sb
      .from("workspace_items")
      .select("id, building_id, legacy_id, draft_payload, published_snapshot")
      .eq("owner_id", userId)
      .eq("kind", "dealcard")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const dealcardBuildingId = dcRow?.building_id || dcRow?.legacy_id || dcRow?.id || "";
    if (dcRow?.building_id) createdBuildingIds.add(dcRow.building_id);
    const pubSnap = (dcRow?.published_snapshot || {}) as Record<string, unknown>;
    const draftObj = (dcRow?.draft_payload || {}) as Record<string, unknown>;
    const dealcardPublicUrl =
      (typeof pubSnap.publicUrl === "string" && pubSnap.publicUrl) ||
      (typeof draftObj.publicUrl === "string" && draftObj.publicUrl) ||
      `${BASE}/dc/${dealcardBuildingId}`;

    // ------------------------------------------------------------------
    // 2. Capture A1: Home State B (Resume Draft — before any gate request exists)
    // ------------------------------------------------------------------
    await page.goto(`${BASE}/broker`, { waitUntil: "networkidle", timeout: 45_000 }).catch(() => {});
    await waitSettled(page);
    const cellA1 = await measureAndCapture({
      page,
      cellId: "A1-home-state-b-resume",
      sheet: "A",
      title: "PC · 홈 State B (진행 중 초안 이어 쓰기)",
      fontScale: "normal",
      metrics,
    });

    // ------------------------------------------------------------------
    // 3. Newsletter Draft + Publish -> A3, B4 (Trends Drawer), D4 (Public Reader)
    // ------------------------------------------------------------------
    const draftNlRes = await page.request.post(`${BASE}/api/magazine/editions/draft`, {
      data: { edition_type: "weekly", format: "simple" },
    });
    const draftNlJson = (await draftNlRes.json().catch(() => ({}))) as {
      id?: string;
      edition?: { id?: string };
    };
    const editionId = draftNlJson?.edition?.id || draftNlJson?.id || "";

    let publicNlUrl = "";
    if (editionId) {
      // Ground D4/A3/C3 on a real verified newsletter ensemble from DB (newsletter_master_ensembles)
      const { data: verifiedEnsRows } = await sb
        .from("newsletter_master_ensembles")
        .select("headline, briefing_bullets, unit_issues_snapshot")
        .eq("cadence", "weekly")
        .eq("region_key", "mapo")
        .eq("audience_role", "buyer")
        .eq("tone_stance", "neutral")
        .eq("quality_status", "verified")
        .order("verified_at", { ascending: false })
        .limit(3);
      const pickedEns =
        (verifiedEnsRows || []).find(
          (r) =>
            typeof r?.headline === "string" &&
            r.headline.trim().length > 0 &&
            Array.isArray(r?.unit_issues_snapshot) &&
            r.unit_issues_snapshot.length > 0,
        ) ?? null;

      const groundedHeadline =
        (typeof pickedEns?.headline === "string" && pickedEns.headline.trim()) ||
        "홍대 상권 외국인 카드 매출 비중 33%";
      const groundedBriefing =
        (Array.isArray(pickedEns?.briefing_bullets) && pickedEns.briefing_bullets.length > 0
          ? pickedEns.briefing_bullets.join("\n")
          : "") ||
        "홍대 상권 외국인 카드 결제 비중이 33%를 기록해 상권 내 식음·소매 임차 수요를 뒷받침하고 있습니다.\n한국은행 10월 기준 기업 신규 대출금리는 연 4.55%로, 전세·렌트프리가 포함된 매물은 실투자 수익률과 만기 조건을 함께 확인할 때입니다.";
      const groundedUnitIssues =
        Array.isArray(pickedEns?.unit_issues_snapshot) && pickedEns.unit_issues_snapshot.length > 0
          ? pickedEns.unit_issues_snapshot.slice(0, 3)
          : [
              {
                id: "iss-1",
                title: "홍대 상권 외국인 카드 매출 비중 33%, 소매·식음 임차 수요 지지",
                brief:
                  "서울 주요 관광 상권 카드 결제 분석에서 홍대 상권의 외국인 매출 비중이 33%를 기록했습니다. 1층 로드숍 매수 검토 시 업종별 매출 탄력과 임대차 갱신 조건을 함께 확인할 때입니다.",
                channel: "commercial_trend",
                sources: ["카드 결제 상권 통계"],
                memoTone: "mint",
              },
              {
                id: "iss-2",
                title: "10월 기업 신규 대출금리 연 4.55%, 차입 비중별 월 이자 점검",
                brief:
                  "한국은행 경제통계시스템(ECOS) 10월 기준 기업 신규 취급액 대출금리가 연 4.55%, 기준금리가 연 3.25%로 집계됐습니다. 차입 매수 시 연간 임대수입과 월 이자 부담을 함께 확인할 때입니다.",
                channel: "macro_finance",
                sources: ["한국은행 경제통계시스템"],
                memoTone: "sky",
              },
            ];

      await page.request.patch(`${BASE}/api/magazine/editions`, {
        data: {
          id: editionId,
          title: groundedHeadline,
          content: {
            headline: groundedHeadline,
            briefing: groundedBriefing,
            broker: {
              name: "박서준",
              company: "가상성산빌딩중개법인",
              phone: "02-555-0199",
            },
            top_news: [],
            unit_issues: groundedUnitIssues,
          },
        },
      });
      const pubNlRes = await page.request.post(
        `${BASE}/api/magazine/editions/${editionId}/publish`,
        { data: { skipEmail: true, dryRun: true } },
      );
      const pubNlJson = (await pubNlRes.json().catch(() => ({}))) as {
        issue_date?: string;
        issueDate?: string;
      };
      const issueDate =
        pubNlJson?.issue_date || pubNlJson?.issueDate || new Date().toISOString().slice(0, 10);
      if (brokerSlug) {
        publicNlUrl = `${BASE}/magazine/${brokerSlug}/${issueDate}`;
      }
    }

    await page
      .goto(
        `${BASE}/broker/w/newsletter${editionId ? `?editionId=${encodeURIComponent(editionId)}` : ""}`,
        { waitUntil: "networkidle", timeout: 45_000 },
      )
      .catch(() => {});
    await waitSettled(page);
    const cellA3 = await measureAndCapture({
      page,
      cellId: "A3-newsletter-populated",
      sheet: "A",
      title: "PC · 부동산뉴스 편집기 (초안 채움 · 보관함 접힘)",
      fontScale: "normal",
      metrics,
    });

    // Open Newsletter Trends Drawer (B4) and wait for live 4-pillar trends payload to render
    const nlTrendsBtn = page.locator('[data-testid="newsletter-open-trends-drawer-btn"]').first();
    if (await nlTrendsBtn.isVisible().catch(() => false)) {
      await nlTrendsBtn.click();
      await page
        .locator('[data-testid="contextual-trends-drawer"]')
        .waitFor({ state: "visible", timeout: 10_000 })
        .catch(() => {});
      await page
        .waitForFunction(
          () => {
            const txt = document.querySelector('[data-testid="contextual-trends-drawer"]')?.textContent || "";
            return txt.length > 40 && !/시장동향 불러오는 중/.test(txt);
          },
          { timeout: 15_000 },
        )
        .catch(() => {});
      await page.waitForTimeout(500);
    }
    const cellB4 = await measureAndCapture({
      page,
      cellId: "B4-newsletter-trends-drawer-open",
      sheet: "B",
      title: "PC · 부동산뉴스 [시장동향] 우측 서랍 오픈",
      fontScale: "normal",
      metrics,
    });

    // ------------------------------------------------------------------
    // 4. DC -> IM Handoff + Jeonse/Rent-Free Publish -> A5, B3, B6, D5, D6
    // ------------------------------------------------------------------
    const handoffRes = await page.request.post(`${BASE}/api/broker/workspace/im/from-dealcard`, {
      data: { dealcardId: dealcardBuildingId },
    });
    const handoffJson = (await handoffRes.json().catch(() => ({}))) as {
      buildingId?: string;
      im?: { buildingId?: string };
    };
    let imBuildingId =
      handoffJson?.buildingId || handoffJson?.im?.buildingId || dealcardBuildingId;
    if (imBuildingId) createdBuildingIds.add(imBuildingId);

    const artifactFixturePng = "C:/Users/User/.gemini/antigravity/brain/6f19b32f-36fc-4a86-a2e7-0c747e8a3e84/im_fixture_income.png";
    const jpegBuf = fs.existsSync(artifactFixturePng)
      ? await sharp(artifactFixturePng)
          .resize({ width: 1200, height: 1600, fit: "cover" })
          .jpeg({ quality: 86 })
          .toBuffer()
      : await sharp({
          create: { width: 800, height: 600, channels: 3, background: { r: 64, g: 96, b: 138 } },
        })
          .jpeg({ quality: 85 })
          .toBuffer();

    const uploadRes = await page.request.post(`${BASE}/api/broker/im/upload-photo`, {
      multipart: {
        buildingId: imBuildingId,
        file: { name: "exterior.jpg", mimeType: "image/jpeg", buffer: jpegBuf },
      },
    });
    const uploadJson = (await uploadRes.json().catch(() => ({}))) as { url?: string };

    // Align dealcard area band in DB (both draft & published snapshot) so quick-generate publishes cleanly without artificial dirty mismatch
    if (dcRow?.id) {
      const prevC4 = ((dcRow.draft_payload as Record<string, unknown>)?.card4 || {}) as Record<
        string,
        unknown
      >;
      const prevPub = (dcRow.published_snapshot || {}) as Record<string, unknown>;
      const prevPubC4 = ((prevPub.card4 as Record<string, unknown>) || prevC4) as Record<
        string,
        unknown
      >;
      const alignedC4Patch = {
        region: "마포구",
        area: "연면적 500평 이상 600평 미만",
      };
      await sb
        .from("workspace_items")
        .update({
          draft_payload: {
            ...(dcRow.draft_payload as Record<string, unknown>),
            card4: { ...prevC4, ...alignedC4Patch },
          },
          ...(dcRow.published_snapshot
            ? {
                published_snapshot: {
                  ...prevPub,
                  card4: { ...prevPubC4, ...alignedC4Patch },
                  area: alignedC4Patch.area,
                },
              }
            : {}),
        })
        .eq("id", dcRow.id);
    }

    const validRentRoll = [
      {
        id: "r1",
        floor: "1F",
        unit: "101호",
        tenant: "카페A",
        businessType: "카페",
        areaPyeong: 45,
        depositManwon: 10000,
        monthlyRentManwon: 600,
        managementFeeManwon: 40,
        rentFreeMonths: 1,
        leaseEnd: "2027.12",
        status: "occupied",
      },
      {
        id: "r2",
        floor: "2F",
        unit: "201호",
        tenant: "소매점B",
        businessType: "소매",
        areaPyeong: 50,
        depositManwon: 5000,
        monthlyRentManwon: 400,
        managementFeeManwon: 30,
        leaseEnd: "2028.03",
        status: "occupied",
      },
      {
        id: "r3",
        floor: "3F",
        unit: "301호",
        tenant: "치과의원",
        businessType: "병의원",
        areaPyeong: 60,
        depositManwon: 35000,
        monthlyRentManwon: 0,
        managementFeeManwon: 50,
        leaseEnd: "2028.06",
        status: "jeonse",
      },
      {
        id: "r4",
        floor: "4F",
        unit: "401호",
        tenant: "",
        businessType: "공실",
        areaPyeong: 55,
        depositManwon: 0,
        monthlyRentManwon: 0,
        managementFeeManwon: 0,
        leaseEnd: "",
        status: "vacant",
      },
    ];

    const quickGenRes = await page.request.post(`${BASE}/api/broker/im-lite/quick-generate`, {
      data: {
        buildingId: imBuildingId,
        address: "서울특별시 마포구 서교동 395-12",
        buildingName: "청림빌딩",
        gfaSqm: 1714.8,
        landAreaSqm: 435,
        askingPriceManwon: 950000,
        investmentPosture: "core_income",
        publishStatus: "published",
        rentRoll: validRentRoll,
        ...(uploadJson?.url ? { photos: [{ url: uploadJson.url, caption: "건물 외관" }] } : {}),
      },
      timeout: 120_000,
    });
    const quickGenJson = (await quickGenRes.json().catch(() => ({}))) as {
      buildingId?: string;
      shareToken?: string;
      error?: string;
    };
    if (quickGenRes.status() >= 400) {
      throw new Error(
        `[IM quick-generate] HTTP ${quickGenRes.status()}: ${JSON.stringify(quickGenJson).slice(0, 400)}`,
      );
    }
    if (quickGenJson?.buildingId) {
      imBuildingId = quickGenJson.buildingId;
      createdBuildingIds.add(imBuildingId);
    }

    let imShareToken = quickGenJson?.shareToken || "";
    if (!imShareToken && imBuildingId) {
      const slRes = await page.request.post(`${BASE}/api/broker/share-link`, {
        data: { buildingId: imBuildingId, kind: "im" },
      });
      const slJson = (await slRes.json().catch(() => ({}))) as {
        token?: string;
        shareToken?: string;
      };
      imShareToken = slJson?.token || slJson?.shareToken || "";
    }

    // Open populated IM workspace -> capture A5 (4-Line Summary Accordion)
    await page
      .goto(`${BASE}/broker/w/im?buildingId=${encodeURIComponent(imBuildingId)}`, {
        waitUntil: "networkidle",
        timeout: 45_000,
      })
      .catch(() => {});
    await waitSettled(page);
    await page.waitForTimeout(1000);

    const cellA5 = await measureAndCapture({
      page,
      cellId: "A5-im-4line-accordion",
      sheet: "A",
      title: "PC · 제안서(IM) (4줄 요약 아코디언 · 보관함 접힘)",
      fontScale: "normal",
      checkBlindLeaks: true,
      blindNeedles: IM_PERMANENT_SECRET_NEEDLES,
      blindScopeSelector: '[data-testid="workspace-col-preview"]',
      metrics,
    });

    // Switch IM right preview to 발표자료 (PPTX visual slides) -> capture D5 & D6
    const pptxPreviewTab = page
      .locator('[aria-label="IM 미리보기 방식"] button:has-text("발표자료")')
      .first();
    if (await pptxPreviewTab.isVisible().catch(() => false)) {
      await pptxPreviewTab.click();
      await page.waitForTimeout(1400);
    }
    const cellD5 = await measureAndCapture({
      page,
      cellId: "D5-im-pptx-slides-top",
      sheet: "D",
      title: "PC · 제안서(IM) 발표자료(PPTX) 지면 미리보기 (상단 표지·핵심요약)",
      fontScale: "normal",
      checkBlindLeaks: true,
      blindNeedles: IM_PERMANENT_SECRET_NEEDLES,
      blindScopeSelector: '[data-testid="workspace-col-preview"]',
      metrics,
    });

    await page.evaluate(() => {
      const scroller =
        document.querySelector('[data-testid="workspace-col-preview"] .overflow-y-auto') ||
        document.querySelector('[data-testid="im-pptx-preview-scroll"]');
      if (scroller) scroller.scrollTop = 760;
    });
    await page.waitForTimeout(600);
    const cellD6 = await measureAndCapture({
      page,
      cellId: "D6-im-pptx-slides-mid",
      sheet: "D",
      title: "PC · 제안서(IM) 발표자료(PPTX) 지면 미리보기 (중단 입지·임대차)",
      fontScale: "normal",
      checkBlindLeaks: true,
      blindNeedles: IM_PERMANENT_SECRET_NEEDLES,
      blindScopeSelector: '[data-testid="workspace-col-preview"]',
      metrics,
    });

    // Switch back to 모바일 preview, open [시장동향] Drawer -> capture B3
    const mobilePreviewTab = page
      .locator('[aria-label="IM 미리보기 방식"] button:has-text("모바일")')
      .first();
    if (await mobilePreviewTab.isVisible().catch(() => false)) {
      await mobilePreviewTab.click();
      await page.waitForTimeout(400);
    }
    const imTrendsBtn = page.locator('[data-testid="im-open-trends-drawer-btn"]').first();
    if (await imTrendsBtn.isVisible().catch(() => false)) {
      await imTrendsBtn.click();
      await page
        .locator('[data-testid="contextual-trends-drawer"]')
        .waitFor({ state: "visible", timeout: 10_000 })
        .catch(() => {});
      await page
        .waitForFunction(
          () => {
            const txt = document.querySelector('[data-testid="contextual-trends-drawer"]')?.textContent || "";
            return txt.length > 40 && !/시장동향 불러오는 중/.test(txt);
          },
          { timeout: 15_000 },
        )
        .catch(() => {});
      await page.waitForTimeout(500);
    }
    const cellB3 = await measureAndCapture({
      page,
      cellId: "B3-im-trends-drawer-open",
      sheet: "B",
      title: "PC · 제안서(IM) [시장동향] 우측 서랍 오픈 (권역 자동 바인딩)",
      fontScale: "normal",
      metrics,
    });
    const closeDrawerBtn = page.locator('[data-testid="trends-drawer-close-btn"]').first();
    if (await closeDrawerBtn.isVisible().catch(() => false)) {
      await closeDrawerBtn.click();
      await page.waitForTimeout(350);
    }

    // Edit asking price (95억 -> 97억) via visible #im-price-eok-input to trigger published_dirty -> capture B6 ([다시 올리기])
    const priceEokInput = page
      .locator('[data-testid="im-price-eok-input"], #im-price-eok-input')
      .first();
    if (!(await priceEokInput.isVisible().catch(() => false))) {
      const firstAccBtn = page.locator('[data-testid="im-4line-accordion"] button').first();
      if (await firstAccBtn.isVisible().catch(() => false)) {
        await firstAccBtn.click();
        await page.waitForTimeout(350);
      }
    }
    await priceEokInput.waitFor({ state: "visible", timeout: 8_000 });
    await priceEokInput.click();
    await priceEokInput.fill("97");
    await page
      .locator('[data-testid="preview-causality-bar"][data-lifecycle="published_dirty"], [data-testid="im-quick-generate-btn"]:has-text("다시 올리기")')
      .first()
      .waitFor({ state: "visible", timeout: 6_000 })
      .catch(() => {});
    await page.waitForTimeout(700);
    const b6HasRepublish = await page.evaluate(() => {
      const bar = document.querySelector('[data-testid="preview-causality-bar"]');
      const btn = document.querySelector('[data-testid="im-quick-generate-btn"]');
      return (
        bar?.getAttribute("data-lifecycle") === "published_dirty" ||
        ((btn?.textContent || "").includes("다시 올리기") && !btn?.className.includes("sr-only"))
      );
    });
    if (!b6HasRepublish) {
      throw new Error("[B6] Invalid evidence cell: IM did not transition to published_dirty ([다시 올리기]) after price edit");
    }
    const cellB6 = await measureAndCapture({
      page,
      cellId: "B6-im-published-dirty-republish",
      sheet: "B",
      title: "PC · 제안서(IM) 공개본 수정 후 [다시 올리기] 전환 상태",
      fontScale: "normal",
      metrics,
    });
    const diffA5B6 = await computePixelDiffPct(cellA5, cellB6);
    console.log(`   ↳ A5 vs B6 pixelDiff = ${diffA5B6}% (require >= 1.0%)`);
    if (diffA5B6 < 1.0) {
      throw new Error(`[B6] Invalid evidence cell: pixelDiff(A5, B6) = ${diffA5B6}% (< 1.0%)`);
    }

    // ------------------------------------------------------------------
    // 5. Submit Fictional Customer Gate Request -> A2 (Home State C), A6 (Inbox 2-Zone), B5 (10s Grace Bar)
    // ------------------------------------------------------------------
    const { data: slRows } = await sb
      .from("im_share_links")
      .select("token")
      .eq("building_id", dealcardBuildingId)
      .order("created_at", { ascending: false })
      .limit(1);
    const dcShareToken = slRows?.[0]?.token || "";

    const activeShareToken = imShareToken || dcShareToken;
    const gateSubmitRes = await fetch(`${BASE}/api/public/gate/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        dealId: imBuildingId || dealcardBuildingId,
        ...(activeShareToken ? { shareToken: activeShareToken } : {}),
        consent: true,
        formData: {
          consent: true,
          name: "김민준",
          phone: "010-2222-3333",
          entityType: "법인",
          budgetBand: "50~100억",
          purpose: "임대수익",
          financing: "대출 병행",
          memo: "전세 포함 층별 렌트롤과 제안서 열람 요청드립니다.",
        },
      }),
    });
    console.log("📨 gate/submit status:", gateSubmitRes.status);

    // Capture A2: Home State C (Pending Approval Rose Badge + Bottom Request Bar)
    await page.goto(`${BASE}/broker`, { waitUntil: "networkidle", timeout: 45_000 }).catch(() => {});
    await waitSettled(page);
    await page.waitForTimeout(800);
    const cellA2 = await measureAndCapture({
      page,
      cellId: "A2-home-state-c-pending",
      sheet: "A",
      title: "PC · 홈 State C (상세자료 요청 도착 배지 · 요청 보기)",
      fontScale: "normal",
      metrics,
    });

    // Capture A6: Inbox 2-Zone Master-Detail with pending request
    await page
      .goto(`${BASE}/broker/w/inbox?filter=todo`, { waitUntil: "networkidle", timeout: 45_000 })
      .catch(() => {});
    await waitSettled(page);
    await page.waitForTimeout(1000);
    const approveBtn = page
      .locator('[data-testid="approve-gate-primary-btn"]')
      .first();
    if (!(await approveBtn.isVisible().catch(() => false))) {
      const firstPendingRow = page.locator('[data-testid^="inbox-thread-row-"]').first();
      if (await firstPendingRow.isVisible().catch(() => false)) {
        await firstPendingRow.click();
        await page.waitForTimeout(500);
      }
    }
    const cellA6 = await measureAndCapture({
      page,
      cellId: "A6-inbox-2zone-pending",
      sheet: "A",
      title: "PC · 고객 소통 2면 마스터-디테일 (실명 승인 단추 + 통합 기록)",
      fontScale: "normal",
      metrics,
    });

    // Click Approve ([김민준 님 열람 승인]) to trigger B5: 10-second cancelable dark grace bar (then cancel so request stays pending for Mobile Sheet C!)
    await approveBtn.waitFor({ state: "visible", timeout: 8_000 });
    if (await approveBtn.isDisabled()) {
      const guardReason = await page
        .locator('[data-testid="inbox-pending-approval-guard"], [data-testid="inbox-pending-missing-building-guard"]')
        .first()
        .innerText()
        .catch(() => "unknown disabled reason");
      throw new Error(`[B5] approve-gate-primary-btn is disabled: ${guardReason}`);
    }
    await approveBtn.click();
    await page
      .locator('[data-testid="approve-grace-bar"]')
      .waitFor({ state: "visible", timeout: 5_000 });
    await page.waitForTimeout(300);
    const cellB5 = await measureAndCapture({
      page,
      cellId: "B5-inbox-10s-grace-bar",
      sheet: "B",
      title: "PC · 고객 소통 승인 직후 10초 취소 유예 바 (approve-grace-bar)",
      fontScale: "normal",
      metrics,
    });
    const diffA6B5 = await computePixelDiffPct(cellA6, cellB5);
    console.log(`   ↳ A6 vs B5 pixelDiff = ${diffA6B5}% (require >= 1.0%)`);
    if (diffA6B5 < 1.0) {
      throw new Error(`[B5] Invalid evidence cell: pixelDiff(A6, B5) = ${diffA6B5}% (< 1.0%)`);
    }
    const cancelGraceBtn = page
      .locator('[data-testid="approve-grace-undo-btn"], [data-testid="approve-grace-bar"] button:has-text("취소")')
      .first();
    await cancelGraceBtn.click();
    await page.waitForTimeout(400);

    await deskCtx.close();

    // ------------------------------------------------------------------
    // 6. Sheet C: Mobile 390x844 Populated — 17px (C1..C3) vs 21px Senior (C4..C6)
    // ------------------------------------------------------------------
    const { ctx: mob17Ctx, page: mob17Page } = await loginFreshContext({
      browser,
      sb,
      email: testEmail,
      viewport: { width: 390, height: 844 },
      fontScale: "normal",
      isMobile: true,
    });

    await mob17Page
      .goto(
        `${BASE}/broker/w/dealcards?buildingId=${encodeURIComponent(dealcardBuildingId)}&tab=editor`,
        { waitUntil: "networkidle", timeout: 45_000 },
      )
      .catch(() => {});
    await waitSettled(mob17Page);
    const cellC1 = await measureAndCapture({
      page: mob17Page,
      cellId: "C1-m390-17-dealcard",
      sheet: "C",
      title: "모바일 390×844 (17px) · 딜카드 편집 (먹칠 칩 + 상단 크리딜 칩)",
      fontScale: "normal",
      metrics,
    });

    await mob17Page
      .goto(`${BASE}/broker/w/im?buildingId=${encodeURIComponent(imBuildingId)}&tab=editor`, {
        waitUntil: "networkidle",
        timeout: 45_000,
      })
      .catch(() => {});
    await waitSettled(mob17Page);
    const cellC2 = await measureAndCapture({
      page: mob17Page,
      cellId: "C2-m390-17-im",
      sheet: "C",
      title: "모바일 390×844 (17px) · 제안서(IM) 편집",
      fontScale: "normal",
      metrics,
    });

    await mob17Page
      .goto(
        `${BASE}/broker/w/newsletter?${editionId ? `editionId=${encodeURIComponent(editionId)}&` : ""}tab=editor`,
        { waitUntil: "networkidle", timeout: 45_000 },
      )
      .catch(() => {});
    await waitSettled(mob17Page);
    const cellC3 = await measureAndCapture({
      page: mob17Page,
      cellId: "C3-m390-17-newsletter",
      sheet: "C",
      title: "모바일 390×844 (17px) · 부동산뉴스 편집",
      fontScale: "normal",
      metrics,
    });
    await mob17Ctx.close();

    const { ctx: mob21Ctx, page: mob21Page } = await loginFreshContext({
      browser,
      sb,
      email: testEmail,
      viewport: { width: 390, height: 844 },
      fontScale: "xlarge",
      isMobile: true,
    });

    await mob21Page
      .goto(`${BASE}/broker`, { waitUntil: "networkidle", timeout: 45_000 })
      .catch(() => {});
    await waitSettled(mob21Page);
    await mob21Page.evaluate(() => {
      document.documentElement.dataset.fontScale = "xlarge";
    });
    await mob21Page.waitForTimeout(250);
    const cellC4 = await measureAndCapture({
      page: mob21Page,
      cellId: "C4-m390-21-home-state-c",
      sheet: "C",
      title: "모바일 390×844 (21px 시니어) · 홈 2×2 + 요청 도착 배지",
      fontScale: "xlarge",
      metrics,
    });

    await mob21Page
      .goto(
        `${BASE}/broker/w/dealcards?buildingId=${encodeURIComponent(dealcardBuildingId)}&tab=editor`,
        { waitUntil: "networkidle", timeout: 45_000 },
      )
      .catch(() => {});
    await waitSettled(mob21Page);
    await mob21Page.evaluate(() => {
      document.documentElement.dataset.fontScale = "xlarge";
    });
    await mob21Page.waitForTimeout(250);
    const cellC5 = await measureAndCapture({
      page: mob21Page,
      cellId: "C5-m390-21-dealcard",
      sheet: "C",
      title: "모바일 390×844 (21px 시니어) · 딜카드 편집",
      fontScale: "xlarge",
      metrics,
    });

    await mob21Page
      .goto(`${BASE}/broker/w/inbox?filter=todo&tab=editor`, {
        waitUntil: "networkidle",
        timeout: 45_000,
      })
      .catch(() => {});
    await waitSettled(mob21Page);
    await mob21Page.evaluate(() => {
      document.documentElement.dataset.fontScale = "xlarge";
    });
    await mob21Page.waitForTimeout(250);
    const cellC6 = await measureAndCapture({
      page: mob21Page,
      cellId: "C6-m390-21-inbox",
      sheet: "C",
      title: "모바일 390×844 (21px 시니어) · 고객 소통 요청 확인",
      fontScale: "xlarge",
      metrics,
    });
    await mob21Ctx.close();

    // ------------------------------------------------------------------
    // 7. Sheet D (D1..D4): Incognito Customer Outbound Deliverables @ Kakao In-App 390x760
    // ------------------------------------------------------------------
    const incogCtx = await browser.newContext({
      viewport: { width: 390, height: 760 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      locale: "ko-KR",
    });
    const incogPage = await incogCtx.newPage();

    const resolvedPublicDcUrl = imBuildingId
      ? `${BASE}/dc/${imBuildingId}`
      : dealcardPublicUrl;
    let dcResp = await incogPage
      .goto(resolvedPublicDcUrl, { waitUntil: "networkidle", timeout: 45_000 })
      .catch(() => null);
    if (!dcResp || dcResp.status() >= 400) {
      await incogPage
        .goto(dealcardPublicUrl, { waitUntil: "networkidle", timeout: 45_000 })
        .catch(() => null);
    }
    await waitSettled(incogPage);
    const cellD1 = await measureAndCapture({
      page: incogPage,
      cellId: "D1-public-dealcard-390x760",
      sheet: "D",
      title: "고객 카톡 인앱 390×760 · 공개 블라인드 딜카드 (/dc/[id])",
      fontScale: "customer",
      checkBlindLeaks: true,
      metrics,
    });

    const webImUrl = `${BASE}/im-lite/${imBuildingId}${
      imShareToken ? `?token=${encodeURIComponent(imShareToken)}` : ""
    }`;
    await incogPage.goto(webImUrl, { waitUntil: "networkidle", timeout: 45_000 }).catch(() => {});
    await waitSettled(incogPage);
    const isNotFoundIm = await incogPage
      .locator('[data-testid="im-notfound-screen"]')
      .isVisible()
      .catch(() => false);
    if (isNotFoundIm) {
      throw new Error(`[D2] Invalid evidence cell: /im-lite rendered im-notfound-screen at ${webImUrl}`);
    }
    const cellD2 = await measureAndCapture({
      page: incogPage,
      cellId: "D2-public-web-im-cover-390x760",
      sheet: "D",
      title: "고객 카톡 인앱 390×760 · 승인 Web IM 상단 표지·제원 (/im-lite/[id])",
      fontScale: "customer",
      checkBlindLeaks: true,
      blindNeedles: IM_PERMANENT_SECRET_NEEDLES,
      metrics,
    });

    await incogPage.evaluate(() => {
      const sec =
        document.getElementById("06_rentroll") ||
        document.querySelector('[data-section-id="06_rentroll"]') ||
        document.querySelector('[data-testid="mobile-im-section-06_rentroll"]');
      if (sec) {
        const y = sec.getBoundingClientRect().top + window.scrollY - 96;
        window.scrollTo({ top: Math.max(0, y), behavior: "instant" });
      } else {
        window.scrollTo({ top: Math.round(document.body.scrollHeight * 0.45), behavior: "instant" });
      }
    });
    await incogPage.waitForTimeout(600);
    const cellD3 = await measureAndCapture({
      page: incogPage,
      cellId: "D3-public-web-im-rentroll-390x760",
      sheet: "D",
      title: "고객 카톡 인앱 390×760 · 승인 Web IM 임대차(전세·렌트프리)·수익률",
      fontScale: "customer",
      checkBlindLeaks: true,
      blindNeedles: IM_PERMANENT_SECRET_NEEDLES,
      metrics,
    });
    const diffD2D3 = await computePixelDiffPct(cellD2, cellD3);
    console.log(`   ↳ D2 vs D3 pixelDiff = ${diffD2D3}% (require >= 15.0%)`);
    if (diffD2D3 < 15.0) {
      throw new Error(`[D3] Invalid evidence cell: pixelDiff(D2, D3) = ${diffD2D3}% (< 15.0%)`);
    }

    if (publicNlUrl) {
      await incogPage
        .goto(publicNlUrl, { waitUntil: "networkidle", timeout: 45_000 })
        .catch(() => {});
      await waitSettled(incogPage);
    }
    const cellD4 = await measureAndCapture({
      page: incogPage,
      cellId: "D4-public-newsletter-390x760",
      sheet: "D",
      title: "고객 카톡 인앱 390×760 · 공개 부동산뉴스 독자 뷰 (/magazine/...)",
      fontScale: "customer",
      metrics,
    });

    await incogCtx.close();

    // ------------------------------------------------------------------
    // 8. Compose 4 Contact Sheets (6 cells each = 24 cells) + Evidence MD + 3 Prompts
    // ------------------------------------------------------------------
    await composeContactSheetPng({
      cells: [cellA1, cellA2, cellA3, cellA4, cellA5, cellA6].map((pngPath) => ({ pngPath })),
      outFile: path.join(OUT_DIR, "sheet-A-desktop-5spaces-populated.png"),
      columns: 3,
      cellWidth: 720,
      cellHeight: 450,
    });

    await composeContactSheetPng({
      cells: [cellB1, cellB2, cellB3, cellB4, cellB5, cellB6].map((pngPath) => ({ pngPath })),
      outFile: path.join(OUT_DIR, "sheet-B-overlays-airlock-drawer-grace.png"),
      columns: 3,
      cellWidth: 720,
      cellHeight: 450,
    });

    await composeContactSheetPng({
      cells: [cellC1, cellC2, cellC3, cellC4, cellC5, cellC6].map((pngPath) => ({ pngPath })),
      outFile: path.join(OUT_DIR, "sheet-C-mobile-390-17px-vs-21px.png"),
      columns: 3,
      cellWidth: 390,
      cellHeight: 844,
    });

    await composeContactSheetPng({
      cells: [cellD1, cellD2, cellD3, cellD4, cellD5, cellD6].map((pngPath) => ({ pngPath })),
      outFile: path.join(OUT_DIR, "sheet-D-customer-outbound-390x760-and-slides.png"),
      columns: 3,
      cellWidth: 520,
      cellHeight: 760,
    });

    const evaluatedAt = new Date().toISOString();
    const sortedMetrics = [...metrics].sort((a, b) => a.cellId.localeCompare(b.cellId));
    fs.writeFileSync(
      path.join(OUT_DIR, "populated-report.json"),
      JSON.stringify({ schemaVersion: "cre-essentialism-r2-pack/1.0", evaluatedAt, baseUrl: BASE, metrics: sortedMetrics }, null, 2),
      "utf8",
    );

    const evidenceMd = [
      "# CREDEAL Round 2 Populated-State 24-Cell DOM Evidence Bundle",
      `- Base URL: ${BASE}`,
      `- Evaluated At: ${evaluatedAt}`,
      `- Data Isolation: 100% Fictionalized Disposable Account (\`CC-05\` compliant, auto-purged post-capture)`,
      "",
      "## 3/3 합의 화면 예산 기준 (비교 참조용)",
      "- 고정 문구 상한(데이터 제외): `home ≤ 65자`, `dealcards ≤ 180자`, `inbox ≤ 200자`, `newsletter ≤ 220자`, `im ≤ 240자`",
      "- 모바일 시니어(`390×844 @ 21px`): 가로 넘침 `0px`, 첫 실질 행동 `FirstY ≤ 160px`, 화면당 파란 주행동(`#1D4ED8`, `≥56px`) 최대 `1개`",
      "",
      "## 24개 셀 실측 DOM 계측표",
      "| Cell | Sheet | 화면 설명 | Viewport | Scale | Overflow | Root | Blue CTA | MinH | TaskY | CtaY | `<44px` | 총 노출글자(데이터포함) | 금지어 | 블라인드누출 |",
      "|:---|:---:|:---|:---|:---|---:|---:|---:|---:|---:|---:|---:|---:|:---|:---|",
      ...sortedMetrics.map(
        (m) =>
          `| \`${m.cellId}\` | ${m.sheet} | ${m.title} | ${m.viewport} | ${m.fontScale} | ${m.overflowPx}px | ${m.rootFontPx}px | ${m.blueCtaCount} | ${m.primaryCtaMinH ?? "-"} | ${m.firstActionY ?? "-"} | ${m.primaryCtaY ?? "-"} | ${m.smallTargets} | ${m.charsNoSpace} | ${m.forbiddenHits.join(",") || "-"} | ${m.blindLeakHits.join(",") || "-"} |`,
      ),
      "",
    ].join("\n");
    fs.writeFileSync(path.join(OUT_DIR, "evidence-populated.md"), evidenceMd, "utf8");

    writePrompts(OUT_DIR, evaluatedAt);

    const overflowTotal = sortedMetrics.filter((m) => m.overflowPx > 0).length;
    const leakTotal = sortedMetrics.filter((m) => m.blindLeakHits.length > 0).length;
    console.log(
      `\n✅ R2 Populated 24-cell pack generated at ${OUT_DIR} (cells=${sortedMetrics.length}, overflowHits=${overflowTotal}, blindLeaks=${leakTotal})`,
    );
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (userId) {
      const bldArr = Array.from(createdBuildingIds);
      const brokerKeys = Array.from(new Set([userId, brokerSlug].filter(Boolean)));
      try {
        if (bldArr.length > 0) {
          await sb.from("im_share_links").delete().in("building_id", bldArr);
          await sb.from("im_pro_grants").delete().in("building_id", bldArr);
          await sb.from("gate_requests").delete().in("building_id", bldArr);
          await sb.from("document_objects").delete().in("building_id", bldArr);
        }
        await sb.from("im_share_links").delete().eq("broker_id", userId);
        await sb.from("gate_requests").delete().eq("requester_id", userId);
        await sb.from("magazine_issues").delete().in("broker_id", brokerKeys);
        await sb.from("magazine_editions").delete().in("broker_id", brokerKeys);
        await sb.from("magazine_editions").delete().eq("broker_user_id", userId);
        await sb.from("magazine_subscribers").delete().in("broker_id", brokerKeys);
        await sb.from("workspace_items").delete().eq("owner_id", userId);
        await sb
          .from("activity_events")
          .delete()
          .or(`actor_id.eq.${userId},broker_id.eq.${userId}`);
        await sb.from("broker_memos").delete().eq("user_id", userId);
        await sb.from("building_ssot_lite").delete().eq("owner_id", userId);
        await sb.from("buildings").delete().eq("owner_id", userId);
        await sb.from("broker_profiles").delete().eq("user_id", userId);
        await sb.from("profiles").delete().eq("id", userId);
        await sb.auth.admin.deleteUser(userId);
      } catch (err) {
        console.error("CLEANUP ERROR:", err);
      }

      const [rWs, rBld, rEd, rBp, rPr] = await Promise.all([
        sb
          .from("workspace_items")
          .select("id", { count: "exact", head: true })
          .eq("owner_id", userId),
        sb
          .from("building_ssot_lite")
          .select("id", { count: "exact", head: true })
          .eq("owner_id", userId),
        sb
          .from("magazine_editions")
          .select("id", { count: "exact", head: true })
          .eq("broker_user_id", userId),
        sb
          .from("broker_profiles")
          .select("user_id", { count: "exact", head: true })
          .eq("user_id", userId),
        sb
          .from("profiles")
          .select("id", { count: "exact", head: true })
          .eq("id", userId),
      ]);
      const residual =
        (rWs.count || 0) +
        (rBld.count || 0) +
        (rEd.count || 0) +
        (rBp.count || 0) +
        (rPr.count || 0);
      console.log(
        `🧹 Cleanup residualRows=${residual} (ws=${rWs.count}, bld=${rBld.count}, ed=${rEd.count}, bp=${rBp.count}, pr=${rPr.count})`,
      );
      if (residual > 0) {
        process.exitCode = 1;
      }
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
