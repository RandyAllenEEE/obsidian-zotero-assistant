import { App, Notice, TFile, getFrontMatterInfo, parseYaml, loadPdfJs, requestUrl } from 'obsidian';
import { ZoteroConnectorSettings } from '../types';
import i18n from '../i18n/config';
import { getPdfUri, resolvePdfPath } from './pdfPath';

// Module-level in-flight guard to prevent concurrent summarize calls on the same file
const inFlightFiles = new WeakSet<TFile>();

function sourceInNote(content: string) {
  const info = getFrontMatterInfo(content);
  // MetadataCache can still contain a PDF the user has just removed.
  return getPdfUri(info.exists ? parseYaml(info.frontmatter) : undefined, content);
}

function endpoint(value?: string) {
  try {
    const url = new URL(value?.trim() ?? '');
    if ((url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password) return url.href;
  } catch { /* missing or invalid configuration */ }
  return null;
}

export const summarizePdf = async (
  app: App,
  file: TFile,
  settings: ZoteroConnectorSettings,
  preferredPdfUri?: string | null,
  mode: "manual" | "automatic" = "manual",
  signal?: AbortSignal
) => {
  if (signal?.aborted || inFlightFiles.has(file)) return;
  const originalPath = file.path;
  const valid = () => !signal?.aborted && file.path === originalPath &&
    app.vault.getFileByPath(originalPath) === file;
  const manual = (key: string) => {
    if (mode === 'manual' && !signal?.aborted) new Notice(i18n.t('notices.' + key));
  };
  inFlightFiles.add(file);
  try {
    const url = endpoint(settings.aiApiUrl);
    if (!url) {
      new Notice(i18n.t('notices.aiEndpoint'));
      return;
    }
    if (!settings.aiApiKeyId) {
      new Notice(i18n.t('notices.aiKey'));
      return;
    }

    const fileContent = await app.vault.read(file);

    const originalSource = sourceInNote(fileContent);
    const pdfLink = originalSource || preferredPdfUri?.trim();
    if (!pdfLink) return manual('aiNoPdf');
    if (preferredPdfUri && originalSource && preferredPdfUri !== originalSource) return manual('aiChanged');
    const pdfPath = resolvePdfPath(pdfLink);
    if (!pdfPath) return manual('aiNoPdf');
    const anchor = settings.aiSummaryAnchor || '%% AI Summary %%';
    if (!fileContent.includes(anchor)) return manual('aiAnchor');

    const apiKey = app.secretStorage.getSecret(settings.aiApiKeyId);
    if (!apiKey) {
      new Notice(i18n.t('notices.aiSecret'));
      return;
    }

    manual('aiReading');
    const fs = require('fs') as typeof import('fs');
    const pdfBuffer = await fs.promises.readFile(pdfPath);
    const maxPages = settings.aiMaxPages || 10;
    const textContent = await smartExtractText(pdfBuffer, maxPages);

    if (!textContent || textContent.length < 100) {
      new Notice(i18n.t('notices.aiText'));
      return;
    }

    const prompt = settings.aiPrompt || `
        你是一位电力电子(Power Electronics)领域的资深研究员。请阅读附件摘要，为我（电气工程学生）生成一份专业的学术速读笔记。

        【Markdown 语法硬性要求】
        1. **公式规范**：所有数学符号/变量/公式必须用 LaTeX。
           - 行内：$V_{dc}$，$\\eta$；独立：$$ P = UI $$
           - 禁止使用 unicode 字符表示数学含义。
        2. **结构规范**：
           - 仅使用 **H3 (###)** 及以下的层级作为章节标题。
           - 列表项使用 markdown bullet points (-) 或 有序列表1. 。
           - 关键概念加粗 (**bold**)。

        【自适应分析逻辑】
        请先判断文章是 **研究论文 (Research Paper)** 还是 **综述/教程 (Review/Tutorial)**，并采用对应的分析模板：

        ---
        **分支 A：如果是研究论文 (Research Paper)**
        侧重具体的拓扑、控制或应用。请包含但不限于：

        ### 核心贡献 (Core Contribution)
        - 一句话总结解决了什么痛点（Pain Point）。
        - 明确是提出了新拓扑、新控制还是新调制，并总结技术路线。
        - 提炼做出的创新和效果。

        ### 技术要点与方法 (Methodology)
        - 电路结构或控制环路特点。
        - **关键参数提取**：列出 $V_{in}/V_{out}$、$P_{rated}$、$f_{sw}$、$\\eta$、器件类型(SiC/GaN)等。

        ### 创新与对比 (Innovation & Comparison)
        - 相比 SoA 方案的具体提升（效率/密度/成本）。

        ### 初步评价 (Critical Review)
        - 亮点（如波形干净、思路巧妙）或局限性。

        ---
        **分支 B：如果是综述或教程 (Review/Survey/Tutorial)**
        侧重技术总结和趋势。请包含但不限于：

        ### 综述范围 (Scope & Background)
        - 文章涵盖了哪类技术（如 "MMC 拓扑综述" 或 "宽禁带器件驱动综述"）。
        - 总结的时间跨度和技术维度。

        ### 分类体系 (Classification Taxonomy)
        - **(核心)** 文章是如何对现有技术进行分类的？（例如：按电平数分类、按隔离方式分类）。请清晰地梳理其分类逻辑。

        ### 主流路线对比 (Comparison of Methodologies)
        - 总结不同技术路线的优缺点对比（最好能总结出 tradeoff 关系，如：成本 vs 性能）。

        ### 挑战与趋势 (Challenges & Future Trends)
        - 领域内目前遗留的难点是什么？
        - 作者预测的未来发展方向。

        ---
        请根据文章实际内容自动选择上述一种模板进行输出，保持专业、简洁（简体中文）。
        `;

    const maxText = settings.aiMaxText || 50000;

    manual('aiAnalyzing');

    if (!valid()) return manual('aiChanged');
    const pending = await app.vault.read(file);
    if (!valid() || sourceInNote(pending) !== originalSource || !pending.includes(anchor)) return manual('aiChanged');
    const response = await requestUrl({
      url,
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: settings.aiModel,
        messages: [
          {
            role: "user",
            content: prompt + "\n\n论文内容摘要:\n" + textContent.substring(0, maxText)
          }
        ]
      })
    });

    const aiText = response.json?.choices?.[0]?.message?.content;
    if (typeof aiText !== "string" || !aiText.trim()) throw new Error(i18n.t('notices.aiEmpty'));

    // The user may edit the note while the model is running. Only replace a still-present anchor.
    let inserted = false;
    if (!valid()) return manual('aiChanged');
    await app.vault.process(file, current => {
      if (!valid() || sourceInNote(current) !== originalSource || !current.includes(anchor)) return current;
      inserted = true;
      return current.replace(anchor, () => aiText + "\n\n");
    });
    if (!inserted) return manual('aiChanged');
    manual('aiDone');
  } catch (error) {
    if (!signal?.aborted) new Notice(i18n.t('notices.aiFailed') + ' ' + (error instanceof Error ? error.message : String(error)));
  } finally {
    inFlightFiles.delete(file);
  }
}

// Loading the public PDF.js API avoids opening a temporary leaf or writing a dummy PDF.
export async function smartExtractText(buffer: Buffer, maxPages: number): Promise<string | null> {
  try {
    const pdfjs = await loadPdfJs();
    const task = pdfjs.getDocument({ data: new Uint8Array(buffer) });
    try {
      const doc = await task.promise;
      let fullText = "";
      for (let i = 1; i <= Math.min(doc.numPages, maxPages); i++) {
        const page = await doc.getPage(i);
        const text = await page.getTextContent();
        fullText += text.items.map((item: { str?: string }) => item.str ?? "").join(" ") + "\n";
      }
      return fullText;
    } finally {
      await task.destroy();
    }
  } catch (error) {
    console.error("PDF Parse Error:", error);
    return null;
  }
}
