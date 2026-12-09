#!/usr/bin/env node
/**
 * 可重跑計算測試
 * 覆蓋：
 * 1) QP M14 Moon-HK 利得稅計算（公開試卷數字）
 * 2) 示範公司借貸平衡、審計後報表、稅務計算
 *
 * 用法：node tests/run-tests.mjs
 */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import vm from 'vm';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');

function loadScript(name) {
  const code = readFileSync(join(root, 'js', name), 'utf8');
  vm.runInThisContext(code, { filename: name });
}

loadScript('official-rates.js');
loadScript('engine.js');
loadScript('demo-data.js');

let passed = 0;
let failed = 0;
const lines = [];

function assert(cond, msg) {
  if (cond) {
    passed++;
    lines.push('PASS  ' + msg);
  } else {
    failed++;
    lines.push('FAIL  ' + msg);
  }
}

function almost(a, b, eps) {
  return Math.abs(a - b) < (eps == null ? 0.01 : eps);
}

// ——— Test 1: QP Moon-HK ———
const qp = ATSDemo.QP_MOON_HK;
const taxQp = ATSEngine.computeTax(qp.taxInput);
assert(almost(taxQp.assessableProfits, qp.expected.assessableProfits),
  'QP Moon-HK 應評稅利潤 = 4,465,600（實際 ' + taxQp.assessableProfits + '）');
assert(almost(taxQp.finalTax, qp.expected.taxAt165),
  'QP Moon-HK 稅款 @16.5% = 736,824（實際 ' + taxQp.finalTax + '）');
assert(taxQp.ignoreTwoTier === true, 'QP 個案忽略兩級制');
assert(taxQp.year.key === '2019/20', 'QP 課稅年度 2019/20');

// 逐步核對：4,000,000 + 1,000,000 + 50,000 + 5,000 - 589,400
const step = 4000000 + 1000000 + 50000 + 5000 - 589400;
assert(almost(step, 4465600), '人手逐步加總 = 4,465,600');
assert(almost(step * 0.165, 736824), '人手 4,465,600 × 16.5% = 736,824');

// ——— Test 2: Demo journals balanced ———
ATSDemo.DEMO_JOURNALS.forEach(function (e, i) {
  assert(ATSEngine.entryBalanced(e), '示範日記帳 #' + (i + 1) + ' ' + e.ref + ' 借貸平衡');
});
ATSDemo.DEMO_AUDIT_ADJ.forEach(function (e, i) {
  assert(ATSEngine.entryBalanced(e), '示範審計調整 #' + (i + 1) + ' ' + e.ref + ' 借貸平衡');
});

const book = ATSEngine.applyEntries(ATSDemo.DEMO_ACCOUNTS, ATSDemo.DEMO_JOURNALS);
book.trialBalance = ATSEngine.trialBalance(ATSDemo.DEMO_ACCOUNTS, book.balances);
book.statements = ATSEngine.financialStatements(ATSDemo.DEMO_ACCOUNTS, book.balances);
assert(book.balanced, '入帳套用無錯誤');
assert(book.trialBalance.balanced, '入帳後試算表平衡');
assert(book.statements.sofpBalanced, '未審計財務狀況表平衡');

const audited = ATSEngine.applyAuditAdjustments(
  ATSDemo.DEMO_ACCOUNTS,
  book.balances,
  ATSDemo.DEMO_AUDIT_ADJ
);
assert(audited.balanced, '審計調整後平衡');
assert(audited.trialBalance.balanced, '審計後試算表平衡');
assert(audited.statements.sofpBalanced, '經審計財務狀況表平衡');

// 審計應令溢利下降：補提審計費 45,000 + 呆帳 10,000 = 55,000
const drop = ATSEngine.round2(book.statements.profitBeforeTax - audited.statements.profitBeforeTax);
assert(almost(drop, 55000), '審計調整減少溢利 55,000（實際 ' + drop + '）');

// ——— Test 3: Tax from audited profit ———
const taxInput = Object.assign({}, ATSDemo.DEMO_TAX_ADJ, {
  profitBeforeTax: audited.statements.profitBeforeTax,
  addBacks: ATSDemo.DEMO_TAX_ADJ.addBacks.concat([
    { label: '損益已扣之認可慈善捐款（加回後按條例扣除）', amount: ATSDemo.DEMO_TAX_ADJ.donations }
  ])
});
const taxDemo = ATSEngine.computeTax(taxInput);
assert(taxDemo.assessableProfits >= 0, '示範應評稅利潤 ≥ 0（' + taxDemo.assessableProfits + '）');
assert(taxDemo.useTwoTier === true, '示範法團已確認後使用兩級制');
assert(taxDemo.finalTax >= 0, '示範稅款 ≥ 0（' + taxDemo.finalTax + '）');

// 兩級制核對：首 2M @ 8.25%，其餘 @ 16.5%
const ap = taxDemo.assessableProfits;
const first = Math.min(ap, 2000000);
const rem = Math.max(0, ap - 2000000);
const expectTwo = ATSEngine.round2(first * 0.0825 + rem * 0.165);
const expectFlat = ATSEngine.round2(ap * 0.165);
assert(almost(taxDemo.twoTier.tax, expectTwo), '兩級制稅款計算一致');
assert(almost(taxDemo.flatTax, expectFlat), '標準稅率稅款計算一致');
assert(almost(taxDemo.taxBeforeReduction, expectTwo), '確認兩級制後採用兩級稅款');
// 2025/26 寬減上限 3000
assert(taxDemo.reduction <= 3000 + 0.001, '寬減不超過 $3,000');
assert(almost(taxDemo.finalTax, Math.max(0, taxDemo.taxBeforeReduction - taxDemo.reduction)), '最終稅款 = 稅前 − 寬減');

// ——— Test 4: Rates from verified source ———
const y = ATSRates.getYear('2025/26');
assert(y.profits.corporation.firstRate === 0.0825, '法團首階 8.25%');
assert(y.profits.corporation.standardRate === 0.165, '法團標準 16.5%');
assert(y.profits.unincorporated.firstRate === 0.075, '非法團首階 7.5%');
assert(y.profits.unincorporated.standardRate === 0.15, '非法團標準 15%');
assert(y.profits.threshold === 2000000, '兩級制門檻 2,000,000');

// ——— Test 5: Letter + tax return fields ———
const tr = ATSEngine.taxReturnFields(ATSDemo.DEMO_COMPANY, taxDemo);
assert(tr.assessableProfits === taxDemo.assessableProfits, '報稅欄位帶入應評稅利潤');
const letter = ATSEngine.draftReplyLetter(ATSDemo.DEMO_COMPANY, taxDemo, {});
assert(letter.indexOf('應評稅利潤') !== -1, '回覆信含應評稅利潤');
assert(letter.indexOf('工作底稿') !== -1 || letter.indexOf('免責') !== -1, '回覆信含免責');


// ——— Test 6: 兩級制顯示文字（修正誤導行）———
const tierLines = ATSEngine.twoTierDisplayLines(taxDemo);
const tierText = tierLines.map(function (l) { return l.text; }).join('\n');
const compHtml = ATSEngine.taxComputationTableHtml(ATSDemo.DEMO_COMPANY, taxDemo);
assert(tierText.indexOf('首階應評稅利潤 $345,000.00 × 8.25% = 28,462.50') !== -1,
  '兩級制顯示文字包含實際首階金額 345,000（' + tierLines[0].text + '）');
assert(tierText.indexOf('首階上限 $2,000,000') !== -1, '門檻只以「首階上限」標示');
assert(!/首 \$2,000,000\.00 × 8\.25% = 28,462\.50/.test(tierText), '顯示文字不再寫成 2,000,000 × 8.25% = 28,462.50');
assert(!/首 \$2,000,000\.00 × 8\.25% = 28,462\.50/.test(compHtml), '計算表 HTML 不再寫成 2,000,000 × 8.25% = 28,462.50');
assert(compHtml.indexOf('首階應評稅利潤 $345,000.00') !== -1, '計算表 HTML 包含實際首階 345,000');
assert(tierLines[1].text.indexOf('其餘階應評稅利潤 $0.00') !== -1, '其餘階用實際餘額 0（' + tierLines[1].text + '）');
assert(almost(taxDemo.taxBeforeReduction, 28462.5), '稅前寬減 28,462.50');
assert(almost(taxDemo.reduction, 3000), '寬減 3,000');
assert(almost(taxDemo.finalTax, 25462.5), '本年度利得稅 25,462.50 = 稅前寬減 − 寬減');
assert(compHtml.indexOf('<table class="data comp-table">') !== -1, '利得稅計算表改用表格對齊金額欄');

// 超過首階上限時，其餘階顯示實際餘額
const big = ATSEngine.computeTax({
  yearKey: '2025/26', entityType: 'corporation', profitBeforeTax: 2500000,
  twoTier: true, connectedConfirmed: true, addBacks: [], deductions: [], donations: 0
});
const bigLines = ATSEngine.twoTierDisplayLines(big);
assert(bigLines[0].text.indexOf('首階應評稅利潤 $2,000,000.00 × 8.25% = 165,000.00') !== -1,
  '超過上限時首階 = 2,000,000（' + bigLines[0].text + '）');
assert(bigLines[1].text.indexOf('其餘階應評稅利潤 $500,000.00 × 16.5% = 82,500.00') !== -1,
  '超過上限時其餘階 = 實際餘額 500,000（' + bigLines[1].text + '）');

// ——— Test 7: 資料入帳 ———
const accounts = ATSDemo.DEMO_ACCOUNTS;
const balancedEntry = {
  date: '2026-03-15', ref: 'JV-T01', memo: '測試：收到營業額',
  lines: [
    { account: '1000', debit: 10000, credit: 0 },
    { account: '4000', debit: 0, credit: 10000 }
  ]
};
const unbalancedEntry = {
  date: '2026-03-16', ref: 'JV-T02', memo: '測試：不平衡',
  lines: [
    { account: '1000', debit: 10000, credit: 0 },
    { account: '4000', debit: 0, credit: 9000 }
  ]
};
const before = ATSEngine.applyEntries(accounts, ATSDemo.DEMO_JOURNALS);
const beforeTB = ATSEngine.trialBalance(accounts, before.balances);
const added = ATSEngine.tryAddEntry(ATSDemo.DEMO_JOURNALS, balancedEntry, accounts);
assert(added.ok === true, '平衡日記帳可入帳');
assert(added.entries.length === ATSDemo.DEMO_JOURNALS.length + 1, '日記帳筆數 +1');
const after = ATSEngine.applyEntries(accounts, added.entries);
const afterTB = ATSEngine.trialBalance(accounts, after.balances);
const afterFS = ATSEngine.financialStatements(accounts, after.balances);
assert(afterTB.balanced, '新增平衡日記帳後試算表仍平衡');
assert(afterFS.sofpBalanced, '新增平衡日記帳後財務狀況表仍平衡');
assert(almost(afterFS.profitBeforeTax, beforeTB && ATSEngine.financialStatements(accounts, before.balances).profitBeforeTax + 10000),
  '新增營業額 10,000 後未審計溢利 +10,000');

const rejected = ATSEngine.tryAddEntry(added.entries, unbalancedEntry, accounts);
assert(rejected.ok === false, '不平衡分錄被拒絕');
assert(rejected.entries.length === added.entries.length, '不平衡分錄沒有加入日記帳');
assert(rejected.errors.some(function (e) { return e.indexOf('借貸不平衡') !== -1; }),
  '拒絕時顯示借貸不平衡錯誤（' + rejected.errors.join(' / ') + '）');

const auditAdded = ATSEngine.tryAddEntry(ATSDemo.DEMO_AUDIT_ADJ, {
  date: '2026-04-21', ref: 'AA-T01', memo: '測試審計調整',
  lines: [{ account: '5700', debit: 2000, credit: 0 }, { account: '2100', debit: 0, credit: 2000 }]
}, accounts);
assert(auditAdded.ok === true, '平衡審計調整可加入');
const auditUnb = ATSEngine.tryAddEntry(ATSDemo.DEMO_AUDIT_ADJ, {
  date: '2026-04-21', ref: 'AA-T02', memo: '測試不平衡審計調整',
  lines: [{ account: '5700', debit: 2000, credit: 0 }, { account: '2100', debit: 0, credit: 1500 }]
}, accounts);
assert(auditUnb.ok === false, '不平衡審計調整被拒絕');

const noDate = ATSEngine.tryAddEntry([], Object.assign({}, balancedEntry, { date: '' }), accounts);
assert(noDate.ok === false, '未填日期不准入帳');
const bothSides = ATSEngine.tryAddEntry([], {
  date: '2026-03-15', lines: [{ account: '1000', debit: 100, credit: 100 }, { account: '4000', debit: 0, credit: 0 }]
}, accounts);
assert(bothSides.ok === false, '同行同時有借貸或空白行不准入帳');
const badAcc = ATSEngine.tryAddEntry([], {
  date: '2026-03-15', lines: [{ account: '9999', debit: 100, credit: 0 }, { account: '4000', debit: 0, credit: 100 }]
}, accounts);
assert(badAcc.ok === false, '不存在科目不准入帳');

// 稅務調整項目新增／修改
const tAdd = ATSEngine.tryAddTaxItem([], { label: '測試加回', amount: '5000', note: '' });
assert(tAdd.ok && tAdd.list.length === 1 && tAdd.list[0].amount === 5000, '可新增稅務加回項目');
const tUpd = ATSEngine.tryUpdateTaxItem(tAdd.list, 0, { label: '測試加回（改）', amount: '6000' });
assert(tUpd.ok && tUpd.list[0].amount === 6000, '可修改稅務加回項目');
const tBad = ATSEngine.tryAddTaxItem([], { label: '', amount: 'abc' });
assert(tBad.ok === false, '無效稅務項目被拒絕');

console.log(lines.join('\n'));
console.log('———');
console.log('結果：' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) process.exit(1);
