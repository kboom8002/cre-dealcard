'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { logout } from '@/app/actions/auth';
import { FieldCoachBanner } from '@/components/help/FieldCoachBanner';
import { SeniorTermTooltip } from '@/components/help/SeniorTermTooltip';
import { validateBrokerStatutoryFields } from '@/lib/legal/broker-statutory-disclosure';
import { formatKrPhoneInput } from '@/lib/format/phone';

/* ─── Tag option constants ─── */

const SPECIALTY_REGIONS = [
  '강남구', '서초구', '송파구', '마포구', '용산구',
  '영등포구', '여의도', '종로구', '중구', '강북구',
  '노원구', '도봉구', '강동구', '광진구', '성동구',
  '기타 서울', '경기 분당', '경기 판교', '경기 수원', '인천',
];

const SPECIALTY_ASSETS = [
  '상가', '오피스빌딩', '꼬마빌딩', '지식산업센터', '물류센터',
  '호텔/숙박', '주유소', '근린상가', '복합용도', '토지',
];

const ASSOCIATIONS = ['한국공인중개사협회', '한국부동산중개협회', '대한부동산학회', '기타', '없음'];

const DEAL_SIZE_RANGES = ['10억 미만', '10~50억', '50~200억', '200~500억', '500억 이상'];

const DEAL_SPECIALTIES = [
  '사옥 취득', '투자수익형', '리모델링/밸류애드', '경공매', '임대차', '개발사업', '신탁개발',
];

const BUYER_TYPES = [
  '법인', '개인 자산가', '패밀리오피스', '리츠/펀드', '시행사/디벨로퍼', '외국인/외국법인',
];

const CONSULT_METHODS = ['전화', '카카오톡', '방문 상담', '화상 미팅', '이메일'];

const RESPONSE_TIME_OPTIONS = [1, 3, 6, 12, 24, 48];

const LANGUAGES = ['한국어', '영어', '중국어', '일본어'];

/* ─── Types ─── */

interface ProfileData {
  id: string;
  email: string;
  role: string;
  display_name: string | null;
  phone: string | null;
  company: string | null;
  tagline: string | null;
  broker?: {
    specialty_regions: string[] | null;
    specialty_assets: string[] | null;
    bio: string | null;
    slug: string | null;
    is_verified: boolean;
    is_public?: boolean | null;
    license_number: string | null;
    office_reg_number: string | null;
    association: string | null;
    career_start_year: number | null;
    total_deal_count_self: number | null;
    deal_size_range: string | null;
    deal_specialty: string[] | null;
    buyer_types: string[] | null;
    preferred_price_range: string | null;
    fee_policy: string | null;
    consult_methods: string[] | null;
    response_time_hours: number | null;
    languages: string[] | null;
    kakao_channel: string | null;
    naver_blog_url: string | null;
    youtube_url: string | null;
    linkedin_url: string | null;
    avatar_url: string | null;
    representative_name?: string | null;
    office_address?: string | null;
  } | null;
}

/* ─── CSS class helpers ─── */

const inputClass =
  'w-full bg-white border border-slate-300 text-slate-900 rounded-xl px-3.5 sm:px-4 py-3 min-h-[48px] text-[max(16px,1rem)] font-medium focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary/50 transition-colors';

const selectClass =
  'w-full bg-white border border-slate-300 text-slate-900 rounded-xl px-3.5 sm:px-4 py-3 min-h-[48px] text-[max(16px,1rem)] font-medium focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary/50 transition-colors appearance-none';

const sectionClass = 'space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm';

const sectionTitleClass = 'text-lg font-extrabold text-slate-900 tracking-tight';

/* ─── Component ─── */

export default function BrokerProfilePage() {
  const router = useRouter();
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [generatingBio, setGeneratingBio] = useState(false);

  // Section 1: 기본 정보
  const [displayName, setDisplayName] = useState('');
  const [representativeName, setRepresentativeName] = useState('');
  const [phone, setPhone] = useState('');
  const [company, setCompany] = useState('');
  const [officeAddress, setOfficeAddress] = useState('');
  const [tagline, setTagline] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [statutoryFieldError, setStatutoryFieldError] = useState<{
    field: string;
    message: string;
  } | null>(null);

  // Section 2: 자격/등록 정보
  const [licenseNumber, setLicenseNumber] = useState('');
  const [officeRegNumber, setOfficeRegNumber] = useState('');
  const [association, setAssociation] = useState('');
  const [careerStartYear, setCareerStartYear] = useState<number | ''>('');

  // Existing tag fields (kept from original)
  const [selectedRegions, setSelectedRegions] = useState<string[]>([]);
  const [selectedAssets, setSelectedAssets] = useState<string[]>([]);

  // Section 3: 거래 실적
  const [totalDealCount, setTotalDealCount] = useState<number | ''>('');
  const [dealSizeRange, setDealSizeRange] = useState('');
  const [dealSpecialty, setDealSpecialty] = useState<string[]>([]);
  const [buyerTypes, setBuyerTypes] = useState<string[]>([]);
  const [preferredPriceRange, setPreferredPriceRange] = useState('');

  // Section 4: 서비스 정책
  const [feePolicy, setFeePolicy] = useState('');
  const [consultMethods, setConsultMethods] = useState<string[]>([]);
  const [responseTimeHours, setResponseTimeHours] = useState<number | ''>('');
  const [languages, setLanguages] = useState<string[]>([]);

  // Section 5: 소셜 링크
  const [kakaoChannel, setKakaoChannel] = useState('');
  const [naverBlogUrl, setNaverBlogUrl] = useState('');
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [linkedinUrl, setLinkedinUrl] = useState('');

  // Section 6: 자기소개 & 공개 프로필 설정
  const [bio, setBio] = useState('');
  const [isPublic, setIsPublic] = useState(false);
  const [brokerSlug, setBrokerSlug] = useState('');
  const [togglingPublic, setTogglingPublic] = useState(false);
  const [vibeStatus, setVibeStatus] = useState<'uploading' | 'done' | null>(null);
  const [showOptionalSections, setShowOptionalSections] = useState(false);
  const [isSelfRepresentative, setIsSelfRepresentative] = useState(false);

  /* ─── 공인중개사법 제18조의2 필수 5항목 점검 ─── */
  const statutoryCheck = useMemo(
    () =>
      validateBrokerStatutoryFields({
        company,
        office_address: officeAddress,
        phone,
        office_reg_number: officeRegNumber,
        license_number: licenseNumber,
        representative_name: representativeName,
        display_name: displayName,
      }),
    [
      company,
      officeAddress,
      phone,
      officeRegNumber,
      licenseNumber,
      representativeName,
      displayName,
    ],
  );

  /* ─── Profile completeness calculation ─── */

  const completeness = useMemo(() => {
    let score = 0;
    if (displayName.trim()) score += 5;
    if (phone.trim()) score += 5;
    if (licenseNumber.trim()) score += 15;
    if (careerStartYear) score += 10;
    if (selectedRegions.length >= 3) score += 10;
    if (selectedAssets.length >= 2) score += 10;
    if (totalDealCount) score += 15;
    if (bio.trim().length >= 100) score += 10;
    const hasSocialLink = kakaoChannel.trim() || naverBlogUrl.trim() || youtubeUrl.trim() || linkedinUrl.trim();
    if (hasSocialLink) score += 10;
    if (dealSizeRange) score += 10;
    if (avatarUrl) score += 10;
    return Math.min(100, score);
  }, [displayName, phone, licenseNumber, careerStartYear, selectedRegions, selectedAssets, totalDealCount, bio, kakaoChannel, naverBlogUrl, youtubeUrl, linkedinUrl, dealSizeRange, avatarUrl]);

  const completenessColor =
    completeness < 40 ? 'bg-red-500' : completeness < 70 ? 'bg-amber-500' : 'bg-green-500';

  const completenessTextColor =
    completeness < 40 ? 'text-red-500' : completeness < 70 ? 'text-amber-500' : 'text-green-500';

  /* ─── Career years computed ─── */

  const careerYears = useMemo(() => {
    if (!careerStartYear) return null;
    const years = new Date().getFullYear() - Number(careerStartYear);
    return years >= 0 ? years : null;
  }, [careerStartYear]);

  /* ─── Fetch profile ─── */

  const fetchProfile = useCallback(async (isCancelled?: () => boolean) => {
    try {
      const res = await fetch('/api/broker/profile', {
        headers: {
          Authorization: `Bearer ${await getToken()}`,
        },
      });
      if (isCancelled?.()) return;
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          router.push('/login');
          return;
        }
        throw new Error('프로필을 불러오는데 실패했습니다.');
      }
      const { data } = await res.json();
      if (isCancelled?.()) return;
      setProfile(data);

      // Section 1
      const cleanDisp = String(data.display_name ?? '').trim();
      const cleanRep = String(data.broker?.representative_name ?? '').trim();
      const selfRep = Boolean(cleanDisp && cleanRep && cleanRep === cleanDisp);
      setDisplayName(data.display_name ?? '');
      setRepresentativeName(cleanRep);
      setIsSelfRepresentative(selfRep);
      setPhone(data.phone ?? '');
      setCompany(data.company ?? '');
      setOfficeAddress(data.broker?.office_address ?? '');
      setTagline(data.tagline ?? '');
      setAvatarUrl(data.broker?.avatar_url ?? data.broker?.photo_url ?? data.photo_url ?? '');

      // Existing tags
      setSelectedRegions(data.broker?.specialty_regions ?? []);
      setSelectedAssets(data.broker?.specialty_assets ?? []);

      // Section 2
      setLicenseNumber(data.broker?.license_number ?? '');
      setOfficeRegNumber(data.broker?.office_reg_number ?? '');
      setAssociation(data.broker?.association ?? '');
      setCareerStartYear(data.broker?.career_start_year ?? '');

      // Section 3
      setTotalDealCount(data.broker?.total_deal_count_self ?? '');
      setDealSizeRange(data.broker?.deal_size_range ?? '');
      setDealSpecialty(data.broker?.deal_specialty ?? []);
      setBuyerTypes(data.broker?.buyer_types ?? []);
      setPreferredPriceRange(data.broker?.preferred_price_range ?? '');

      // Section 4
      setFeePolicy(data.broker?.fee_policy ?? '');
      setConsultMethods(data.broker?.consult_methods ?? []);
      setResponseTimeHours(data.broker?.response_time_hours ?? '');
      setLanguages(data.broker?.languages ?? []);

      // Section 5
      setKakaoChannel(data.broker?.kakao_channel ?? '');
      setNaverBlogUrl(data.broker?.naver_blog_url ?? '');
      setYoutubeUrl(data.broker?.youtube_url ?? '');
      setLinkedinUrl(data.broker?.linkedin_url ?? '');

      // Section 6
      setBio(data.broker?.bio ?? '');
      setIsPublic(Boolean(data.broker?.is_public));
      setBrokerSlug(data.broker?.slug ?? '');
    } catch (e: any) {
      if (!isCancelled?.()) setError(e.message);
    } finally {
      if (!isCancelled?.()) setLoading(false);
    }
  }, [router]);

  const [returnToHref, setReturnToHref] = useState<string>('/broker');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('focus') === 'statutory') {
        setShowOptionalSections(false);
      }
      const rawReturnTo = params.get('returnTo') || '';
      if (rawReturnTo.startsWith('/broker') && !rawReturnTo.startsWith('//')) {
        setReturnToHref(rawReturnTo);
      }
    }
    let cancelled = false;
    fetchProfile(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [fetchProfile]);

  /* ─── Save profile ─── */

  const handleSave = async () => {
    setSaving(true);
    setSaved(false);
    setError(null);
    setStatutoryFieldError(null);
    try {
      // 전화번호 자동 포맷팅: 하이픈 없이 입력해도 정상 저장되도록
      let formattedPhone = phone;
      if (phone) {
        const digits = phone.replace(/[^\d]/g, '');
        if (digits.length === 11 && digits.startsWith('010')) {
          formattedPhone = `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`;
        }
      }

      // 클라이언트 선행 검증: 샘플 등록번호/성명 저장 차단
      const validation = validateBrokerStatutoryFields({
        company,
        office_address: officeAddress,
        phone: formattedPhone,
        office_reg_number: officeRegNumber,
        license_number: licenseNumber,
        representative_name: representativeName,
        display_name: displayName,
      });
      if (!validation.ok) {
        setStatutoryFieldError({ field: validation.field, message: validation.message });
        setError(validation.message);
        return;
      }

      const res = await fetch('/api/broker/profile', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${await getToken()}`,
        },
        body: JSON.stringify({
          display_name: displayName || undefined,
          representative_name: representativeName,
          phone: formattedPhone || undefined,
          company: company || undefined,
          office_address: officeAddress,
          tagline: tagline || undefined,
          specialty_regions: selectedRegions.length > 0 ? selectedRegions : undefined,
          specialty_assets: selectedAssets.length > 0 ? selectedAssets : undefined,
          bio: bio || undefined,
          license_number: licenseNumber || undefined,
          office_reg_number: officeRegNumber || undefined,
          association: association || undefined,
          career_start_year: careerStartYear ? Number(careerStartYear) : undefined,
          total_deal_count_self: totalDealCount ? Number(totalDealCount) : undefined,
          deal_size_range: dealSizeRange || undefined,
          deal_specialty: dealSpecialty.length > 0 ? dealSpecialty : undefined,
          buyer_types: buyerTypes.length > 0 ? buyerTypes : undefined,
          preferred_price_range: preferredPriceRange || undefined,
          fee_policy: feePolicy || undefined,
          consult_methods: consultMethods.length > 0 ? consultMethods : undefined,
          response_time_hours: responseTimeHours ? Number(responseTimeHours) : undefined,
          languages: languages.length > 0 ? languages : undefined,
          kakao_channel: kakaoChannel || undefined,
          naver_blog_url: naverBlogUrl || undefined,
          youtube_url: youtubeUrl || undefined,
          linkedin_url: linkedinUrl || undefined,
          avatar_url: avatarUrl || undefined,
          is_public: isPublic,
        }),
      });
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        if (errorData.field && typeof errorData.error === 'string') {
          setStatutoryFieldError({ field: errorData.field, message: errorData.error });
        }
        // 사용자 친화적 에러 메시지 변환
        if (errorData.error?.fieldErrors) {
          const fieldErrors = errorData.error.fieldErrors;
          const messages: string[] = [];
          for (const [field, errs] of Object.entries(fieldErrors)) {
            const fieldLabels: Record<string, string> = {
              buyer_types: '매수자 유형',
              deal_specialty: '딜 유형 전문성',
              languages: '소통 언어',
              phone: '연락처',
              display_name: '이름',
              representative_name: '개업공인중개사(대표자) 성명',
              office_address: '중개사무소 소재지',
              office_reg_number: '중개사무소 개설등록번호',
              bio: '자기소개',
            };
            const label = fieldLabels[field] || field;
            messages.push(`${label}: ${(errs as string[]).join(', ')}`);
          }
          throw new Error(`저장 실패: ${messages.join(' | ')}`);
        }
        const detail = typeof errorData.error === 'string' 
          ? errorData.error 
          : '알 수 없는 오류가 발생했습니다';
        throw new Error(`저장 실패: ${detail}`);
      }
      // 포맷팅된 전화번호를 UI에도 반영
      if (formattedPhone && formattedPhone !== phone) {
        setPhone(formattedPhone);
      }
      // 저장 후 서버 데이터로 동기화하여 필드 초기화 방지
      await fetchProfile();
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  /* ─── AI bio generation ─── */

  const handleGenerateBio = async () => {
    setGeneratingBio(true);
    setError(null);
    try {
      const res = await fetch('/api/broker/profile/generate-bio', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${await getToken()}`,
        },
        body: JSON.stringify({
          name: displayName,
          company,
          licenseNumber: licenseNumber,
          careerStartYear: careerStartYear || undefined,
          regions: selectedRegions,
          assets: selectedAssets,
          dealCount: totalDealCount || undefined,
          dealSizeRange: dealSizeRange || undefined,
          dealSpecialty: dealSpecialty,
          buyerTypes: buyerTypes,
        }),
      });
      if (!res.ok) throw new Error('AI 자기소개 생성에 실패했습니다.');
      const json = await res.json();
      if (json.bio) {
        setBio(json.bio);
        // 즉시 프로필 저장 (Auto-save)
        const token = await getToken();
        const autoSaveRes = await fetch('/api/broker/profile', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            display_name: displayName || undefined,
            representative_name: representativeName,
            phone: phone || undefined,
            company: company || undefined,
            office_address: officeAddress,
            tagline: tagline || undefined,
            specialty_regions: selectedRegions.length > 0 ? selectedRegions : undefined,
            specialty_assets: selectedAssets.length > 0 ? selectedAssets : undefined,
            bio: json.bio, // 새로 생성된 바이오 반영
            license_number: licenseNumber || undefined,
            office_reg_number: officeRegNumber || undefined,
            association: association || undefined,
            career_start_year: careerStartYear ? Number(careerStartYear) : undefined,
            total_deal_count_self: totalDealCount ? Number(totalDealCount) : undefined,
            deal_size_range: dealSizeRange || undefined,
            deal_specialty: dealSpecialty.length > 0 ? dealSpecialty : undefined,
            buyer_types: buyerTypes.length > 0 ? buyerTypes : undefined,
            preferred_price_range: preferredPriceRange || undefined,
            fee_policy: feePolicy || undefined,
            consult_methods: consultMethods.length > 0 ? consultMethods : undefined,
            response_time_hours: responseTimeHours ? Number(responseTimeHours) : undefined,
            languages: languages.length > 0 ? languages : undefined,
            kakao_channel: kakaoChannel || undefined,
            naver_blog_url: naverBlogUrl || undefined,
            youtube_url: youtubeUrl || undefined,
            linkedin_url: linkedinUrl || undefined,
            avatar_url: avatarUrl || undefined,
            is_public: isPublic,
          }),
        });
        if (!autoSaveRes.ok) {
          console.warn('[profile] AI bio auto-save failed:', autoSaveRes.status);
        }
        setSaved(true);
        setTimeout(() => setSaved(false), 3000);
      }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setGeneratingBio(false);
    }
  };

  /* ─── Public profile toggle ─── */

  const handleTogglePublic = async () => {
    const nextPublic = !isPublic;
    setIsPublic(nextPublic);
    setTogglingPublic(true);
    setError(null);
    try {
      const res = await fetch('/api/broker/profile', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${await getToken()}`,
        },
        body: JSON.stringify({ is_public: nextPublic }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(
          typeof errBody?.error === 'string'
            ? errBody.error
            : '공개 프로필 설정 저장에 실패했습니다.',
        );
      }
      await fetchProfile();
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (e: unknown) {
      setIsPublic(!nextPublic);
      setError(e instanceof Error ? e.message : '공개 프로필 설정 저장에 실패했습니다.');
    } finally {
      setTogglingPublic(false);
    }
  };

  /* ─── Tag toggle helper ─── */

  const toggleTag = (list: string[], setList: (v: string[]) => void, item: string) => {
    setList(list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  };

  /* ─── Tag chip renderer ─── */

  const renderChips = (
    options: string[],
    selected: string[],
    setSelected: (v: string[]) => void,
    idPrefix: string,
  ) => (
    <div className="flex flex-wrap gap-2">
      {options.map((item) => (
        <button
          key={item}
          type="button"
          onClick={() => toggleTag(selected, setSelected, item)}
          className={`px-3.5 py-2 min-h-[44px] rounded-xl text-sm font-bold border transition-all ${
            selected.includes(item)
              ? 'bg-primary/15 text-primary border-primary/50 shadow-xs'
              : 'bg-background text-muted-foreground border-border hover:border-primary/30'
          }`}
          id={`${idPrefix}-${item}`}
        >
          {selected.includes(item) ? `✓ ${item}` : item}
        </button>
      ))}
    </div>
  );

  /* ─── Render (always paint shell immediately so LCP & CLS stay well within budget) ─── */

  const previewSlug = (brokerSlug && brokerSlug.trim()) || profile?.id || '';

  return (<>
    <main className="flex flex-col items-center min-h-screen bg-[#F5F5F7] text-slate-900 px-4 py-8 pb-24">
      <div className="w-full max-w-2xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div className="space-y-1">
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight">내 프로필 · 중개사무소 설정</h1>
            <p className="text-base text-muted-foreground font-medium">
              {loading ? '저장된 중개사무소 정보를 불러오는 중입니다...' : (
                <>
                  로그인 계정: {profile?.email}
                  {profile?.broker?.is_verified && (
                    <span className="ml-2 inline-flex items-center rounded-full bg-success/10 text-success border border-success/20 px-2.5 py-0.5 text-sm font-bold">
                      ✓ 공인중개사 인증됨
                    </span>
                  )}
                </>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleSave}
              disabled={loading || saving}
              className="bg-primary hover:bg-primary/90 active:scale-[0.98] active:translate-y-[1px] active:brightness-95 text-primary-foreground font-extrabold rounded-xl px-5 py-3 min-h-[46px] text-base shadow-sm transition-all disabled:opacity-60 cursor-pointer"
              data-testid="save-profile-top-btn"
            >
              {saving ? '저장 중...' : '💾 변경사항 저장'}
            </button>
          </div>
        </div>

        {/* 공인중개사법 제18조의2 필수 표기 5항목 점검 배너 */}
        <section
          data-testid="statutory-disclosure-check-banner"
          className={`rounded-2xl border-2 p-5 space-y-3 shadow-xs ${
            loading
              ? 'border-border bg-muted/30'
              : statutoryCheck.completeness.isComplete
                ? 'border-emerald-500/40 bg-emerald-500/10'
                : 'border-amber-500/50 bg-amber-500/10'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-extrabold text-foreground">
                공인중개사법 제18조의2 필수 표기 5항목 점검
              </h2>
              <p className="text-sm text-muted-foreground mt-0.5">
                딜카드·모바일 IM·뉴스레터 등 온라인 중개대상물 안내 시 법정 의무 표기 항목입니다.
              </p>
            </div>
            <span
              className={`px-3 py-1 rounded-full text-sm font-extrabold ${
                loading
                  ? 'bg-muted text-muted-foreground'
                  : statutoryCheck.completeness.isComplete
                    ? 'bg-emerald-600 text-white'
                    : 'bg-amber-500 text-slate-950'
              }`}
            >
              {loading
                ? '확인 중...'
                : `${statutoryCheck.completeness.filledCount} / ${statutoryCheck.completeness.totalCount} 완료`}
            </span>
          </div>
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
            {statutoryCheck.completeness.items.map((item) => (
              <li
                key={item.key}
                data-testid={`statutory-item-${item.key}`}
                data-filled={item.filled ? 'true' : 'false'}
                className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5"
              >
                <span className="font-bold text-foreground">{item.label}</span>
                <span
                  className={`text-sm font-extrabold shrink-0 ${
                    loading
                      ? 'text-muted-foreground'
                      : item.filled
                        ? 'text-emerald-600'
                        : 'text-amber-600'
                  }`}
                >
                  {loading ? '확인 중' : item.filled ? '✓ 입력됨' : '미입력'}
                </span>
              </li>
            ))}
          </ul>
          {!loading && !statutoryCheck.ok && (
            <p className="text-sm font-bold text-destructive">
              ⚠️ {statutoryCheck.message}
            </p>
          )}
        </section>

        <div className="flex justify-start">
          <Link
            href={returnToHref}
            data-testid="profile-return-link"
            className="inline-flex min-h-[48px] items-center justify-center rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-4 py-2.5 text-sm font-bold text-slate-800 transition-colors"
          >
            {returnToHref !== '/broker' ? '작업하던 화면으로 돌아가기 →' : '4대 업무 홈으로 →'}
          </Link>
        </div>

        <fieldset disabled={loading} className="w-full min-w-0 border-0 p-0 m-0 space-y-6 disabled:opacity-75 transition-opacity">

        {/* 60대 중개인 친화 안내 배너: 미완료 시에는 입력칸이 첫 화면에 바로 보이도록 접어둔다 */}
        <details
          data-testid="profile-where-it-shows-banner"
          open={statutoryCheck.completeness.isComplete}
          className="rounded-2xl border border-amber-300/70 bg-amber-50/40"
        >
          <summary className="cursor-pointer list-none px-4 py-3 text-sm font-extrabold text-amber-950 flex items-center justify-between min-h-[44px]">
            <span>🏛️ 중개사무소 정보 인쇄 위치 및 명함 등록 안내</span>
            <span className="text-xs font-bold text-amber-800">펼치기 / 접기</span>
          </summary>
          <div className="px-2 pb-2">
            <FieldCoachBanner
              headline="인쇄·표시 위치 안내"
              guidance={
                <ul className="space-y-1 text-sm text-slate-800 leading-relaxed">
                  <li>• <strong>PPTX Slide 01 표지 &amp; Slide 10 문의/유의사항</strong>: 대표자 성함, 소재지, 직통 연락처, 상호, 개설등록번호 자동 인쇄</li>
                  <li>• <strong>카카오톡 딜카드 하단 명함 &amp; 고객 소식지 하단</strong>: 법정 5대 중개사무소 표시정보와 직통 전화 연결 배지로 표시</li>
                  <li>• 한 번만 정확히 등록해 두시면 모든 제안서와 고객용 화면에 법정 표시 규격으로 자동 반영됩니다.</li>
                </ul>
              }
              sampleText="[표준 공인중개사무소 프로필 작성 가이드]&#10;상호: 양평 삼성 공인중개사사무소 (대표자: 김중개)&#10;소재지: 서울특별시 영등포구 양평로 00길 00, 1층&#10;직통전화: 본인 휴대폰 또는 사무실 대표번호&#10;개설등록번호: 개설등록증에 기재된 실제 등록번호 입력 (샘플 번호 저장 불가)"
              sampleButtonLabel="✨ 한줄 소개 문구 예시 채우기"
              onApplySample={() => {
                if (!tagline) setTagline("강남·서초 꼬마빌딩 및 사옥 전문 20년 베테랑 중개");
              }}
              mistakeWarning="개설등록번호나 직통 연락처 오타가 나면 제안서를 받은 고객이 전화를 걸지 못하거나 공인중개사법상 표시광고 위반 소지가 생길 수 있으니, 등록증상의 번호와 정확히 일치하는지 한 번 더 확인해 주세요."
              variant="amber"
            />
          </div>
        </details>

        {/* Error / Success */}
        {error && (
          <div className="p-4 bg-destructive/10 border border-destructive/30 rounded-xl text-base font-semibold text-destructive">
            {error}
          </div>
        )}
        {saved && (
          <div className="p-4 bg-success/10 border border-success/30 rounded-xl text-base font-bold text-success">
            ✓ 내 프로필과 중개사무소 정보가 저장되었습니다.
          </div>
        )}

        {/* ─── Section 1: 법정 필수 5항목 + 기본 명함 정보 ─── */}
        <section className="space-y-5 rounded-2xl border-2 border-amber-500/40 bg-card p-6 shadow-sm">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-300 text-amber-800 text-sm font-extrabold">
                가장 중요 · 법정 필수 5항목
              </span>
              <h2 className={sectionTitleClass}>기본 명함 및 중개사무소 필수 정보</h2>
            </div>
            <p className="text-sm text-muted-foreground">
              딜카드, PPTX 제안서(IM) 표지, 고객 소식지에 대표님의 명함 및 법정 표시사항으로 바로 인쇄되는 항목입니다.
            </p>
          </div>

          <div className="space-y-1.5 mt-2">
            <div className="flex items-center justify-between">
              <label htmlFor="profile-display-name" className="block text-base font-bold">
                담당자 성함 (직함 포함 가능) <span className="text-rose-500">*</span>
              </label>
              <SeniorTermTooltip termKey="대표자 성함 인쇄 위치" />
            </div>
            <input
              type="text"
              value={displayName}
              onChange={(e) => {
                const nextName = e.target.value;
                setDisplayName(nextName);
                if (isSelfRepresentative) {
                  setRepresentativeName(nextName);
                }
                if (statutoryFieldError?.field === 'display_name') setStatutoryFieldError(null);
              }}
              className={inputClass}
              placeholder="예: 김중개"
              id="profile-display-name"
            />
            {statutoryFieldError?.field === 'display_name' && (
              <p data-testid="statutory-field-error" className="text-sm font-bold text-destructive">
                {statutoryFieldError.message}
              </p>
            )}
            <p className="text-sm text-muted-foreground">
              제안서(IM) 표지 하단과 카카오톡 명함에 표시될 성함입니다.
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <label htmlFor="profile-representative-name" className="block text-base font-bold">
                개업공인중개사(대표자) 성명 <span className="text-rose-500">*</span>
              </label>
              <label className="inline-flex min-h-[44px] items-center gap-2 cursor-pointer select-none px-2 py-1 rounded-lg hover:bg-muted/60">
                <input
                  type="checkbox"
                  data-testid="profile-self-rep-checkbox"
                  checked={isSelfRepresentative}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setIsSelfRepresentative(checked);
                    if (checked) {
                      if (displayName.trim()) setRepresentativeName(displayName.trim());
                    } else if (representativeName.trim() === displayName.trim()) {
                      setRepresentativeName('');
                    }
                    if (statutoryFieldError?.field === 'representative_name') setStatutoryFieldError(null);
                  }}
                  className="w-4 h-4 rounded border-slate-400 accent-primary"
                />
                <span className="text-sm font-semibold text-foreground">본인이 대표 공인중개사입니다</span>
              </label>
            </div>
            <input
              type="text"
              value={representativeName}
              onChange={(e) => {
                const nextRep = e.target.value;
                setRepresentativeName(nextRep);
                setIsSelfRepresentative(Boolean(displayName.trim() && nextRep.trim() === displayName.trim()));
                if (statutoryFieldError?.field === 'representative_name') setStatutoryFieldError(null);
              }}
              className={inputClass}
              placeholder="예: 김중개"
              id="profile-representative-name"
            />
            {statutoryFieldError?.field === 'representative_name' && (
              <p data-testid="statutory-field-error" className="text-sm font-bold text-destructive">
                {statutoryFieldError.message}
              </p>
            )}
            <p className="text-sm text-muted-foreground">
              본인이 대표 공인중개사인 경우 위 체크박스를 켜거나 성함을 동일하게 유지하시면 됩니다.
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="profile-phone" className="block text-base font-bold">
                휴대폰 또는 사무실 전화번호 <span className="text-rose-500">*</span>
              </label>
              <SeniorTermTooltip termKey="직통 연락처 인쇄 위치" />
            </div>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(formatKrPhoneInput(e.target.value))}
              className={inputClass}
              placeholder="예: 010-1234-5678"
              id="profile-phone"
            />
            <p className="text-sm text-muted-foreground">
              고객이 딜카드나 제안서에서 [전화 문의하기] 버튼을 누르면 이 번호로 바로 연결됩니다.
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="profile-company" className="block text-base font-bold">
                중개사무소 상호 (회사명) <span className="text-rose-500">*</span>
              </label>
              <SeniorTermTooltip termKey="중개법인 상호 인쇄 위치" />
            </div>
            <textarea
              rows={2}
              value={company}
              onChange={(e) => setCompany(e.target.value.replace(/[\r\n]+/g, ' '))}
              className={`${inputClass} resize-none leading-snug`}
              placeholder="예: 양평 삼성 공인중개사사무소"
              id="profile-company"
            />
            <p className="text-sm text-muted-foreground">
              PPTX 투자설명서(IM) 첫 장 표지와 매수자용 웹 화면 상단에 인쇄됩니다.
            </p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="profile-office-address" className="block text-base font-bold">
              중개사무소 소재지 (도로명 주소) <span className="text-rose-500">*</span>
            </label>
            <textarea
              rows={2}
              value={officeAddress}
              onChange={(e) => setOfficeAddress(e.target.value.replace(/[\r\n]+/g, ' '))}
              className={`${inputClass} resize-none leading-snug`}
              placeholder="예: 서울특별시 강남구 테헤란로 152, 3층"
              id="profile-office-address"
            />
            <p className="text-sm text-muted-foreground">
              공인중개사법 제18조의2에 따라 딜카드·IM·뉴스레터 하단에 중개사무소 소재지로 표시됩니다. (매물의 지번은 비공개로 안전하게 보호됩니다.)
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="profile-office-reg-number" className="block text-base font-bold">
                중개사무소 개설등록번호 <span className="text-rose-500">*</span>
              </label>
              <SeniorTermTooltip termKey="개설등록번호 인쇄 위치" />
            </div>
            <input
              type="text"
              value={officeRegNumber}
              onChange={(e) => {
                setOfficeRegNumber(e.target.value);
                if (statutoryFieldError?.field === 'office_reg_number') setStatutoryFieldError(null);
              }}
              className={inputClass}
              placeholder="예: 11560-2024-00088"
              id="profile-office-reg-number"
            />
            {statutoryFieldError?.field === 'office_reg_number' && (
              <p data-testid="statutory-field-error" className="text-sm font-bold text-destructive">
                {statutoryFieldError.message}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-5 py-2 p-4 rounded-xl bg-muted/40 border border-border">
            <div className="relative w-24 h-24 rounded-full bg-muted border-2 border-border overflow-hidden flex-shrink-0 group">
              {avatarUrl ? (
                <img src={avatarUrl} alt="Profile" className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-muted-foreground text-4xl">
                  👤
                </div>
              )}
            </div>
            <div className="flex-1 min-w-[200px] space-y-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                <p className="text-base font-bold text-foreground">대표님 인물 사진 또는 사무소 로고 (선택)</p>
                <SeniorTermTooltip termKey="프로필 사진 인쇄 위치" />
              </div>
              <p className="text-sm text-muted-foreground">
                밝게 웃으시는 정장 사진이나 사무소 로고를 등록하시면 고객 소식지와 모바일 명함 상단에 표시됩니다.
              </p>
              <div>
                <label className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-primary/10 hover:bg-primary/20 text-primary border border-primary/30 text-sm font-extrabold cursor-pointer transition-colors">
                  <span>📷 내 컴퓨터/폰에서 사진 선택하기</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;

                      const formData = new FormData();
                      formData.append("file", file);
                      setVibeStatus('uploading');

                      try {
                        const res = await fetch("/api/broker/profile/avatar", {
                          method: "POST",
                          body: formData,
                        });
                        const data = await res.json();
                        if (data.url) {
                          setAvatarUrl(data.url);
                          setVibeStatus('done');
                        } else {
                          throw new Error(data.error || "업로드 실패");
                        }
                      } catch (err: any) {
                        setError(err.message);
                        setVibeStatus(null);
                      }
                    }}
                  />
                </label>
              </div>
              {vibeStatus === 'uploading' && (
                <p className="text-sm text-blue-500 font-semibold animate-pulse">📤 사진을 올리고 있습니다...</p>
              )}
              {vibeStatus === 'done' && (
                <p className="text-sm text-emerald-500 font-bold">✅ 사진 등록 완료! 아래 [필수 5항목 저장] 버튼을 꼭 눌러주세요.</p>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="profile-tagline" className="block text-base font-bold">
              명함 한줄 소개 문구 (선택 · 카카오톡 공유 제목)
            </label>
            <textarea
              rows={2}
              value={tagline}
              onChange={(e) => setTagline(e.target.value.replace(/[\r\n]+/g, ' '))}
              className={`${inputClass} resize-none leading-snug`}
              placeholder="예: 강남·서초 꼬마빌딩 전문 중개"
              id="profile-tagline"
            />
            <p className="text-sm text-muted-foreground mt-1">
              카카오톡으로 명함이나 소식지를 보낼 때 성함 옆에 따라붙는 한줄 소개글입니다.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-border">
            <button
              type="button"
              onClick={handleSave}
              disabled={loading || saving}
              data-testid="save-statutory-section-btn"
              className="flex-1 sm:flex-none bg-primary hover:bg-primary/90 text-primary-foreground font-extrabold rounded-xl px-6 py-3 min-h-[48px] text-base shadow-sm transition-all disabled:opacity-60 cursor-pointer"
            >
              {saving ? '저장 중...' : '💾 필수 5항목 저장'}
            </button>
          </div>
        </section>

        {/* ─── 선택 입력 항목 접기/펼치기 바 ─── */}
        <div
          id="profile-optional-toggle-bar"
          style={{ overflowAnchor: 'none' }}
          className="scroll-mt-20 flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-3.5 shadow-2xs"
        >
          <div>
            <p className="text-base font-extrabold text-slate-900">
              선택 입력 항목 (경력 · 전문지역 · 공개 프로필)
            </p>
            <p className="text-sm text-slate-600">
              핵심 4대 메뉴 사용에는 필수가 아니며 필요하실 때 천천히 채우셔도 됩니다.
            </p>
          </div>
          <button
            type="button"
            data-testid="profile-optional-sections-toggle"
            aria-expanded={showOptionalSections}
            onClick={() => {
              setShowOptionalSections((prev) => {
                const next = !prev;
                if (next && typeof window !== 'undefined') {
                  window.requestAnimationFrame(() => {
                    const bar = document.getElementById('profile-optional-toggle-bar');
                    bar?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
                  });
                }
                return next;
              });
            }}
            className="shrink-0 inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 px-4 py-2 text-sm font-extrabold text-slate-800 transition-colors cursor-pointer"
          >
            {showOptionalSections ? '선택 항목 접기 ▲' : '선택 항목 펼치기 ▼'}
          </button>
        </div>

        {showOptionalSections && (<div style={{ overflowAnchor: 'none' }} className="space-y-6">
        {/* ─── 공개 중개사 프로필 노출 (is_public) 설정 ─── */}
        <section
          data-testid="broker-public-profile-section"
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 flex-1 min-w-[220px]">
              <h2 className="text-lg font-extrabold text-slate-900 tracking-tight">
                공개 중개사 프로필 노출
              </h2>
              <p className="text-sm text-slate-700 leading-relaxed">
                활성화하면 허브·통합 검색·공개 명함 페이지에 대표님의 전문 권역과 공개 딜카드 실적이 노출됩니다.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={isPublic}
              aria-label="공개 중개사 프로필 노출"
              data-testid="broker-public-profile-toggle"
              disabled={loading || saving || togglingPublic}
              onClick={handleTogglePublic}
              className={`inline-flex min-h-[48px] min-w-[140px] items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-sm font-extrabold transition-colors cursor-pointer disabled:opacity-60 ${
                isPublic
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                  : 'border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span>{isPublic ? '공개 중' : '비공개'}</span>
              <span
                aria-hidden="true"
                className={`inline-flex h-6 w-11 items-center rounded-full p-0.5 transition-colors ${
                  isPublic ? 'bg-emerald-600 justify-end' : 'bg-slate-300 justify-start'
                }`}
              >
                <span className="h-5 w-5 rounded-full bg-white shadow-xs" />
              </span>
            </button>
          </div>

          {isPublic && previewSlug ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-slate-50 px-4 py-3">
              <p className="text-sm font-medium text-slate-700">
                현재 공개 주소: <span className="font-mono font-bold text-slate-900">/broker-profile/{previewSlug}</span>
              </p>
              <Link
                href={`/broker-profile/${encodeURIComponent(previewSlug)}`}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="broker-public-profile-preview-link"
                className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl bg-blue-700 hover:bg-blue-800 px-4 py-2.5 text-sm font-bold text-white transition-colors"
              >
                공개 프로필 미리보기 ↗
              </Link>
            </div>
          ) : (
            <p className="text-sm text-slate-600">
              비공개 상태에서는 외부 검색 및 공개 프로필 주소로 접근할 수 없습니다.
            </p>
          )}
        </section>

        {/* ─── Section 7: 프로필 완성도 게이지 ─── */}
        <section className={sectionClass}>
          <div className="flex items-center justify-between">
            <div>
              <h2 className={sectionTitleClass}>프로필 신뢰도 완성 점수</h2>
              <p className="text-sm text-muted-foreground mt-0.5">
                70% 이상 채우시면 고객에게 보여지는 명함과 소식지의 신뢰도가 크게 높아집니다.
              </p>
            </div>
            <span className={`text-2xl font-black ${completenessTextColor}`}>
              {completeness}%
            </span>
          </div>
          <div className="w-full bg-muted rounded-full h-3.5 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${completenessColor}`}
              style={{ width: `${completeness}%` }}
            />
          </div>
          <div className="text-sm text-muted-foreground space-y-0.5 pt-1">
            <p>• 필수 기본정보(이름 +5% · 연락처 +5% · 사진 +10%) · 자격증번호(+15%) · 개업연도(+10%)</p>
            <p>• 전문지역 3곳 이상(+10%) · 전문자산 2개 이상(+10%) · 거래실적(+15%) · 거래금액대(+10%) · 자기소개 100자+(+10%)</p>
          </div>
        </section>

        {/* ─── Section 2: 자격/등록 정보 ─── */}
        <section className={sectionClass}>
          <div className="space-y-1">
            <h2 className={sectionTitleClass}>공인중개사 자격 및 개업 경력 (선택)</h2>
            <p className="text-sm text-muted-foreground">
              자격증 번호와 경력을 입력해 두시면 법인·자산가 고객이 제안서를 열람할 때 신뢰도가 더욱 높아집니다.
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="profile-license-number" className="block text-base font-bold">공인중개사 자격증 번호</label>
              <SeniorTermTooltip termKey="공인중개사 자격증 번호" />
            </div>
            <input
              type="text"
              value={licenseNumber}
              onChange={(e) => {
                setLicenseNumber(e.target.value);
                if (statutoryFieldError?.field === 'license_number') setStatutoryFieldError(null);
              }}
              className={inputClass}
              placeholder="예: 2024-123456"
              id="profile-license-number"
            />
            {statutoryFieldError?.field === 'license_number' && (
              <p data-testid="statutory-field-error" className="text-sm font-bold text-destructive">
                {statutoryFieldError.message}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="profile-association" className="block text-base font-bold">소속 협회</label>
            <select
              value={association}
              onChange={(e) => setAssociation(e.target.value)}
              className={selectClass}
              id="profile-association"
            >
              <option value="">협회 선택 (선택사항)</option>
              {ASSOCIATIONS.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="profile-career-start-year" className="block text-base font-bold">부동산 중개 시작 연도 (개업 연도)</label>
            <div className="flex items-center gap-3">
              <input
                type="number"
                value={careerStartYear}
                onChange={(e) => setCareerStartYear(e.target.value ? Number(e.target.value) : '')}
                className={inputClass}
                placeholder="예: 2006 (숫자 4자리)"
                min={1970}
                max={new Date().getFullYear()}
                id="profile-career-start-year"
              />
              {careerYears !== null && (
                <span className="text-base text-primary font-extrabold whitespace-nowrap px-3 py-2 rounded-xl bg-primary/10">
                  경력 {careerYears}년차
                </span>
              )}
            </div>
            <p className="text-sm text-muted-foreground">
              시작 연도를 입력하시면 &apos;경력 O년차&apos;가 자동으로 계산되어 프로필에 표시됩니다.
            </p>
          </div>
        </section>

        {/* ─── Existing: 전문 지역 ─── */}
        <section className={sectionClass}>
          <div>
            <h2 className={sectionTitleClass}>주로 활동하시는 전문 지역 (3곳 이상 선택 권장)</h2>
            <p className="text-sm text-muted-foreground mt-1">
              해당하는 지역 버튼을 마우스로 클릭해 주세요. 한 번 더 누르면 선택이 해제됩니다.
            </p>
          </div>
          {renderChips(SPECIALTY_REGIONS, selectedRegions, setSelectedRegions, 'region')}
        </section>

        {/* ─── Existing: 전문 자산 유형 ─── */}
        <section className={sectionClass}>
          <div>
            <h2 className={sectionTitleClass}>주로 취급하시는 건물·자산 종류 (2개 이상 선택 권장)</h2>
            <p className="text-sm text-muted-foreground mt-1">
              꼬마빌딩, 근린상가, 오피스빌딩 등 주로 중개하시는 물건 종류를 눌러 선택해 주세요.
            </p>
          </div>
          {renderChips(SPECIALTY_ASSETS, selectedAssets, setSelectedAssets, 'asset')}
        </section>

        {/* ─── Section 3: 거래 실적 ─── */}
        <section className={sectionClass}>
          <div className="space-y-1">
            <h2 className={sectionTitleClass}>누적 거래 경험 및 주요 고객층</h2>
            <p className="text-sm text-muted-foreground">
              대략적인 누적 중개 건수와 주요 금액대를 선택해 두시면 AI 자기소개 작성 시 큰 도움이 됩니다.
            </p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="profile-total-deal-count" className="block text-base font-bold">누적 매매·임대 중개 건수 (어림숫자 가능)</label>
            <input
              type="number"
              value={totalDealCount}
              onChange={(e) => setTotalDealCount(e.target.value ? Number(e.target.value) : '')}
              className={inputClass}
              placeholder="예: 120"
              min={0}
              id="profile-total-deal-count"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="profile-deal-size-range" className="block text-base font-bold">주로 중개하시는 매물 금액대</label>
            <select
              value={dealSizeRange}
              onChange={(e) => setDealSizeRange(e.target.value)}
              className={selectClass}
              id="profile-deal-size-range"
            >
              <option value="">금액대 선택</option>
              {DEAL_SIZE_RANGES.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-base font-bold">주로 다루시는 거래 목적 (복수 선택 가능)</label>
            {renderChips(DEAL_SPECIALTIES, dealSpecialty, setDealSpecialty, 'deal-spec')}
          </div>

          <div className="space-y-1.5">
            <label className="block text-base font-bold">주로 상담하시는 매수 고객층 (복수 선택 가능)</label>
            {renderChips(BUYER_TYPES, buyerTypes, setBuyerTypes, 'buyer-type')}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="profile-preferred-price-range" className="block text-base font-bold">가장 자신 있는 주력 매물 규모</label>
            <select
              value={preferredPriceRange}
              onChange={(e) => setPreferredPriceRange(e.target.value)}
              className={selectClass}
              id="profile-preferred-price-range"
            >
              <option value="">선택하세요</option>
              {DEAL_SIZE_RANGES.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </div>
        </section>

        {/* ─── Section 4: 서비스 정책 ─── */}
        <section className={sectionClass}>
          <div className="space-y-1">
            <h2 className={sectionTitleClass}>고객 상담 방식 및 수수료 안내</h2>
            <p className="text-sm text-muted-foreground">
              고객이 어떤 방법으로 연락하면 좋은지 안내하는 항목입니다.
            </p>
          </div>

          <div className="space-y-2">
            <label className="block text-base font-bold">중개보수(수수료) 안내 기준</label>
            <div className="flex flex-wrap gap-4">
              {(['법정수수료 준수', '별도 협의'] as const).map((option) => (
                <label key={option} className="flex items-center gap-2.5 cursor-pointer px-3.5 py-2.5 rounded-xl border border-border bg-background">
                  <input
                    type="radio"
                    name="fee-policy"
                    value={option}
                    checked={feePolicy === option}
                    onChange={(e) => setFeePolicy(e.target.value)}
                    className="accent-primary w-4 h-4"
                  />
                  <span className="text-base font-semibold">{option}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-base font-bold">선호하는 고객 상담 방식 (복수 선택 가능)</label>
            {renderChips(CONSULT_METHODS, consultMethods, setConsultMethods, 'consult')}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="profile-response-time" className="block text-base font-bold">문의 접수 시 평균 연락(응답) 시간</label>
            <select
              value={responseTimeHours}
              onChange={(e) => setResponseTimeHours(e.target.value ? Number(e.target.value) : '')}
              className={selectClass}
              id="profile-response-time"
            >
              <option value="">선택하세요</option>
              {RESPONSE_TIME_OPTIONS.map((h) => (
                <option key={h} value={h}>{h}시간 이내 연락</option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-base font-bold">상담 가능 언어</label>
            {renderChips(LANGUAGES, languages, setLanguages, 'lang')}
          </div>
        </section>

        {/* ─── Section 5: 소셜 링크 ─── */}
        <section className={sectionClass}>
          <div className="space-y-1">
            <h2 className={sectionTitleClass}>블로그 · 유튜브 · 카카오톡 채널 (선택사항)</h2>
            <p className="text-sm text-muted-foreground">
              운영하시는 네이버 블로그나 유튜브가 있으실 때만 적어주시면 됩니다. 없으시면 비워두셔도 전혀 지장 없습니다.
            </p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="profile-kakao-channel" className="block text-base font-bold">카카오톡 채널 아이디 (있으실 경우)</label>
            <input
              type="text"
              value={kakaoChannel}
              onChange={(e) => setKakaoChannel(e.target.value)}
              className={inputClass}
              placeholder="예: @credeal"
              id="profile-kakao-channel"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="profile-naver-blog" className="block text-base font-bold">네이버 블로그 주소 (있으실 경우)</label>
            <input
              type="url"
              value={naverBlogUrl}
              onChange={(e) => setNaverBlogUrl(e.target.value)}
              className={inputClass}
              placeholder="https://blog.naver.com/..."
              id="profile-naver-blog"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="profile-youtube" className="block text-base font-bold">유튜브 채널 주소 (있으실 경우)</label>
            <input
              type="url"
              value={youtubeUrl}
              onChange={(e) => setYoutubeUrl(e.target.value)}
              className={inputClass}
              placeholder="https://youtube.com/@..."
              id="profile-youtube"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="profile-linkedin" className="block text-base font-bold">기타 홈페이지 / 링크드인 주소 (선택)</label>
            <input
              type="url"
              value={linkedinUrl}
              onChange={(e) => setLinkedinUrl(e.target.value)}
              className={inputClass}
              placeholder="https://..."
              id="profile-linkedin"
            />
          </div>
        </section>

        {/* ─── Section 6: 자기소개 ─── */}
        <section className={sectionClass}>
          <div className="space-y-1">
            <h2 className={sectionTitleClass}>고객에게 전하는 인사말 (자기소개)</h2>
            <p className="text-sm text-muted-foreground">
              직접 쓰기 막막하시다면 위에서 선택하신 지역·경력을 바탕으로 아래 <strong>[✨ AI로 자기소개 자동 작성하기]</strong> 버튼을 눌러보세요!
            </p>
          </div>
          <textarea
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            rows={5}
            maxLength={1000}
            className={`${inputClass} resize-none leading-relaxed`}
            placeholder="중개 경력, 전문 분야, 건물주·매수인 고객께 전하고 싶은 인사말을 적어주세요."
            id="profile-bio"
          />
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={handleGenerateBio}
              disabled={generatingBio}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl text-sm font-extrabold border border-primary/40 text-primary bg-primary/10 hover:bg-primary/15 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
              id="generate-bio-btn"
            >
              {generatingBio ? (
                <>
                  <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                  AI가 대표님의 경력과 지역에 맞춰 인사말을 작성 중입니다...
                </>
              ) : (
                '✨ AI로 자기소개 자동 작성하기 (추천)'
              )}
            </button>
            <p className="text-sm font-medium text-muted-foreground">{bio.length} / 1,000자</p>
          </div>
        </section>

        {/* Save Button + 인접 법정 누락·오류 안내 (모바일 390px 스크롤 없이 즉시 확인) */}
        {(error || statutoryFieldError || (!loading && !statutoryCheck.completeness.isComplete)) && (
          <div
            role="alert"
            data-testid="save-profile-inline-notice"
            className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-bold text-amber-950 break-keep space-y-1"
          >
            {error && <p className="text-red-800">⚠️ {error}</p>}
            {statutoryFieldError && <p className="text-red-800">⚠️ {statutoryFieldError.message}</p>}
            {!loading && !statutoryCheck.completeness.isComplete && (
              <p>
                남은 필수 항목({statutoryCheck.completeness.filledCount}/{statutoryCheck.completeness.totalCount}):{" "}
                {statutoryCheck.completeness.missingLabels.join(", ")}
              </p>
            )}
          </div>
        )}
        <button
          type="button"
          onClick={handleSave}
          disabled={loading || saving}
          className="w-full bg-primary hover:bg-primary/90 active:scale-[0.985] active:translate-y-[1px] active:brightness-95 text-primary-foreground font-extrabold rounded-xl px-5 py-4 min-h-[56px] text-lg shadow-md transition-all disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
          id="save-profile-btn"
        >
          {saving ? '저장 중...' : '💾 내 프로필 · 사무소 정보 저장하기'}
        </button>
        </div>)}
        </fieldset>

        {/* Logout */}
        <form action={logout} className="mt-5">
          <button
            type="submit"
            className="w-full border border-border text-muted-foreground hover:text-foreground hover:border-foreground/30 active:scale-[0.985] active:translate-y-[1px] active:bg-slate-200/60 rounded-xl px-4 py-3.5 min-h-[48px] text-base font-semibold transition-all cursor-pointer"
            id="logout-btn"
          >
            로그아웃
          </button>
        </form>
      </div>
    </main>
  </>);
}

// Helper to get Supabase session token from cookie via client
async function getToken(): Promise<string> {
  try {
    const { createClient } = await import('@/lib/supabase/client');
    const supabase = createClient();
    const { data: { session } } = await supabase.auth.getSession();
    return session?.access_token ?? '';
  } catch {
    return '';
  }
}
