/**
 * POST /api/public/im-inquiry
 * 
 * 프라이빗 IM 문의 접수 (비로그인 사용자도 접근 가능)
 * - 신청자 정보를 DB에 저장
 * - 담당 중개인에게 인앱 알림 전송
 */
import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { createNotification } from "@/lib/notifications/in-app";
import { checkRateLimit } from "@/lib/rate-limiter";
import { normalizeKoreanMobilePhone } from "@/domain/identity/gate-schema";
import { getInboxState, getQuickImRecord, isUuid } from "@/lib/im-lite/quick-generate-store";
import {
  isBuildingShareLinkRevoked,
  isBuildingShareLinkRevokedAsync,
} from "@/lib/security/share-link-tokens";
import { getPublicWorkspaceProjection } from "@/lib/workspace/workspace-repository";
import { upsertBrokerClientFromInbound } from "@/lib/inbox/upsert-broker-client";

import { createModuleLogger } from '@/lib/logger';
const log = createModuleLogger('im-inquiry-route');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export async function POST(req: NextRequest) {
  try {
    if (process.env.NODE_ENV !== "test") {
      const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "anonymous";
      const allowed = await checkRateLimit(ip, "public_im_inquiry", 15, 60_000);
      if (!allowed) {
        return NextResponse.json(
          { ok: false, error: "요청 횟수가 너무 많습니다. 잠시 후 다시 시도해 주세요." },
          { status: 429 }
        );
      }
    }

    const body = await req.json();
    const rawBuildingId = String(body?.building_id ?? body?.buildingId ?? "").trim();
    const docId = typeof body?.doc_id === "string" && body.doc_id.trim() ? body.doc_id.trim() : null;
    const cleanName = String(body?.requester_name ?? body?.name ?? "").trim();
    const rawPhone = String(body?.requester_phone ?? body?.phone ?? "").trim();
    const cleanEmail =
      typeof (body?.requester_email ?? body?.email) === "string" &&
      String(body?.requester_email ?? body?.email).trim()
        ? String(body?.requester_email ?? body?.email).trim()
        : null;
    const cleanMessage =
      typeof (body?.message ?? body?.inquiryMessage) === "string" &&
      String(body?.message ?? body?.inquiryMessage).trim()
        ? String(body?.message ?? body?.inquiryMessage).trim()
        : null;
    const rawCompany =
      body?.company ?? body?.requesterCompany ?? body?.requester_company;
    const cleanCompany =
      typeof rawCompany === "string" && rawCompany.trim()
        ? rawCompany.trim().slice(0, 100)
        : null;

    const consentAccepted =
      body?.privacy_agreed === true ||
      body?.privacyAgreed === true ||
      body?.consent === true;
    if (!consentAccepted) {
      return NextResponse.json(
        { ok: false, error: "개인정보 수집·이용에 동의해 주세요." },
        { status: 400 }
      );
    }

    if (!rawBuildingId || !cleanName || !rawPhone) {
      return NextResponse.json(
        { ok: false, error: "이름과 연락처는 필수입니다." },
        { status: 400 }
      );
    }

    if (cleanName.length > 50) {
      return NextResponse.json(
        { ok: false, error: "성함은 50자 이내로 입력해 주세요." },
        { status: 400 }
      );
    }

    if (cleanMessage && cleanMessage.length > 1000) {
      return NextResponse.json(
        { ok: false, error: "문의 내용은 1,000자 이내로 입력해 주세요." },
        { status: 400 }
      );
    }

    if (cleanEmail && (!EMAIL_RE.test(cleanEmail) || cleanEmail.length > 120)) {
      return NextResponse.json(
        { ok: false, error: "올바른 이메일 주소를 입력해 주세요." },
        { status: 400 }
      );
    }

    const cleanPhone = normalizeKoreanMobilePhone(rawPhone);
    if (!/^0\d{8,10}$/.test(cleanPhone)) {
      return NextResponse.json(
        { ok: false, error: "올바른 전화번호를 입력해 주세요." },
        { status: 400 }
      );
    }

    const quickRec = getQuickImRecord(rawBuildingId);
    const supabase = createServiceClient();

    const dbRevoked = await isBuildingShareLinkRevokedAsync(rawBuildingId, supabase).catch(() => false);
    if (
      isBuildingShareLinkRevoked(rawBuildingId) ||
      dbRevoked ||
      Boolean(getInboxState().revokedBuildings?.[rawBuildingId]?.revoked) ||
      Boolean(quickRec?.isRevoked)
    ) {
      return NextResponse.json(
        { ok: false, error: "담당 중개인이 열람을 잠근 매물입니다." },
        { status: 403 }
      );
    }

    // 서버 측 소유 중개사 검증 및 위조(broker_user_id spoofing) 차단
    let buildingInfo: {
      id?: string;
      owner_id?: string | null;
      status?: string | null;
      area_signal?: string | null;
      asset_type?: string | null;
      raw_address?: string | null;
      address?: string | null;
    } | null = null;
    let resolvedOwnerId = "";

    const wsProj = await getPublicWorkspaceProjection(supabase, rawBuildingId).catch(() => null);
    if (wsProj?.found) {
      if (wsProj.revoked) {
        return NextResponse.json(
          { ok: false, error: "담당 중개인이 열람을 잠근 매물입니다." },
          { status: 403 }
        );
      }
      if (wsProj.deleted || !wsProj.projection) {
        return NextResponse.json(
          { ok: false, error: "비공개 또는 삭제된 매물입니다." },
          { status: 404 }
        );
      }
      if (wsProj.ownerId) {
        resolvedOwnerId = String(wsProj.ownerId);
      }
    }

    const linkedBuildingUuid =
      wsProj?.projection?.buildingId && isUuid(wsProj.projection.buildingId)
        ? wsProj.projection.buildingId
        : null;
    const buildingLookupUuid = isUuid(rawBuildingId) ? rawBuildingId : linkedBuildingUuid;

    if (buildingLookupUuid) {
      const { data: bldRow, error: bldErr } = await supabase
        .from("building_ssot_lite")
        .select("id, owner_id, status, area_signal, asset_type, raw_address")
        .eq("id", buildingLookupUuid)
        .maybeSingle();

      if (bldErr) {
        log.warn("[im-inquiry] building_ssot_lite lookup error:", {
          building_id: buildingLookupUuid,
          code: (bldErr as { code?: string })?.code || "UNKNOWN",
          message: (bldErr as { message?: string })?.message || String(bldErr),
        });
      }

      if (bldRow?.status === "archived") {
        return NextResponse.json(
          { ok: false, error: "비공개 또는 삭제된 매물입니다." },
          { status: 404 }
        );
      }
      if (bldRow) {
        const rawAddr =
          (bldRow as { raw_address?: string | null; address?: string | null }).raw_address ??
          (bldRow as { address?: string | null }).address ??
          null;
        buildingInfo = {
          ...bldRow,
          raw_address: rawAddr,
          address: rawAddr,
        };
        if (bldRow.owner_id) {
          resolvedOwnerId = String(bldRow.owner_id);
        }
      }
    }

    if (!resolvedOwnerId && quickRec?.ownerId) {
      resolvedOwnerId = String(quickRec.ownerId);
    }

    if (!resolvedOwnerId && !isUuid(rawBuildingId)) {
      try {
        const { data: acts } = await supabase
          .from("activity_events")
          .select("actor_id, entity_id, event_type, metadata, created_at")
          .in("event_type", ["im_upserted", "dealcard_upserted"])
          .order("created_at", { ascending: false })
          .limit(100);
        for (const ev of acts || []) {
          const meta =
            ev?.metadata && typeof ev.metadata === "object"
              ? (ev.metadata as Record<string, unknown>)
              : {};
          const evBId = String(meta.building_id || meta.im_id || ev?.entity_id || "").trim();
          if (evBId === rawBuildingId && ev?.actor_id) {
            resolvedOwnerId = String(ev.actor_id);
            break;
          }
        }
      } catch {
        // non-blocking
      }
    }

    const isResolvedBuilding = Boolean(
      buildingInfo || wsProj?.projection || quickRec || resolvedOwnerId
    );
    if (!isResolvedBuilding) {
      return NextResponse.json(
        { ok: false, error: "대상 매물 정보를 찾을 수 없습니다." },
        { status: 404 }
      );
    }

    const effectiveBrokerId = resolvedOwnerId;
    if (!effectiveBrokerId) {
      return NextResponse.json(
        { ok: false, error: "담당 중개인 정보를 확인할 수 없습니다." },
        { status: 400 }
      );
    }

    // 1. DB에 문의 레코드 저장 (동일 매물 + 동일 전화번호의 미처리 문의 중복 생성 방지 + 이중 영속화)
    let inquiryId: string | undefined;
    let inquirySaved = false;
    let deduplicated = false;

    try {
      const { data: existingOpenInq } = await supabase
        .from("im_inquiry_requests")
        .select("id, status")
        .eq("building_id", rawBuildingId)
        .eq("requester_phone", cleanPhone)
        .in("status", ["pending", "submitted", "broker_review"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (existingOpenInq?.id) {
        inquiryId = String(existingOpenInq.id);
        inquirySaved = true;
        deduplicated = true;
        if (cleanMessage) {
          await supabase
            .from("im_inquiry_requests")
            .update({ message: cleanMessage, requester_name: cleanName })
            .eq("id", inquiryId);
        }
      }
    } catch {
      // Fall through to normal insert if status column or lookup unavailable
    }

    if (!deduplicated) {
      const baseInsertPayload = {
        building_id: rawBuildingId,
        doc_id: docId && isUuid(docId) ? docId : null,
        broker_user_id: effectiveBrokerId,
        requester_name: cleanName,
        requester_phone: cleanPhone,
        requester_email: cleanEmail,
        message: cleanMessage,
        source: "im_cta",
      };

      const fullInsertPayload = cleanCompany
        ? { ...baseInsertPayload, requester_company: cleanCompany }
        : baseInsertPayload;

      let { data: inquiry, error: insertErr } = await supabase
        .from("im_inquiry_requests")
        .insert(fullInsertPayload)
        .select("id")
        .single();

      if (
        insertErr &&
        cleanCompany &&
        (String(insertErr.code || "") === "42703" ||
          String(insertErr.code || "") === "PGRST204" ||
          /does not exist|schema cache|requester_company/i.test(
            String(insertErr.message || "")
          ))
      ) {
        const retryRes = await supabase
          .from("im_inquiry_requests")
          .insert(baseInsertPayload)
          .select("id")
          .single();
        inquiry = retryRes.data;
        insertErr = retryRes.error;
      }

      if (!insertErr && inquiry?.id) {
        inquiryId = String(inquiry.id);
        inquirySaved = true;
      } else if (insertErr) {
        // PII(이름·전화번호·이메일)는 절대 로그에 기록하지 않음
        log.warn("[im-inquiry] im_inquiry_requests insert degraded:", {
          building_id: rawBuildingId,
          code: insertErr.code || "UNKNOWN",
        });
      }
    }

    const fallbackId = inquiryId || `inq-${Date.now()}`;
    let eventSaved = deduplicated;
    if (!deduplicated) {
      try {
        const { error: evErr } = await supabase.from("activity_events").insert({
          actor_id: null,
          actor_role: "anonymous",
          event_type: "gate_request_created",
          entity_type: "building",
          entity_id: isUuid(rawBuildingId)
            ? rawBuildingId
            : isUuid(effectiveBrokerId)
            ? effectiveBrokerId
            : null,
          metadata: {
            gate_request_id: fallbackId,
            source: "im_inquiry",
            building_id: rawBuildingId,
            broker_id: effectiveBrokerId,
            requester_name: cleanName,
            requester_phone: cleanPhone,
            requester_email: cleanEmail,
            requester_company: cleanCompany,
            company: cleanCompany,
            message: cleanMessage || "상세 IM 열람을 신청했습니다.",
            requested_level: "G2",
            privacy_agreed: true,
          },
        });
        if (!evErr) {
          eventSaved = true;
        }
      } catch {
        eventSaved = false;
      }
    }

    if (!inquirySaved && !eventSaved) {
      return NextResponse.json(
        { ok: false, error: "문의 접수 저장에 실패했습니다. 잠시 후 다시 시도해 주세요." },
        { status: 503 }
      );
    }

    const buildingLabel = buildingInfo
      ? `${buildingInfo.area_signal || ""} ${buildingInfo.asset_type || "매물"}`.trim()
      : wsProj?.projection?.title || quickRec?.buildingName || "매물";

    try {
      await upsertBrokerClientFromInbound({
        supabase,
        brokerUserId: effectiveBrokerId,
        name: cleanName,
        phone: cleanPhone,
        email: cleanEmail,
        company: cleanCompany,
        buildingId: buildingLookupUuid || rawBuildingId,
        buildingTitle: buildingLabel,
        clientRole: "buyer",
        source: "im_inquiry",
      });
    } catch (crmErr) {
      log.warn("[im-inquiry] upsertBrokerClientFromInbound failed (non-blocking)", {
        error: crmErr instanceof Error ? crmErr.message : String(crmErr),
      });
    }

    // 2. 인앱 알림 전송 (담당 중개인에게 — 비차단)
    let notifSent = false;
    try {
      notifSent = await createNotification({
        user_id: effectiveBrokerId,
        type: "im_inquiry",
        title: "📄 상세 IM 열람 신청 도착",
        body: `${cleanName}${cleanCompany ? ` (${cleanCompany})` : ""}님이 [${buildingLabel}] 상세 IM 열람을 신청했습니다.${
          cleanMessage ? `\n메시지: ${cleanMessage.substring(0, 100)}` : ""
        }\n연락처: ${cleanPhone}${cleanEmail ? ` / ${cleanEmail}` : ""}`,
        link: `/broker/w/inbox`,
        metadata: {
          inquiry_id: fallbackId,
          building_id: rawBuildingId,
          requester_name: cleanName,
          requester_phone: cleanPhone,
          requester_email: cleanEmail,
          requester_company: cleanCompany,
        },
      });
    } catch {
      notifSent = false;
    }

    if (inquirySaved && inquiryId) {
      try {
        await supabase
          .from("im_inquiry_requests")
          .update({ notification_sent: notifSent })
          .eq("id", inquiryId);
      } catch {
        // non-blocking
      }
    }

    return NextResponse.json({
      ok: true,
      inquiry_id: fallbackId,
      deduplicated,
      notification_sent: notifSent,
      message: "상세 IM 신청이 접수되었습니다. 담당 중개인이 곧 연락드리겠습니다.",
    });
  } catch {
    log.error("[im-inquiry] Unexpected route error");
    return NextResponse.json(
      { ok: false, error: "서버 오류가 발생했습니다." },
      { status: 500 }
    );
  }
}
