/**
 * 示範數據（清楚標示 DEMO）— 非真實客戶
 * 主示範：StartFree Demo Trading Limited（法團）2025/26
 * 測試個案：Moon-HK（來自 HKICPA QP Module 14 Pilot Paper Answer 1(c)）
 */
(function (global) {
  'use strict';

  var DEMO_ACCOUNTS = [
    { code: '1000', name: '銀行存款', type: 'asset' },
    { code: '1100', name: '應收帳款', type: 'asset' },
    { code: '1200', name: '存貨', type: 'asset' },
    { code: '1500', name: '機器設備（成本）', type: 'asset' },
    { code: '1510', name: '累計折舊 — 機器設備', type: 'asset' },
    { code: '2000', name: '應付帳款', type: 'liability' },
    { code: '2100', name: '應計費用', type: 'liability' },
    { code: '2200', name: '銀行貸款', type: 'liability' },
    { code: '3000', name: '股本', type: 'equity' },
    { code: '3100', name: '保留溢利（期初）', type: 'equity' },
    { code: '4000', name: '營業額', type: 'revenue' },
    { code: '4100', name: '利息收入（銀行存款）', type: 'revenue' },
    { code: '4200', name: '出售固定資產收益', type: 'revenue' },
    { code: '5000', name: '銷貨成本', type: 'expense' },
    { code: '5100', name: '薪金', type: 'expense' },
    { code: '5200', name: '租金', type: 'expense' },
    { code: '5300', name: '會計折舊', type: 'expense' },
    { code: '5400', name: '罰款及罰息', type: 'expense' },
    { code: '5500', name: '娛樂開支（含私人部分）', type: 'expense' },
    { code: '5600', name: '認可慈善捐款（損益入帳）', type: 'expense' },
    { code: '5700', name: '其他營運開支', type: 'expense' },
    { code: '5800', name: '審計費用', type: 'expense' }
  ];

  /** 示範日記帳 — 簡化全年匯總分錄 */
  var DEMO_JOURNALS = [
    {
      date: '2025-04-01', ref: 'OB-01', memo: '【示範】期初結餘',
      lines: [
        { account: '1000', debit: 800000, credit: 0 },
        { account: '1100', debit: 350000, credit: 0 },
        { account: '1200', debit: 200000, credit: 0 },
        { account: '1500', debit: 500000, credit: 0 },
        { account: '1510', debit: 0, credit: 120000 },
        { account: '2000', debit: 0, credit: 180000 },
        { account: '2200', debit: 0, credit: 250000 },
        { account: '3000', debit: 0, credit: 500000 },
        { account: '3100', debit: 0, credit: 800000 }
      ]
    },
    {
      date: '2026-03-31', ref: 'YE-01', memo: '【示範】全年營業額及成本',
      lines: [
        { account: '1000', debit: 2800000, credit: 0 },
        { account: '1100', debit: 400000, credit: 0 },
        { account: '4000', debit: 0, credit: 3200000 },
        { account: '5000', debit: 1600000, credit: 0 },
        { account: '1200', debit: 0, credit: 800000 },
        { account: '1000', debit: 0, credit: 800000 }
      ]
    },
    {
      date: '2026-03-31', ref: 'YE-02', memo: '【示範】營運開支（已付）',
      lines: [
        { account: '5100', debit: 720000, credit: 0 },
        { account: '5200', debit: 240000, credit: 0 },
        { account: '5400', debit: 15000, credit: 0 },
        { account: '5500', debit: 48000, credit: 0 },
        { account: '5600', debit: 20000, credit: 0 },
        { account: '5700', debit: 95000, credit: 0 },
        { account: '1000', debit: 0, credit: 1138000 }
      ]
    },
    {
      date: '2026-03-31', ref: 'YE-03', memo: '【示範】會計折舊',
      lines: [
        { account: '5300', debit: 80000, credit: 0 },
        { account: '1510', debit: 0, credit: 80000 }
      ]
    },
    {
      date: '2026-03-31', ref: 'YE-04', memo: '【示範】豁免利得稅之銀行存款利息',
      lines: [
        { account: '1000', debit: 12000, credit: 0 },
        { account: '4100', debit: 0, credit: 12000 }
      ]
    },
    {
      date: '2026-03-31', ref: 'YE-05', memo: '【示範】出售舊電腦收益（帳面）',
      lines: [
        { account: '1000', debit: 8000, credit: 0 },
        { account: '4200', debit: 0, credit: 8000 }
      ]
    }
  ];

  /** 審計調整 — 與稅務調整分開 */
  var DEMO_AUDIT_ADJ = [
    {
      date: '2026-04-20', ref: 'AA-01', memo: '【示範·審計】補提審計費用應計',
      lines: [
        { account: '5800', debit: 45000, credit: 0 },
        { account: '2100', debit: 0, credit: 45000 }
      ]
    },
    {
      date: '2026-04-20', ref: 'AA-02', memo: '【示範·審計】多計應收 — 呆帳準備（簡化直接沖減）',
      lines: [
        { account: '5700', debit: 10000, credit: 0 },
        { account: '1100', debit: 0, credit: 10000 }
      ]
    }
  ];

  /**
   * 稅務調整（加回／扣減）— 建基於經審計溢利
   * 折舊免稅額為示範假設數字，非正式評稅結果。
   */
  var DEMO_TAX_ADJ = {
    yearKey: '2025/26',
    entityType: 'corporation',
    twoTier: true,
    connectedConfirmed: true,
    ignoreTwoTier: false,
    ignoreReduction: false,
    donations: 20000,
    addBacks: [
      { label: '會計折舊', amount: 80000, note: '帳面折舊不可扣稅；改以折舊免稅額扣除' },
      { label: '罰款及罰息', amount: 15000, note: '非為產生應評稅利潤而招致' },
      { label: '娛樂開支私人部分', amount: 18000, note: '示範：假設 48000 中有 18000 屬私人' }
    ],
    deductions: [
      { label: '折舊免稅額（機器／電腦池）', amount: 95000, note: '【示範】假設數；實際須按池別計算' },
      { label: '豁免利得稅之銀行存款利息', amount: 12000, note: '認可機構存款利息豁免（非財務機構）' },
      { label: '出售固定資產帳面收益', amount: 8000, note: '資本性質收益；另視乎結餘課稅／免稅額調整' }
    ]
  };

  var DEMO_COMPANY = {
    isDemo: true,
    name: 'StartFree Demo Trading Limited（示範公司）',
    brn: 'DEMO-12345678',
    fileNo: 'DEMO/12/34567890',
    address: '香港觀塘成業街示範工業大廈 8 樓',
    basisPeriod: '2025年4月1日至2026年3月31日',
    yearKey: '2025/26',
    entityType: 'corporation'
  };

  /**
   * QP M14 Pilot Paper — Moon-HK Answer 1(c)
   * 出處：https://www.hkicpa.org.hk/-/media/HKICPA-Website/New-HKICPA/Become-a-Hong-Kong-CPA/New-QP/Pilot-Paper-M11-M14/M14-Pilot-Paper.pdf
   * 試卷註明：Ignore two-tiered tax rate, provisional profits tax and reduction of tax.
   */
  var QP_MOON_HK = {
    source: 'HKICPA QP Module 14 Taxation Pilot Paper, Answer 1(c)',
    sourceUrl: 'https://www.hkicpa.org.hk/-/media/HKICPA-Website/New-HKICPA/Become-a-Hong-Kong-CPA/New-QP/Pilot-Paper-M11-M14/M14-Pilot-Paper.pdf',
    company: {
      isDemo: true,
      name: 'Moon-HK（QP M14 試卷示範）',
      basisPeriod: 'year ended 31 December 2019',
      yearKey: '2019/20',
      entityType: 'corporation'
    },
    taxInput: {
      yearKey: '2019/20',
      entityType: 'corporation',
      profitBeforeTax: 4000000,
      twoTier: false,
      connectedConfirmed: false,
      ignoreTwoTier: true,
      ignoreReduction: true,
      donations: 0,
      addBacks: [
        { label: 'Accounting depreciation', amount: 1000000, note: 'QP 試卷' },
        { label: 'Interest expense', amount: 50000, note: 'QP 試卷' },
        { label: 'Capital expenditure on mobile phone', amount: 5000, note: 'QP 試卷' }
      ],
      deductions: [
        { label: 'Depreciation allowances', amount: 589400, note: '20% pool + 30% pool；試卷計算' }
      ]
    },
    expected: {
      assessableProfits: 4465600,
      taxAt165: 736824
    }
  };

  global.ATSDemo = {
    DEMO_ACCOUNTS: DEMO_ACCOUNTS,
    DEMO_JOURNALS: DEMO_JOURNALS,
    DEMO_AUDIT_ADJ: DEMO_AUDIT_ADJ,
    DEMO_TAX_ADJ: DEMO_TAX_ADJ,
    DEMO_COMPANY: DEMO_COMPANY,
    QP_MOON_HK: QP_MOON_HK
  };
})(typeof window !== 'undefined' ? window : globalThis);
