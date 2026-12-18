"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const cover = [
    "(19)国家知识产权局", "(12)实用新型专利", "(10)授权公告号 CN200000001U",
    "(45)授权公告日 2025.01.10", "(21)申请号 202420000001.1", "(22)申请日 2024.07.01",
    "(73)专利权人 示例大学", "(72)发明人 张明 李华", "(54)实用新型名称 一种纸张测量装置",
    "(57)摘要 示例文字。"
].join("\n");

function setup({ parentID = null, parent = null, editable = true, pages = [cover], metadata = {} } = {}) {
    const saved = [];
    const effectiveParentID = parent ? parent.id : parentID;
    const attachment = {
        id: 1, libraryID: 3, parentID: effectiveParentID, attachmentFilename: "sample.pdf",
        isPDFAttachment: () => true, isTopLevelItem() { return !this.parentID; },
        isEditable: () => editable, getCollections: () => [18], getFilePathAsync: async () => "sample.pdf",
        getField: key => key === "title" ? "sample.pdf" : "",
        async save() {}
    };
    class Item {
        constructor(type) { this.itemType = type; this.id = 2; this.fields = {}; this.creators = []; this.collections = []; }
        setField(key, value) { this.fields[key] = value; }
        getField(key) { return this.fields[key] || ""; }
        setCreators(rows) { this.creators = rows; }
        getCreatorsJSON() { return this.creators; }
        setCollections(ids) { this.collections = ids; }
        setType(id) { this.itemType = id; this.itemTypeID = id; }
        isPDFAttachment() { return false; }
        isRegularItem() { return true; }
        isEditable() { return editable; }
        getAttachments() { return [attachment.id]; }
        async save() { saved.push(this); }
    }
    let parentObj = null;
    if (parent) {
        parentObj = new Item(parent.itemType || "journalArticle");
        parentObj.id = parent.id || 42;
        parentObj.fields = { ...(parent.fields || {}) };
        parentObj.creators = [...(parent.creators || [])];
        parentObj.collections = [...(parent.collections || [18])];
    }
    const byID = new Map([[attachment.id, attachment]]);
    if (parentObj) byID.set(parentObj.id, parentObj);
    const ctx = vm.createContext({
        Zotero: {
            Item,
            ItemTypes: { getID: name => name },
            Items: {
                get: id => byID.get(id) || null,
                getAsync: async id => byID.get(id) || null
            },
            DB: { executeTransaction: fn => fn() },
            PDFWorker: { getRecognizerData: async () => ({ metadata, pages: pages.map(page => {
                const lines = page.split("\n").map(text => {
                    const word = Array(14).fill(0);
                    word[13] = text;
                    return [[word]];
                });
                return [600, 800, [[[[0, 0, 0, 0, lines]]]]];
            }) }) }, logError(error) { throw error; }
        },
        IOUtils: { exists: async () => true }
    });
    for (const file of ["parser.js", "patent-parser.js", "article-parser.js", "article-imprint.js", "bootstrap.js"]) {
        vm.runInContext(fs.readFileSync(path.join(__dirname, "../addon", file), "utf8"), ctx);
    }
    vm.runInContext("active = true", ctx);
    function review(onOpen, targetItems = [attachment]) {
        const win = { openDialog(_url, _name, _flags, state) { onOpen(state); },
            ZoteroPane: { async selectItem() {} } };
        return ctx.reviewAttachments(win, targetItems);
    }
    return { ctx, review, attachment, parentObj, saved };
}

function accept(state) {
    state.fields = { ...state.result.fields, creators: state.creators };
    state.action = "save";
}

test("journal recognition skips one blank PDF leaf and cites the physical page", () => {
    const { ctx } = setup();
    const title = "Tracking water in urban gardens";
    const DOI = "10.1088/example.24";
    const wrapper = ["Garden Physics", "PAPER", title,
        "To cite this article: Lee North 2024 Gard. Phys. 8 020123",
        "View the article online for updates and enhancements.", "IOP Publishing"].join("\n");
    const header = "Gard. Phys. 8 (2024) 020123\nhttps://doi.org/" + DOI;
    const result = ctx.recognize(["", wrapper, header], { source: "pdf" });
    assert.equal(result.itemType, "journalArticle");
    assert.equal(result.fields.DOI, DOI);
    assert.match(result.evidence.title, /^第 2 页/);
    assert.match(result.evidence.DOI, /^第 3 页/);
    for (const [pages, source] of [[["", wrapper, header], "cache"],
        [["", "", wrapper, header], "pdf"], [["References", wrapper, header], "pdf"]]) {
        assert.equal(ctx.recognize(pages, { source }).itemType, null);
    }
    const imprint = ctx.recognize(["", "Garden Physics\n" + title + "\nhttps://doi.org/" + DOI],
        { source: "pdf", metadata: { Title: title, Subject: "Garden Physics, 8 (2024) 20-24. doi:" + DOI } });
    assert.equal(imprint.itemType, "journalArticle");
    assert.match(imprint.evidence.title, /与第 2 页/);
});

test("confirmation files a patent in the original collection with inventor roles", async () => {
    const { review, saved, attachment } = setup();
    await review(state => {
        assert.equal(state.result.itemType, "patent");
        assert.equal(state.editable, true);
        accept(state);
    });
    assert.equal(saved.length, 1);
    const [item] = saved;
    assert.equal(item.itemType, "patent");
    assert.equal(item.fields.assignee, "示例大学");
    assert.equal(item.fields.patentNumber, "CN200000001U");
    assert.equal(item.fields.issueDate, "2025-01-10");
    assert.equal(JSON.stringify(item.creators), JSON.stringify([
        { creatorType: "inventor", name: "张明" }, { creatorType: "inventor", name: "李华" }
    ]));
    assert.deepEqual(item.collections, [18]);
    assert.equal(item.libraryID, attachment.libraryID);
    assert.equal(attachment.parentID, item.id);
});

test("patent recognition advances past one blank PDF leaf and keeps the physical page number", () => {
    const { ctx } = setup();
    const result = ctx.recognize(["\n", cover], { source: "pdf" });
    assert.equal(result.itemType, "patent");
    assert.match(result.evidence.title, /^第 2 页/);
    for (const [pages, source] of [[["References", cover], "pdf"], [["", cover], "cache"]]) {
        assert.equal(ctx.recognize(pages, { source }).itemType, null);
    }
});

test("a read-only library or orphan parent can only be previewed", async () => {
    for (const options of [{ parentID: 42 }, { editable: false }, { parent: { id: 42, itemType: "journalArticle" }, editable: false }]) {
        const { review, saved } = setup(options);
        await review(state => {
            assert.equal(state.editable, false);
            assert.equal(state.mode, "preview");
            accept(state);
        });
        assert.equal(saved.length, 0);
    }
});

test("an unrecognized editable PDF still allows choosing item type and saving manually", async () => {
    const { review, saved, attachment } = setup({ pages: ["示例期刊\n论文参考文献\nCN200000001U"] });
    await review(state => {
        assert.equal(state.editable, true);
        assert.equal(state.mode, "create");
        assert.equal(state.result.itemType, null);
        assert.ok(state.itemTypes.thesis);
        state.itemType = "thesis";
        state.fields = {
            title: "手工补录测试论文",
            university: "中国科学技术大学",
            thesisType: "博士学位论文",
            date: "2025-10-26",
            creators: [{ creatorType: "author", name: "刘子豪" }]
        };
        state.action = "save";
    });
    assert.equal(saved.length, 1);
    assert.equal(saved[0].itemType, "thesis");
    assert.equal(saved[0].fields.date, "2025-10-26");
    assert.equal(attachment.parentID, saved[0].id);
});

test("an existing incomplete parent item can be updated in-place from either the PDF or parent item", async () => {
    const thesisCover = [
        "中国科学技术大学",
        "博士学位论文",
        "基于 GPU 并行计算的快速蒙特卡罗",
        "剂量计算方法研究",
        "作者姓名： 刘子豪",
    ].join("\n");
    const parentSeed = {
        id: 42,
        itemType: "journalArticle",
        fields: { title: "基于GPU并行计算的快速蒙特卡罗剂量计算方法研究", language: "zh", libraryCatalog: "Zotero" },
        creators: [],
        collections: [18]
    };
    for (const useParentTarget of [false, true]) {
        const { review, saved, parentObj } = setup({ pages: [thesisCover], parent: parentSeed });
        await review(state => {
            assert.equal(state.editable, true);
            assert.equal(state.mode, "update");
            assert.equal(state.itemType, "thesis");
            assert.equal(state.existing.fields.libraryCatalog, undefined);
            state.fields = {
                ...state.result.fields,
                date: "2025-10-26",
                creators: state.creators
            };
            state.action = "save";
        }, useParentTarget ? [parentObj] : undefined);
        assert.equal(saved.length, 1);
        assert.equal(saved[0].id, 42);
        assert.equal(saved[0].itemType, "thesis");
        assert.equal(saved[0].fields.university, "中国科学技术大学");
        assert.equal(saved[0].fields.thesisType, "博士学位论文");
        assert.equal(saved[0].fields.date, "2025-10-26");
        assert.equal(saved[0].fields.language, "zh-CN");
        assert.equal(saved[0].fields.libraryCatalog, "");
        assert.equal(JSON.stringify(saved[0].creators), JSON.stringify([{ creatorType: "author", name: "刘子豪" }]));
        assert.equal(JSON.stringify(saved[0].collections), JSON.stringify([18]));
    }
});

test("review.js supports editing missing dates, switching item types, and updating existing items", () => {
    class MockClassList {
        constructor() { this.set = new Set(); }
        toggle(name, force) {
            if (force === undefined) this.set.has(name) ? this.set.delete(name) : this.set.add(name);
            else if (force) this.set.add(name);
            else this.set.delete(name);
        }
        contains(name) { return this.set.has(name); }
    }
    class MockElement {
        constructor(tag) {
            this.tagName = tag;
            this.children = [];
            this.listeners = new Map();
            this.classList = new MockClassList();
            this.attributes = {};
            this._value = "";
            this.hidden = false;
            this.disabled = false;
            this.readOnly = false;
            this.required = false;
            this.textContent = "";
        }
        set id(v) { this._id = v; byIdMap.set(v, this); }
        get id() { return this._id; }
        get value() { return this._value; }
        set value(v) { this._value = String(v); }
        get childElementCount() { return this.children.length; }
        append(...nodes) { this.children.push(...nodes); }
        replaceChildren(...nodes) { this.children = [...nodes]; }
        setAttribute(k, v) { this.attributes[k] = v; }
        addEventListener(type, fn) {
            if (!this.listeners.has(type)) this.listeners.set(type, []);
            this.listeners.get(type).push(fn);
        }
        dispatch(type, event = { preventDefault() {} }) {
            for (const fn of this.listeners.get(type) || []) fn(event);
        }
        focus() {}
    }
    const byIdMap = new Map();
    const docListeners = new Map();
    const winListeners = new Map();
    for (const id of ["filename", "source", "save", "stop", "position", "skip", "warnings", "fields", "evidence", "evidence-section", "pages"]) {
        const el = new MockElement(id === "fields" ? "form" : "div");
        el.id = id;
    }
    let closed = false;
    const reviewArg = {
        filename: "test.pdf",
        input: { source: "pdf", notice: "来源为原 PDF 的前 2 页。", pages: ["第一页", ""] },
        result: {
            itemType: null,
            fields: {},
            evidence: {},
            warnings: ["未找到能够确认题名的学位论文题名页，请核对原文。"]
        },
        editable: true,
        mode: "update",
        existing: {
            id: 42,
            itemType: "journalArticle",
            fields: { title: "已有题名", language: "zh" },
            creators: []
        },
        itemTypes: {
            journalArticle: { title: "文章题名", authors: "作者", publicationTitle: "期刊名称", date: "日期", language: "语言" },
            thesis: { title: "论文题名", authors: "作者", university: "授予单位", thesisType: "学位类型", date: "日期", language: "语言" }
        },
        itemType: "journalArticle",
        creators: [],
        position: 1,
        total: 1,
        action: "stop"
    };
    const sandbox = vm.createContext({
        window: {
            arguments: [reviewArg],
            addEventListener: (t, fn) => winListeners.set(t, fn),
            close: () => { closed = true; }
        },
        document: {
            getElementById: id => byIdMap.get(id) || null,
            createElement: tag => new MockElement(tag),
            addEventListener: (t, fn) => docListeners.set(t, fn)
        }
    });
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../addon/review.js"), "utf8"), sandbox);
    winListeners.get("DOMContentLoaded")();

    assert.equal(byIdMap.get("save").textContent, "更新条目");
    assert.equal(byIdMap.get("date").classList.contains("missing"), true);
    assert.equal(byIdMap.get("title").value, "已有题名");

    // Switch type to thesis, enter missing date and author, then submit
    byIdMap.get("itemType").value = "thesis";
    byIdMap.get("itemType").dispatch("change");
    byIdMap.get("date").value = "2025-10-26";
    byIdMap.get("date").dispatch("input");
    assert.equal(byIdMap.get("date").classList.contains("missing"), false);
    byIdMap.get("university").value = "中国科学技术大学";
    byIdMap.get("university").dispatch("input");
    byIdMap.get("authors").value = "刘子豪";
    byIdMap.get("authors").dispatch("input");
    byIdMap.get("fields").dispatch("submit");

    assert.equal(closed, true);
    assert.equal(reviewArg.action, "save");
    assert.equal(reviewArg.itemType, "thesis");
    assert.equal(reviewArg.fields.title, "已有题名");
    assert.equal(reviewArg.fields.date, "2025-10-26");
    assert.equal(reviewArg.fields.university, "中国科学技术大学");
    assert.equal(JSON.stringify(reviewArg.fields.creators), JSON.stringify([{ creatorType: "author", name: "刘子豪" }]));
});

test("a cancelled review and a concurrent reparent both avoid creating another item", async () => {
    const { review, ctx, saved, attachment } = setup();
    await review(state => { state.action = "stop"; });
    attachment.parentID = 42;
    await assert.rejects(ctx.createParent(attachment.id, "patent", { title: "示例" }), /已归入父条目/);
    assert.equal(saved.length, 0);
});

test("initials preserve a multipart family name in the review and creator data", () => {
    const { ctx } = setup();
    const [creator] = ctx.asCreators("thesis", { authors: ["A.B. Van der Meer"] });
    assert.equal(creator.firstName, "A.B.");
    assert.equal(creator.lastName, "Van der Meer");
    assert.equal(creator.creatorType, "author");
    const [articleAuthor] = ctx.asCreators("journalArticle", { authors: ["Robin Van den Berg"] });
    assert.equal(articleAuthor.firstName, "Robin");
    assert.equal(articleAuthor.lastName, "Van den Berg");
});

test("saving a thesis preserves each reviewed identifier in its supported field or Extra", async () => {
    for (const supported of [[], ["DOI"], ["ISBN"], ["DOI", "ISBN"]]) {
        const { ctx, saved } = setup();
        ctx.Zotero.ItemFields = { getID: name => name, isValidForType: name => supported.includes(name) };
        const identifiers = { DOI: "10.1234/gardens", ISBN: "9780306406157" };
        await ctx.createParent(1, "thesis", { title: "Urban gardens", creators: [], ...identifiers });
        const fields = saved[0].fields;
        const extra = [];
        for (const [key, value] of Object.entries(identifiers)) {
            if (supported.includes(key)) assert.equal(fields[key], value);
            else {
                assert.equal(fields[key], undefined);
                extra.push(`${key}: ${value}`);
            }
        }
        assert.equal(fields.extra || "", extra.join("\n"));
    }
});
test("the PDF menu can file a reviewed journal article and preview a parented copy", async () => {
    const title = "Counting tree rings in old oaks";
    const metadata = { Title: title, Subject: "Journal of Forest Ecology, 21 (2022) 13-19. doi:10.1234/forests.7" };
    const pages = [[title, "Mira West", "Journal of Forest Ecology", "DOI: 10.1234/forests.7"].join("\n")];
    for (const parentID of [null, 42]) {
        const { review, saved, attachment } = setup({ parentID, metadata, pages });
        await review(state => {
            assert.equal(state.result.itemType, "journalArticle");
            assert.equal(state.editable, parentID === null);
            assert.ok(state.labels.publicationTitle);
            accept(state);
        });
        if (parentID) assert.equal(saved.length, 0);
        else {
            assert.equal(saved[0].itemType, "journalArticle");
            assert.equal(saved[0].fields.DOI, "10.1234/forests.7");
            assert.equal(saved[0].fields.publicationTitle, "Journal of Forest Ecology");
            assert.equal(saved[0].fields.pages, "13-19");
            assert.deepEqual(saved[0].collections, [18]);
            assert.equal(attachment.parentID, saved[0].id);
        }
    }
});

test("startup registers MenuManager on Zotero 8-11 and falls back to #zotero-itemmenu on Zotero 7", async () => {
    const addonDir = path.join(__dirname, "../addon");
    const runLifecycle = async ({ hasMenuManager }) => {
        const attachment = {
            id: 1, libraryID: 3, parentID: null, attachmentFilename: "sample.pdf",
            isPDFAttachment: () => true, isTopLevelItem: () => true, isEditable: () => true,
            getCollections: () => [], getFilePathAsync: async () => "sample.pdf",
            getField: () => "sample.pdf", async save() {}
        };
        const registered = [];
        const unregistered = [];
        let destructed = 0;
        let opened = 0;
        const popupListeners = new Map();
        const itemListeners = new Map();
        const menuitem = {
            attrs: {}, hidden: false, disabled: false, removed: false,
            setAttribute(k, v) { this.attrs[k] = v; },
            addEventListener(t, fn) { itemListeners.set(t, fn); },
            removeEventListener(t) { itemListeners.delete(t); },
            remove() { this.removed = true; }
        };
        const popup = {
            appended: [],
            addEventListener(t, fn) { popupListeners.set(t, fn); },
            removeEventListener(t) { popupListeners.delete(t); },
            append(el) { this.appended.push(el); }
        };
        const win = {
            closed: false,
            ZoteroPane: { getSelectedItems: () => [attachment], async selectItem() {} },
            document: {
                getElementById: id => id === "zotero-itemmenu" ? popup : null,
                createXULElement: () => menuitem
            },
            openDialog(_u, _n, _f, state) { opened++; state.action = "stop"; }
        };
        const ctx = vm.createContext({
            APP_SHUTDOWN: 2,
            Components: {
                classes: {
                    "@mozilla.org/addons/addon-manager-startup;1": {
                        getService: () => ({ registerChrome: () => ({ destruct() { destructed++; } }) })
                    }
                },
                interfaces: { amIAddonManagerStartup: {} }
            },
            Services: {
                io: { newURI: u => u },
                scriptloader: {
                    loadSubScript(url, target) {
                        const file = url.split("/").pop();
                        vm.runInContext(fs.readFileSync(path.join(addonDir, file), "utf8"), ctx);
                        void target;
                    }
                }
            },
            IOUtils: { exists: async () => true },
            Zotero: {
                initializationPromise: Promise.resolve(),
                getMainWindows: () => [],
                PDFWorker: {
                    getRecognizerData: async () => ({
                        metadata: {},
                        pages: [cover].map(page => [600, 800, [[[[0, 0, 0, 0, page.split("\n").map(t => { const w = Array(14).fill(0); w[13] = t; return [[w]]; })]]]]])
                    })
                },
                logError(e) { throw e; },
                ...(hasMenuManager ? {
                    MenuManager: {
                        registerMenu(opts) { registered.push(opts); return opts.menuID; },
                        unregisterMenu(id) { unregistered.push(id); }
                    }
                } : {})
            }
        });
        vm.runInContext(fs.readFileSync(path.join(addonDir, "bootstrap.js"), "utf8"), ctx);
        await ctx.startup({ id: "thesis-cover-metadata@local", resourceURI: { spec: "file:///addon/" } });
        ctx.onMainWindowLoad({ window: win });
        if (hasMenuManager) {
            assert.equal(registered.length, 1);
            assert.equal(registered[0].target, "main/library/item");
            let visible = null;
            let enabled = null;
            const elemAttrs = {};
            registered[0].menus[0].onShowing({}, {
                items: [attachment],
                menuElem: { setAttribute(k, v) { elemAttrs[k] = v; } },
                setVisible(v) { visible = v; },
                setEnabled(v) { enabled = v; }
            });
            assert.equal(visible, true);
            assert.equal(enabled, true);
            assert.equal(elemAttrs.label, "用书目拾页识别 PDF 题录…");
            assert.equal(popup.appended.length, 0);
        }
        else {
            assert.equal(popup.appended.length, 1);
            popupListeners.get("popupshowing")({ target: {} });
            assert.equal(menuitem.hidden, false);
            win.ZoteroPane.getSelectedItems = () => [];
            popupListeners.get("popupshowing")({ target: popup });
            assert.equal(menuitem.hidden, true);
            win.ZoteroPane.getSelectedItems = () => [attachment];
            popupListeners.get("popupshowing")({ target: popup });
            assert.equal(menuitem.hidden, false);
            itemListeners.get("command")();
            await new Promise(resolve => setTimeout(resolve, 10));
            assert.equal(opened, 1);
            ctx.onMainWindowUnload({ window: win });
            assert.equal(menuitem.removed, true);
            assert.equal(popupListeners.size, 0);
        }
        ctx.shutdown({}, 1);
        assert.equal(destructed, 1);
        if (hasMenuManager) assert.deepEqual(JSON.stringify(unregistered), JSON.stringify(["metafolio-review"]));
    };
    await runLifecycle({ hasMenuManager: true });
    await runLifecycle({ hasMenuManager: false });
});

test("two-column English USPTO patent uses word coordinates and splits Western inventors", async () => {
    function makeLine(parts) {
        const words = [];
        for (const [xMin, xMax, text, spaceAfter = 1] of parts) {
            const w = Array(14).fill(0);
            w[0] = xMin; w[2] = xMax; w[5] = spaceAfter; w[13] = text;
            words.push(w);
        }
        return [words];
    }
    const rawLines = [
        makeLine([[382, 452, "US007 113217B2", 0]]),
        makeLine([[79, 258, "(12) United States Patent", 0]]),
        makeLine([[97, 159, "Nilson et al.", 1], [429, 527, "US 7,113,217 B2", 0]]),
        makeLine([[460, 526, "Sep. 26, 2006", 0]]),
        makeLine([[324, 402, "(10) Patent No.:", 0]]),
        makeLine([[324, 422, "(45) Date of Patent:", 0]]),
        makeLine([[79, 261, "(54) MULTI-VIEW IMAGING APPARATUS", 1], [331, 462, "6,217,847 B1 4/2001 Contag et al.", 0]]),
        makeLine([[79, 290, "(75) Inventors: David Nilson, Walnut Creek, CA (US);", 1], [332, 469, "6,321,111 B1 11/2001 Perelman et al.", 0]]),
        makeLine([[144, 288, "Michael D. Cable, Danville, CA (US);", 1], [367, 479, "R 29: Sight tos et al", 0]]),
        makeLine([[144, 282, "Bradley W. Rice, Danville, CA (US)", 1], [331, 527, "6,642,953 B1 * 11/2003 Nieto Velasco et al.", 0]]),
        makeLine([[79, 284, "(73) Assignee: Xenogen Corporation, Alameda, CA", 1], [331, 528, "6,775,567 B1 * 8/2004 Cable et al.", 0]]),
        makeLine([[144, 162, "(US)", 1], [331, 528, "6,919,919 B1 * 7/2005 Nelson et al.", 0]]),
        makeLine([[212, 221, "- 0", 1], [331, 527, "6,963,375 B1 * 11/2005 Lundberg", 0]]),
        makeLine([[79, 185, "(21) Appl. No.: 09/905,668", 1], [372, 468, "OTHER PUBLICATIONS", 0]]),
        makeLine([[79, 193, "(22) Filed: Jul. 13, 2001", 1], [312, 528, "Benaron, David A., A System for Imaging", 0]]),
    ];
    const { ctx, review, saved, attachment } = setup();
    ctx.Zotero.PDFWorker.getRecognizerData = async () => ({
        metadata: {},
        pages: [[614.4, 792, [[[[0, 0, 0, 0, rawLines]]]]]]
    });
    await review(state => {
        assert.equal(state.result.itemType, "patent");
        assert.equal(state.editable, true);
        assert.equal(JSON.stringify(state.result.warnings), JSON.stringify([]));
        accept(state);
    });
    assert.equal(saved.length, 1);
    const [item] = saved;
    assert.equal(item.itemType, "patent");
    assert.equal(item.fields.title, "MULTI-VIEW IMAGING APPARATUS");
    assert.equal(item.fields.patentNumber, "US7113217B2");
    assert.equal(item.fields.issueDate, "2006-09-26");
    assert.equal(item.fields.applicationNumber, "09/905,668");
    assert.equal(item.fields.filingDate, "2001-07-13");
    assert.equal(item.fields.assignee, "Xenogen Corporation");
    assert.equal(item.fields.country, "US");
    assert.equal(item.fields.language, "en");
    assert.equal(JSON.stringify(item.creators), JSON.stringify([
        { creatorType: "inventor", firstName: "David", lastName: "Nilson" },
        { creatorType: "inventor", firstName: "Michael D.", lastName: "Cable" },
        { creatorType: "inventor", firstName: "Bradley W.", lastName: "Rice" }
    ]));
    assert.equal(attachment.parentID, item.id);
});

test("resolvePDFTargets prefers main article PDF over supplementary PDF on multi-attachment parents", () => {
    const { ctx } = setup();
    const supp = { id: 10, deleted: false, attachmentFilename: "paper_Supplementary_Material.pdf", isPDFAttachment: () => true, getField: () => "Supplementary Material" };
    const main = { id: 11, deleted: false, attachmentFilename: "main_article.pdf", isPDFAttachment: () => true, getField: () => "main_article.pdf" };
    const parent = { id: 20, deleted: false, isPDFAttachment: () => false, isRegularItem: () => true, getAttachments: () => [10, 11] };
    ctx.Zotero.Items.get = id => ({ 10: supp, 11: main, 20: parent }[id] || null);
    const targets = ctx.resolvePDFTargets([parent]);
    assert.equal(targets.length, 1);
    assert.equal(targets[0].id, 11);
});

test("batch review supports navigating back to the previous attachment", async () => {
    const { ctx } = setup();
    const att1 = {
        id: 1, libraryID: 3, parentID: null, attachmentFilename: "first.pdf",
        isPDFAttachment: () => true, isTopLevelItem: () => true, isEditable: () => true,
        getCollections: () => [], getFilePathAsync: async () => "first.pdf", getField: () => "first.pdf", async save() {}
    };
    const att2 = {
        id: 2, libraryID: 3, parentID: null, attachmentFilename: "second.pdf",
        isPDFAttachment: () => true, isTopLevelItem: () => true, isEditable: () => true,
        getCollections: () => [], getFilePathAsync: async () => "second.pdf", getField: () => "second.pdf", async save() {}
    };
    const visited = [];
    const actions = ["skip", "prev", "skip", "skip"];
    const win = {
        closed: false,
        openDialog(_u, _n, _f, state) {
            visited.push(state.filename);
            state.action = actions.shift() || "stop";
        },
        ZoteroPane: { async selectItem() {} }
    };
    await ctx.reviewAttachments(win, [att1, att2]);
    assert.deepEqual(visited, ["first.pdf", "second.pdf", "first.pdf", "second.pdf"]);
});

test("review.js merges patent extra lines, splits pasted Western authors, restores original values, and submits on Ctrl+Enter", () => {
    class MockClassList {
        constructor() { this.set = new Set(); }
        toggle(name, force) {
            if (force === undefined) this.set.has(name) ? this.set.delete(name) : this.set.add(name);
            else if (force) this.set.add(name);
            else this.set.delete(name);
        }
        contains(name) { return this.set.has(name); }
    }
    class MockElement {
        constructor(tag) {
            this.tagName = tag;
            this.children = [];
            this.listeners = new Map();
            this.classList = new MockClassList();
            this.attributes = {};
            this._value = "";
            this.hidden = false;
            this.disabled = false;
            this.readOnly = false;
            this.required = false;
            this.textContent = "";
        }
        set id(v) { this._id = v; byIdMap.set(v, this); }
        get id() { return this._id; }
        get value() { return this._value; }
        set value(v) { this._value = String(v); }
        get childElementCount() { return this.children.length; }
        append(...nodes) { this.children.push(...nodes); }
        replaceChildren(...nodes) { this.children = [...nodes]; }
        setAttribute(k, v) { this.attributes[k] = v; }
        addEventListener(type, fn) {
            if (!this.listeners.has(type)) this.listeners.set(type, []);
            this.listeners.get(type).push(fn);
        }
        dispatch(type, event = { preventDefault() {} }) {
            for (const fn of this.listeners.get(type) || []) fn(event);
        }
        focus() {}
    }
    const byIdMap = new Map();
    const docListeners = new Map();
    const winListeners = new Map();
    for (const id of ["filename", "source", "save", "stop", "position", "prev", "skip", "warnings", "fields", "evidence", "evidence-section", "pages"]) {
        const el = new MockElement(id === "fields" ? "form" : "div");
        el.id = id;
    }
    let closed = false;
    const reviewArg = {
        filename: "patent.pdf",
        input: { source: "pdf", notice: "来源为原 PDF。", pages: ["(54) Test"] },
        result: {
            itemType: "patent",
            fields: { title: "New Patent Title", extra: "Publication Date: 2025-01-01\nApplicant: New Corp" },
            evidence: { title: "第 1 页 · New Patent Title" },
            warnings: []
        },
        editable: true,
        mode: "update",
        existing: {
            id: 99,
            itemType: "patent",
            fields: {
                title: "Old Patent Title",
                extra: "Citation Key: mykey2025\nApplicant: Old Corp"
            },
            creators: []
        },
        itemTypes: {
            patent: { title: "专利名称", inventors: "发明人", patentNumber: "专利文献号", filingDate: "申请日", extra: "其他著录事项" }
        },
        itemType: "patent",
        creators: [],
        position: 2,
        total: 3,
        action: "stop"
    };
    const sandbox = vm.createContext({
        window: {
            arguments: [reviewArg],
            addEventListener: (t, fn) => winListeners.set(t, fn),
            close: () => { closed = true; }
        },
        document: {
            getElementById: id => byIdMap.get(id) || null,
            createElement: tag => new MockElement(tag),
            addEventListener: (t, fn) => docListeners.set(t, fn)
        }
    });
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../addon/review.js"), "utf8"), sandbox);
    winListeners.get("DOMContentLoaded")();

    // Extra preserves Citation Key while updating Applicant and adding Publication Date
    assert.equal(byIdMap.get("extra").value, "Citation Key: mykey2025\nPublication Date: 2025-01-01\nApplicant: New Corp");
    assert.equal(byIdMap.get("title").classList.contains("changed"), true);
    assert.equal(byIdMap.get("prev").hidden, false);

    // Manual Western names without comma split properly, while Chinese & org stay single-field
    byIdMap.get("inventors").value = "John Smith\nRobin Van den Berg\n张明\nAcme Research Institute";
    byIdMap.get("inventors").dispatch("input");

    // Ctrl+Enter submits the form
    docListeners.get("keydown")({ ctrlKey: true, key: "Enter", preventDefault() {} });
    assert.equal(closed, true);
    assert.equal(reviewArg.action, "save");
    assert.equal(JSON.stringify(reviewArg.fields.creators), JSON.stringify([
        { creatorType: "inventor", firstName: "John", lastName: "Smith" },
        { creatorType: "inventor", firstName: "Robin", lastName: "Van den Berg" },
        { creatorType: "inventor", name: "张明" },
        { creatorType: "inventor", name: "Acme Research Institute" }
    ]));
});

test("recognize supports arXiv preprint, watermark cover leaf skip, and generic fallback prefill", () => {
    const { ctx } = setup();

    // arXiv preprint recognition
    const arxiv = ctx.recognize([[
        "arXiv:2405.12345v2 [physics.med-ph] 14 May 2024",
        "Fast Monte Carlo dose engine for ultra-high dose rate beams",
        "Mira West and Rowan South",
        "Abstract: We present a fast Monte Carlo dose engine."
    ].join("\n")], { source: "pdf" });
    assert.equal(arxiv.itemType, "preprint");
    assert.equal(arxiv.fields.repository, "arXiv");
    assert.equal(arxiv.fields.archiveID, "arXiv:2405.12345v2");
    assert.equal(arxiv.fields.DOI, "10.48550/arXiv.2405.12345");
    assert.equal(arxiv.fields.date, "2024");
    assert.equal(arxiv.fields.title, "Fast Monte Carlo dose engine for ultra-high dose rate beams");

    // Watermark cover leaf skipped when followed by a recognized document
    const watermark = "See discussions, stats, and author profiles for this publication on ResearchGate\nDownloaded from Example Repository";
    const coverSkipped = ctx.recognize([watermark, [
        "arXiv:2501.00421v1 [cs.CV] 3 Jan 2025",
        "Structured light depth sensing under ambient glare",
        "Mira West"
    ].join("\n")], { source: "pdf" });
    assert.equal(coverSkipped.itemType, "preprint");
    assert.equal(coverSkipped.fields.archiveID, "arXiv:2501.00421v1");

    // Generic fallback prefill when no template matches (keeps itemType: null)
    const fallback = ctx.recognize([[
        "Unknown Society Quarterly",
        "A Novel Calibration Method for Dosimeters",
        "Copyright 2024 Unknown Society",
        "DOI: 10.9999/example.2024.001",
        "This paper investigates a novel calibration method for radiation dosimeters in clinical practice."
    ].join("\n")], { source: "pdf", metadata: { Title: "A Novel Calibration Method for Dosimeters" } });
    assert.equal(fallback.itemType, null);
    assert.equal(fallback.fields.DOI, "10.9999/example.2024.001");
    assert.equal(fallback.fields.title, "A Novel Calibration Method for Dosimeters");
    assert.equal(fallback.fields.date, "2024");
    assert.equal(fallback.fields.language, "en");
    assert.ok(fallback.warnings.some(w => w.includes("兜底预填")));

    // Patent (57) abstract extraction
    const cnPatent = ctx.recognize([[
        "(19)中华人民共和国国家知识产权局",
        "(12)发明专利",
        "(10)授权公告号 CN112345678B",
        "(45)授权公告日 2024.03.15",
        "(21)申请号 202210123456.7",
        "(22)申请日 2022.02.10",
        "(54)发明名称 一种超高剂量率射线剂量监测装置",
        "(73)专利权人 示例大学",
        "(72)发明人 张明 李华",
        "(57)摘要 本发明公开了一种超高剂量率射线剂量监测装置，能够实现微秒级脉冲剂量精确测量。",
        "权利要求书1页 说明书5页"
    ].join("\n")], { source: "pdf" });
    assert.equal(cnPatent.itemType, "patent");
    assert.equal(cnPatent.fields.abstractNote, "本发明公开了一种超高剂量率射线剂量监测装置,能够实现微秒级脉冲剂量精确测量。");
});
