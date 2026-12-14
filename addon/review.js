"use strict";

window.addEventListener("DOMContentLoaded", () => {
    const review = window.arguments[0];
    const byID = id => document.getElementById(id);
    const { editable } = review;
    const { itemType: recognizedType, fields, evidence, warnings } = review.result;
    const typeNames = { patent: "专利", thesis: "学位论文", journalArticle: "期刊文章" };
    const itemTypes = review.itemTypes || (recognizedType ? { [recognizedType]: review.labels || {} } : {});
    let currentType = review.itemType || recognizedType || Object.keys(itemTypes)[0] || "journalArticle";
    const mode = review.mode || (editable ? "create" : "preview");
    const existingFields = mode === "update" ? (review.existing?.fields || {}) : {};
    const draft = {};
    for (const [key, value] of Object.entries(existingFields)) {
        if (typeof value === "string" && value.trim()) draft[key] = value.trim();
    }
    for (const [key, value] of Object.entries(fields || {})) {
        if (typeof value === "string" && value.trim()) draft[key] = value.trim();
    }
    const formatCreators = list => (list || []).map(creator =>
        creator.name || [creator.lastName, creator.firstName].filter(Boolean).join(", ")
    ).filter(Boolean).join("\n");
    let creatorsText = formatCreators(review.creators);
    if (!creatorsText && mode === "update") creatorsText = formatCreators(review.existing?.creators);

    byID("filename").textContent = review.filename;
    const kind = typeNames[recognizedType];
    const modePrefix = !editable ? "只读预览。" : mode === "update" ? "更新现有条目 · " : "";
    const kindPrefix = kind ? kind + " · " : recognizedType === null && editable ? "未自动匹配类型 · " : "";
    byID("source").textContent = kindPrefix + modePrefix + review.input.notice;
    byID("save").hidden = !editable;
    if (editable) byID("save").textContent = mode === "update" ? "更新条目" : "创建条目";
    if (!editable) byID("stop").textContent = "关闭";
    byID("position").textContent = review.total > 1 ? `第 ${review.position} 篇，共 ${review.total} 篇` : "";
    if (review.total > 1) {
        byID("skip").hidden = false;
        byID("stop").textContent = "结束本批";
    }
    if (warnings.length) {
        byID("warnings").textContent = warnings.join("\n");
        byID("warnings").hidden = false;
    }

    const coreKeys = {
        journalArticle: new Set(["title", "authors", "publicationTitle", "date"]),
        thesis: new Set(["title", "authors", "university", "thesisType", "date"]),
        patent: new Set(["title", "inventors", "patentNumber", "filingDate"])
    };
    const dateKeys = new Set(["date", "filingDate", "issueDate"]);

    function saveVisibleDraft() {
        const creatorKey = currentType === "patent" ? "inventors" : "authors";
        const labels = itemTypes[currentType] || {};
        for (const key of Object.keys(labels)) {
            const control = byID(key);
            if (!control) continue;
            if (key === creatorKey) creatorsText = control.value;
            else draft[key] = control.value;
        }
    }

    function renderFields() {
        const form = byID("fields");
        const evidenceList = byID("evidence");
        form.replaceChildren();
        evidenceList.replaceChildren();

        const labels = itemTypes[currentType] || {};
        const creatorKey = currentType === "patent" ? "inventors" : "authors";

        if (Object.keys(itemTypes).length) {
            const typeLabel = document.createElement("label");
            typeLabel.htmlFor = "itemType";
            typeLabel.textContent = "文献类型";
            const select = document.createElement("select");
            select.id = "itemType";
            select.disabled = !editable;
            for (const typeKey of Object.keys(itemTypes)) {
                const option = document.createElement("option");
                option.value = typeKey;
                option.textContent = typeNames[typeKey] || typeKey;
                select.append(option);
            }
            select.value = currentType;
            select.addEventListener("change", () => {
                saveVisibleDraft();
                currentType = select.value;
                renderFields();
            });
            const wrapper = document.createElement("div");
            wrapper.append(select);
            form.append(typeLabel, wrapper);
        }

        for (const [key, label] of Object.entries(labels)) {
            const caption = document.createElement("label");
            caption.htmlFor = key;
            caption.textContent = label;
            const multiline = ["title", creatorKey, "extra"].includes(key);
            const control = document.createElement(multiline ? "textarea" : "input");
            control.id = key;
            control.readOnly = !editable;
            control.required = key === "title";
            if (multiline) control.rows = 2;
            const wrapper = document.createElement("div");
            wrapper.append(control);
            form.append(caption, wrapper);

            if (key === creatorKey) {
                control.value = creatorsText;
                if (editable) {
                    control.placeholder = "每行一人，未识别可手动填写";
                    const hint = document.createElement("small");
                    hint.id = "names-help";
                    hint.textContent = "每行一人。西文按「姓, 名」填写，中文可直接填写姓名。";
                    control.setAttribute("aria-describedby", hint.id);
                    wrapper.append(hint);
                }
            }
            else {
                control.value = draft[key] || "";
                if (editable) {
                    control.placeholder = dateKeys.has(key)
                        ? "未识别，可手动输入（如 2025-10-26 或 2025）"
                        : "未识别，可手动填写";
                }
            }

            const markMissing = () => {
                const missing = editable && !!coreKeys[currentType]?.has(key) && !control.value.trim();
                control.classList.toggle("missing", missing);
            };
            markMissing();
            control.addEventListener("input", () => {
                if (key === creatorKey) creatorsText = control.value;
                else draft[key] = control.value;
                markMissing();
            });

            const quoteText = evidence[key] || (mode === "update" && existingFields[key] && key !== creatorKey
                ? "原条目已有值 · " + existingFields[key]
                : "");
            if (quoteText) {
                const term = document.createElement("dt");
                term.textContent = label;
                const quote = document.createElement("dd");
                quote.textContent = quoteText;
                evidenceList.append(term, quote);
            }
        }
        byID("evidence-section").hidden = !evidenceList.childElementCount;
    }

    renderFields();

    review.input.pages.forEach((page, index) => {
        const heading = document.createElement("h2");
        heading.textContent = review.input.source === "cache" ? `索引片段 ${index + 1}` : `PDF 第 ${index + 1} 页`;
        const text = document.createElement("pre");
        text.textContent = page || "（本页没有可提取的文字）";
        byID("pages").append(heading, text);
    });
    byID("fields").addEventListener("submit", event => {
        event.preventDefault();
        if (!editable) return;
        saveVisibleDraft();
        if (!byID("title")?.value.trim()) {
            byID("title")?.focus();
            return;
        }
        const labels = itemTypes[currentType] || {};
        const creatorKey = currentType === "patent" ? "inventors" : "authors";
        review.itemType = currentType;
        review.fields = Object.fromEntries(Object.keys(labels).filter(key => key !== creatorKey)
            .map(key => [key, (draft[key] || "").trim()]));
        const creatorType = currentType === "patent" ? "inventor" : "author";
        review.fields.creators = creatorsText.split(/\r?\n/u)
            .map(name => name.trim()).filter(Boolean).map(name => {
                const comma = name.search(/[,，]/u);
                if (comma < 0) return { creatorType, name };
                const lastName = name.slice(0, comma).trim();
                const firstName = name.slice(comma + 1).trim();
                return { creatorType, firstName, lastName };
            });
        review.action = "save";
        window.close();
    });
    byID("skip").addEventListener("click", () => {
        review.action = "skip";
        window.close();
    });
    byID("stop").addEventListener("click", () => window.close());
    document.addEventListener("keydown", event => {
        if (event.key === "Escape") window.close();
    });
});
