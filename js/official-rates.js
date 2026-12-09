/**
 * 已核實稅率／參數（來源見 SOURCES）
 * 查核依據：/workspace/hk-tax-tool/site/official-data.js（查核日 2026-12-02）
 * 及稅務局利得稅頁 https://www.ird.gov.hk/chi/tax/bus_pft.htm
 * 本檔不可憑空改稅率；如與官方不一致，必須標明「無法核實」。
 */
(function (global) {
  'use strict';

  var SOURCES = {
    profitsTaxPage: {
      name: '稅務局：利得稅',
      url: 'https://www.ird.gov.hk/chi/tax/bus_pft.htm'
    },
    twoTierFaq: {
      name: '稅務局：利得稅兩級制常見問題',
      url: 'https://www.ird.gov.hk/chi/faq/2tr.htm'
    },
    pam61c: {
      name: '稅務局 PAM 61(c)《免稅額、扣除及稅率表》',
      url: 'https://www.ird.gov.hk/chi/pdf/pam61c.pdf'
    },
    ir957: {
      name: '稅務局 IR957 利得稅計算表',
      url: 'https://www.ird.gov.hk/eng/pdf/ir957e.pdf'
    },
    qpM14: {
      name: 'HKICPA QP Module 14 Taxation Pilot Paper',
      url: 'https://www.hkicpa.org.hk/-/media/HKICPA-Website/New-HKICPA/Become-a-Hong-Kong-CPA/New-QP/Pilot-Paper-M11-M14/M14-Pilot-Paper.pdf'
    },
    qpM14Alt: {
      name: 'HKICPA QP M14 Pilot Paper（ExamTeam 備份連結）',
      url: 'https://www.hkicpa.org.hk/-/media/Document/EandT/ExamTeam/Pilot-Paper/M14-Pilot-Paper-update160421.pdf'
    },
    localTool: {
      name: '本機香港稅務輔助工具 official-data.js',
      url: 'file:///workspace/hk-tax-tool/site/official-data.js',
      note: '公開頁 https://planechai.github.io/hk-tax-accountant-tool/'
    }
  };

  var YEARS = {
    '2025/26': {
      key: '2025/26',
      label: '2025/26 課稅年度',
      verified: true,
      profits: {
        threshold: 2000000,
        corporation: { firstRate: 0.0825, standardRate: 0.165 },
        unincorporated: { firstRate: 0.075, standardRate: 0.15 }
      },
      donations: { min: 100, rate: 0.35 },
      reduction: { rate: 1, cap: 3000, applies: true, label: '100% 稅款寬減，每宗個案上限 $3,000（2025/26）' },
      sourceIds: ['profitsTaxPage', 'twoTierFaq', 'pam61c', 'localTool']
    },
    '2019/20': {
      key: '2019/20',
      label: '2019/20 課稅年度（QP M14 試卷示範）',
      verified: true,
      note: '僅供 QP M14 Pilot Paper Moon-HK 計算核對；試卷要求忽略兩級制、暫繳稅及寬減。',
      profits: {
        threshold: 2000000,
        corporation: { firstRate: 0.0825, standardRate: 0.165 },
        unincorporated: { firstRate: 0.075, standardRate: 0.15 }
      },
      donations: { min: 100, rate: 0.35 },
      reduction: { rate: 0, cap: 0, applies: false, label: '試卷指定忽略寬減' },
      sourceIds: ['qpM14', 'qpM14Alt']
    }
  };

  function getYear(key) {
    return YEARS[key] || null;
  }

  global.ATSRates = { SOURCES: SOURCES, YEARS: YEARS, getYear: getYear };
})(typeof window !== 'undefined' ? window : globalThis);
