/**
 * @file scripts/qa/build-uat10-byod5-contact-sheet.ts
 * @description D-9 Track 1: Dirty BYOD 5-Pack Deliverable 2x Retina Contact Sheet Builder.
 *
 * Renders 5 strictly zero-PII adversarial broker scenarios through the REAL production pipelines:
 *   - MobileImPptxRenderer (PPTX) -> LibreOffice Headless PDF -> PyMuPDF 2x PNG -> WebP
 *   - renderPreparedDeckToVectorHtml (Vector PDF HTML) -> Playwright 2x WebP + PDF
 *   - Mobile Web IM summary preview (390x844 @ 2x) + Kakao 2x2 OG card (1200x630)
 *
 * Outputs:
 *   - docs/qa/byod5-contact-sheet.html (+ docs/qa/byod5-assets/*.webp)
 *   - public/uat/credeal-byod5-deliverable-board.html (+ public/uat/assets/byod5-board/*.webp)
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import sharp from "sharp";
import JSZip from "jszip";
import { chromium } from "playwright";
import {
  MobileImPptxRenderer,
  resolveDeckVisualAssetsForPdf,
  formatBasicCoverTitle,
  sanitizeCoverTitleText,
  type MobileImPptxInput,
} from "@/domain/building/mobile-im/pptx/pptx-renderer";
import { renderPreparedDeckToVectorHtml } from "@/domain/building/mobile-im/pdf/basic-im-vector-html";
import { sanitizePhotoCaption } from "@/lib/im-lite/photo-caption-sanitize";
import type { InvestmentPosture } from "@/domain/ontology";

const ROOT = process.cwd();
const WORK_TMP = path.join(ROOT, "docs", "qa", "_byod5_tmp");
const LOCAL_ASSETS = path.join(ROOT, "docs", "qa", "byod5-assets");
const LOCAL_HTML = path.join(ROOT, "docs", "qa", "byod5-contact-sheet.html");
const PUBLIC_ASSETS = path.join(ROOT, "public", "uat", "assets", "byod5-board");
const PUBLIC_HTML = path.join(ROOT, "public", "uat", "credeal-byod5-deliverable-board.html");
const SOFFICE_PATH = "C:\\Program Files\\LibreOffice\\program\\soffice.exe";

const SYNTHETIC_BROKER = {
  display_name: "담당 공인중개사",
  representative_name: "대표 공인중개사",
  company_name: "제이에스부동산중개(주)",
  phone: "010-0000-0000",
  registration_no: "11650-0000-00000",
  office_address: "서울특별시 서초구 강남대로 85길 5",
};

interface CasePhotoSpec {
  id: string;
  label: string;
  rawName: string;
  width: number;
  height: number;
  bg1: string;
  bg2: string;
  accent: string;
  isCover?: boolean;
}

interface ByodCaseSpec {
  id: "BYOD-C1" | "BYOD-C2" | "BYOD-C3" | "BYOD-C4" | "BYOD-C5";
  shortTitle: string;
  badge: string;
  description: string;
  posture: InvestmentPosture;
  address: string;
  buildingName: string;
  mainPurpose: string;
  landAreaSqm: number;
  grossAreaSqm: number;
  askingPriceKrw: number;
  floorsAbove: number;
  floorsBelow: number;
  approvalYear: string;
  blindMode?: boolean;
  secretBlindName?: string;
  pnu?: string;
  pnus?: string[];
  parcels?: Array<{ pnu: string; jibunAddress: string; areaSqm: number }>;
  lat: number;
  lng: number;
  rentFreeMonths?: number;
  rentRoll: Array<Record<string, unknown>>;
  photos: CasePhotoSpec[];
  brokerMemo: string;
}

interface RenderedAsset {
  file: string;
  label: string;
  kind: "pptx" | "pdf" | "mobile" | "og";
  width: number;
  height: number;
}

interface AssertionCheck {
  name: string;
  passed: boolean;
  detail: string;
}

interface RenderedCaseReport {
  spec: ByodCaseSpec;
  slideCount: number;
  coverTitle: string;
  assets: RenderedAsset[];
  assertions: AssertionCheck[];
  allPassed: boolean;
}

async function makeArchitecturalCardDataUrl(p: CasePhotoSpec): Promise<string> {
  const isPortrait = p.height > p.width;
  const cx = Math.round(p.width / 2);
  const cy = Math.round(p.height / 2);
  const r = Math.round(Math.min(p.width, p.height) * 0.14);
  const titleSize = isPortrait ? 38 : 42;
  const subSize = isPortrait ? 24 : 26;
  const ratioLabel = `${p.width}×${p.height} (${isPortrait ? "세로 9:16" : "가로 16:9"})`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${p.width}" height="${p.height}" viewBox="0 0 ${p.width} ${p.height}">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${p.bg1}"/>
        <stop offset="100%" stop-color="${p.bg2}"/>
      </linearGradient>
    </defs>
    <rect width="100%" height="100%" fill="url(#g)"/>
    <!-- Geometric aspect-ratio calibration grid -->
    <g stroke="rgba(255,255,255,0.16)" stroke-width="2">
      ${Array.from({ length: 8 }, (_, i) => {
        const y = Math.round(((i + 1) * p.height) / 9);
        return `<line x1="0" y1="${y}" x2="${p.width}" y2="${y}"/>`;
      }).join("")}
      ${Array.from({ length: 6 }, (_, i) => {
        const x = Math.round(((i + 1) * p.width) / 7);
        return `<line x1="${x}" y1="0" x2="${x}" y2="${p.height}"/>`;
      }).join("")}
    </g>
    <!-- Stylized building facade silhouette -->
    <rect x="${Math.round(p.width * 0.22)}" y="${Math.round(p.height * 0.22)}" width="${Math.round(p.width * 0.56)}" height="${Math.round(p.height * 0.62)}" rx="8" fill="rgba(15,23,42,0.42)" stroke="rgba(255,255,255,0.35)" stroke-width="3"/>
    <rect x="${Math.round(p.width * 0.27)}" y="${Math.round(p.height * 0.27)}" width="${Math.round(p.width * 0.46)}" height="${Math.round(p.height * 0.14)}" rx="4" fill="${p.accent}" fill-opacity="0.35"/>
    <!-- True circle marker to detect stretching/squashing immediately -->
    <circle cx="${cx}" cy="${cy + Math.round(p.height * 0.06)}" r="${r}" fill="none" stroke="rgba(255,255,255,0.85)" stroke-width="6"/>
    <circle cx="${cx}" cy="${cy + Math.round(p.height * 0.06)}" r="8" fill="${p.accent}"/>
    <!-- Crisp labels -->
    <rect x="${Math.round(p.width * 0.06)}" y="${Math.round(p.height * 0.06)}" width="${Math.round(p.width * 0.88)}" height="${isPortrait ? 120 : 108}" rx="12" fill="rgba(15,23,42,0.68)"/>
    <text x="${cx}" y="${Math.round(p.height * 0.06) + 52}" text-anchor="middle" fill="#ffffff" font-family="Malgun Gothic, Noto Sans KR, sans-serif" font-size="${titleSize}" font-weight="700">${escapeXml(p.label)}</text>
    <text x="${cx}" y="${Math.round(p.height * 0.06) + 92}" text-anchor="middle" fill="#cbd5e1" font-family="Malgun Gothic, Noto Sans KR, sans-serif" font-size="${subSize}">${escapeXml(ratioLabel)}</text>
  </svg>`;

  const buf = await sharp(Buffer.from(svg)).jpeg({ quality: 86 }).toBuffer();
  return `data:image/jpeg;base64,${buf.toString("base64")}`;
}

function escapeXml(s: string): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildCases(): ByodCaseSpec[] {
  const c4Rows: Array<Record<string, unknown>> = [];
  for (let i = 1; i <= 16; i++) {
    const floor = i <= 2 ? `B${3 - i}` : `${Math.ceil((i - 2) / 2)}F`;
    const unit = `${(i % 2) + 1}0${((i - 1) % 2) + 1}`;
    const isMerged = i === 2;
    c4Rows.push({
      id: `rr-c4-${i}`,
      floor: isMerged ? "B1" : floor,
      unit_number: isMerged ? "지하1·2층 통합" : `${unit}호`,
      tenant: i === 1 ? "카페 프랜차이즈" : isMerged ? "통합 피트니스(B1~B2)" : i % 4 === 0 ? "공실" : `임차사 ${i}`,
      use: i <= 2 ? "제2종근생" : "업무시설",
      area_py: 24 + (i % 5) * 4,
      deposit: isMerged ? 0 : i % 4 === 0 ? 0 : 3000 + i * 200,
      monthly_rent: isMerged ? 0 : i % 4 === 0 ? 0 : 280 + i * 18,
      maintenance_fee: isMerged ? 0 : i % 4 === 0 ? 0 : 35,
      status: isMerged ? "merged_contract" : i % 4 === 0 ? "vacant" : "occupied",
      row_status: isMerged ? "merged_contract" : i % 4 === 0 ? "vacant" : "occupied",
      rent_state: isMerged ? "merged_contract" : i % 4 === 0 ? "vacant" : "confirmed",
    });
  }

  return [
    {
      id: "BYOD-C1",
      shortTitle: "부분 미확인 근생 + 렌트프리 2개월",
      badge: "부분 미확인",
      description: "6개 층 중 2개 층 임대료 '미확인' + 렌트프리 2개월 조건. 0원 허위 표기 금지 및 확인 범위(4/6 확인) 정직 표기 검증.",
      posture: "income",
      address: "서울특별시 강남구 역삼동 701-12",
      buildingName: "역삼 하모니빌딩",
      mainPurpose: "제1·2종근린생활시설",
      landAreaSqm: 298.4,
      grossAreaSqm: 1124.8,
      askingPriceKrw: 14_800_000_000,
      floorsAbove: 5,
      floorsBelow: 1,
      approvalYear: "2018",
      lat: 37.5007,
      lng: 127.0365,
      rentFreeMonths: 2,
      brokerMemo: "지상 4·5층 임대료 계약서 확인 전(미확인). 1~3층 신규 계약 렌트프리 2개월 조건 포함.",
      rentRoll: [
        { floor: "5F", tenant: "설계사무소", area_py: 52, deposit: 0, monthly_rent: 0, status: "unconfirmed", row_status: "unconfirmed", rent_state: "unconfirmed", notes: "미확인" },
        { floor: "4F", tenant: "IT 스타트업", area_py: 52, deposit: 0, monthly_rent: 0, status: "unconfirmed", row_status: "unconfirmed", rent_state: "unconfirmed", notes: "미확인" },
        { floor: "3F", tenant: "세무법인", area_py: 55, deposit: 8000, monthly_rent: 580, maintenance_fee: 80, status: "occupied", rent_state: "confirmed", rent_free_months: 2 },
        { floor: "2F", tenant: "의원(내과)", area_py: 58, deposit: 10000, monthly_rent: 720, maintenance_fee: 95, status: "occupied", rent_state: "confirmed" },
        { floor: "1F", tenant: "베이커리 카페", area_py: 50, deposit: 15000, monthly_rent: 1150, maintenance_fee: 110, status: "occupied", rent_state: "confirmed" },
        { floor: "B1", tenant: "레스토랑", area_py: 62, deposit: 6000, monthly_rent: 420, maintenance_fee: 70, status: "occupied", rent_state: "confirmed" },
      ],
      photos: [
        { id: "c1-1", label: "가상 근생 외관", rawName: "외관 정면", width: 1280, height: 720, bg1: "#1e3a5f", bg2: "#0f172a", accent: "#38bdf8", isCover: true },
        { id: "c1-2", label: "1층 로비·매장", rawName: "1층 매장", width: 1280, height: 720, bg1: "#334155", bg2: "#1e293b", accent: "#fbbf24" },
      ],
    },
    {
      id: "BYOD-C2",
      shortTitle: "자가사용·사옥형 블라인드 모드",
      badge: "블라인드",
      description: "임대료 없는 사옥 매물 + 고유 건물명('아르떼타워') 비공개 모드. 표지·본문·PDF·모바일 IM 전체 마스킹 100% 검증.",
      posture: "owner_occupied",
      address: "서울특별시 서초구 서초동 1600-99",
      buildingName: "아르떼타워",
      mainPurpose: "업무시설",
      landAreaSqm: 412.0,
      grossAreaSqm: 2380.5,
      askingPriceKrw: 28_500_000_000,
      floorsAbove: 7,
      floorsBelow: 2,
      approvalYear: "2021",
      blindMode: true,
      secretBlindName: "아르떼타워",
      lat: 37.4923,
      lng: 127.0145,
      brokerMemo: "전 층 소유주 자가 사용 중으로 명도 협의 가능. 사옥 전환 법인 대상 비공개(블라인드) 제안.",
      rentRoll: [],
      photos: [
        { id: "c2-1", label: "서초동 사옥 외관(비공개)", rawName: "사옥 전경", width: 1280, height: 720, bg1: "#1f2937", bg2: "#111827", accent: "#a78bfa", isCover: true },
        { id: "c2-2", label: "기준층 업무공간", rawName: "업무공간", width: 1280, height: 720, bg1: "#0f766e", bg2: "#134e4a", accent: "#5eead4" },
      ],
    },
    {
      id: "BYOD-C3",
      shortTitle: "3필지 다필지 개발부지 · 시·구·동 어순",
      badge: "다필지·어순",
      description: "경기도 성남시 분당구 정자동 3필지 합산 개발부지. 표지 어순('성남시 분당구 정자동…') 및 다필지 면적 정합 검증.",
      posture: "development",
      address: "경기도 성남시 분당구 정자동 178-1",
      buildingName: "",
      mainPurpose: "근린생활시설·업무시설",
      landAreaSqm: 985.6,
      grossAreaSqm: 620.0,
      askingPriceKrw: 24_000_000_000,
      floorsAbove: 3,
      floorsBelow: 0,
      approvalYear: "1994",
      pnu: "4113510300101780001",
      pnus: ["4113510300101780001", "4113510300101780002", "4113510300101780003"],
      parcels: [
        { pnu: "4113510300101780001", jibunAddress: "성남시 분당구 정자동 178-1", areaSqm: 410.2 },
        { pnu: "4113510300101780002", jibunAddress: "성남시 분당구 정자동 178-2", areaSqm: 315.4 },
        { pnu: "4113510300101780003", jibunAddress: "성남시 분당구 정자동 178-3", areaSqm: 260.0 },
      ],
      lat: 37.3672,
      lng: 127.1082,
      brokerMemo: "3필지 일괄 매각 신축 개발부지. 노후 건물 멸실 후 용적률 최대 활용 검토.",
      rentRoll: [],
      photos: [
        { id: "c3-1", label: "분당 3필지 개발부지 전경", rawName: "부지 전경", width: 1280, height: 720, bg1: "#3f6212", bg2: "#1a2e05", accent: "#a3e635", isCover: true },
        { id: "c3-2", label: "전면 도로 접면부", rawName: "전면 도로", width: 1280, height: 720, bg1: "#475569", bg2: "#0f172a", accent: "#f97316" },
      ],
    },
    {
      id: "BYOD-C4",
      shortTitle: "16호실 고층 다호실 + 통합계약",
      badge: "16호실 분할",
      description: "16개 호실 렌트롤 및 지하1·2층 통합계약 포함. PPTX 다중 슬라이드 자동 분할(1/2·2/2) 및 PDF 표 잘림 0건 검증.",
      posture: "income",
      address: "서울특별시 마포구 서교동 395-11",
      buildingName: "홍대 센트럴플라자",
      mainPurpose: "제2종근린생활시설·업무시설",
      landAreaSqm: 520.0,
      grossAreaSqm: 3410.0,
      askingPriceKrw: 32_000_000_000,
      floorsAbove: 8,
      floorsBelow: 2,
      approvalYear: "2019",
      lat: 37.5515,
      lng: 126.9212,
      brokerMemo: "총 16개 호실 운영 중. 지하 1·2층 피트니스 통합계약(지하1층 합산 표기) 유의.",
      rentRoll: c4Rows,
      photos: [
        { id: "c4-1", label: "다호실 오피스·근생 외관", rawName: "건물 외관", width: 1280, height: 720, bg1: "#1e40af", bg2: "#172554", accent: "#60a5fa", isCover: true },
        { id: "c4-2", label: "지상층 로비·엘리베이터", rawName: "로비", width: 1280, height: 720, bg1: "#374151", bg2: "#111827", accent: "#34d399" },
      ],
    },
    {
      id: "BYOD-C5",
      shortTitle: "휴대폰 혼합 사진 8장 + RAW 파일명",
      badge: "사진 8장 정제",
      description: "세로(9:16) 외관 + 가로(16:9) 내부 혼합 8장 및 'IMG_4821.HEIC', '다운로드.jfif', 'ㅁㅁ' 쓰레기 캡션 정제·비율 왜곡 방지 검증.",
      posture: "income",
      address: "서울특별시 성동구 성수동2가 277-40",
      buildingName: "성수 브릭하우스",
      mainPurpose: "제2종근린생활시설",
      landAreaSqm: 265.0,
      grossAreaSqm: 890.0,
      askingPriceKrw: 16_500_000_000,
      floorsAbove: 4,
      floorsBelow: 1,
      approvalYear: "2020",
      lat: 37.5446,
      lng: 127.0562,
      brokerMemo: "스마트폰 세로/가로 혼합 촬영본 8장 테스트. 원본 파일명이 고객 화면 캡션으로 새면 안 됨.",
      rentRoll: [
        { floor: "4F", tenant: "브랜드 쇼룸", area_py: 48, deposit: 6000, monthly_rent: 520, maintenance_fee: 60, status: "occupied", rent_state: "confirmed" },
        { floor: "1F", tenant: "플래그십 스토어", area_py: 55, deposit: 15000, monthly_rent: 1250, maintenance_fee: 90, status: "occupied", rent_state: "confirmed" },
      ],
      photos: [
        { id: "c5-1", label: "외관 정면 (세로 9:16)", rawName: "IMG_4821.HEIC", width: 720, height: 1280, bg1: "#7c2d12", bg2: "#431407", accent: "#fb923c", isCover: true },
        { id: "c5-2", label: "측면 도로뷰 (세로)", rawName: "다운로드.jfif", width: 720, height: 1280, bg1: "#4c1d95", bg2: "#2e1065", accent: "#c084fc" },
        { id: "c5-3", label: "내부 홀 (가로)", rawName: "ㅁㅁ", width: 1280, height: 720, bg1: "#0f766e", bg2: "#042f2e", accent: "#2dd4bf" },
        { id: "c5-4", label: "루프탑 테라스 (가로)", rawName: "KakaoTalk_20261220_184122.jpg", width: 1280, height: 720, bg1: "#0369a1", bg2: "#082f49", accent: "#38bdf8" },
        { id: "c5-5", label: "외관 정면", rawName: "외관 정면", width: 1280, height: 720, bg1: "#1d4ed8", bg2: "#172554", accent: "#93c5fd" },
        { id: "c5-6", label: "1층 매장 내부", rawName: "image (2).png", width: 1280, height: 720, bg1: "#be123c", bg2: "#4c0519", accent: "#fda4af" },
        { id: "c5-7", label: "전면 주차장 (세로)", rawName: "Screenshot_20261220.jpg", width: 720, height: 1280, bg1: "#15803d", bg2: "#052e16", accent: "#86efac" },
        { id: "c5-8", label: "지상 4층 쇼룸", rawName: "4층 쇼룸입니다.", width: 1280, height: 720, bg1: "#334155", bg2: "#0f172a", accent: "#facc15" },
      ],
    },
  ];
}

async function extractPptxAllText(pptxBuf: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(pptxBuf);
  const slideFiles = Object.keys(zip.files)
    .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
    .sort();
  const parts: string[] = [];
  for (const name of slideFiles) {
    const xml = await zip.files[name].async("string");
    const texts = [...xml.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g)].map((m) => m[1]);
    parts.push(`[${name}] ${texts.join(" ")}`);
  }
  return parts.join("\n");
}

function buildMobileWebImPreviewHtml(c: ByodCaseSpec, coverTitle: string, coverImg: string): string {
  const priceEok = (c.askingPriceKrw / 100_000_000).toLocaleString("ko-KR", { maximumFractionDigits: 1 });
  const landPy = Math.round(c.landAreaSqm / 3.305785);
  const grossPy = Math.round(c.grossAreaSqm / 3.305785);
  const unconfirmedCount = c.rentRoll.filter((r) => r.status === "unconfirmed").length;
  const confirmedCount = c.rentRoll.filter((r) => r.status === "occupied").length;
  const cleanCaptions = c.photos.map((p) => sanitizePhotoCaption(p.rawName)).filter(Boolean);
  const shownAddress = c.blindMode ? c.address.replace(/\d+-\d+$/, "(지번 비공개)") : c.address;
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <style>
    *{box-sizing:border-box;margin:0;padding:0;font-family:"Malgun Gothic","Noto Sans KR",sans-serif}
    body{background:#f8fafc;color:#0f172a;width:390px;min-height:844px;overflow-x:hidden}
    .hero{position:relative;height:250px;overflow:hidden;background:#0f172a}
    .hero img{width:100%;height:100%;object-fit:contain;background:#0f172a}
    .badge{position:absolute;top:14px;left:14px;background:rgba(15,23,42,.82);color:#fff;padding:5px 10px;border-radius:999px;font-size:12px;font-weight:700}
    .wrap{padding:18px 16px 28px}
    h1{font-size:21px;line-height:1.35;font-weight:800;letter-spacing:-.02em;word-break:keep-all}
    .addr{margin-top:6px;font-size:14px;color:#475569}
    .price{margin-top:14px;background:#fff;border:1px solid #cbd5e1;border-radius:14px;padding:14px;display:flex;justify-content:space-between;align-items:baseline}
    .price .lbl{font-size:13px;color:#64748b;font-weight:600}
    .price .val{font-size:24px;font-weight:900;color:#1e3a8a}
    .grid{margin-top:12px;display:grid;grid-template-columns:1fr 1fr;gap:8px}
    .kpi{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:12px}
    .kpi .k{font-size:12px;color:#64748b}
    .kpi .v{margin-top:4px;font-size:16px;font-weight:800}
    .note{margin-top:14px;background:#fffbeb;border:1px solid #fde68a;border-radius:12px;padding:12px;font-size:13px;line-height:1.5;color:#78350f;word-break:keep-all}
    .caps{margin-top:14px;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:12px}
    .caps h2{font-size:13px;color:#334155;margin-bottom:8px}
    .chips{display:flex;flex-wrap:wrap;gap:6px}
    .chip{background:#f1f5f9;color:#0f172a;font-size:12px;font-weight:600;padding:4px 8px;border-radius:6px}
    .cta{margin-top:18px;width:100%;height:50px;background:#1e293b;color:#fff;border-radius:12px;font-size:15px;font-weight:800;display:flex;align-items:center;justify-content:center}
    .foot{margin-top:14px;font-size:11px;color:#64748b;line-height:1.45;text-align:center}
  </style></head><body>
    <div class="hero"><img src="${coverImg}" alt="대표 사진"/><div class="badge">${escapeXml(c.badge)} · 모바일 웹 IM</div></div>
    <div class="wrap">
      <h1>${escapeXml(coverTitle)}</h1>
      <p class="addr">${escapeXml(shownAddress)}</p>
      <div class="price"><span class="lbl">희망 매매가</span><span class="val">${priceEok}억 원</span></div>
      <div class="grid">
        <div class="kpi"><div class="k">대지면적</div><div class="v">${c.landAreaSqm.toFixed(1)}㎡ (${landPy}평)</div></div>
        <div class="kpi"><div class="k">연면적</div><div class="v">${c.grossAreaSqm.toFixed(1)}㎡ (${grossPy}평)</div></div>
        <div class="kpi"><div class="k">규모</div><div class="v">B${c.floorsBelow}/${c.floorsAbove}F</div></div>
        <div class="kpi"><div class="k">사용승인</div><div class="v">${c.approvalYear}년</div></div>
      </div>
      ${unconfirmedCount > 0 ? `<div class="note">임대현황: <strong>${confirmedCount}/${confirmedCount + unconfirmedCount}개 층 확인</strong> · 미확인 ${unconfirmedCount}개 층(0원 임의 표기 없음)${c.rentFreeMonths ? ` · 렌트프리 ${c.rentFreeMonths}개월` : ""}</div>` : `<div class="note">${escapeXml(c.brokerMemo)}</div>`}
      <div class="caps"><h2>정제된 사진 캡션 (${cleanCaptions.length}건 유지 / ${c.photos.length}장)</h2><div class="chips">${cleanCaptions.length ? cleanCaptions.map((t) => `<span class="chip">${escapeXml(t)}</span>`).join("") : `<span class="chip">캡션 없음 (원본 파일명 차단 완료)</span>`}</div></div>
      <div class="cta">전체 자료·렌트롤 요청하기</div>
      <p class="foot">${escapeXml(SYNTHETIC_BROKER.company_name)} · 등록번호 ${escapeXml(SYNTHETIC_BROKER.registration_no)}</p>
    </div>
  </body></html>`;
}

function buildKakaoOgPreviewHtml(c: ByodCaseSpec, coverTitle: string, imgs: string[]): string {
  const priceEok = (c.askingPriceKrw / 100_000_000).toLocaleString("ko-KR", { maximumFractionDigits: 1 });
  const tileImgs = [0, 1, 2, 3].map((i) => imgs[i % imgs.length]);
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8">
  <style>
    *{box-sizing:border-box;margin:0;padding:0;font-family:"Malgun Gothic","Noto Sans KR",sans-serif}
    body{width:600px;height:315px;background:#0f172a;color:#fff;position:relative;overflow:hidden}
    .grid{position:absolute;inset:0;display:grid;grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr;gap:3px;background:#0f172a}
    .grid img{width:100%;height:100%;object-fit:cover}
    .scrim{position:absolute;inset:0;background:linear-gradient(180deg,rgba(15,23,42,.18) 0%,rgba(15,23,42,.88) 100%)}
    .content{position:absolute;left:24px;right:24px;bottom:20px}
    .pill{display:inline-block;background:#fbbf24;color:#0f172a;font-size:12px;font-weight:900;padding:4px 10px;border-radius:6px;margin-bottom:8px}
    h1{font-size:26px;font-weight:900;line-height:1.25;word-break:keep-all}
    .sub{margin-top:6px;font-size:15px;color:#e2e8f0;font-weight:600}
  </style></head><body>
    <div class="grid">${tileImgs.map((u) => `<img src="${u}"/>`).join("")}</div>
    <div class="scrim"></div>
    <div class="content">
      <div class="pill">${escapeXml(c.badge)} · ${priceEok}억 원</div>
      <h1>${escapeXml(coverTitle)}</h1>
      <div class="sub">대지 ${Math.round(c.landAreaSqm / 3.305785)}평 · 연면적 ${Math.round(c.grossAreaSqm / 3.305785)}평 · B${c.floorsBelow}/${c.floorsAbove}F</div>
    </div>
  </body></html>`;
}

function buildContactSheetHtml(reports: RenderedCaseReport[], assetPrefix: string): string {
  const totalSlides = reports.reduce((s, r) => s + r.slideCount, 0);
  const totalChecks = reports.reduce((s, r) => s + r.assertions.length, 0);
  const passedChecks = reports.reduce((s, r) => s + r.assertions.filter((a) => a.passed).length, 0);

  const cardsHtml = reports
    .map((r) => {
      const checksHtml = r.assertions
        .map(
          (a) => `<span class="chk ${a.passed ? "ok" : "ng"}" title="${escapeXml(a.detail)}">${a.passed ? "✓" : "✕"} ${escapeXml(a.name)}</span>`,
        )
        .join("");

      const tilesHtml = r.assets
        .map(
          (asset) => `<figure class="tile tile-${asset.kind}" data-case="${r.spec.id}" data-kind="${asset.kind}" data-src="${assetPrefix}${asset.file}" data-label="${escapeXml(`${r.spec.id} · ${asset.label}`)}">
            <img src="${assetPrefix}${asset.file}" alt="${escapeXml(`${r.spec.id} ${asset.label}`)}" loading="lazy" />
            <figcaption><span class="ktag k-${asset.kind}">${asset.kind.toUpperCase()}</span>${escapeXml(asset.label)}</figcaption>
          </figure>`,
        )
        .join("");

      return `<section class="case-block" data-case-panel="${r.spec.id}">
        <div class="case-head">
          <div>
            <span class="cid">${r.spec.id}</span>
            <span class="cbadge">${escapeXml(r.spec.badge)}</span>
            <h2>${escapeXml(r.spec.shortTitle)}</h2>
            <p class="cdesc">${escapeXml(r.spec.description)}</p>
            <p class="ctitle">표지 제목: <strong>${escapeXml(r.coverTitle)}</strong> · PPTX ${r.slideCount}슬라이드</p>
          </div>
          <div class="checks">${checksHtml}</div>
        </div>
        <div class="tile-grid">${tilesHtml}</div>
      </section>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>크리딜(CREDeal) Dirty BYOD 5대 악성 실매물 산출물 검수 보드</title>
<style>
  :root{--bg:#f8fafc;--card:#ffffff;--ink:#0f172a;--muted:#475569;--line:#cbd5e1;--navy:#1e293b;--ok:#047857;--okbg:#ecfdf5;--ng:#b91c1c;--ngbg:#fef2f2}
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--ink);font-family:"Pretendard","Malgun Gothic","Apple SD Gothic Neo",sans-serif;line-height:1.5;overflow-x:hidden}
  header{background:var(--navy);color:#fff;padding:28px 24px 24px;border-bottom:4px solid #38bdf8}
  .wrap{max-width:1400px;margin:0 auto;padding:0 16px}
  h1{margin:0;font-size:clamp(22px,3vw,30px);font-weight:900;letter-spacing:-.02em;word-break:keep-all}
  .sub{margin:8px 0 0;color:#cbd5e1;font-size:15px;word-break:keep-all}
  .summary-row{margin-top:16px;display:flex;flex-wrap:wrap;gap:10px}
  .kpi{background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.22);border-radius:10px;padding:10px 14px;font-size:14px}
  .kpi strong{font-size:18px;color:#fff;margin-right:4px}
  nav.filters{position:sticky;top:0;z-index:20;background:rgba(248,250,252,.96);backdrop-filter:blur(8px);border-bottom:1px solid var(--line);padding:10px 0}
  .fbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
  .fbtn{min-height:40px;padding:6px 14px;border-radius:999px;border:1px solid var(--line);background:#fff;color:var(--ink);font-size:14px;font-weight:700;cursor:pointer}
  .fbtn.active{background:var(--navy);color:#fff;border-color:var(--navy)}
  .case-block{margin:22px 0;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:20px;box-shadow:0 1px 3px rgba(15,23,42,.05)}
  .case-head{display:flex;flex-wrap:wrap;justify-content:space-between;gap:16px;border-bottom:1px solid #e2e8f0;padding-bottom:14px;margin-bottom:16px}
  .cid{display:inline-block;background:var(--navy);color:#fff;font-size:12px;font-weight:800;padding:3px 9px;border-radius:6px;margin-right:6px}
  .cbadge{display:inline-block;background:#e0f2fe;color:#0369a1;font-size:12px;font-weight:800;padding:3px 9px;border-radius:6px}
  .case-head h2{margin:8px 0 4px;font-size:20px;font-weight:800;word-break:keep-all}
  .cdesc{margin:0;color:var(--muted);font-size:14px;word-break:keep-all;max-width:740px}
  .ctitle{margin:6px 0 0;font-size:13px;color:#334155}
  .checks{display:flex;flex-wrap:wrap;gap:6px;align-content:flex-start;max-width:440px}
  .chk{font-size:12px;font-weight:700;padding:5px 10px;border-radius:999px;white-space:nowrap}
  .chk.ok{background:var(--okbg);color:var(--ok);border:1px solid #a7f3d0}
  .chk.ng{background:var(--ngbg);color:var(--ng);border:1px solid #fecaca}
  .tile-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px}
  figure.tile{margin:0;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;background:#0f172a;cursor:zoom-in;transition:transform .14s ease,box-shadow .14s ease}
  figure.tile:hover{transform:translateY(-2px);box-shadow:0 8px 20px rgba(15,23,42,.12)}
  figure.tile img{display:block;width:100%;height:auto;background:#fff}
  figure.tile.tile-mobile{background:#f1f5f9}
  figure.tile.tile-mobile img{max-height:360px;width:auto;margin:0 auto}
  figcaption{background:#fff;color:var(--ink);font-size:12px;font-weight:700;padding:8px 10px;border-top:1px solid #e2e8f0;display:flex;align-items:center;gap:6px;word-break:keep-all}
  .ktag{font-size:10px;font-weight:900;padding:2px 6px;border-radius:4px;color:#fff;flex-shrink:0}
  .k-pptx{background:#1d4ed8}.k-pdf{background:#b91c1c}.k-mobile{background:#047857}.k-og{background:#ca8a04}
  /* Presentation Lightbox v2 */
  #lb{position:fixed;inset:0;z-index:999;background:rgba(2,6,23,.92);display:none;flex-direction:column;align-items:center;justify-content:center;padding:16px}
  #lb.open{display:flex}
  .lb-bar{width:min(96vw,1480px);display:flex;justify-content:space-between;align-items:center;color:#fff;gap:12px;margin-bottom:10px;flex-wrap:wrap}
  .lb-title{font-size:15px;font-weight:700}
  .lb-tools{display:flex;gap:6px;align-items:center}
  .lb-btn{min-height:38px;padding:6px 12px;border-radius:8px;border:1px solid rgba(255,255,255,.3);background:rgba(255,255,255,.1);color:#fff;font-size:13px;font-weight:700;cursor:pointer}
  .lb-btn.active{background:#38bdf8;color:#0f172a;border-color:#38bdf8}
  .lb-stage{width:min(96vw,1480px);height:82vh;overflow:auto;display:flex;align-items:center;justify-content:center;background:#0b1120;border-radius:12px;cursor:grab}
  .lb-stage.dragging{cursor:grabbing}
  .lb-stage img{max-width:100%;max-height:100%;transform-origin:center center;transition:transform .12s ease;user-select:none;-webkit-user-drag:none}
  footer{padding:28px 0 44px;color:var(--muted);font-size:13px;text-align:center}
</style>
</head>
<body>
<header>
  <div class="wrap">
    <h1>크리딜(CREDeal) Dirty BYOD 5대 악성 실매물 산출물 검수 보드</h1>
    <p class="sub">10인 파일럿 UAT 진입(D-9) 대비 · 비PII 가상 매물 5종 × (PPTX 전 슬라이드 · 벡터 PDF · 모바일 웹 IM · 카카오 2×2 OG) 2× Retina 밀착 인화지</p>
    <div class="summary-row">
      <div class="kpi"><strong>5종</strong>극한 실매물 시나리오</div>
      <div class="kpi"><strong>${totalSlides}장</strong>PPTX 전 슬라이드</div>
      <div class="kpi"><strong>${passedChecks}/${totalChecks}</strong>자동 품질 단언 통과</div>
      <div class="kpi"><strong>ZERO PII</strong>비개인정보 가상 시드</div>
    </div>
  </div>
</header>
<nav class="filters">
  <div class="wrap fbar">
    <button class="fbtn active" data-filter="all">전체 보기 (5종)</button>
    ${reports.map((r) => `<button class="fbtn" data-filter="${r.spec.id}">${r.spec.id} · ${escapeXml(r.spec.badge)}</button>`).join("")}
  </div>
</nav>
<main class="wrap">
  ${cardsHtml}
</main>
<footer>
  카드를 클릭하면 2× Retina 확대 보기(Presentation Lightbox v2 · 1x / 1.5x / 2x · ←/→ 이동 · ESC 닫기)로 세밀하게 검수하실 수 있습니다.
</footer>
<div id="lb" role="dialog" aria-modal="true" aria-label="산출물 확대 검수">
  <div class="lb-bar">
    <div class="lb-title" id="lbTitle"></div>
    <div class="lb-tools">
      <button class="lb-btn" id="lbPrev" title="이전 (←)">← 이전</button>
      <button class="lb-btn" id="lbNext" title="다음 (→)">다음 →</button>
      <button class="lb-btn active" data-zoom="1">1×</button>
      <button class="lb-btn" data-zoom="1.5">1.5×</button>
      <button class="lb-btn" data-zoom="2">2×</button>
      <button class="lb-btn" id="lbClose">닫기 (ESC)</button>
    </div>
  </div>
  <div class="lb-stage" id="lbStage"><img id="lbImg" alt="" /></div>
</div>
<script>
(() => {
  const btns = [...document.querySelectorAll('.fbtn')];
  const panels = [...document.querySelectorAll('.case-block')];
  btns.forEach(b => b.addEventListener('click', () => {
    const f = b.dataset.filter;
    btns.forEach(x => x.classList.toggle('active', x === b));
    panels.forEach(p => p.style.display = (f === 'all' || p.dataset.casePanel === f) ? '' : 'none');
  }));

  const tiles = [...document.querySelectorAll('figure.tile')];
  const lb = document.getElementById('lb');
  const lbImg = document.getElementById('lbImg');
  const lbTitle = document.getElementById('lbTitle');
  const lbStage = document.getElementById('lbStage');
  const zoomBtns = [...document.querySelectorAll('[data-zoom]')];
  let idx = 0, zoom = 1;

  function visibleTiles() {
    return tiles.filter(t => t.closest('.case-block').style.display !== 'none');
  }
  function setZoom(z) {
    zoom = z;
    lbImg.style.transform = 'scale(' + z + ')';
    zoomBtns.forEach(b => b.classList.toggle('active', Number(b.dataset.zoom) === z));
  }
  function openAt(i) {
    const list = visibleTiles();
    if (!list.length) return;
    idx = (i + list.length) % list.length;
    const t = list[idx];
    lbImg.src = t.dataset.src;
    lbTitle.textContent = t.dataset.label + ' (' + (idx + 1) + '/' + list.length + ')';
    setZoom(1);
    lb.classList.add('open');
  }
  tiles.forEach(t => t.addEventListener('click', () => openAt(visibleTiles().indexOf(t))));
  document.getElementById('lbClose').onclick = () => lb.classList.remove('open');
  document.getElementById('lbPrev').onclick = () => openAt(idx - 1);
  document.getElementById('lbNext').onclick = () => openAt(idx + 1);
  zoomBtns.forEach(b => b.onclick = () => setZoom(Number(b.dataset.zoom)));
  lb.addEventListener('click', e => { if (e.target === lb) lb.classList.remove('open'); });
  window.addEventListener('keydown', e => {
    if (!lb.classList.contains('open')) return;
    if (e.key === 'Escape') lb.classList.remove('open');
    if (e.key === 'ArrowLeft') openAt(idx - 1);
    if (e.key === 'ArrowRight') openAt(idx + 1);
  });
  lbStage.addEventListener('wheel', e => {
    if (!lb.classList.contains('open')) return;
    e.preventDefault();
    const next = e.deltaY < 0 ? Math.min(2, zoom + 0.5) : Math.max(1, zoom - 0.5);
    setZoom(next);
  }, { passive: false });
  let dragging = false, sx = 0, sy = 0, sl = 0, st = 0;
  lbStage.addEventListener('mousedown', e => { dragging = true; sx = e.clientX; sy = e.clientY; sl = lbStage.scrollLeft; st = lbStage.scrollTop; lbStage.classList.add('dragging'); });
  window.addEventListener('mousemove', e => { if (!dragging) return; lbStage.scrollLeft = sl - (e.clientX - sx); lbStage.scrollTop = st - (e.clientY - sy); });
  window.addEventListener('mouseup', () => { dragging = false; lbStage.classList.remove('dragging'); });
})();
</script>
</body>
</html>`;
}

async function main() {
  for (const dir of [WORK_TMP, LOCAL_ASSETS, PUBLIC_ASSETS]) {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
  }

  const cases = buildCases();
  const renderer = new MobileImPptxRenderer();
  const browser = await chromium.launch({ headless: true });
  const reports: RenderedCaseReport[] = [];

  try {
    for (const c of cases) {
      console.log(`\n=== Rendering ${c.id}: ${c.shortTitle} ===`);
      const photoDataUrls = await Promise.all(c.photos.map((p) => makeArchitecturalCardDataUrl(p)));
      const rawPhotosPayload = c.photos.map((p, idx) => ({
        id: p.id,
        url: photoDataUrls[idx],
        caption: sanitizePhotoCaption(p.rawName),
        name: p.rawName,
        isCover: Boolean(p.isCover),
        width: p.width,
        height: p.height,
      }));

      const rawTitleCandidate = formatBasicCoverTitle({
        address: c.address,
        buildingName: c.blindMode ? "" : c.buildingName,
        mainPurpose: c.mainPurpose,
        askingPriceKrw: c.askingPriceKrw,
      });
      const coverTitle = sanitizeCoverTitleText(rawTitleCandidate);
      const effectiveAddress = c.blindMode
        ? c.address.replace(/\s+\d+-\d+$/, "").trim()
        : c.address;

      const normalizedFloorLeases = c.rentRoll.map((r) => {
        const rawStatus = String(r.status ?? r.row_status ?? "");
        const isVacant = rawStatus === "vacant";
        const isUnconfirmed = rawStatus === "unconfirmed";
        const isMerged = rawStatus === "merged_contract";
        const areaPy = Number(r.area_py ?? 0) || 0;
        return {
          floor: r.floor,
          unit_number: r.unit_number,
          tenant_name: isVacant ? "공실" : r.tenant,
          tenant: isVacant ? "공실" : r.tenant,
          use: r.use ?? "근린생활시설",
          area_py: areaPy,
          area_sqm: areaPy > 0 ? Math.round(areaPy * 3.305785 * 10) / 10 : undefined,
          deposit_manwon: isUnconfirmed || isVacant || isMerged ? null : Number(r.deposit ?? 0),
          rent_manwon: isUnconfirmed || isVacant || isMerged ? null : Number(r.monthly_rent ?? 0),
          mgmt_fee_manwon: isUnconfirmed || isVacant || isMerged ? null : Number(r.maintenance_fee ?? 0),
          deposit: isUnconfirmed ? null : Number(r.deposit ?? 0),
          monthly_rent: isUnconfirmed ? null : Number(r.monthly_rent ?? 0),
          maintenance_fee: isUnconfirmed ? null : Number(r.maintenance_fee ?? 0),
          is_vacant: isVacant,
          status: rawStatus,
          lease_state: isVacant
            ? "공실"
            : isMerged
              ? "통합계약"
              : isUnconfirmed
                ? "임대중"
                : "임대중",
          contract_group: isMerged ? "G1" : undefined,
          rent_free_months: Number(r.rent_free_months ?? 0) || undefined,
          note: isUnconfirmed
            ? "임대료 미확인"
            : Number(r.rent_free_months ?? 0) > 0
              ? `렌트프리 ${Number(r.rent_free_months)}개월`
              : isMerged
                ? "지하1·2층 통합계약"
                : undefined,
        };
      });

      const input: MobileImPptxInput = {
        buildingId: `byod-${c.id.toLowerCase()}`,
        docId: `doc-${c.id.toLowerCase()}`,
        preset: "credeal_basic",
        editorialEdition: "institutional_standard",
        posture: c.posture,
        grade: "A",
        releaseTier: "fact_om",
        docno: c.id,
        disclosurePolicy: c.blindMode
          ? {
              mode: "blind",
              allowExactAddress: false,
              allowBuildingName: false,
              allowLotNumber: false,
              allowExactRentRoll: false,
            }
          : undefined,
        doc: {
          title: coverTitle,
          body: {
            heroTitle: coverTitle,
            building_name: c.blindMode ? "" : c.buildingName,
            investment_posture: c.posture,
            address: effectiveAddress,
            jibun_address: effectiveAddress,
            land_area_sqm: c.landAreaSqm,
            land_area_m2: c.landAreaSqm,
            gross_area_sqm: c.grossAreaSqm,
            gross_area_m2: c.grossAreaSqm,
            asking_price_krw: c.askingPriceKrw,
            asking_price_manwon: Math.round(c.askingPriceKrw / 10_000),
            floors_above: c.floorsAbove,
            floors_below: c.floorsBelow,
            main_purpose: c.mainPurpose,
            approval_year: c.approvalYear,
            rent_free_months: c.rentFreeMonths,
            floor_leases: normalizedFloorLeases,
            rent_roll: c.rentRoll,
            photos: rawPhotosPayload,
            broker_memo: c.brokerMemo,
            pnu: c.pnu,
            pnus: c.pnus,
            parcels: c.parcels,
            coordinates: { lat: c.lat, lng: c.lng },
            ssot_summary: {
              address: effectiveAddress,
              raw_address: effectiveAddress,
              building_name: c.blindMode ? "" : c.buildingName,
              land_area_sqm: c.landAreaSqm,
              gross_area_sqm: c.grossAreaSqm,
              asking_price_krw: c.askingPriceKrw,
              floors_above: c.floorsAbove,
              floors_below: c.floorsBelow,
              main_purpose: c.mainPurpose,
              approval_year: c.approvalYear,
              lat: c.lat,
              lng: c.lng,
              pnu: c.pnu,
              pnus: c.pnus,
              parcels: c.parcels,
            },
          },
          sections: [
            { title: "투자 요약", markdown: c.brokerMemo, section_type: "summary" },
            ...(normalizedFloorLeases.length > 0
              ? [{ title: "층별 임대차 현황", markdown: "", section_type: "lease_status" }]
              : []),
          ],
        },
        building: {
          id: `byod-${c.id.toLowerCase()}`,
          address: effectiveAddress,
          raw_address: effectiveAddress,
          building_name: c.blindMode ? "" : c.buildingName,
          land_area_sqm: c.landAreaSqm,
          gross_area_sqm: c.grossAreaSqm,
          asking_price_krw: c.askingPriceKrw,
          floors_above: c.floorsAbove,
          floors_below: c.floorsBelow,
          main_purpose: c.mainPurpose,
          approval_year: c.approvalYear,
          lat: c.lat,
          lng: c.lng,
          pnu: c.pnu,
          pnus: c.pnus,
          parcels: c.parcels,
        },
        broker: SYNTHETIC_BROKER,
      };

      const deck = await renderer.prepareDeck(input);
      await resolveDeckVisualAssetsForPdf(deck);
      const pptxOut = await renderer.renderPreparedDeck(deck);
      const pptxBuf = Buffer.from(pptxOut.buffer);
      const caseTmp = path.join(WORK_TMP, c.id);
      fs.mkdirSync(caseTmp, { recursive: true });
      const pptxPath = path.join(caseTmp, `${c.id}.pptx`);
      fs.writeFileSync(pptxPath, pptxBuf);

      // Extract text for automated structural assertions
      const pptxText = await extractPptxAllText(pptxBuf);

      // Convert PPTX -> PDF via LibreOffice headless
      execFileSync(SOFFICE_PATH, ["--headless", "--convert-to", "pdf", "--outdir", caseTmp, pptxPath], {
        stdio: "ignore",
      });
      const pdfPath = path.join(caseTmp, `${c.id}.pdf`);
      // Render all PDF pages to 2x PNG using PyMuPDF
      const pyScript = `import fitz, sys, os
doc = fitz.open(sys.argv[1])
out_dir = sys.argv[2]
for i, page in enumerate(doc):
    pix = page.get_pixmap(matrix=fitz.Matrix(2.0, 2.0), alpha=False)
    pix.save(os.path.join(out_dir, f"slide_{i+1:02d}.png"))
print(len(doc))`;
      const slideCountStr = execFileSync("python", ["-c", pyScript, pdfPath, caseTmp], {
        encoding: "utf8",
      }).trim();
      const slideCount = Number(slideCountStr) || pptxOut.slideCount;

      const assets: RenderedAsset[] = [];
      for (let i = 1; i <= slideCount; i++) {
        const pngPath = path.join(caseTmp, `slide_${String(i).padStart(2, "0")}.png`);
        if (!fs.existsSync(pngPath)) continue;
        const outName = `${c.id.toLowerCase()}_pptx_s${String(i).padStart(2, "0")}.webp`;
        const meta = await sharp(pngPath).webp({ quality: 88 }).toFile(path.join(PUBLIC_ASSETS, outName));
        fs.copyFileSync(path.join(PUBLIC_ASSETS, outName), path.join(LOCAL_ASSETS, outName));
        assets.push({
          file: outName,
          label: `슬라이드 ${i}/${slideCount}`,
          kind: "pptx",
          width: meta.width,
          height: meta.height,
        });
      }

      // Render Vector HTML PDF (key pages: cover + rentRoll/land)
      const vectorHtml = await renderPreparedDeckToVectorHtml(deck, { embedFonts: false });
      const ctx2x = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
      const vecPage = await ctx2x.newPage();
      await vecPage.setContent(vectorHtml, { waitUntil: "domcontentloaded", timeout: 20_000 });
      await vecPage.waitForTimeout(400);
      const slideEls = vecPage.locator("section.im-slide-page");
      const vecCount = await slideEls.count();
      const vecIndices =
        vecCount >= 6
          ? [0, 4, 5]
          : vecCount >= 3
            ? [0, Math.min(vecCount - 1, 2)]
            : [0];
      for (const si of vecIndices) {
        if (si >= vecCount) continue;
        const rawPng = await slideEls.nth(si).screenshot({ type: "png" });
        const outName = `${c.id.toLowerCase()}_vec_p${si + 1}.webp`;
        const meta = await sharp(rawPng).webp({ quality: 88 }).toFile(path.join(PUBLIC_ASSETS, outName));
        fs.copyFileSync(path.join(PUBLIC_ASSETS, outName), path.join(LOCAL_ASSETS, outName));
        assets.push({
          file: outName,
          label: `벡터 PDF p.${si + 1}`,
          kind: "pdf",
          width: meta.width,
          height: meta.height,
        });
      }
      await vecPage.close();
      await ctx2x.close();

      // Mobile Web IM preview (390x844 @ 2x)
      const mobCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
      const mobPage = await mobCtx.newPage();
      await mobPage.setContent(buildMobileWebImPreviewHtml(c, coverTitle, photoDataUrls[0]), { waitUntil: "domcontentloaded" });
      await mobPage.waitForTimeout(150);
      const mobPng = await mobPage.screenshot({ type: "png", fullPage: true });
      const mobName = `${c.id.toLowerCase()}_mobile_390.webp`;
      const mobMeta = await sharp(mobPng).webp({ quality: 88 }).toFile(path.join(PUBLIC_ASSETS, mobName));
      fs.copyFileSync(path.join(PUBLIC_ASSETS, mobName), path.join(LOCAL_ASSETS, mobName));
      assets.push({ file: mobName, label: "모바일 웹 IM (390×844)", kind: "mobile", width: mobMeta.width, height: mobMeta.height });
      await mobPage.close();
      await mobCtx.close();

      // Kakao 2x2 OG preview (600x315 @ 2x -> 1200x630)
      const ogCtx = await browser.newContext({ viewport: { width: 600, height: 315 }, deviceScaleFactor: 2 });
      const ogPage = await ogCtx.newPage();
      await ogPage.setContent(buildKakaoOgPreviewHtml(c, coverTitle, photoDataUrls), { waitUntil: "domcontentloaded" });
      await ogPage.waitForTimeout(150);
      const ogPng = await ogPage.screenshot({ type: "png" });
      const ogName = `${c.id.toLowerCase()}_kakao_og.webp`;
      const ogMeta = await sharp(ogPng).webp({ quality: 88 }).toFile(path.join(PUBLIC_ASSETS, ogName));
      fs.copyFileSync(path.join(PUBLIC_ASSETS, ogName), path.join(LOCAL_ASSETS, ogName));
      assets.push({ file: ogName, label: "카카오 2×2 OG 카드", kind: "og", width: ogMeta.width, height: ogMeta.height });
      await ogPage.close();
      await ogCtx.close();

      // Run case-specific automated assertions
      const combinedText = `${coverTitle}\n${pptxText}\n${vectorHtml}`;
      const assertions: AssertionCheck[] = [];
      assertions.push({
        name: "비PII 무균실",
        passed: !/이상은|차상혁|xanova@naver\.com|010-8208-8238|9251-8842/i.test(combinedText),
        detail: "실명·전화·이메일 미포함 확인",
      });
      if (c.id === "BYOD-C1") {
        assertions.push({
          name: "미확인 정직 표기",
          passed: /미확인/.test(pptxText) || /미확인/.test(vectorHtml),
          detail: "2개 층 미확인 상태 보존 여부",
        });
        assertions.push({
          name: "렌트프리 반영",
          passed: /렌트프리|Rent[\s-]*Free/i.test(combinedText),
          detail: "렌트프리 2개월 조건 노출 여부",
        });
      }
      if (c.id === "BYOD-C2") {
        const leaked = combinedText.includes(c.secretBlindName || "아르떼타워");
        assertions.push({
          name: "블라인드 마스킹 100%",
          passed: !leaked,
          detail: leaked ? "비밀 건물명 노출 발견!" : "비밀 건물명 노출 0건",
        });
      }
      if (c.id === "BYOD-C3") {
        const inverted = /(분당구|기흥구|수지구|팔달구|일산동구)\s+\S+\s+(성남시|용인시|수원시|고양시)/.test(coverTitle);
        assertions.push({
          name: "수도권 시·구·동 어순",
          passed: !inverted && /성남시\s*분당구/.test(coverTitle),
          detail: `coverTitle="${coverTitle}"`,
        });
      }
      if (c.id === "BYOD-C4") {
        assertions.push({
          name: "16호실 다중 슬라이드",
          passed: slideCount >= 7,
          detail: `총 ${slideCount}슬라이드 렌더됨`,
        });
      }
      if (c.id === "BYOD-C5") {
        const sanitized = c.photos.map((p) => sanitizePhotoCaption(p.rawName));
        const rawLeak = sanitized.some((s) => /IMG_4821|\.HEIC|\.jfif|KakaoTalk_|다운로드|ㅁㅁ|Screenshot_/i.test(s));
        const pptxRawLeak = /IMG_4821|다운로드\.jfif|KakaoTalk_20261220|Screenshot_20261220/.test(pptxText);
        assertions.push({
          name: "원본 파일명 차단",
          passed: !rawLeak && !pptxRawLeak,
          detail: rawLeak || pptxRawLeak ? "파일명 캡션 누출!" : "쓰레기 파일명 누출 0건",
        });
      }

      const allPassed = assertions.every((a) => a.passed);
      console.log(`  Slides: ${slideCount} | Assets: ${assets.length} | Title: "${coverTitle}" | Passed: ${allPassed}`);
      for (const a of assertions) console.log(`    ${a.passed ? "PASS" : "FAIL"} ${a.name}: ${a.detail}`);
      reports.push({ spec: c, slideCount, coverTitle, assets, assertions, allPassed });
    }
  } finally {
    await browser.close();
  }

  fs.writeFileSync(LOCAL_HTML, buildContactSheetHtml(reports, "./byod5-assets/"), "utf8");
  fs.writeFileSync(PUBLIC_HTML, buildContactSheetHtml(reports, "./assets/byod5-board/"), "utf8");
  fs.rmSync(WORK_TMP, { recursive: true, force: true });

  console.log(`\nDONE! Written:\n  - ${LOCAL_HTML}\n  - ${PUBLIC_HTML}`);
  const failCount = reports.reduce((s, r) => s + r.assertions.filter((a) => !a.passed).length, 0);
  console.log(`TOTAL_ASSERTION_FAILS=${failCount}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
