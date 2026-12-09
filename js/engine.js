/**
 * Accounting + Tax Computation Engine（試行版）
 * 會計調整與稅務調整分開；數字由前段自動帶到後段。
 */
(function (global) {
  'use strict';

  function n(v, fb) {
    var x = typeof v === 'number' ? v : parseFloat(v);
    if (!isFinite(x)) return typeof fb === 'number' ? fb : 0;
    return x;
  }
  function round2(v) { return Math.round((n(v) + Number.EPSILON) * 100) / 100; }
  function money(v) {
    return round2(v).toLocaleString('en-HK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  // —— Chart of accounts helpers ——
  var ACCOUNT_TYPES = {
    asset: '資產',
    liability: '負債',
    equity: '權益',
    revenue: '收入',
    expense: '開支'
  };

  function emptyBalances(accounts) {
    var bal = {};
    accounts.forEach(function (a) { bal[a.code] = 0; });
    return bal;
  }

  function postEntry(balances, entry) {
    entry.lines.forEach(function (line) {
      if (!(line.account in balances)) balances[line.account] = 0;
      balances[line.account] = round2(balances[line.account] + n(line.debit) - n(line.credit));
    });
    return balances;
  }

  function entryBalanced(entry) {
    var d = 0, c = 0;
    entry.lines.forEach(function (l) { d += n(l.debit); c += n(l.credit); });
    return Math.abs(round2(d) - round2(c)) < 0.005;
  }

  function applyEntries(accounts, entries) {
    var bal = emptyBalances(accounts);
    var ok = true;
    var errors = [];
    entries.forEach(function (e, i) {
      if (!entryBalanced(e)) {
        ok = false;
        errors.push('分錄 #' + (i + 1) + '（' + (e.ref || e.date) + '）借貸不平衡');
      }
      postEntry(bal, e);
    });
    return { balances: bal, balanced: ok, errors: errors };
  }

  function trialBalance(accounts, balances) {
    var rows = [];
    var totalDr = 0, totalCr = 0;
    accounts.forEach(function (a) {
      var b = round2(balances[a.code] || 0);
      if (Math.abs(b) < 0.005) return;
      var dr = 0, cr = 0;
      // Normal balance: asset/expense debit; liability/equity/revenue credit
      if (a.type === 'asset' || a.type === 'expense') {
        if (b >= 0) { dr = b; } else { cr = -b; }
      } else {
        if (b <= 0) { cr = -b; } else { dr = b; }
      }
      rows.push({ code: a.code, name: a.name, type: a.type, debit: dr, credit: cr, raw: b });
      totalDr += dr;
      totalCr += cr;
    });
    return {
      rows: rows,
      totalDebit: round2(totalDr),
      totalCredit: round2(totalCr),
      balanced: Math.abs(totalDr - totalCr) < 0.005
    };
  }

  function financialStatements(accounts, balances) {
    var revenue = 0, expense = 0;
    var assets = 0, liabilities = 0, equity = 0;
    var plRows = { revenue: [], expense: [] };
    var sofpRows = { asset: [], liability: [], equity: [] };

    accounts.forEach(function (a) {
      var b = round2(balances[a.code] || 0);
      if (a.type === 'revenue') {
        var rev = -b; // credit normal
        if (Math.abs(rev) >= 0.005) plRows.revenue.push({ code: a.code, name: a.name, amount: rev });
        revenue += rev;
      } else if (a.type === 'expense') {
        if (Math.abs(b) >= 0.005) plRows.expense.push({ code: a.code, name: a.name, amount: b });
        expense += b;
      } else if (a.type === 'asset') {
        if (Math.abs(b) >= 0.005) sofpRows.asset.push({ code: a.code, name: a.name, amount: b });
        assets += b;
      } else if (a.type === 'liability') {
        var liab = -b;
        if (Math.abs(liab) >= 0.005) sofpRows.liability.push({ code: a.code, name: a.name, amount: liab });
        liabilities += liab;
      } else if (a.type === 'equity') {
        var eq = -b;
        if (Math.abs(eq) >= 0.005) sofpRows.equity.push({ code: a.code, name: a.name, amount: eq });
        equity += eq;
      }
    });

    var profit = round2(revenue - expense);
    // Close P&L into equity for SOFP check
    var equityAfter = round2(equity + profit);
    var sofpBalanced = Math.abs(assets - (liabilities + equityAfter)) < 0.005;

    return {
      revenue: round2(revenue),
      expense: round2(expense),
      profitBeforeTax: profit,
      plRows: plRows,
      assets: round2(assets),
      liabilities: round2(liabilities),
      equity: round2(equity),
      equityAfterProfit: equityAfter,
      sofpRows: sofpRows,
      sofpBalanced: sofpBalanced
    };
  }

  /**
   * Apply audit adjustments (journal style) on top of book balances.
   * Audit adjustments are SEPARATE from tax adjustments.
   */
  function applyAuditAdjustments(accounts, bookBalances, auditEntries) {
    var bal = {};
    Object.keys(bookBalances).forEach(function (k) { bal[k] = bookBalances[k]; });
    var result = applyEntries(
      accounts,
      // re-post using copy: applyEntries starts from empty — so we post audit only onto copy
      []
    );
    // Manual: start from book, post audit
    bal = {};
    Object.keys(bookBalances).forEach(function (k) { bal[k] = bookBalances[k]; });
    var errors = [];
    var ok = true;
    auditEntries.forEach(function (e, i) {
      if (!entryBalanced(e)) {
        ok = false;
        errors.push('審計調整 #' + (i + 1) + ' 借貸不平衡');
      }
      postEntry(bal, e);
    });
    var tb = trialBalance(accounts, bal);
    var fs = financialStatements(accounts, bal);
    return { balances: bal, balanced: ok && tb.balanced, errors: errors, trialBalance: tb, statements: fs };
  }

  /**
   * Tax computation in QP / IR957 style:
   * Profit per audited accounts
   * + Non-deductible items
   * - Non-taxable income / allowable deductions / depreciation allowances
   * = Assessable profits
   * → Tax
   */
  function computeTax(input) {
    var year = global.ATSRates.getYear(input.yearKey);
    if (!year) throw new Error('不支援的課稅年度：' + input.yearKey);

    var entityType = input.entityType === 'unincorporated' ? 'unincorporated' : 'corporation';
    var rates = year.profits[entityType];
    var profit = round2(n(input.profitBeforeTax));

    var addItems = (input.addBacks || []).map(function (x) {
      return { label: x.label, amount: round2(n(x.amount)), note: x.note || '', auto: !!x.auto };
    });
    var deductItems = (input.deductions || []).map(function (x) {
      return { label: x.label, amount: round2(n(x.amount)), note: x.note || '' };
    });

    var addTotal = round2(addItems.reduce(function (s, x) { return s + x.amount; }, 0));
    var deductTotal = round2(deductItems.reduce(function (s, x) { return s + x.amount; }, 0));
    var assessableBeforeDonations = round2(profit + addTotal - deductTotal);

    var donationsRequested = round2(n(input.donations));
    var donationCap = round2(Math.max(0, assessableBeforeDonations) * n(year.donations.rate));
    var donationsAllowed = 0;
    if (donationsRequested >= n(year.donations.min)) {
      donationsAllowed = Math.min(donationsRequested, donationCap);
    }
    var assessable = round2(Math.max(0, assessableBeforeDonations - donationsAllowed));

    var threshold = n(year.profits.threshold);
    var first = Math.min(assessable, threshold);
    var remainder = Math.max(0, assessable - threshold);
    var twoTierTax = round2(first * n(rates.firstRate) + remainder * n(rates.standardRate));
    var flatTax = round2(assessable * n(rates.standardRate));

    var useTwoTier = !!input.twoTier && !!input.connectedConfirmed;
    var ignoreTwoTier = !!input.ignoreTwoTier; // QP exam note
    if (ignoreTwoTier) useTwoTier = false;

    var taxBeforeReduction = useTwoTier ? twoTierTax : flatTax;
    var reduction = 0;
    if (year.reduction && year.reduction.applies && !input.ignoreReduction) {
      reduction = Math.min(taxBeforeReduction * n(year.reduction.rate), n(year.reduction.cap));
    }
    var finalTax = round2(Math.max(0, taxBeforeReduction - reduction));

    var warnings = [];
    if (input.twoTier && !input.connectedConfirmed && !ignoreTwoTier) {
      warnings.push('已選兩級制但未確認有關連實體條件；暫按標準稅率計算。');
    }
    if (assessableBeforeDonations < 0) {
      warnings.push('計算結果為經調整虧損；本試行版稅款按 0 處理，虧損結轉未自動化。');
    }

    return {
      year: year,
      entityType: entityType,
      entityLabel: entityType === 'corporation' ? '法團' : '非法團業務',
      profitBeforeTax: profit,
      addItems: addItems,
      addTotal: addTotal,
      deductItems: deductItems,
      deductTotal: deductTotal,
      assessableBeforeDonations: assessableBeforeDonations,
      donationsRequested: donationsRequested,
      donationsAllowed: donationsAllowed,
      assessableProfits: assessable,
      rates: rates,
      threshold: threshold,
      useTwoTier: useTwoTier,
      ignoreTwoTier: ignoreTwoTier,
      twoTier: {
        first: first,
        remainder: remainder,
        firstRate: n(rates.firstRate),
        standardRate: n(rates.standardRate),
        tax: twoTierTax
      },
      flatTax: flatTax,
      taxBeforeReduction: taxBeforeReduction,
      reduction: reduction,
      finalTax: finalTax,
      warnings: warnings,
      format: 'QP / IR957 式利得稅計算'
    };
  }

  /**
   * Build tax return summary fields (not official BIR form).
   */
  function taxReturnFields(company, taxResult) {
    return {
      disclaimer: '工作底稿摘要，非正式稅務局報稅表格（BIR51/BIR52 等）。須由合資格會計師覆核。',
      businessName: company.name,
      brn: company.brn || '',
      yearOfAssessment: taxResult.year.key,
      basisPeriod: company.basisPeriod || '',
      entityType: taxResult.entityLabel,
      profitPerAccounts: taxResult.profitBeforeTax,
      assessableProfits: taxResult.assessableProfits,
      taxPayable: taxResult.finalTax,
      twoTierApplied: taxResult.useTwoTier,
      reduction: taxResult.reduction
    };
  }

  /**
   * Draft reply letter to IRD enquiry (template only).
   */
  function draftReplyLetter(company, taxResult, enquiry) {
    var e = enquiry || {};
    var lines = [];
    lines.push(company.name);
    lines.push(company.address || '（公司地址）');
    lines.push('');
    lines.push('日期：' + (e.letterDate || '____年__月__日'));
    lines.push('');
    lines.push('稅務局局長');
    lines.push('（經辦：' + (e.officer || '________') + '）');
    lines.push('檔案編號：' + (e.fileNo || company.fileNo || '________'));
    lines.push('');
    lines.push('敬啟者：');
    lines.push('');
    lines.push('主旨：' + (e.subject || ('有關 ' + taxResult.year.key + ' 課稅年度利得稅評稅之查詢')) );
    lines.push('');
    lines.push('多謝 貴局於 ' + (e.irdLetterDate || '____年__月__日') + ' 來函查詢。現就有關事項回覆如下：');
    lines.push('');
    lines.push('一、應評稅利潤');
    lines.push('本公司 ' + taxResult.year.key + ' 課稅年度之應評稅利潤為港幣 $' + money(taxResult.assessableProfits) + '，計算詳見夾附之利得稅計算表（工作底稿）。');
    lines.push('');
    lines.push('二、主要稅務調整');
    taxResult.addItems.forEach(function (x, i) {
      lines.push('（加回 ' + (i + 1) + '）' + x.label + '：$' + money(x.amount) + (x.note ? ' — ' + x.note : ''));
    });
    taxResult.deductItems.forEach(function (x, i) {
      lines.push('（扣減 ' + (i + 1) + '）' + x.label + '：$' + money(x.amount) + (x.note ? ' — ' + x.note : ''));
    });
    lines.push('');
    lines.push('三、稅款');
    lines.push('按' + (taxResult.useTwoTier ? '兩級制' : '標準稅率 ' + (taxResult.rates.standardRate * 100) + '%') + '計算，本年度利得稅（未計暫繳稅）為港幣 $' + money(taxResult.finalTax) + '。');
    if (e.extraPoints) {
      lines.push('');
      lines.push('四、其他');
      lines.push(e.extraPoints);
    }
    lines.push('');
    lines.push('如需進一步資料，請與敝公司聯絡。');
    lines.push('');
    lines.push('此致');
    lines.push('稅務局局長');
    lines.push('');
    lines.push(company.name);
    lines.push('');
    lines.push('________________');
    lines.push('（授權簽署人）');
    lines.push('');
    lines.push('——');
    lines.push('【免責】本信為系統自動產生之回覆信草稿，非正式法律／稅務意見，發送前必須由合資格會計師／稅務代表覆核及簽署。');
    return lines.join('\n');
  }


  // —— 資料入帳：分錄驗證（借貸不平衡不准入帳）——
  function validateEntry(entry, accounts) {
    var e = entry || {};
    var errors = [];
    var codes = null;
    if (Array.isArray(accounts)) {
      codes = {};
      accounts.forEach(function (a) { codes[a.code] = true; });
    }
    if (!e.date || !String(e.date).trim()) errors.push('請填日期。');

    var used = [];
    var d = 0, c = 0;
    (e.lines || []).forEach(function (l, i) {
      var rowNo = i + 1;
      var debitRaw = l.debit === '' || l.debit === null || typeof l.debit === 'undefined' ? 0 : Number(l.debit);
      var creditRaw = l.credit === '' || l.credit === null || typeof l.credit === 'undefined' ? 0 : Number(l.credit);
      if (!l.account && debitRaw === 0 && creditRaw === 0) return; // 空白行忽略
      if (!isFinite(debitRaw) || !isFinite(creditRaw)) {
        errors.push('第 ' + rowNo + ' 行金額不是有效數字。');
        return;
      }
      if (debitRaw < 0 || creditRaw < 0) errors.push('第 ' + rowNo + ' 行金額不可為負數。');
      if (debitRaw > 0 && creditRaw > 0) errors.push('第 ' + rowNo + ' 行不可同時填借方及貸方。');
      if (!l.account) errors.push('第 ' + rowNo + ' 行未選科目。');
      else if (codes && !codes[l.account]) errors.push('第 ' + rowNo + ' 行科目不在會計科目表：' + l.account);
      if (debitRaw === 0 && creditRaw === 0) errors.push('第 ' + rowNo + ' 行未填借方或貸方金額。');
      used.push({ account: l.account, debit: round2(debitRaw), credit: round2(creditRaw) });
      d += debitRaw;
      c += creditRaw;
    });
    d = round2(d);
    c = round2(c);
    if (used.length < 2) errors.push('每筆分錄至少需要兩行。');
    if (d === 0 && c === 0) {
      errors.push('分錄金額為 0，不准入帳。');
    } else if (Math.abs(d - c) >= 0.005) {
      errors.push('借貸不平衡：借方合計 $' + money(d) + '，貸方合計 $' + money(c) +
        '，差額 $' + money(Math.abs(d - c)) + '。不平衡分錄不准入帳。');
    }
    return {
      ok: errors.length === 0,
      errors: errors,
      debitTotal: d,
      creditTotal: c,
      difference: round2(d - c),
      lines: used
    };
  }

  /** 只在驗證通過時加入；失敗則原清單不變。 */
  function tryAddEntry(entries, entry, accounts) {
    var list = Array.isArray(entries) ? entries : [];
    var v = validateEntry(entry, accounts);
    if (!v.ok) return { ok: false, errors: v.errors, entries: list.slice(), validation: v };
    var cleaned = {
      date: String(entry.date).trim(),
      ref: (entry.ref || '').trim(),
      memo: (entry.memo || '').trim(),
      source: entry.source || 'user',
      lines: v.lines
    };
    return { ok: true, errors: [], entries: list.concat([cleaned]), validation: v };
  }

  function removeEntryAt(entries, index) {
    var list = (entries || []).slice();
    if (index >= 0 && index < list.length) list.splice(index, 1);
    return list;
  }

  // —— 稅務調整項目：新增／修改／刪除 ——
  function validateTaxItem(item) {
    var errors = [];
    var label = item && typeof item.label === 'string' ? item.label.trim() : '';
    var amount = item && item.amount !== '' && item.amount !== null && typeof item.amount !== 'undefined'
      ? Number(item.amount) : NaN;
    if (!label) errors.push('請填項目名稱。');
    if (!isFinite(amount)) errors.push('請填有效金額。');
    else if (amount < 0) errors.push('金額不可為負數（加回／扣減方向由所屬欄決定）。');
    return { ok: errors.length === 0, errors: errors, item: { label: label, amount: round2(isFinite(amount) ? amount : 0), note: (item && item.note) || '' } };
  }

  function tryAddTaxItem(list, item) {
    var v = validateTaxItem(item);
    var arr = (list || []).slice();
    if (!v.ok) return { ok: false, errors: v.errors, list: arr };
    arr.push(v.item);
    return { ok: true, errors: [], list: arr };
  }

  function tryUpdateTaxItem(list, index, item) {
    var v = validateTaxItem(item);
    var arr = (list || []).slice();
    if (!v.ok) return { ok: false, errors: v.errors, list: arr };
    if (index < 0 || index >= arr.length) return { ok: false, errors: ['找不到要修改的項目。'], list: arr };
    arr[index] = v.item;
    return { ok: true, errors: [], list: arr };
  }

  // —— 利得稅計算表（表格化，金額欄對齊；兩級制顯示實際落入各階金額）——
  function pctText(rate) {
    return String(Math.round(n(rate) * 10000) / 100) + '%';
  }

  function esc(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function twoTierDisplayLines(t) {
    var lines = [];
    if (t.useTwoTier) {
      var firstTax = round2(t.twoTier.first * t.twoTier.firstRate);
      var remTax = round2(t.twoTier.remainder * t.twoTier.standardRate);
      lines.push({
        tier: 'first',
        base: t.twoTier.first,
        tax: firstTax,
        text: '兩級制：首階應評稅利潤 $' + money(t.twoTier.first) + ' × ' + pctText(t.twoTier.firstRate) +
          ' = ' + money(firstTax) + '（首階上限 $' + money(t.threshold) + '）'
      });
      lines.push({
        tier: 'remainder',
        base: t.twoTier.remainder,
        tax: remTax,
        text: '其餘階應評稅利潤 $' + money(t.twoTier.remainder) + ' × ' + pctText(t.twoTier.standardRate) +
          ' = ' + money(remTax)
      });
    } else {
      lines.push({
        tier: 'flat',
        base: t.assessableProfits,
        tax: t.flatTax,
        text: '標準稅率：應評稅利潤 $' + money(t.assessableProfits) + ' × ' + pctText(t.rates.standardRate) +
          ' = ' + money(t.flatTax)
      });
    }
    return lines;
  }

  function taxComputationRows(company, t) {
    var rows = [];
    function push(kind, label, sub, amount, paren) {
      rows.push({ kind: kind, label: label, sub: sub, amount: amount, paren: !!paren });
    }
    push('profit', '除稅前溢利（經審計）', null, t.profitBeforeTax);
    push('section', '加：不可扣稅／須加回項目', null, null);
    t.addItems.forEach(function (x) { push('detail', x.label, x.amount, null); });
    push('subtotal', '小計：加回', null, t.addTotal);
    push('section', '減：免稅收入／可扣減項目／折舊免稅額', null, null);
    t.deductItems.forEach(function (x) { push('detail', x.label, x.amount, null, true); });
    push('subtotal', '小計：扣減', null, t.deductTotal, true);
    push('item', '應評稅利潤（未扣捐款）', null, t.assessableBeforeDonations);
    push('item', '減：認可慈善捐款（上限 35%）', null, t.donationsAllowed, true);
    push('total', '應評稅利潤', null, t.assessableProfits);
    twoTierDisplayLines(t).forEach(function (l) { push('tax', l.text, null, l.tax); });
    if (t.reduction > 0) push('item', '減：稅款寬減', null, t.reduction, true);
    push('total', '本年度利得稅（未計暫繳）', null, t.finalTax);
    return rows;
  }

  function cell(v, paren) {
    if (v === null || typeof v === 'undefined') return '';
    return paren ? '(' + money(v) + ')' : money(v);
  }

  function taxComputationTableHtml(company, t) {
    var rows = taxComputationRows(company, t);
    var h = '';
    h += '<div class="comp-head">';
    h += '<div class="comp-title">' + esc(company.name) + '</div>';
    h += '<div>利得稅計算表（QP / IR957 式工作底稿）</div>';
    h += '<div>課稅年度：' + esc(t.year.key) + '　　評稅基期：' + esc(company.basisPeriod || '') + '</div>';
    h += '<div>納稅實體：' + esc(t.entityLabel) + '</div>';
    h += '</div>';
    h += '<table class="data comp-table"><thead><tr><th>項目</th><th class="num">明細 HK$</th><th class="num">金額 HK$</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      h += '<tr class="row-' + r.kind + '" data-kind="' + r.kind + '"><td class="lbl">' +
        (r.kind === 'detail' ? '<span class="indent">' + esc(r.label) + '</span>' : esc(r.label)) +
        '</td><td class="num">' + cell(r.sub, r.paren) + '</td><td class="num">' + cell(r.amount, r.paren) + '</td></tr>';
    });
    h += '</tbody></table>';
    if (t.warnings && t.warnings.length) {
      h += '<ul class="comp-warn">';
      t.warnings.forEach(function (w) { h += '<li>' + esc(w) + '</li>'; });
      h += '</ul>';
    }
    h += '<p class="meta">【格式參考】HKICPA QP Module 14 Pilot Paper；稅務局 IR957。工作底稿，須由會計師覆核。</p>';
    return h;
  }

  global.ATSEngine = {
    n: n,
    round2: round2,
    money: money,
    ACCOUNT_TYPES: ACCOUNT_TYPES,
    entryBalanced: entryBalanced,
    applyEntries: applyEntries,
    trialBalance: trialBalance,
    financialStatements: financialStatements,
    applyAuditAdjustments: applyAuditAdjustments,
    computeTax: computeTax,
    taxReturnFields: taxReturnFields,
    draftReplyLetter: draftReplyLetter,
    validateEntry: validateEntry,
    tryAddEntry: tryAddEntry,
    removeEntryAt: removeEntryAt,
    validateTaxItem: validateTaxItem,
    tryAddTaxItem: tryAddTaxItem,
    tryUpdateTaxItem: tryUpdateTaxItem,
    twoTierDisplayLines: twoTierDisplayLines,
    taxComputationRows: taxComputationRows,
    taxComputationTableHtml: taxComputationTableHtml
  };
})(typeof window !== 'undefined' ? window : globalThis);
