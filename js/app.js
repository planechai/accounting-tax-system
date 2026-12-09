/**
 * UI 控制器 — 四段流程自動貫通
 * ① 入帳（可新增日記帳分錄）→ ② 審計調整 → ③ 稅務加回／扣減 → ④ 回覆信
 * 資料只存瀏覽器本機（localStorage）。
 */
(function () {
  'use strict';

  var state = {
    tab: 'booking',
    company: null,
    accounts: null,
    journals: null,
    auditAdj: null,
    taxAdj: null,
    book: null,
    audited: null,
    tax: null,
    taxReturn: null,
    letter: null
  };

  // 表單草稿（未入帳前），保留以免切換分頁時遺失輸入
  var drafts = {
    journal: emptyDraft(),
    audit: emptyDraft()
  };
  var formErrors = { journal: [], audit: [], taxAdd: [], taxDeduct: [] };
  var formOk = { journal: '', audit: '', taxAdd: '', taxDeduct: '' };

  function emptyDraft() {
    return {
      date: '',
      ref: '',
      memo: '',
      lines: [
        { account: '', debit: '', credit: '' },
        { account: '', debit: '', credit: '' }
      ]
    };
  }

  function $(id) { return document.getElementById(id); }
  function fmt(n) { return ATSEngine.money(n); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function escText(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function loadDemo() {
    state.company = clone(ATSDemo.DEMO_COMPANY);
    state.accounts = clone(ATSDemo.DEMO_ACCOUNTS);
    state.journals = clone(ATSDemo.DEMO_JOURNALS);
    state.journals.forEach(function (e) { e.source = 'demo'; });
    state.auditAdj = clone(ATSDemo.DEMO_AUDIT_ADJ);
    state.auditAdj.forEach(function (e) { e.source = 'demo'; });
    state.taxAdj = clone(ATSDemo.DEMO_TAX_ADJ);
    formErrors = { journal: [], audit: [], taxAdd: [], taxDeduct: [] };
    formOk = { journal: '', audit: '', taxAdd: '', taxDeduct: '' };
    persist();
    render();
  }

  function startBlank() {
    state.company = {
      isDemo: false,
      name: '（空白帳冊 — 自訂輸入）',
      brn: '',
      fileNo: '',
      address: '',
      basisPeriod: '',
      yearKey: '2025/26',
      entityType: 'corporation'
    };
    state.accounts = clone(ATSDemo.DEMO_ACCOUNTS);
    state.journals = [];
    state.auditAdj = [];
    state.taxAdj = {
      yearKey: '2025/26',
      entityType: 'corporation',
      twoTier: true,
      connectedConfirmed: false,
      ignoreTwoTier: false,
      ignoreReduction: false,
      donations: 0,
      addBacks: [],
      deductions: []
    };
    state.tab = 'booking';
    persist();
    setTab('booking');
  }

  function snapshot() {
    return {
      company: state.company,
      accounts: state.accounts,
      journals: state.journals,
      auditAdj: state.auditAdj,
      taxAdj: state.taxAdj,
      tab: state.tab,
      drafts: drafts
    };
  }

  function persist() {
    recomputeAll();
    ATSStore.save(snapshot());
  }

  function restore() {
    var s = ATSStore.load();
    if (!s || !s.company) return false;
    state.company = s.company;
    state.accounts = s.accounts;
    state.journals = s.journals || [];
    state.auditAdj = s.auditAdj || [];
    state.taxAdj = s.taxAdj;
    state.tab = s.tab || 'booking';
    if (s.drafts && s.drafts.journal) drafts.journal = s.drafts.journal;
    if (s.drafts && s.drafts.audit) drafts.audit = s.drafts.audit;
    recomputeAll();
    return true;
  }

  function recomputeAll() {
    if (!state.accounts) return;
    state.book = ATSEngine.applyEntries(state.accounts, state.journals || []);
    state.book.trialBalance = ATSEngine.trialBalance(state.accounts, state.book.balances);
    state.book.statements = ATSEngine.financialStatements(state.accounts, state.book.balances);

    state.audited = ATSEngine.applyAuditAdjustments(
      state.accounts,
      state.book.balances,
      state.auditAdj || []
    );

    var taxInput = Object.assign({}, state.taxAdj, {
      profitBeforeTax: state.audited.statements.profitBeforeTax
    });
    ensureDonationAddBack(taxInput);
    state.tax = ATSEngine.computeTax(taxInput);
    state.taxReturn = ATSEngine.taxReturnFields(state.company, state.tax);
    var demoNote = state.company.isDemo ? '（示範草稿）' : '（草稿）';
    state.letter = ATSEngine.draftReplyLetter(state.company, state.tax, {
      letterDate: '2026年12月9日',
      subject: '有關 ' + state.tax.year.key + ' 課稅年度利得稅計算之查詢' + demoNote,
      extraPoints: '夾附經審計財務報表及利得稅計算工作底稿副本，以供 貴局參考。本回覆僅屬草稿，非正式提交。'
    });
  }

  function ensureDonationAddBack(taxInput) {
    var label = '損益已扣之認可慈善捐款（加回後按條例扣除）';
    var has = (taxInput.addBacks || []).some(function (x) { return x.label.indexOf('慈善捐款') !== -1; });
    if (!has && taxInput.donations > 0) {
      taxInput.addBacks = (taxInput.addBacks || []).concat([
        { label: label, amount: taxInput.donations, note: '系統自動：避免損益扣除與稅務扣除重疊', auto: true }
      ]);
    }
  }

  // ————————————— 顯示元件 —————————————

  function tableTB(tb) {
    var html = '<table class="data"><thead><tr><th>科目</th><th>名稱</th><th class="num">借方</th><th class="num">貸方</th></tr></thead><tbody>';
    tb.rows.forEach(function (r) {
      html += '<tr><td>' + r.code + '</td><td>' + escText(r.name) + '</td><td class="num">' +
        (r.debit ? fmt(r.debit) : '') + '</td><td class="num">' +
        (r.credit ? fmt(r.credit) : '') + '</td></tr>';
    });
    html += '<tr class="total"><td colspan="2">合計</td><td class="num">' + fmt(tb.totalDebit) +
      '</td><td class="num">' + fmt(tb.totalCredit) + '</td></tr></tbody></table>';
    html += '<p>' + (tb.balanced ? '<span class="pill">試算表平衡</span>' : '<span class="pill bad">試算表不平衡</span>') + '</p>';
    return html;
  }

  function tablePL(fs, title) {
    var html = '<h3>' + title + '</h3><table class="data"><thead><tr><th>項目</th><th class="num">金額（HK$）</th></tr></thead><tbody>';
    fs.plRows.revenue.forEach(function (r) {
      html += '<tr><td>' + r.code + ' ' + escText(r.name) + '</td><td class="num">' + fmt(r.amount) + '</td></tr>';
    });
    html += '<tr><td><strong>收入合計</strong></td><td class="num"><strong>' + fmt(fs.revenue) + '</strong></td></tr>';
    fs.plRows.expense.forEach(function (r) {
      html += '<tr><td>' + r.code + ' ' + escText(r.name) + '</td><td class="num">(' + fmt(r.amount) + ')</td></tr>';
    });
    html += '<tr><td><strong>開支合計</strong></td><td class="num"><strong>(' + fmt(fs.expense) + ')</strong></td></tr>';
    html += '<tr class="total"><td>除稅前溢利／（虧損）</td><td class="num">' + fmt(fs.profitBeforeTax) + '</td></tr>';
    html += '</tbody></table>';
    return html;
  }

  function tableSOFP(fs, title) {
    var html = '<h3>' + title + '</h3><table class="data"><thead><tr><th>項目</th><th class="num">金額（HK$）</th></tr></thead><tbody>';
    fs.sofpRows.asset.forEach(function (r) {
      html += '<tr><td>' + r.code + ' ' + escText(r.name) + '</td><td class="num">' + fmt(r.amount) + '</td></tr>';
    });
    html += '<tr><td><strong>資產合計</strong></td><td class="num"><strong>' + fmt(fs.assets) + '</strong></td></tr>';
    fs.sofpRows.liability.forEach(function (r) {
      html += '<tr><td>' + r.code + ' ' + escText(r.name) + '</td><td class="num">' + fmt(r.amount) + '</td></tr>';
    });
    html += '<tr><td><strong>負債合計</strong></td><td class="num"><strong>' + fmt(fs.liabilities) + '</strong></td></tr>';
    fs.sofpRows.equity.forEach(function (r) {
      html += '<tr><td>' + r.code + ' ' + escText(r.name) + '</td><td class="num">' + fmt(r.amount) + '</td></tr>';
    });
    html += '<tr><td>本期溢利</td><td class="num">' + fmt(fs.profitBeforeTax) + '</td></tr>';
    html += '<tr><td><strong>權益合計（含本期）</strong></td><td class="num"><strong>' + fmt(fs.equityAfterProfit) + '</strong></td></tr>';
    html += '<tr class="total"><td>負債 + 權益</td><td class="num">' + fmt(fs.liabilities + fs.equityAfterProfit) + '</td></tr>';
    html += '</tbody></table>';
    html += '<p>' + (fs.sofpBalanced ? '<span class="pill">財務狀況表平衡</span>' : '<span class="pill bad">財務狀況表不平衡</span>') + '</p>';
    return html;
  }

  function sourceBadge(e) {
    if (e.source === 'demo' || (e.memo && e.memo.indexOf('示範') !== -1)) return ' <span class="badge demo">示範</span>';
    return ' <span class="badge user">自訂輸入</span>';
  }

  function renderJournals(list, title, kind) {
    var html = '<h3>' + title + '</h3>';
    if (!list.length) html += '<p class="meta">尚未有分錄。</p>';
    list.forEach(function (e, idx) {
      html += '<div class="entry-block"><p class="meta"><strong>' + escText(e.date) + '</strong>　' + escText(e.ref) + ' — ' + escText(e.memo) +
        (ATSEngine.entryBalanced(e) ? ' <span class="pill">平衡</span>' : ' <span class="pill bad">不平衡</span>') +
        sourceBadge(e) +
        ' <button type="button" class="btn tiny ghost" data-action="delete-entry" data-kind="' + kind + '" data-index="' + idx + '">刪除</button></p>';
      html += '<table class="data"><thead><tr><th>科目</th><th class="num">借方</th><th class="num">貸方</th></tr></thead><tbody>';
      e.lines.forEach(function (l) {
        var acc = state.accounts.find(function (a) { return a.code === l.account; });
        html += '<tr><td>' + l.account + ' ' + (acc ? escText(acc.name) : '') + '</td><td class="num">' +
          (l.debit ? fmt(l.debit) : '') + '</td><td class="num">' +
          (l.credit ? fmt(l.credit) : '') + '</td></tr>';
      });
      html += '</tbody></table></div>';
    });
    return html;
  }

  function accountOptions(selected) {
    var html = '<option value="">— 選擇科目 —</option>';
    var groups = { asset: '資產', liability: '負債', equity: '權益', revenue: '收入', expense: '開支' };
    Object.keys(groups).forEach(function (t) {
      var list = state.accounts.filter(function (a) { return a.type === t; });
      if (!list.length) return;
      html += '<optgroup label="' + groups[t] + '">';
      list.forEach(function (a) {
        html += '<option value="' + a.code + '"' + (a.code === selected ? ' selected' : '') + '>' + a.code + ' ' + escText(a.name) + '</option>';
      });
      html += '</optgroup>';
    });
    return html;
  }

  function entryForm(kind) {
    var d = drafts[kind];
    var isAudit = kind === 'audit';
    var title = isAudit ? '新增審計調整分錄' : '新增日記帳分錄（Data Entry / Booking）';
    var html = '<div class="entry-form" data-form="' + kind + '">';
    html += '<h3>' + title + '</h3>';
    html += '<p class="meta">借貸不平衡、金額為負、同行同時有借貸或未選科目，均不准入帳。入帳後，試算表、報表、稅務計算、報稅欄位及回覆信會自動更新。</p>';
    html += '<div class="form-row three">';
    html += '<label>日期<input type="date" data-draft="' + kind + '" data-field="date" value="' + escText(d.date) + '"></label>';
    html += '<label>編號<input type="text" data-draft="' + kind + '" data-field="ref" value="' + escText(d.ref) + '" placeholder="' + (isAudit ? '例如 AA-03' : '例如 JV-001') + '"></label>';
    html += '<label>摘要<input type="text" data-draft="' + kind + '" data-field="memo" value="' + escText(d.memo) + '" placeholder="交易說明"></label>';
    html += '</div>';
    html += '<table class="data lines-editor"><thead><tr><th>科目</th><th class="num">借方 HK$</th><th class="num">貸方 HK$</th><th></th></tr></thead><tbody>';
    d.lines.forEach(function (l, i) {
      html += '<tr>';
      html += '<td><select data-draft="' + kind + '" data-line="' + i + '" data-col="account" aria-label="科目">' + accountOptions(l.account) + '</select></td>';
      html += '<td><input type="number" min="0" step="0.01" inputmode="decimal" data-draft="' + kind + '" data-line="' + i + '" data-col="debit" value="' + escText(l.debit) + '" aria-label="借方"></td>';
      html += '<td><input type="number" min="0" step="0.01" inputmode="decimal" data-draft="' + kind + '" data-line="' + i + '" data-col="credit" value="' + escText(l.credit) + '" aria-label="貸方"></td>';
      html += '<td>' + (d.lines.length > 2 ? '<button type="button" class="btn tiny ghost" data-action="remove-line" data-kind="' + kind + '" data-line="' + i + '">移除</button>' : '') + '</td>';
      html += '</tr>';
    });
    html += '</tbody><tfoot><tr class="total"><td>合計</td><td class="num" id="' + kind + '-sum-debit"></td><td class="num" id="' + kind + '-sum-credit"></td><td></td></tr></tfoot></table>';
    html += '<p id="' + kind + '-balance" class="balance-hint"></p>';
    html += '<div class="actions">';
    html += '<button type="button" class="btn ghost" data-action="add-line" data-kind="' + kind + '">＋ 加一行</button>';
    html += '<button type="button" class="btn" data-action="post-entry" data-kind="' + kind + '">' + (isAudit ? '加入審計調整' : '入帳') + '</button>';
    html += '<button type="button" class="btn ghost" data-action="clear-draft" data-kind="' + kind + '">清空表單</button>';
    html += '</div>';
    html += '<div id="' + kind + '-errors" class="form-errors" role="alert"></div>';
    html += '<div id="' + kind + '-ok" class="form-ok" role="status"></div>';
    html += '</div>';
    return html;
  }

  function updateBalanceHint(kind) {
    var d = drafts[kind];
    var dr = 0, cr = 0;
    d.lines.forEach(function (l) {
      dr += parseFloat(l.debit) || 0;
      cr += parseFloat(l.credit) || 0;
    });
    dr = ATSEngine.round2(dr);
    cr = ATSEngine.round2(cr);
    var sd = $(kind + '-sum-debit'), sc = $(kind + '-sum-credit'), hint = $(kind + '-balance');
    if (sd) sd.textContent = fmt(dr);
    if (sc) sc.textContent = fmt(cr);
    if (hint) {
      if (dr === 0 && cr === 0) {
        hint.textContent = '';
      } else if (Math.abs(dr - cr) < 0.005) {
        hint.innerHTML = '<span class="pill">借貸平衡</span>';
      } else {
        hint.innerHTML = '<span class="pill bad">借貸不平衡，差額 $' + fmt(Math.abs(dr - cr)) + '</span>';
      }
    }
    var errBox = $(kind + '-errors');
    if (errBox) {
      errBox.innerHTML = (formErrors[kind] || []).map(function (e) { return '<div>• ' + escText(e) + '</div>'; }).join('');
    }
    var okBox = $(kind + '-ok');
    if (okBox) okBox.textContent = formOk[kind] || '';
  }

  // ————————————— 稅務調整編輯 —————————————

  function taxItemsEditor(kind) {
    var isAdd = kind === 'add';
    var list = isAdd ? (state.taxAdj.addBacks || []) : (state.taxAdj.deductions || []);
    var key = isAdd ? 'taxAdd' : 'taxDeduct';
    var html = '<div class="tax-editor"><strong>' + (isAdd ? '加回項目' : '扣減項目') + '</strong>';
    html += '<table class="data"><thead><tr><th>項目</th><th class="num">金額 HK$</th><th>備註</th><th></th></tr></thead><tbody>';
    if (!list.length) html += '<tr><td colspan="4" class="meta">尚未有項目。</td></tr>';
    list.forEach(function (x, i) {
      html += '<tr>';
      html += '<td><input type="text" data-tax="' + kind + '" data-index="' + i + '" data-col="label" value="' + escText(x.label) + '"></td>';
      html += '<td><input type="number" min="0" step="0.01" class="num-in" data-tax="' + kind + '" data-index="' + i + '" data-col="amount" value="' + escText(x.amount) + '"></td>';
      html += '<td><input type="text" data-tax="' + kind + '" data-index="' + i + '" data-col="note" value="' + escText(x.note || '') + '"></td>';
      html += '<td class="nowrap"><button type="button" class="btn tiny" data-action="save-tax-item" data-kind="' + kind + '" data-index="' + i + '">儲存修改</button> ' +
        '<button type="button" class="btn tiny ghost" data-action="delete-tax-item" data-kind="' + kind + '" data-index="' + i + '">刪除</button></td>';
      html += '</tr>';
    });
    html += '<tr class="new-row"><td><input type="text" id="' + key + '-label" placeholder="新項目名稱"></td>';
    html += '<td><input type="number" min="0" step="0.01" class="num-in" id="' + key + '-amount" placeholder="金額"></td>';
    html += '<td><input type="text" id="' + key + '-note" placeholder="備註（可選）"></td>';
    html += '<td><button type="button" class="btn tiny secondary" data-action="add-tax-item" data-kind="' + kind + '">＋ 新增</button></td></tr>';
    html += '</tbody></table>';
    html += '<div class="form-errors" id="' + key + '-errors">' + (formErrors[key] || []).map(function (e) { return '<div>• ' + escText(e) + '</div>'; }).join('') + '</div>';
    html += '<div class="form-ok" id="' + key + '-ok">' + escText(formOk[key] || '') + '</div>';
    html += '</div>';
    return html;
  }

  function taxSettingsEditor() {
    var t = state.taxAdj;
    var html = '<div class="tax-settings"><div class="form-row three">';
    html += '<label>認可慈善捐款（稅務申索額）HK$<input type="number" min="0" step="0.01" id="tax-donations" value="' + escText(t.donations || 0) + '"></label>';
    html += '<label>納稅實體<select id="tax-entity">' +
      '<option value="corporation"' + (t.entityType !== 'unincorporated' ? ' selected' : '') + '>法團（首階 8.25% / 其餘 16.5%）</option>' +
      '<option value="unincorporated"' + (t.entityType === 'unincorporated' ? ' selected' : '') + '>非法團（首階 7.5% / 其餘 15%）</option>' +
      '</select></label>';
    html += '<label>課稅年度<select id="tax-year">' +
      Object.keys(ATSRates.YEARS).map(function (k) {
        return '<option value="' + k + '"' + (t.yearKey === k ? ' selected' : '') + '>' + escText(ATSRates.YEARS[k].label) + '</option>';
      }).join('') + '</select></label>';
    html += '</div>';
    html += '<label class="check"><input type="checkbox" id="tax-twotier"' + (t.twoTier ? ' checked' : '') + '> 選擇兩級制利得稅率</label>';
    html += '<label class="check"><input type="checkbox" id="tax-connected"' + (t.connectedConfirmed ? ' checked' : '') + '> 已核實：沒有有關連實體，或為該年度唯一獲提名的有關連實體</label>';
    html += '<p class="meta">未確認有關連實體條件時，系統暫按標準稅率計算。捐款若已在損益扣除，系統會自動加回後再按 35% 上限扣除。</p>';
    html += '</div>';
    return html;
  }

  // ————————————— 主畫面 —————————————

  function render() {
    var main = $('main-panel');
    if (!state.company) {
      main.innerHTML = '<div class="card"><h2>尚未載入資料</h2><p>可按「開始空白帳冊」自行入帳，或按「載入／重設示範數據」試跑四段流程。</p></div>';
      return;
    }

    var html = '';
    html += '<div class="card"><div class="meta">' +
      (state.company.isDemo ? '<span class="badge demo">示範數據</span>' : '<span class="badge user">自訂輸入</span>') + '　' +
      escText(state.company.name) + '　｜　' + escText(state.taxAdj.yearKey || state.company.yearKey) +
      '　｜　' + (state.taxAdj.entityType === 'unincorporated' ? '非法團' : '法團') +
      '　｜　日記帳 ' + state.journals.length + ' 筆　｜　審計調整 ' + state.auditAdj.length + ' 筆</div></div>';

    if (state.tab === 'booking') {
      html += '<div class="card"><h2>① 資料入帳／記帳 → 會計系統</h2>';
      html += '<p class="meta">日記帳 → 總帳結餘 → 試算表 → 損益表 → 財務狀況表（未審計）</p>';
      html += entryForm('journal');
      html += renderJournals(state.journals, '日記帳', 'journal');
      html += '<h3>試算表（入帳後）</h3>' + tableTB(state.book.trialBalance);
      html += '<div class="grid-2">';
      html += '<div>' + tablePL(state.book.statements, '損益表（未審計）') + '</div>';
      html += '<div>' + tableSOFP(state.book.statements, '財務狀況表（未審計）') + '</div>';
      html += '</div></div>';
    }

    if (state.tab === 'audit') {
      html += '<div class="card"><h2>② 審計 → 審計調整 → 經審計財務報表</h2>';
      html += '<p class="meta">審計調整與稅務調整分開；此段只改帳面／審計後報表。</p>';
      html += entryForm('audit');
      html += renderJournals(state.auditAdj, '審計調整分錄', 'audit');
      html += '<p>未審計溢利：<strong>$' + fmt(state.book.statements.profitBeforeTax) +
        '</strong>　→　經審計溢利：<strong>$' + fmt(state.audited.statements.profitBeforeTax) + '</strong></p>';
      html += '<h3>試算表（審計調整後）</h3>' + tableTB(state.audited.trialBalance);
      html += '<div class="grid-2">';
      html += '<div>' + tablePL(state.audited.statements, '經審計損益表') + '</div>';
      html += '<div>' + tableSOFP(state.audited.statements, '經審計財務狀況表') + '</div>';
      html += '</div></div>';
    }

    if (state.tab === 'tax') {
      html += '<div class="card"><h2>③ 稅務調整 → 稅務計算 → 報稅表欄位</h2>';
      html += '<p class="meta">以經審計除稅前溢利 $' + fmt(state.audited.statements.profitBeforeTax) + ' 為起點（自動帶入）。稅務調整與審計調整分開。</p>';
      html += '<h3>稅務調整設定</h3>' + taxSettingsEditor();
      html += '<h3>稅務加回／扣減項目（可新增、修改）</h3>';
      html += '<div class="grid-2">' + taxItemsEditor('add') + taxItemsEditor('deduct') + '</div>';
      var autoDonation = state.tax.addItems.filter(function (x) { return x.auto; });
      if (autoDonation.length) {
        html += '<p class="meta">系統自動加回：' + escText(autoDonation[0].label) + ' $' + fmt(autoDonation[0].amount) + '</p>';
      }
      html += '<h3>利得稅計算（QP 式）</h3>' + ATSEngine.taxComputationTableHtml(state.company, state.tax);
      html += '<h3>報稅表欄位摘要（非正式 BIR）</h3><div class="kv">';
      var tr = state.taxReturn;
      var pairs = [
        ['業務名稱', tr.businessName],
        ['商業登記／檔案', (tr.brn || '—') + ' / ' + (state.company.fileNo || '—')],
        ['課稅年度', tr.yearOfAssessment],
        ['評稅基期', tr.basisPeriod || '—'],
        ['實體', tr.entityType],
        ['帳面溢利（經審計）', '$' + fmt(tr.profitPerAccounts)],
        ['應評稅利潤', '$' + fmt(tr.assessableProfits)],
        ['兩級制', tr.twoTierApplied ? '是' : '否'],
        ['稅前寬減稅款', '$' + fmt(state.tax.taxBeforeReduction)],
        ['寬減', '$' + fmt(tr.reduction)],
        ['本年度稅款', '$' + fmt(tr.taxPayable)]
      ];
      pairs.forEach(function (p) {
        html += '<div>' + p[0] + '</div><div>' + escText(String(p[1])) + '</div>';
      });
      html += '</div><p class="meta">' + escText(tr.disclaimer) + '</p></div>';
    }

    if (state.tab === 'letter') {
      html += '<div class="card"><h2>④ 回覆信草稿（Reply Letter）</h2>';
      html += '<p class="meta">由稅務計算結果自動生成；發送前必須會計師覆核。系統不會對外寄出。</p>';
      html += '<textarea class="letter" id="letter-box" readonly>' + escText(state.letter) + '</textarea>';
      html += '<div class="actions"><button class="btn ghost" type="button" id="btn-copy-letter">複製草稿</button></div></div>';
    }

    if (state.tab === 'refs') {
      html += '<div class="card"><h2>參考來源</h2><ul class="sources">';
      Object.keys(ATSRates.SOURCES).forEach(function (k) {
        var s = ATSRates.SOURCES[k];
        html += '<li><strong>' + escText(s.name) + '</strong> — <a href="' + s.url + '" target="_blank" rel="noopener">' +
          escText(s.url) + '</a>' + (s.note ? '（' + escText(s.note) + '）' : '') + '</li>';
      });
      html += '</ul>';
      html += '<h3>QP Moon-HK 測試個案</h3>';
      html += '<p class="meta">出處：' + escText(ATSDemo.QP_MOON_HK.source) + '</p>';
      html += '<p><a href="' + ATSDemo.QP_MOON_HK.sourceUrl + '" target="_blank" rel="noopener">開啟 M14 Pilot Paper PDF</a></p>';
      html += '<p>預期應評稅利潤 $4,465,600；稅款 @16.5% = $736,824（試卷忽略兩級制及寬減）。</p>';
      html += '<div class="actions"><button class="btn secondary" type="button" id="btn-run-qp">在瀏覽器跑 QP 核對</button></div>';
      html += '<pre id="qp-result" class="comp-box" style="display:none"></pre></div>';
    }

    main.innerHTML = html;
    bindDynamic();
    updateBalanceHint('journal');
    updateBalanceHint('audit');
  }

  // ————————————— 事件 —————————————

  function listFor(kind) {
    return kind === 'audit' ? state.auditAdj : state.journals;
  }
  function setListFor(kind, list) {
    if (kind === 'audit') state.auditAdj = list; else state.journals = list;
  }

  function postEntry(kind) {
    var d = drafts[kind];
    var entry = { date: d.date, ref: d.ref, memo: d.memo, source: 'user', lines: d.lines };
    var res = ATSEngine.tryAddEntry(listFor(kind), entry, state.accounts);
    if (!res.ok) {
      formErrors[kind] = res.errors;
      formOk[kind] = '';
      updateBalanceHint(kind);
      return;
    }
    setListFor(kind, res.entries);
    drafts[kind] = emptyDraft();
    formErrors[kind] = [];
    formOk[kind] = (kind === 'audit' ? '審計調整已加入' : '分錄已入帳') + '；後續報表、稅務計算、報稅欄位及回覆信已自動更新。';
    persist();
    render();
  }

  function taxList(kind) {
    if (kind === 'add') {
      state.taxAdj.addBacks = state.taxAdj.addBacks || [];
      return state.taxAdj.addBacks;
    }
    state.taxAdj.deductions = state.taxAdj.deductions || [];
    return state.taxAdj.deductions;
  }
  function setTaxList(kind, list) {
    if (kind === 'add') state.taxAdj.addBacks = list; else state.taxAdj.deductions = list;
  }

  function handleAction(btn) {
    var action = btn.getAttribute('data-action');
    var kind = btn.getAttribute('data-kind');
    var idx = parseInt(btn.getAttribute('data-index'), 10);

    if (action === 'add-line') {
      drafts[kind].lines.push({ account: '', debit: '', credit: '' });
      ATSStore.save(snapshot());
      render();
      return;
    }
    if (action === 'remove-line') {
      var li = parseInt(btn.getAttribute('data-line'), 10);
      if (drafts[kind].lines.length > 2) drafts[kind].lines.splice(li, 1);
      ATSStore.save(snapshot());
      render();
      return;
    }
    if (action === 'clear-draft') {
      drafts[kind] = emptyDraft();
      formErrors[kind] = [];
      formOk[kind] = '';
      ATSStore.save(snapshot());
      render();
      return;
    }
    if (action === 'post-entry') {
      postEntry(kind);
      return;
    }
    if (action === 'delete-entry') {
      if (!window.confirm('確定刪除此分錄？刪除後後續報表及稅務計算會自動更新。')) return;
      setListFor(kind, ATSEngine.removeEntryAt(listFor(kind), idx));
      persist();
      render();
      return;
    }
    if (action === 'add-tax-item') {
      var key = kind === 'add' ? 'taxAdd' : 'taxDeduct';
      var item = {
        label: $(key + '-label').value,
        amount: $(key + '-amount').value,
        note: $(key + '-note').value
      };
      var r = ATSEngine.tryAddTaxItem(taxList(kind), item);
      if (!r.ok) { formErrors[key] = r.errors; formOk[key] = ''; render(); return; }
      setTaxList(kind, r.list);
      formErrors[key] = [];
      formOk[key] = '已新增稅務調整項目；稅務計算已更新。';
      persist();
      render();
      return;
    }
    if (action === 'save-tax-item') {
      var key2 = kind === 'add' ? 'taxAdd' : 'taxDeduct';
      var row = btn.closest('tr');
      var get = function (col) {
        var el = row.querySelector('[data-col="' + col + '"]');
        return el ? el.value : '';
      };
      var r2 = ATSEngine.tryUpdateTaxItem(taxList(kind), idx, { label: get('label'), amount: get('amount'), note: get('note') });
      if (!r2.ok) { formErrors[key2] = r2.errors; formOk[key2] = ''; render(); return; }
      setTaxList(kind, r2.list);
      formErrors[key2] = [];
      formOk[key2] = '已儲存修改；稅務計算已更新。';
      persist();
      render();
      return;
    }
    if (action === 'delete-tax-item') {
      var list = taxList(kind).slice();
      list.splice(idx, 1);
      setTaxList(kind, list);
      persist();
      render();
      return;
    }
  }

  function bindDynamic() {
    var main = $('main-panel');

    main.querySelectorAll('[data-action]').forEach(function (b) {
      b.onclick = function () { handleAction(b); };
    });

    // 草稿輸入：即時存入 drafts，不重繪（保留游標）
    main.querySelectorAll('[data-draft]').forEach(function (el) {
      var handler = function () {
        var kind = el.getAttribute('data-draft');
        var field = el.getAttribute('data-field');
        if (field) {
          drafts[kind][field] = el.value;
        } else {
          var i = parseInt(el.getAttribute('data-line'), 10);
          var col = el.getAttribute('data-col');
          drafts[kind].lines[i][col] = el.value;
        }
        formErrors[kind] = [];
        formOk[kind] = '';
        updateBalanceHint(kind);
        ATSStore.save(snapshot());
      };
      el.oninput = handler;
      el.onchange = handler;
    });

    // 稅務設定
    var don = $('tax-donations');
    if (don) don.onchange = function () {
      var v = parseFloat(don.value);
      state.taxAdj.donations = isFinite(v) && v >= 0 ? v : 0;
      persist();
      render();
    };
    var ent = $('tax-entity');
    if (ent) ent.onchange = function () { state.taxAdj.entityType = ent.value; persist(); render(); };
    var yr = $('tax-year');
    if (yr) yr.onchange = function () { state.taxAdj.yearKey = yr.value; state.company.yearKey = yr.value; persist(); render(); };
    var tt = $('tax-twotier');
    if (tt) tt.onchange = function () { state.taxAdj.twoTier = tt.checked; persist(); render(); };
    var cc = $('tax-connected');
    if (cc) cc.onchange = function () { state.taxAdj.connectedConfirmed = cc.checked; persist(); render(); };

    var copyBtn = $('btn-copy-letter');
    if (copyBtn) {
      copyBtn.onclick = function () {
        var t = $('letter-box');
        if (t) {
          navigator.clipboard.writeText(t.value).then(function () {
            copyBtn.textContent = '已複製';
          }).catch(function () {
            t.select();
            document.execCommand('copy');
            copyBtn.textContent = '已複製';
          });
        }
      };
    }
    var qpBtn = $('btn-run-qp');
    if (qpBtn) {
      qpBtn.onclick = function () {
        var r = ATSEngine.computeTax(ATSDemo.QP_MOON_HK.taxInput);
        var exp = ATSDemo.QP_MOON_HK.expected;
        var ok1 = Math.abs(r.assessableProfits - exp.assessableProfits) < 0.01;
        var ok2 = Math.abs(r.finalTax - exp.taxAt165) < 0.01;
        $('qp-result').style.display = 'block';
        $('qp-result').textContent =
          '應評稅利潤：$' + fmt(r.assessableProfits) + '（預期 $' + fmt(exp.assessableProfits) + '）' + (ok1 ? ' PASS' : ' FAIL') + '\n' +
          '稅款 @16.5%：$' + fmt(r.finalTax) + '（預期 $' + fmt(exp.taxAt165) + '）' + (ok2 ? ' PASS' : ' FAIL');
      };
    }
  }

  function setTab(tab) {
    state.tab = tab;
    document.querySelectorAll('.tabs button').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-tab') === tab);
    });
    ATSStore.save(snapshot());
    render();
  }

  function init() {
    $('btn-load-demo').onclick = function () {
      if (state.company && !state.company.isDemo) {
        if (!window.confirm('載入示範數據會取代目前自訂輸入的資料。確定？')) return;
      }
      loadDemo();
    };
    $('btn-blank').onclick = function () {
      if (state.company && (state.journals.length || state.auditAdj.length)) {
        if (!window.confirm('開始空白帳冊會清除目前畫面的分錄。確定？')) return;
      }
      startBlank();
    };
    $('btn-clear').onclick = function () {
      if (!window.confirm('清除本機儲存？')) return;
      ATSStore.clear();
      state.company = null;
      drafts.journal = emptyDraft();
      drafts.audit = emptyDraft();
      render();
    };
    document.querySelectorAll('.tabs button').forEach(function (b) {
      b.onclick = function () { setTab(b.getAttribute('data-tab')); };
    });
    var params = new URLSearchParams(location.search);
    var qTab = params.get('tab');
    if (params.get('blank') === '1') {
      startBlank();
      return;
    }
    if (params.get('scene') === 'booking-entry') {
      // 截圖示範：空白帳冊 → 入一筆平衡分錄 → 嘗試入一筆不平衡分錄（被拒絕並顯示錯誤）
      startBlank();
      var okRes = ATSEngine.tryAddEntry(state.journals, {
        date: '2026-01-15', ref: 'JV-001', memo: '收到顧問收入', source: 'user',
        lines: [{ account: '1000', debit: 50000, credit: 0 }, { account: '4000', debit: 0, credit: 50000 }]
      }, state.accounts);
      state.journals = okRes.entries;
      formOk.journal = '分錄已入帳；後續報表、稅務計算、報稅欄位及回覆信已自動更新。';
      drafts.journal = {
        date: '2026-01-20', ref: 'JV-002', memo: '支付租金（測試不平衡）',
        lines: [{ account: '5200', debit: '8000', credit: '' }, { account: '1000', debit: '', credit: '7000' }]
      };
      formErrors.journal = ATSEngine.validateEntry(drafts.journal, state.accounts).errors;
      persist();
      render();
      return;
    }
    if (!restore()) {
      loadDemo();
      if (qTab) setTab(qTab);
    } else {
      setTab(qTab || state.tab);
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
