/**
 * Non-production test/golden fixture parcel lookup.
 * NEVER consulted in real production runtime (`isRealProductionRuntime()`).
 */
export interface KnownParcelInfo {
  pnu: string;
  lat: number;
  lng: number;
  jibunAddress: string;
  roadAddress: string;
  officialLandPriceWonSqm?: number;
  landAreaSqm?: number;
  gfaSqm?: number;
  zoning?: string;
  completionDate?: string;
  floorsAbove?: number;
  floorsBelow?: number;
  bcrPct?: number;
  farPct?: number;
  parkingSpaces?: number;
  elevators?: number;
  mainPurpose?: string;
}

export const TEST_PARCEL_FIXTURES: Array<{ match: RegExp; info: KnownParcelInfo }> = [
  {
    match: /(양화로\s*18안길\s*7\b|동교동\s*(?:147-8|168-4)\b)/,
    info: {
      pnu: '1144012100101680004',
      lat: 37.556847,
      lng: 126.925105,
      jibunAddress: '서울특별시 마포구 동교동 168-4',
      roadAddress: '서울특별시 마포구 양화로18안길 7',
      officialLandPriceWonSqm: 14200000,
      landAreaSqm: 137.2,
      gfaSqm: 426.11,
      zoning: '제2종일반주거지역',
      completionDate: '2019-06-21',
      floorsAbove: 4,
      floorsBelow: 1,
      bcrPct: 59.81,
      farPct: 189.69,
      parkingSpaces: 3,
      elevators: 0,
      mainPurpose: '제1·2종 근린생활시설',
    },
  },
  {
    match: /(동교동\s*189-6|와우산로37길\s*9)/,
    info: {
      pnu: '1144012100101890006',
      lat: 37.55597,
      lng: 126.930329,
      jibunAddress: '서울특별시 마포구 동교동 189-6',
      roadAddress: '서울특별시 마포구 와우산로37길 9',
      officialLandPriceWonSqm: 11670000,
      landAreaSqm: 137.2,
      gfaSqm: 426.11,
      zoning: '제2종일반주거지역',
      completionDate: '2019-05-30',
      floorsAbove: 4,
      floorsBelow: 2,
      bcrPct: 59.81,
      farPct: 189.69,
      parkingSpaces: 3,
      elevators: 0,
      mainPurpose: '제1·2종 근린생활시설',
    },
  },
  {
    match: /(서교동\s*395-166|양화로\s*78\b)/,
    info: {
      pnu: '1144012000103950166',
      lat: 37.551307,
      lng: 126.917087,
      jibunAddress: '서울특별시 마포구 서교동 395-166',
      roadAddress: '서울특별시 마포구 양화로 78',
    },
  },
  {
    match: /(심곡동\s*349-10|부천로39번길\s*8)/,
    info: {
      pnu: '4119210200103490010',
      lat: 37.48815,
      lng: 126.783174,
      jibunAddress: '경기도 부천시 원미구 심곡동 349-10',
      roadAddress: '경기도 부천시 원미구 부천로39번길 8',
      officialLandPriceWonSqm: 4818000,
      landAreaSqm: 535.6,
      gfaSqm: 2758.21,
      zoning: '일반상업지역',
      completionDate: '1998-11-17',
      floorsAbove: 7,
      floorsBelow: 1,
      bcrPct: 79.24,
      farPct: 445.24,
      parkingSpaces: 28,
      elevators: 2,
      mainPurpose: '제1·2종 근린생활시설',
    },
  },
  {
    match: /(심곡동\s*385\b|부천로3번길\s*48)/,
    info: {
      pnu: '4119210200103850000',
      lat: 37.485458,
      lng: 126.780122,
      jibunAddress: '경기도 부천시 원미구 심곡동 385',
      roadAddress: '경기도 부천시 원미구 부천로3번길 48',
      officialLandPriceWonSqm: 4503000,
      landAreaSqm: 380.0,
      gfaSqm: 1120.5,
      zoning: '일반상업지역',
      completionDate: '2002-04-15',
      floorsAbove: 4,
      floorsBelow: 1,
      mainPurpose: '제1·2종 근린생활시설',
    },
  },
  {
    match: /(역삼동\s*823-33|논현로85길\s*58)/,
    info: {
      pnu: '1168010100108230033',
      lat: 37.498063,
      lng: 127.033213,
      jibunAddress: '서울특별시 강남구 역삼동 823-33',
      roadAddress: '서울특별시 강남구 논현로85길 58',
      officialLandPriceWonSqm: 65340000,
      landAreaSqm: 1452.2,
      gfaSqm: 14256.64,
      zoning: '일반상업지역',
      completionDate: '1992-10-15',
      floorsAbove: 15,
      floorsBelow: 3,
      bcrPct: 47.78,
      farPct: 719.66,
      parkingSpaces: 55,
      elevators: 3,
      mainPurpose: '업무시설, 근린생활시설',
    },
  },
  {
    match: /(역삼동\s*648-23|테헤란로\s*123)/,
    info: {
      pnu: '1168010100106480023',
      lat: 37.499564,
      lng: 127.031509,
      jibunAddress: '서울특별시 강남구 역삼동 648-23 외 2필지',
      roadAddress: '서울특별시 강남구 테헤란로 123',
      officialLandPriceWonSqm: 65340000,
      landAreaSqm: 1452.2,
      gfaSqm: 14256.64,
      zoning: '일반상업지역',
      completionDate: '1985-06-13',
      floorsAbove: 15,
      floorsBelow: 3,
      bcrPct: 47.78,
      farPct: 719.66,
      parkingSpaces: 55,
      elevators: 3,
      mainPurpose: '업무시설, 근린생활시설',
    },
  },
  {
    match: /(당산동5가\s*11-47|영신로\s*259)/,
    info: {
      pnu: '1156011500100110047',
      lat: 37.530533,
      lng: 126.904339,
      jibunAddress: '서울특별시 영등포구 당산동5가 11-47',
      roadAddress: '서울특별시 영등포구 영신로 259',
      officialLandPriceWonSqm: 8950000,
    },
  },
  {
    match: /(당산동4가\s*93-1|국회대로\s*543)/,
    info: {
      pnu: '1156011400100930001',
      lat: 37.529296,
      lng: 126.895409,
      jibunAddress: '서울특별시 영등포구 당산동4가 93-1',
      roadAddress: '서울특별시 영등포구 국회대로 543',
      officialLandPriceWonSqm: 9820000,
    },
  },
  {
    match: /(서초동\s*1364-28|서운로6길\s*22)/,
    info: {
      pnu: '1165010800113640028',
      lat: 37.485665,
      lng: 127.030521,
      jibunAddress: '서울특별시 서초구 서초동 1364-28',
      roadAddress: '서울특별시 서초구 서운로6길 22',
      officialLandPriceWonSqm: 15800000,
    },
  },
  {
    match: /(대흥동\s*12-41|신촌로\s*160\b)/,
    info: {
      pnu: '1144010800100120041',
      lat: 37.5563,
      lng: 126.943235,
      jibunAddress: '서울특별시 마포구 대흥동 12-41',
      roadAddress: '서울특별시 마포구 신촌로 160',
      officialLandPriceWonSqm: 18200000,
      zoning: '일반상업지역',
    },
  },
  {
    match: /(신사동\s*590\b|논현로\s*816\b)/,
    info: {
      pnu: '1168010700105900000',
      lat: 37.521276,
      lng: 127.028455,
      jibunAddress: '서울특별시 강남구 신사동 590',
      roadAddress: '서울특별시 강남구 논현로 816',
      officialLandPriceWonSqm: 24500000,
    },
  },
  {
    match: /(보정동\s*1208-4|죽전로\s*57\b)/,
    info: {
      pnu: '4146311800112080004',
      lat: 37.320761,
      lng: 127.115111,
      jibunAddress: '경기도 용인시 기흥구 보정동 1208-4',
      roadAddress: '경기도 용인시 기흥구 죽전로 57',
      officialLandPriceWonSqm: 6420000,
    },
  },
  {
    match: /(보정동\s*1263\b|죽전로\s*20\b)/,
    info: {
      pnu: '4146311800112630000',
      lat: 37.32004,
      lng: 127.11083,
      jibunAddress: '경기도 용인시 기흥구 보정동 1263',
      roadAddress: '경기도 용인시 기흥구 죽전로 20',
      officialLandPriceWonSqm: 6420000,
    },
  },
  {
    match: /(보정동\s*1323-2|신촌로47번길\s*6)/,
    info: {
      pnu: '4146311800113230002',
      lat: 37.307908,
      lng: 127.110337,
      jibunAddress: '경기도 용인시 기흥구 보정동 1323-2',
      roadAddress: '경기도 용인시 기흥구 신촌로47번길 6',
      officialLandPriceWonSqm: 2790000,
      landAreaSqm: 440,
      gfaSqm: 1230.46,
      zoning: '제3종일반주거지역',
      completionDate: '2004-12-23',
      floorsAbove: 5,
      floorsBelow: 1,
      bcrPct: 49.91,
      farPct: 209.24,
      parkingSpaces: 7,
      elevators: 1,
      mainPurpose: '제1·2종 근린생활시설',
    },
  },
];
