# MetaFolio · 书目拾页

[English](README.en.md)

Zotero 没能为 PDF 找到条目时，可以让书目拾页读一读首页。它能离线识别常见期刊文章（含 Wiley、Elsevier、IOP、Springer、APS、MDPI、Frontiers、Optica、Nature/BMC、Oxford、IEEE 等）、arXiv / bioRxiv / medRxiv 预印本、学位论文以及中英文专利，从页面上提取题名、作者、DOI 与摘要等信息；即便未命中已知模板，也会尝试从首页与文档属性中兜底预填关键字段。你可以对照原文修改，再创建或原位更新条目。整个过程都在本机完成。

## 安装

适用于 Zotero 7–11。从[发布页](https://github.com/Aquascend/zotero-metafolio/releases/latest)下载附件中的 `.xpi` 文件。在 Zotero 中打开「工具 → 插件」，点击齿轮，选择「从文件安装插件」，打开刚下载的文件。

如果已安装 1.2.0 或更早版本，请按上面的方法手动升级一次。从 1.3.0 起，Zotero 可以自动检查并安装后续更新。

## 使用

在文库里右键点击 PDF（或已有条目的文献），选择「用书目拾页识别 PDF 题录…」（英文界面下自动切换为 **Extract PDF Metadata with MetaFolio…**）。想确认某一栏是从哪里读到的，可以展开「查看字段依据」；拉宽窗口即可左右对照原文核对。

核对或手动补全未识别的日期、作者等字段后，点「创建条目」或「更新条目」（或按 `Ctrl+Enter` / `Cmd+Enter`）即可保存到文库。弹窗支持在期刊文章、会议论文、预印本、学位论文、专利、报告之间切换类型；更新已有条目时会高亮变更字段并提供「恢复原值」，同时增量保留原有的 `extra` 内容。遇到只读文库会以只读预览打开；遇到纯图片扫描件，请先做文字识别（OCR）。
