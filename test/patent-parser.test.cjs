const test = require("node:test");
const assert = require("node:assert/strict");
const { parsePages } = require("../addon/patent-parser.js");

const grant = [
  "(19)国家知识产权局", "(12)发明专利", "(10)授权公告号", "(45)授权公告日",
  "(21)申请号 202410000001 .1", "(22)申请日 2024 .01 .10",
  "(65)同一申请的已公布的文献号", "申请公布号 CN 100000001 A",
  "(43)申请公布日 2024.05.10", "(66)本国优先权数据", "202310000001.2 2023.02.02 CN",
  "(73)专利权人 示例研究院", "地址 100000 示例市",
  "(72)发明人 张明 王林", "(74)专利代理机构 示例事务所", "专利代理师 陈青",
  "(56)对比文件", "CN 100000002 B", "2022.03.04",
  "(54)发明名称", "一种纸张厚度", "测量装置", "(57)摘要", "本发明涉及纸张测量。",
  "权利要求书1页 说明书5页", "CN 100000001 B", "2025.01.02", "CN 100000001 B",
].join("\n");

const application = [
  "（19）国家知识产权局", "(12)发明专利申请", "(10)申请公布号 CN100000003A",
  "(43)申请公布日 2024年2月29日", "(21)申请号 202310000003.X", "(22)申请日 2023-11-01",
  "(71)申请人 示例大学", "地址 100000 示例市", "(72)发明人 陈青",
  "(54)发明名称 一种计数装置", "(57)摘要 用于计数。",
].join("\n");

test("a grant's main notice and date survive separate footer placement", () => {
  const { fields, evidence } = parsePages([grant]);
  assert.deepEqual(fields, {
    title: "一种纸张厚度测量装置", issuingAuthority: "国家知识产权局", country: "CN", language: "zh-CN",
    applicationNumber: "202410000001.1", filingDate: "2024-01-10",
    patentNumber: "CN100000001B", issueDate: "2025-01-02",
    assignee: "示例研究院", inventors: ["张明", "王林"],
    abstractNote: "本发明涉及纸张测量。",
  });
  for (const key of Object.keys(fields)) assert.match(evidence[key], /第 1 页/);
  assert.match(evidence.issueDate, /\(45\).*2025\.01\.02/);
  assert.match(evidence.patentNumber, /\(10\).*100000001 B/);
});

test("an application keeps publication date and applicant distinct from grant fields", () => {
  const { fields, evidence } = parsePages([application], { source: "cache" });
  assert.equal(fields.extra, "申请公布日: 2024-02-29\n申请人: 示例大学");
  assert.equal(fields.issueDate, undefined);
  assert.equal(fields.assignee, undefined);
  assert.equal(fields.patentNumber, "CN100000003A");
  assert.match(evidence.extra, /索引首段/);
  assert.match(evidence.extra, /\(43\)/);
  assert.match(evidence.extra, /\(71\)/);
});

test("utility patents use the grant number including its kind code", () => {
  const s = grant.replace("(12)发明专利", "(12)实用新型专利").replace(/100000001 B/g, "200000001 U")
    .replace("(54)发明名称", "(54)实用新型名称");
  assert.equal(parsePages([s]).fields.patentNumber, "CN200000001U");
});

test("a citation in the abstract supplies neither the grant number nor the date", () => {
  const s = grant.split("权利要求书1页")[0] + "CN 100000009 B\n2023.07.01\n以上为引证文献。";
  const { fields } = parsePages([s]);
  assert.equal(fields.patentNumber, undefined);
  assert.equal(fields.issueDate, undefined);
  assert.equal(fields.applicationNumber, "202410000001.1");
});

test("invalid calendar dates and non-disclosed names stay empty", () => {
  const s = application.replace("2024年2月29日", "2023年2月29日").replace("陈青", "请求不公布姓名");
  const { fields } = parsePages([s]);
  assert.equal(fields.extra, "申请人: 示例大学");
  assert.equal(fields.inventors, undefined);
});

test("a long inventor run without separators requires review", () => {
  const s = grant.replace("张明 王林", "张明王林刘波");
  const { fields, warnings } = parsePages([s]);
  assert.equal(fields.inventors, undefined);
  assert.ok(warnings.some(w => w.includes("姓名")));
});

test("explicit repeated assignee labels preserve each holder across addresses", () => {
  const s = grant.replace("地址 100000 示例市", "地址 100000 示例市\n专利权人 东岸大学\n地址 200000 东岸市\n(73)专利权人 海岸大学");
  const { fields, warnings } = parsePages([s]);
  assert.equal(fields.assignee, "示例研究院；东岸大学；海岸大学");
  assert.deepEqual(warnings, []);
});

test("an unlabeled line break is preserved for review instead of asserting multiple owners", () => {
  const s = grant.replace("示例研究院", "示例技术研究\n有限公司");
  const { fields, warnings } = parsePages([s]);
  assert.equal(fields.assignee, "示例技术研究 有限公司");
  assert.ok(warnings.some(w => w.includes("专利权人")));
});

test("a later cited patent, missing cover, filename or scan alone gives no match", () => {
  for (const pages of [[], [""], ["论文引用 CN100000001B", grant], ["论文正文\f" + grant],
    [grant.replace("(19)国家知识产权局", "")],
    [grant.replace("(12)发明专利", "(12)发明专利申请")]]) {
    assert.equal(parsePages(pages, { filename: "CN100000001B.pdf" }), null);
  }
});

const usGrantColumns = [
  "(12) United States Patent",
  "Nilson et al.",
  "(54) MULTI-VIEW IMAGING APPARATUS",
  "(75) Inventors: David Nilson, Walnut Creek, CA (US);",
  "Michael D. Cable, Danville, CA (US);",
  "Bradley W. Rice, Danville, CA (US)",
  "(73) Assignee: Xenogen Corporation, Alameda, CA",
  "(US)",
  "- 0",
  "(*) Notice: Subject to any disclaimer, the term of this",
  "patent is extended or adjusted under 35",
  "U.S.C. 154(b) by 997 days.",
  "(21) Appl. No.: 09/905,668",
  "(22) Filed: Jul. 13, 2001",
  "(65) Prior Publication Data",
  "US 2003/0011701 A1 Jan. 16, 2003",
  "(56)",
  "5,202,091",
  "",
  "US007 113217B2",
  "US 7,113,217 B2",
  "Sep. 26, 2006",
  "(10) Patent No.:",
  "(45) Date of Patent:",
  "6,217,847 B1 4/2001 Contag et al.",
  "(57) ABSTRACT",
  "Systems and methods are provided for taking images of a sample.",
].join("\n");

const usGrantFlattenedCache = [
  "US007 113217B2",
  "(12) United States Patent",
  "Nilson et al. US 7,113,217 B2",
  "Sep. 26, 2006",
  "(10) Patent No.:",
  "(45) Date of Patent:",
  "(54) MULTI-VIEW IMAGING APPARATUS 6,217,847 B1 4/2001 Contag et al.",
  "6.242,743 B1 6/2001 DeVito et al.",
  "(75) Inventors: David Nilson, Walnut Creek, CA (US); 6,321, 111 B1 1 1/2001 Perelman et al.",
  "Michael D. Cable, Danville, CA (US); R 29: Sight tos et al",
  "wk - ZacSOS a",
  "Bradley W. Rice, Danville, CA (US) 6,642.953 B1 * 1 1/2003 Nieto Velasco et al. ...... 348/61 6,646,678 B1 * 1 1/2003 Kobayashi ............... 348,207.1",
  "(73) Assignee: Xenogen Corporation, Alameda, CA 6,775,567 B1 * 8/2004 Cable et al. ................ 600/407 (US) 6,919,919 B1* 7/2005 Nelson et al. .............. 348,187",
  "- 0 6,963.375 B1 * 1 1/2005 Lundberg ................... 348/335",
  "(*) Notice: Subject to any disclaimer, the term of this",
  "(21) Appl. No.: 09/905,668 OTHER PUBLICATIONS",
  "(22) Filed: Jul. 13, 2001 Benaron, David A., A System for Imaging Infection and Gene",
  "(65) Prior Publication Data",
  "US 2003/0011701 A1 Jan. 16, 2003",
  "(57) ABSTRACT Systems and methods are provided for taking images.",
  "30 Claims, 15 Drawing Sheets",
  "",
  "",
  "US 7,113,217 B2",
  "Sheet 1 of 15",
].join("\n");

test("USPTO granted patent extracts cleanly from both column-separated PDF and flattened cache", () => {
  const expected = {
    title: "MULTI-VIEW IMAGING APPARATUS",
    issuingAuthority: "United States Patent and Trademark Office",
    country: "US",
    language: "en",
    applicationNumber: "09/905,668",
    filingDate: "2001-07-13",
    patentNumber: "US7113217B2",
    issueDate: "2006-09-26",
    assignee: "Xenogen Corporation",
    inventors: ["David Nilson", "Michael D. Cable", "Bradley W. Rice"],
    abstractNote: "Systems and methods are provided for taking images of a sample.",
  };
  const fromColumns = parsePages([usGrantFlattenedCache], { source: "pdf", columnPages: [usGrantColumns] });
  assert.deepEqual(fromColumns.fields, expected);
  assert.deepEqual(fromColumns.warnings, []);
  assert.match(fromColumns.evidence.patentNumber, /第 1 页.*\(10\).*US 7,113,217 B2/);
  assert.match(fromColumns.evidence.issueDate, /第 1 页.*\(45\).*Sep\. 26, 2006/);

  const fromCache = parsePages([usGrantFlattenedCache], { source: "cache" });
  assert.deepEqual(fromCache.fields, { ...expected, abstractNote: "Systems and methods are provided for taking images." });
  assert.deepEqual(fromCache.warnings, []);
  assert.match(fromCache.evidence.title, /索引首段/);
});

test("English patent preserves corporate assignee suffixes and terminal-disclaimer dates", () => {
  const modern = [
    "(12) United States Patent",
    "(10) Patent No.: US 10,123,456 B2",
    "(45) Date of Patent: *Nov. 6, 2018",
    "(54) FAST GPU MONTE CARLO DOSE ENGINE",
    "(72) Inventors: Wei Zhang, Hefei (CN); John A. Smith, Jr., Austin, TX (US)",
    "(73) Assignee: Apple, Inc., Cupertino, CA (US); Mindray Bio-Medical Electronics Co., Ltd., Shenzhen (CN)",
    "(21) Appl. No.: 15/123,456",
    "(22) Filed: Feb. 29, 2016",
  ].join("\n");
  const { fields, warnings } = parsePages([modern]);
  assert.equal(fields.patentNumber, "US10123456B2");
  assert.equal(fields.issueDate, "2018-11-06");
  assert.equal(fields.filingDate, "2016-02-29");
  assert.equal(fields.assignee, "Apple, Inc.; Mindray Bio-Medical Electronics Co., Ltd.");
  assert.deepEqual(fields.inventors, ["Wei Zhang", "John A. Smith Jr."]);
  assert.deepEqual(warnings, []);
});

test("USPTO published patent application stores publication date and applicant in extra", () => {
  const usApp = [
    "(19) United States",
    "(12) Patent Application Publication",
    "(10) Pub. No.: US 2023/0123456 A1",
    "(43) Pub. Date: Apr. 20, 2023",
    "(54) RADIOTHERAPY BEAM COLLIMATOR",
    "(71) Applicant: Example Medical Systems, LLC, Boston, MA (US)",
    "(72) Inventors: Alice Chen, Boston, MA (US); Robert J. Green, Cambridge, MA (US)",
    "(21) Appl. No.: 17/900,123",
    "(22) Filed: Oct. 15, 2021",
  ].join("\n");
  const { fields, warnings } = parsePages([usApp]);
  assert.equal(fields.patentNumber, "US20230123456A1");
  assert.equal(fields.applicationNumber, "17/900,123");
  assert.equal(fields.filingDate, "2021-10-15");
  assert.equal(fields.issueDate, undefined);
  assert.equal(fields.assignee, undefined);
  assert.equal(fields.extra, "Publication Date: 2023-04-20\nApplicant: Example Medical Systems, LLC");
  assert.deepEqual(fields.inventors, ["Alice Chen", "Robert J. Green"]);
  assert.deepEqual(warnings, []);
});

test("international English INID covers parse cleanly and false positives are rejected", () => {
  const epGrant = [
    "(19) European Patent Office",
    "(11) EP 3 456 789 B1",
    "(12) EUROPEAN PATENT SPECIFICATION",
    "(45) Date of publication and mention of the grant of the patent: 14.08.2024 Bulletin 2024/33",
    "(21) Application number: 18123456.7",
    "(22) Date of filing: 05.03.2018",
    "(54) OPTICAL TOMOGRAPHY STAGE",
    "(73) Proprietor: Optics Research GmbH, Munich (DE)",
    "(72) Inventors: MUELLER, Hans, Munich (DE)",
  ].join("\n");
  const ep = parsePages([epGrant]);
  assert.equal(ep.fields.country, "EP");
  assert.equal(ep.fields.issuingAuthority, "European Patent Office");
  assert.equal(ep.fields.patentNumber, "EP3456789B1");
  assert.equal(ep.fields.issueDate, "2024-08-14");
  assert.equal(ep.fields.applicationNumber, "18123456.7");
  assert.equal(ep.fields.filingDate, "2018-03-05");
  assert.equal(ep.fields.assignee, "Optics Research GmbH");
  assert.deepEqual(ep.fields.inventors, ["Hans Mueller"]);

  for (const pages of [
    ["A review paper citing US 7,113,217 B2 in its references."],
    ["Cover page text", usGrantColumns],
    [usGrantColumns.replace("(10) Patent No.:", "(10) Pub. No.:")],
    [usGrantColumns.replace("(54) MULTI-VIEW IMAGING APPARATUS", "")],
  ]) {
    assert.equal(parsePages(pages, { filename: "US7113217.pdf" }), null);
  }
});
