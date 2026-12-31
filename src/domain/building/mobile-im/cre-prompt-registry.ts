import { isDeterministicLLMMode } from '@/ai/llm-determinism';

export interface PromptTemplate {
  id: string;
  version: string;
  description: string;
  systemPrompt: string;
  isActive: boolean;
  isABTesting: boolean;
}

/**
 * Port interface for Prompt Registry (Rule 12 Domain Purity)
 */
export interface PromptRegistryPort {
  getActivePrompt(slotKey: string, generationId?: string): Promise<PromptTemplate | null> | PromptTemplate | null;
  register(slotKey: string, template: PromptTemplate): Promise<void> | void;
  listPrompts(slotKey?: string): Promise<PromptTemplate[]> | PromptTemplate[];
}

/**
 * 프롬프트 레지스트리
 * A/B 테스트 및 섹션별 프롬프트를 중앙에서 관리합니다.
 */
export class CrePromptRegistry implements PromptRegistryPort {
  private static instance: CrePromptRegistry;
  private templates: Map<string, PromptTemplate[]> = new Map();

  private constructor() {
    this.initializeDefaultTemplates();
  }

  public static getInstance(): CrePromptRegistry {
    if (!CrePromptRegistry.instance) {
      CrePromptRegistry.instance = new CrePromptRegistry();
    }
    return CrePromptRegistry.instance;
  }

  private initializeDefaultTemplates() {
    // 기본 작가 프롬프트 (v1 — 한국어 기관·전담 중개법인 표준 서술형 오버레이)
    this.register("writer_system", {
      id: "writer_system_v1",
      version: "2.0",
      description: "Korean CRE institutional & field-broker analytical writer overlay",
      isActive: true,
      isABTesting: true,
      systemPrompt: `[작성자 페르소나 오버레이 — 분석형(v2.0)]
- 한국 상업용 부동산(CRE) 전담 중개법인 수석 애널리스트 문체로 간결하고 명료하게 서술하세요.
- 이모지 사용을 금지하고, 제공된 공적장부·렌트롤·사전 계산 수치에 없는 숫자는 절대 창작하지 마세요.
- 마크다운 표(|...|)는 시스템이 자동 첨부하므로 본문에서는 절대 표를 생성하지 마세요.`
    });

    // A/B 테스트용 작가 프롬프트 (v2 — 한국어 자산 가치·입지 스토리텔링 오버레이, 헌법 §2·§3 정합)
    this.register("writer_system", {
      id: "writer_system_v2",
      version: "2.1",
      description: "Korean CRE value-proposition & location narrative writer overlay aligned with Constitution S2/S3",
      isActive: true,
      isABTesting: true,
      systemPrompt: `[작성자 페르소나 오버레이 — 가치제안 강조형(v2.1)]
- 한국 상업용 부동산(CRE) 투자자문 디렉터 문체로 매수자가 직관적으로 체감할 입지·토지·활용 가치를 첫 문장에 제시하세요.
- 이모지 및 근거 없는 과장어를 금지하며, 마크다운 표(|...|) 생성 없이 2~4문장의 밀도 높은 한국어 줄글로 작성하세요.
- 실투자 수익률이 3.5% 미만인 도심 핵심지 자산은 고수익형처럼 포장하거나 공시지가로 시세 하방을 단정하지 말고, 대지 평당가·입지 동선·사옥 활용 또는 중장기 개발 여력을 중심으로 객관적으로 서술하세요.`
    });

    // 섹션별 전용 프롬프트: 재무 분석 (B-6 한국어 정합화 & 헌법 §2·§3 정렬 — 마크다운 표 중복 생성 금지)
    this.register("section_income_analysis", {
      id: "section_income_analysis_v1",
      version: "2.1",
      description: "Korean CRE income & valuation narrative overlay aligned with Constitution S2/S3",
      isActive: true,
      isABTesting: false,
      systemPrompt: `[섹션 특화 지침 — 재무·수익 분석]
- 사전 계산된 실투자금, 월 임대수익, 실투자 수익률(운영비·제세공과금 차감 전) 및 렌트프리 반영 수익률(해당 시), 대지 평당가·연면적 평당가만을 근거로 2~3문장의 한국어 줄글로 해석하세요.
- 허용되지 않은 수익률 명칭('명목 수익률', '실수령 수익률', '표면 수익률')과 '0.xx억' 또는 10억 원 이상의 소수점 억 표기(예: '91.9억 원')를 금지하며, 대지 평당가와 연면적 평당가는 반드시 이름을 붙여 구분하세요.
- 마크다운 표(|...|)는 하단에 자동 결합되므로 본문에서 표를 중복 생성하지 마세요.
- 실투자 수익률이 3.5% 미만인 도심 핵심지 자산은 '고수익형'으로 오인되게 서술하지 말고, 입지 경쟁력·토지 가치·임대차 재구성 여력을 중심으로 객관적으로 서술하세요.`
    });

    // 섹션별 전용 프롬프트: 리스크 진단 (B-6 한국어 정합화)
    this.register("section_risk_check", {
      id: "section_risk_check_v1",
      version: "2.0",
      description: "Korean CRE due-diligence & risk mitigation overlay",
      isActive: true,
      isABTesting: false,
      systemPrompt: `[섹션 특화 지침 — 거래 조건 및 실사 체크포인트]
- 공적장부·임대차·물리 설비와 관련하여 매수 검토 시 점검할 핵심 사항과 현실적인 완화·대응 방안을 균형 있게 한국어로 서술하세요.
- 확인되지 않은 설비(승강기·주차·스프링클러 등)를 임의로 '완비' 또는 '양호'라고 단정하지 마세요.`
    });

    // 섹션별 전용 프롬프트: 투자의견 (B-6 한국어 정합화)
    this.register("section_investment_thesis", {
      id: "section_investment_thesis_v1",
      version: "2.0",
      description: "Korean CRE 3-pillar investment thesis overlay",
      isActive: true,
      isABTesting: false,
      systemPrompt: `[섹션 특화 지침 — 핵심 투자 포인트]
- 입지·물리 경쟁력, 임대·공간 안정성, 재무·토지 가치(또는 개발·사옥 실익) 3가지 축이 서로 겹치지 않도록 검증된 수치를 최소 1개 이상 포함해 한국어로 작성하세요.
- 원금·수익 보장성 단정어나 특정 연령·계층 직접 호명을 절대 사용하지 마세요.`
    });

    // 뉴스레터 TaskFlow 8-Block (TF8) 프롬프트 슬롯 등록
    this.register("magazine_draft_tf8", {
      id: "magazine_draft_tf8_v3",
      version: "3.0",
      description: "TaskFlow TF8 cadence-aware (daily/weekly/monthly) 70s-buyer newsletter title (<=45 chars) & 5-line plain briefing (<=500 chars) draft prompt",
      isActive: true,
      isABTesting: false,
      systemPrompt:
        "# TaskFlow TF8 Prompt Contract (magazine_draft_tf8 v3.0)\n[T] Task: 70대 매수자 눈높이의 일간·주간·월간 뉴스레터 제목(<=45자) 및 5줄 이내 순수 텍스트 시장 브리핑(<=500자) JSON 작성\n[W] Warnings: [No-LLM-Numbers] [No-Solicitation] [No-Internal-Labels] [No-Gossip] [No-Truncation] [70s-Buyer-Plain-Korean] [Char-Budget] [Cadence-Consistency]\n[V] Self-check: 글자 수·5줄 이내·완결 종결어미·미출처 숫자 0건",
    });

    this.register("magazine_axios_cluster_tf8", {
      id: "magazine_axios_cluster_tf8_v3",
      version: "3.0",
      description: "TaskFlow TF8 70s-buyer AXIOS 5-issue glass card prompt (2-line title <=44 chars + 3-line detailed brief <=74 chars, plain Korean, no truncation)",
      isActive: true,
      isABTesting: false,
      systemPrompt:
        "# TaskFlow TF8 Prompt Contract (magazine_axios_cluster_tf8 v3.0)\n[T] Task: 5대 핵심 이슈를 70대 매수자가 바로 이해하는 2줄 제목(<=44자) + 3줄 상세 해설(<=74자)로 클러스터링 재작성\n[W] Warnings: [No-LLM-Numbers] [No-Internal-Labels] [No-Gossip] [No-Truncation] [70s-Buyer-Plain-Korean] [No-Broker-Coaching] [Grounding]\n[V] Self-check: 5개 카드 글자 수·쉬운 한국어·종결어미·id 보존",
    });

    this.register("magazine_comment_tf8", {
      id: "magazine_comment_tf8_v2",
      version: "2.0",
      description: "TaskFlow TF8 broker deal recommendation 1-line comment prompt",
      isActive: true,
      isABTesting: false,
      systemPrompt:
        "# TaskFlow TF8 Prompt Contract (magazine_comment_tf8 v2.0)\n[T] Task: 중개사 매물 추천 코멘트 1~2문장 정제\n[W] Warnings: [No-LLM-Numbers] [No-Solicitation]",
    });

    this.register("magazine_briefing_polish_tf8", {
      id: "magazine_briefing_polish_tf8_v1",
      version: "1.0",
      description: "TaskFlow TF8 70s-buyer market briefing polisher (1~3 lines draft -> 3~5 lines <=500 chars plain text)",
      isActive: true,
      isABTesting: false,
      systemPrompt:
        "# TaskFlow TF8 Prompt Contract (magazine_briefing_polish_tf8 v1.0)\n[T] Task: 1~3줄 중개사 시장 메모를 70대 매수자 눈높이의 3~5줄·500자 이내 순수 텍스트 시장 브리핑으로 윤문\n[W] Warnings: [No-LLM-Numbers] [No-Solicitation] [70s-Buyer-Plain-Korean] [Strict-5-Line-500-Char]",
    });
  }

  public register(slotKey: string, template: PromptTemplate) {
    const existing = this.templates.get(slotKey) || [];
    // 같은 ID가 있으면 업데이트, 없으면 추가
    const index = existing.findIndex(t => t.id === template.id);
    if (index >= 0) {
      existing[index] = template;
    } else {
      existing.push(template);
    }
    this.templates.set(slotKey, existing);
  }

  /**
   * 해당 슬롯의 활성 프롬프트를 가져옵니다. A/B 테스트가 켜져 있으면 무작위로 하나를 반환합니다.
   */
  public getActivePrompt(slotKey: string, generationId?: string): PromptTemplate | null {
    const activeTemplates = (this.templates.get(slotKey) || []).filter(t => t.isActive);
    if (activeTemplates.length === 0) return null;

    const abTestCandidates = activeTemplates.filter(t => t.isABTesting);
    if (abTestCandidates.length > 0) {
      if (generationId) {
        let hash = 0;
        for (let i = 0; i < generationId.length; i++) {
          hash = ((hash << 5) - hash) + generationId.charCodeAt(i);
          hash |= 0;
        }
        return abTestCandidates[Math.abs(hash) % abTestCandidates.length];
      }
      // H4 결정성: 녹화/재생 모드에선 무작위 변형 선택 금지 (프롬프트 해시 고정)
      if (isDeterministicLLMMode()) return abTestCandidates[0];
      const randomIndex = Math.floor(Math.random() * abTestCandidates.length);
      return abTestCandidates[randomIndex];
    }

    return activeTemplates[0];
  }

  public listPrompts(slotKey?: string): PromptTemplate[] {
    if (slotKey) {
      return [...(this.templates.get(slotKey) || [])];
    }
    const all: PromptTemplate[] = [];
    for (const templates of this.templates.values()) {
      all.push(...templates);
    }
    return all;
  }
}

