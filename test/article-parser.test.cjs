"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { parsePages } = require("../addon/article-parser.js");

const cover = [
  "Journal of Lake Science", "PAPER • OPEN ACCESS", "Garden lakes in winter",
  "To cite this article: Mira West et al 2024 J. Lake Sci. 7 015005",
  "View the article online for updates and enhancements.", "You may also like",
  "The unrelatedness of other lakes", "https://doi.org/10.1088/recommendation",
  "This content was downloaded from IP address 192.0.2.0",
].join("\n");
const article = [
  "J. Lake Sci. 7 (2024) 015005", "https://doi.org/10.1088/lakes.5", "PAPER",
  "Garden lakes in winter", "Mira West1,2, Rowan South1 and Maya East1",
  "1 Department of Lakes", "Abstract", "References", "DOI: 10.1088/refs",
].join("\n");

test("IOP citation wrapper and matching article header are separate sources", () => {
  for (const [pages, source] of [[[cover, article], "pdf"], [[cover + "\n" + article], "cache"]]) {
    const { fields, evidence } = parsePages(pages, { source });
    assert.equal(fields.title, "Garden lakes in winter");
    assert.equal(fields.publicationTitle, "Journal of Lake Science");
    assert.equal(fields.date, "2024");
    assert.equal(fields.pages, "015005");
    assert.equal(fields.DOI, "10.1088/lakes.5");
    assert.deepEqual(fields.authors, ["Mira West", "Rowan South", "Maya East"]);
    assert.ok(evidence.DOI.startsWith(source === "pdf" ? "第 2 页" : "索引片段 1"));
  }
  const wrapper = parsePages([cover]).fields;
  assert.equal(wrapper.DOI, undefined);
  assert.equal(wrapper.authors, undefined);
  const conflict = parsePages([cover, article.replace("015005", "015002")]).fields;
  assert.equal(conflict.DOI, undefined);
  assert.equal(conflict.authors, undefined);
});

test("a ScienceDirect masthead identifies the journal, year, pages and byline", () => {
  const page = ["Journal of Lake Science 34 (2024) 112–119", "Available online 6 April 2023",
    "New methods to quantify", "the age of lake ice", "Mira L. West a,*, Rowan de Vries b,",
    "Maya East a", "a Department of Lakes", "Abstract", "Contents lists available at ScienceDirect",
    "Journal of Lake Science", "journal homepage: www.example.org/lakes",
    "https://doi.org/10.1016/lakes.42", "References", "https://doi.org/10.1016/other",
  ].join("\n");
  const { fields } = parsePages([page]);
  assert.equal(fields.title, "New methods to quantify the age of lake ice");
  assert.deepEqual(fields.authors, ["Mira L. West", "Rowan de Vries", "Maya East"]);
  assert.equal(fields.volume, "34");
  assert.equal(fields.date, "2024");
  assert.equal(fields.pages, "112–119");
  assert.equal(fields.DOI, "10.1016/lakes.42");
  assert.ok(!parsePages([page.replace("112–119", "112e119")])?.fields.pages);
  assert.equal(parsePages([page.replace("34 (2024)", "  (2024)")]), null);
});

test("Wiley issue footer supplies publication year independently of received date", () => {
  const page = ["Received: 20 December 2023", "DOI: 10.1002/mp.1234", "RESEARCH ARTICLE",
    "Measuring the density of", "a solid phantom", "Mira West1,2 Rowan South2",
    "1 Department of Physics", "Med Phys. 2024;52:123–128. wileyonlinelibrary.com/journal/mp"].join("\n");
  const { fields } = parsePages([page]);
  assert.equal(fields.publicationTitle, "Medical Physics");
  assert.equal(fields.title, "Measuring the density of a solid phantom");
  assert.equal(fields.date, "2024");
  assert.equal(fields.pages, "123–128");
  assert.deepEqual(fields.authors, ["Mira West", "Rowan South"]);
  assert.equal(parsePages([page.replace("Med Phys.", "J. Other.")]), null);
});

test("Chinese volume and issue masthead can recover an explicitly labeled DOI from a spaced text layer", () => {
  const page = ["第 1 2 卷 第 2 期", "2 0 2 4 年 3 月", "城 市 科 学",
    "Urban Science", "Vol. 12 No. 2", "城市绿地微气候测量研究", "李明，周南",
    "（春城大学，春城）", "摘 要：园林地表温度观测。", "DOI ： 10 . 1234 ／ sample . 42"].join("\n");
  const { fields } = parsePages([page]);
  assert.equal(fields.title, "城市绿地微气候测量研究");
  assert.equal(fields.publicationTitle, "城市科学");
  assert.equal(fields.volume, "12");
  assert.equal(fields.date, "2024-03");
  assert.equal(fields.issue, "2");
  assert.equal(fields.DOI, "10.1234/sample.42");
  assert.deepEqual(fields.authors, ["李明", "周南"]);
  const ocr = parsePages([page.replace("李明，周南", "李 明 ， 周 南\uE000")]);
  assert.equal(ocr.fields.authors, undefined);
  assert.ok(ocr.warnings.some(s => /字形/.test(s)));
});

test("a ScienceDirect printout can carry the issue and full byline", () => {
  const page = ["Previous Next", "Journal of Lake Science", "Volume 15, Issue 2, 8 May 2024, Pages 31-40",
    "RESEARCH ARTICLE", "A survey of deep lakes", "Mira West PhD , Maya East MD, PhD",
    "Show more", "Outline", "https://doi.org/10.1016/lakes.10", "Get rights and content"].join("\n");
  const { fields } = parsePages([page]);
  assert.equal(fields.title, "A survey of deep lakes");
  assert.deepEqual(fields.authors, ["Mira West", "Maya East"]);
  assert.equal(fields.issue, "2");
  assert.equal(fields.pages, "31-40");
});

test("Zeitschrift requires its section, issue imprint and DOI to agree", () => {
  const page = ["ÜBERSICHTSARBEIT", "Sampling a layered phantom",
    "Rowan North ∗, Mira East Department of Imaging, Example University", "Received 20 May 2020; accepted 7 June 2020",
    "Abstract", "Ein geschichtetes Phantom", "Z. Med. Phys. 32 (2022) 15–25 https://doi.org/10.1016/j.zemedi.2020.01.001"].join("\n");
  const { fields } = parsePages([page], { source: "cache" });
  assert.equal(fields.title, "Sampling a layered phantom");
  assert.equal(fields.publicationTitle, "Zeitschrift für Medizinische Physik");
  assert.equal(fields.date, "2022");
  assert.equal(fields.pages, "15–25");
  assert.deepEqual(fields.authors, ["Rowan North", "Mira East"]);
  for (const altered of [page.replace("j.zemedi.", "j.other."), page.replace("Z. Med. Phys.", "J. Other Sci."),
    page.replace("Ein geschichtetes Phantom", "References")]) assert.equal(parsePages([altered]), null);
});

test("APS uses the article-number masthead and labeled DOI", () => {
  const page = ["PHYSICAL REVIEW APPLIED 15, 041234 (2024)", "Two ways to count the",
    "rings of Saturn", "Mira West1 and Rowan South2", "1 Department of Physics",
    "DOI: 10.1103/example.123"].join("\n");
  const { fields } = parsePages([page]);
  assert.equal(fields.title, "Two ways to count the rings of Saturn");
  assert.equal(fields.pages, "041234");
  assert.equal(fields.DOI, "10.1103/example.123");
  assert.equal(parsePages([page.replace("10.1103/", "10.1234/")]), null);
});

test("older Springer covers identify the article from its own imprint and complete byline", () => {
  const page = ["J Lake Sci (2024) 12:20–28 DOI 10.1007/s00001-023-0012-3",
    "ORIGINAL PAPER", "Measuring seasonal changes", "in urban lakes",
    "Mira West • Robin Van den Berg •", "Lena East",
    "Received: 8 April 2022 / Accepted: 6 May 2023", "© Springer Nature 2023",
    "Abstract We followed three lakes.", "References", "DOI: 10.1007/s99999-024-0021-1"].join("\n");
  for (const text of [page, page.replace(" DOI ", "\nDOI: ")]) {
    const { fields } = parsePages([text]);
    assert.deepEqual(fields, { title: "Measuring seasonal changes in urban lakes",
      authors: ["Mira West", "Robin Van den Berg", "Lena East"], journalAbbreviation: "J Lake Sci",
      volume: "12", pages: "20–28", date: "2024", DOI: "10.1007/s00001-023-0012-3" });
  }
  for (const changed of [page.replace("Springer Nature", "Example Press"), page.replace("ORIGINAL PAPER", "Erratum"),
    page.replace("Robin Van den Berg", "Lake Research Committee"), page.replace("Abstract", "References"),
    "Supplementary Information\n" + page, "References\n" + page]) assert.equal(parsePages([changed]), null);
});

test("a recognizable citation in a supplement, thesis, preprint or reference list is insufficient", () => {
  for (const heading of ["Supplemental Document", "Doctoral Thesis", "Preprint", "References",
    "Supporting information", "Journal Pre-proof"]) {
    assert.equal(parsePages([heading + "\n" + cover, article]), null);
  }
  assert.equal(parsePages(["Journal of Example\nSomeone else's DOI: 10.1234/fake"]), null);
  assert.equal(parsePages(["", cover]), null);
});

test("Wiley generalized parser supports JACMP, Precision Radiation Oncology, and other Wiley journals", () => {
  const wileyHost = "wileyonline" + "library.com/journal/";
  const jacmp = ["Received: 10 January 2024", "DOI: 10.1002/acm2.14529", "TECHNICAL NOTE",
    "Monte Carlo calculated absorbed-dose", "energy dependence of EBT3 films", "Nathan Clements1 Magdalena Bazalova-Carter1",
    "1 Department of Physics", "J Appl Clin Med Phys. 2024;25:e14529. " + wileyHost + "acm2"].join("\n");
  const r1 = parsePages([jacmp]);
  assert.equal(r1.fields.publicationTitle, "Journal of Applied Clinical Medical Physics");
  assert.equal(r1.fields.date, "2024");
  assert.equal(r1.fields.volume, "25");
  assert.equal(r1.fields.pages, "e14529");
  assert.equal(r1.fields.DOI, "10.1002/acm2.14529");
  assert.deepEqual(r1.fields.authors, ["Nathan Clements", "Magdalena Bazalova-Carter"]);

  const pro = ["Received: 5 March 2024", "DOI: 10.1002/pro6.1204", "ORIGINAL ARTICLE",
    "Characterization of EBT4 film", "Mira West1, Rowan South2",
    "1 Department of Oncology", "Precis Radiat Oncol. 2024;8(2):100–108. " + wileyHost + "pro6"].join("\n");
  const r2 = parsePages([pro]);
  assert.equal(r2.fields.publicationTitle, "Precision Radiation Oncology");
  assert.equal(r2.fields.issue, "2");
});

test("MDPI, Frontiers, Optica, Nature/BMC, and IEEE title pages are recognized", () => {
  const mdpiPage = [
    "photonics", "Article",
    "Optimization of Tungsten Anode Target Design",
    "Mira West 1,* and Rowan South 2",
    "1 Department of Physics, Example University",
    "Citation: West, M.; South, R. Optimization of Tungsten Anode Target Design. Photonics 2025, 12, 1062. 10.3390/photonics12111062",
    "DOI: 10.3390/photonics12111062",
    "MDPI"
  ].join("\n");
  const m = parsePages([mdpiPage]);
  assert.equal(m.fields.publicationTitle, "Photonics");
  assert.equal(m.fields.date, "2025");
  assert.equal(m.fields.volume, "12");
  assert.equal(m.fields.pages, "1062");
  assert.equal(m.fields.DOI, "10.3390/photonics12111062");
  assert.deepEqual(m.fields.authors, ["Mira West", "Rowan South"]);

  const frontiersPage = [
    "OPEN ACCESS", "REVIEW", "published: 14 August 2020", "doi: 10.3389/fphy.2020.00328",
    "Dosimetry for FLASH Radiotherapy",
    "Mira West 1 and Rowan South 2",
    "1 Department of Physics, Example University",
    "Frontiers in Physics",
    "Front. Phys. 8:328."
  ].join("\n");
  const f = parsePages([frontiersPage]);
  assert.equal(f.fields.publicationTitle, "Frontiers in Physics");
  assert.equal(f.fields.date, "2020");
  assert.equal(f.fields.volume, "8");
  assert.equal(f.fields.pages, "328");
  assert.equal(f.fields.DOI, "10.3389/fphy.2020.00328");
  assert.deepEqual(f.fields.authors, ["Mira West", "Rowan South"]);

  const opticaPage = [
    "Vol. 21, No. 6 | 25 March 2013 | OPTICS EXPRESS 7222",
    "Simultaneous multiple view high resolution", "surface geometry acquisition",
    "Mira West1,* and Rowan South2",
    "1 School of Optics, Example University",
    "DOI: 10.1364/OE.21.007222"
  ].join("\n");
  const o = parsePages([opticaPage]);
  assert.equal(o.fields.publicationTitle, "Optics Express");
  assert.equal(o.fields.volume, "21");
  assert.equal(o.fields.issue, "6");
  assert.equal(o.fields.date, "2013");
  assert.equal(o.fields.pages, "7222");
  assert.equal(o.fields.DOI, "10.1364/OE.21.007222");

  const naturePage = [
    "Scientific Reports | (2024) 14:822", "DOI: 10.1038/s41598-023-50412-w",
    "OPEN", "ARTICLE",
    "Dosimetric characterization of a novel UHDR source",
    "Mira West1, Rowan South2",
    "1 Department of Physics, Example University"
  ].join("\n");
  const n = parsePages([naturePage]);
  assert.equal(n.fields.publicationTitle, "Scientific Reports");
  assert.equal(n.fields.date, "2024");
  assert.equal(n.fields.volume, "14");
  assert.equal(n.fields.pages, "822");
  assert.equal(n.fields.DOI, "10.1038/s41598-023-50412-w");
  assert.deepEqual(n.fields.authors, ["Mira West", "Rowan South"]);

  const bmcPage = [
    "West et al. Radiation Oncology (2018) 13:32", "DOI: 10.1186/s13014-018-0971-8",
    "RESEARCH",
    "A new tissue segmentation method for 3D dose",
    "Mira West1 and Rowan South2",
    "1 Department of Oncology"
  ].join("\n");
  const b = parsePages([bmcPage]);
  assert.equal(b.fields.publicationTitle, "Radiation Oncology");
  assert.equal(b.fields.date, "2018");
  assert.equal(b.fields.volume, "13");
  assert.equal(b.fields.pages, "32");
  assert.equal(b.fields.DOI, "10.1186/s13014-018-0971-8");

  const ieeePage = [
    "IEEE TRANSACTIONS ON NUCLEAR SCIENCE, VOL. 56, NO. 6, DECEMBER 2009",
    "PIXE Simulation With Geant4",
    "Mira West, Member, IEEE, and Rowan South, Fellow, IEEE",
    "Abstract—We present a simulation study.",
    "Digital Object Identifier 10.1109/TNS.2009.2033993"
  ].join("\n");
  const ie = parsePages([ieeePage]);
  assert.equal(ie.fields.publicationTitle, "IEEE Transactions on Nuclear Science");
  assert.equal(ie.fields.volume, "56");
  assert.equal(ie.fields.issue, "6");
  assert.equal(ie.fields.date, "2009");
  assert.equal(ie.fields.DOI, "10.1109/TNS.2009.2033993");
  assert.deepEqual(ie.fields.authors, ["Mira West", "Rowan South"]);
});

test("recognizes Oxford University Press, real-world calibrated layouts, and columnPages fallback", () => {
  const oxfordPage = [
    "© The Author(s) 2024. Published by Oxford University Press on behalf of The Japanese Radiation Research Society.",
    "Journal of Radiation Research, Vol. 65, No. 6, 2024, pp. 836–844 10.1093/jrr/rrae079",
    "Dosimetric evaluation of ultra-high dose rate beams",
    "Mira West1, * and Rowan South2",
    "1 Department of Radiation Physics, Example University"
  ].join("\n");
  const ox = parsePages([oxfordPage]);
  assert.equal(ox.fields.publicationTitle, "Journal of Radiation Research");
  assert.equal(ox.fields.volume, "65");
  assert.equal(ox.fields.issue, "6");
  assert.equal(ox.fields.date, "2024");
  assert.equal(ox.fields.pages, "836–844");
  assert.equal(ox.fields.DOI, "10.1093/jrr/rrae079");

  // Scientific Reports layout without (YYYY) before volume
  const srPage = [
    "Scientific Reports | 7: 15885 | DOI:10.1038/s41598-017-15830-7",
    "OPEN",
    "Monte Carlo study of FLASH electron beams",
    "Mira West1 & Rowan South2",
    "1 Department of Physics, Example University"
  ].join("\n");
  const sr = parsePages([srPage]);
  assert.equal(sr.fields.publicationTitle, "Scientific Reports");
  assert.equal(sr.fields.volume, "7");
  assert.equal(sr.fields.pages, "15885");
  assert.equal(sr.fields.date, "2017");
  assert.equal(sr.fields.DOI, "10.1038/s41598-017-15830-7");

  // Optica date-before-volume footer
  const opticaDateFirst = [
    "High-speed 3D shape measurement with structured light",
    "Mira West1,* and Rowan South2",
    "1 School of Optics, Example University",
    "#182075 - $15.00 USD Received 19 Dec 2012; (C) 2013 OSA 25 March 2013 / Vol. 21, No. 6 / OPTICS EXPRESS 7222"
  ].join("\n");
  const od = parsePages([opticaDateFirst]);
  assert.equal(od.fields.publicationTitle, "Optics Express");
  assert.equal(od.fields.volume, "21");
  assert.equal(od.fields.issue, "6");
  assert.equal(od.fields.date, "2013");
  assert.equal(od.fields.pages, "7222");

  // columnPages fallback when raw page fails
  const fallback = parsePages(["Unstructured two-column interleaved text"], { columnPages: [oxfordPage] });
  assert.equal(fallback.fields.publicationTitle, "Journal of Radiation Research");
  assert.equal(fallback.fields.DOI, "10.1093/jrr/rrae079");
});
