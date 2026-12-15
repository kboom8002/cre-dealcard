/**
 * @file scripts/qa/l2-visual-gates-v9.ts
 * @description CRE DealCard v9 — Gemini Visual Systems Architect 6대 Playwright 실렌더링 시각 게이트 (`L2-VIS-01` ~ `L2-VIS-06`).
 */
import type { Page } from "@playwright/test";

export interface L2VisualDefect {
  gateId: "L2-VIS-01" | "L2-VIS-02" | "L2-VIS-03" | "L2-VIS-04" | "L2-VIS-05" | "L2-VIS-06";
  severity: "S1" | "S2";
  message: string;
  measuredValue: string;
}

export async function runV9VisualDomAudit(
  page: Page,
  meta: {
    surface: "web-15" | "web-21" | "email-15" | "email-21";
    cadence: "daily" | "weekly" | "monthly";
  },
): Promise<L2VisualDefect[]> {
  return page.evaluate(({ surface, cadence }) => {
    const defects: L2VisualDefect[] = [];

    const domHelper = {
      extractVisualLines(el: HTMLElement): Array<{ text: string; width: number; top: number }> {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const charBoxes: Array<{ ch: string; top: number; left: number; right: number }> = [];
        let node: Node | null;
        while ((node = walker.nextNode())) {
          const str = node.nodeValue ?? "";
          for (let i = 0; i < str.length; i += 1) {
            const range = document.createRange();
            range.setStart(node, i);
            range.setEnd(node, i + 1);
            const rect = range.getBoundingClientRect();
            if (rect.width === 0 && rect.height === 0) continue;
            charBoxes.push({ ch: str[i], top: rect.top, left: rect.left, right: rect.right });
          }
        }
        const lines: Array<{ chars: string[]; top: number; minLeft: number; maxRight: number }> = [];
        for (const box of charBoxes) {
          const existing = lines.find((l) => Math.abs(l.top - box.top) <= 4);
          if (existing) {
            existing.chars.push(box.ch);
            existing.minLeft = Math.min(existing.minLeft, box.left);
            existing.maxRight = Math.max(existing.maxRight, box.right);
          } else {
            lines.push({ chars: [box.ch], top: box.top, minLeft: box.left, maxRight: box.right });
          }
        }
        return lines
          .sort((a, b) => a.top - b.top)
          .map((l) => ({
            text: l.chars.join("").trim(),
            width: l.maxRight - l.minLeft,
            top: l.top,
          }))
          .filter((l) => l.text.length > 0);
      },
    };

    // [L2-VIS-01] 차트02 0%~5.5% 축 1행 고정 & 기준금리 직렬화 중복 차단
    document.querySelectorAll<HTMLElement>('[data-testid="monthly-stat-zero-axis"]').forEach((axisEl, idx) => {
      const style = window.getComputedStyle(axisEl);
      const lh = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.35;
      const rect = axisEl.getBoundingClientRect();
      const children = Array.from(axisEl.children) as HTMLElement[];
      const topDelta =
        children.length >= 2
          ? Math.abs(children[0].getBoundingClientRect().top - children[children.length - 1].getBoundingClientRect().top)
          : 0;
      if (rect.height > lh * 1.45 || topDelta > 3) {
        defects.push({
          gateId: "L2-VIS-01",
          severity: "S1",
          message: `chart[${idx}] zero-axis 줄바꿈 발생 (5.5% 고아 위험)`,
          measuredValue: `height=${rect.height.toFixed(1)}px, lh=${lh.toFixed(1)}px, topDelta=${topDelta.toFixed(1)}px`,
        });
      }
    });

    document.querySelectorAll<HTMLElement>('[data-testid="monthly-stat-ref-legend"]').forEach((legEl) => {
      const txt = (legEl.textContent ?? "").trim();
      const rateMatches = txt.match(/\d+\.\d+\s*→\s*\d+\.\d+%/g) ?? [];
      if (rateMatches.length >= 2 || /[:：]\s*연\s*\d+\.\d+%/.test(txt)) {
        defects.push({
          gateId: "L2-VIS-01",
          severity: "S1",
          message: "기준금리 범례 직렬화 중복(:연 X.XX%) 검출",
          measuredValue: txt,
        });
      }
    });

    // [L2-VIS-02] 21px 이슈 카드 줄 수 상한(<=7줄) 검증
    if (surface === "web-21") {
      document.querySelectorAll<HTMLElement>('[data-testid^="preview-postit-brief-"]').forEach((briefEl, idx) => {
        const lines = domHelper.extractVisualLines(briefEl);
        if (lines.length > 7) {
          defects.push({
            gateId: "L2-VIS-02",
            severity: "S2",
            message: `21px issue[${idx}].brief 과밀 줄 수 초과 (>7줄)`,
            measuredValue: `${lines.length} lines`,
          });
        }
      });
    }

    // [L2-VIS-03] 21px 4분할 다크 매물 타일 최소 가로 여백 & 1행 고정
    if (surface === "web-21") {
      document.querySelectorAll<HTMLElement>('[data-testid="deal-quad-cell"]').forEach((cellEl, idx) => {
        const valEl = cellEl.querySelector<HTMLElement>('[data-testid="deal-quad-value"]') ?? cellEl;
        const lines = domHelper.extractVisualLines(valEl);
        const textWidth = lines.reduce((m, l) => Math.max(m, l.width), 0);
        const spareWidth = cellEl.clientWidth - textWidth;
        if (spareWidth < 12 || cellEl.scrollWidth > cellEl.clientWidth + 2 || lines.length > 1) {
          defects.push({
            gateId: "L2-VIS-03",
            severity: "S2",
            message: `deal.quad 셀[${idx}] 패딩 과밀 또는 2줄 줄바꿈`,
            measuredValue: `spareWidth=${spareWidth.toFixed(1)}px, lines=${lines.length}, text="${(valEl.textContent ?? "").trim()}"`,
          });
        }
      });
    }

    // [L2-VIS-04] 저표본 권역(validMonths <= 2) 컴팩트 요약 카드 전환 & 배지 1행 검증
    document.querySelectorAll<HTMLElement>('[data-low-sample="true"]').forEach((cardEl) => {
      const barRows = cardEl.querySelectorAll('[data-testid="monthly-stat-bar"]').length;
      const badgeEl = cardEl.querySelector<HTMLElement>('[data-testid="monthly-stat-low-sample-badge"]');
      if (barRows > 0) {
        defects.push({
          gateId: "L2-VIS-04",
          severity: "S1",
          message: "저표본 차트에서 6행 빈 막대/표가 그대로 노출됨",
          measuredValue: `barRows=${barRows}`,
        });
      }
      if (badgeEl && domHelper.extractVisualLines(badgeEl).length > 1) {
        defects.push({
          gateId: "L2-VIS-04",
          severity: "S2",
          message: "저표본 KPI 배지('표본 부족') 줄바꿈 분절 발생",
          measuredValue: (badgeEl.textContent ?? "").trim(),
        });
      }
    });

    // [L2-VIS-05] 21px 시니어 이메일 표지 첫 줄 고립 및 요약/제목 말미 고아 어절 차단
    if (surface === "email-21") {
      document
        .querySelectorAll<HTMLElement>(
          '[data-testid="email-cover-title"], [data-testid="email-summary-item"], [data-testid="email-issue-title"]',
        )
        .forEach((el) => {
          const testId = el.getAttribute("data-testid") ?? "";
          const lines = domHelper.extractVisualLines(el);
          if (lines.length < 2) return;
          const firstPureLen = lines[0].text.replace(/\s+/g, "").length;
          const lastPureLen = lines[lines.length - 1].text.replace(/[\s.!?,'"%·•]/g, "").length;
          if (testId === "email-cover-title" && firstPureLen < 5) {
            defects.push({
              gateId: "L2-VIS-05",
              severity: "S2",
              message: "21px 이메일 표지 1행 단문 고립 (< 5자)",
              measuredValue: `line1="${lines[0].text}" (${firstPureLen}자)`,
            });
          }
          if (lastPureLen <= 3) {
            defects.push({
              gateId: "L2-VIS-05",
              severity: "S2",
              message: `21px 이메일 ${testId} 마지막 줄 고아 어절 (<= 3자)`,
              measuredValue: `lastLine="${lines[lines.length - 1].text}" (${lastPureLen}자)`,
            });
          }
        });
    }

    // [L2-VIS-06] 월간 이메일 '월 1회' 푸터 금지 & 이메일 매물 제목 임차인 단서 차단
    if (surface.startsWith("email")) {
      const bodyText = document.body.innerText ?? "";
      if (cadence === "monthly" && (bodyText.includes("월 1회") || bodyText.includes("메일이 잦으신가요"))) {
        defects.push({
          gateId: "L2-VIS-06",
          severity: "S1",
          message: "월간호(monthly) 이메일에 '월 1회 요약 받기' 다운시프트 CTA 오노출",
          measuredValue: "cadence=monthly footer leak",
        });
      }
      const blindLeakRegex =
        /(대형\s*브랜드|유명\s*브랜드|프랜차이즈|앵커\s*테넌트|우량\s*임차인|스타벅스|올리브영|다이소)/;
      document.querySelectorAll<HTMLElement>('[data-testid="email-deal-title"]').forEach((titleEl) => {
        const t = (titleEl.textContent ?? "").trim();
        if (blindLeakRegex.test(t)) {
          defects.push({
            gateId: "L2-VIS-06",
            severity: "S1",
            message: "이메일 매물 제목에 1층 임차인 추정 단서 노출",
            measuredValue: t,
          });
        }
      });
    }

    return defects;
  }, meta);
}
