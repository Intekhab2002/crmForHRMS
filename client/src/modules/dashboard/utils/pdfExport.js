/**
 * PDF export of what the dashboard shows: each widget is captured as it is
 * rendered (html-to-image) and placed on A4 landscape pages (jsPDF) at its
 * grid position, so the PDF looks like the screen. Controls marked
 * `data-export-ignore` (menus, toggles, info buttons) are left out.
 *
 * Both libraries are loaded on first use, keeping them out of the
 * dashboard bundle.
 */
import { WIDGET_ID_ATTRIBUTE, WIDGET_ROOT_ATTRIBUTE } from "../layout/gridMapping";

const PAGE = Object.freeze({ orientation: "landscape", unit: "pt", format: "a4", margin: 28, gap: 10 });
const IGNORE_ATTRIBUTE = "data-export-ignore";
/** A single small widget (a KPI) is enlarged at most this much. */
const MAX_SINGLE_WIDGET_SCALE = 2;

const TEXT = Object.freeze({ title: [17, 24, 39], muted: [100, 116, 139] });

async function loadLibraries() {
  const [{ jsPDF }, htmlToImage] = await Promise.all([import("jspdf"), import("html-to-image")]);
  return { jsPDF, htmlToImage };
}

const keepNode = (node) => !(node instanceof Element && node.hasAttribute(IGNORE_ATTRIBUTE));

/**
 * A capture function for nodes under `root`. Web fonts are embedded once
 * and reused for every widget; without them the capture falls back to
 * system fonts rather than failing.
 */
async function createCapture(htmlToImage, root) {
  let fontEmbedCSS = "";
  try {
    fontEmbedCSS = await htmlToImage.getFontEmbedCSS(root);
  } catch {
    // Fonts not readable (e.g. cross-origin): keep going with system fonts.
  }
  return (node) =>
    htmlToImage.toPng(node, {
      pixelRatio: 2,
      backgroundColor: "#ffffff",
      filter: keepNode,
      fontEmbedCSS,
      skipFonts: !fontEmbedCSS,
    });
}

function createDocument(jsPDF) {
  const doc = new jsPDF({ orientation: PAGE.orientation, unit: PAGE.unit, format: PAGE.format, compress: true });
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  return { doc, width, height, contentWidth: width - 2 * PAGE.margin, bottom: height - PAGE.margin };
}

/** Title and scope lines; returns the y where content starts. */
function drawHeader({ doc, contentWidth }, { title, subtitle }) {
  let y = PAGE.margin + 14;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.setTextColor(...TEXT.title);
  doc.text(title, PAGE.margin, y);

  if (subtitle) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(...TEXT.muted);
    const lines = doc.splitTextToSize(subtitle, contentWidth);
    y += 16;
    doc.text(lines, PAGE.margin, y);
    y += (lines.length - 1) * 11;
  }
  return y + 14;
}

function drawFooters({ doc, width, height }, label) {
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...TEXT.muted);
    doc.text(`${label} · Page ${page} of ${pages}`, width - PAGE.margin, height - 12, { align: "right" });
  }
}

/**
 * The element to capture for each widget in the grid. Not the grid item
 * itself: the grid places it with `transform: translate(x, y)`, which the
 * capture copies onto its clone, so the picture would be drawn shifted by the
 * widget's grid offset, cut off, or blank for widgets lower on the page.
 */
function widgetRoots(container) {
  return [...container.querySelectorAll(`[${WIDGET_ID_ATTRIBUTE}]`)].map(
    (item) => item.querySelector(`[${WIDGET_ROOT_ATTRIBUTE}]`) ?? item,
  );
}

/** Group widgets into horizontal bands that never split across pages. */
function toBands(items) {
  const bands = [];
  for (const item of items) {
    const band = bands.at(-1);
    if (band && item.rect.top < band.bottom - 1) {
      band.items.push(item);
      band.bottom = Math.max(band.bottom, item.rect.bottom);
    } else {
      bands.push({ top: item.rect.top, bottom: item.rect.bottom, items: [item] });
    }
  }
  return bands;
}

/**
 * The whole dashboard grid, laid out like the screen.
 *
 * @param {object} options
 * @param {HTMLElement} options.container Element containing the grid items.
 * @param {string} options.title
 * @param {string} [options.subtitle] Scope: period, filters, generation time.
 * @param {string} options.fileName
 */
export async function exportDashboardPdf({ container, title, subtitle, fileName }) {
  const { jsPDF, htmlToImage } = await loadLibraries();
  const page = createDocument(jsPDF);
  const capture = await createCapture(htmlToImage, container);

  const origin = container.getBoundingClientRect();
  const scale = page.contentWidth / origin.width;
  const items = widgetRoots(container)
    .map((node) => ({ node, rect: node.getBoundingClientRect() }))
    .sort((a, b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left);

  let y = drawHeader(page, { title, subtitle });
  let pageTop = y;

  for (const band of toBands(items)) {
    const height = (band.bottom - band.top) * scale;
    if (y + height > page.bottom && y > pageTop) {
      page.doc.addPage();
      y = PAGE.margin;
      pageTop = y;
    }
    // A band taller than a page is shrunk to fit rather than cut.
    const fit = Math.min(1, (page.bottom - y) / height);

    for (const { node, rect } of band.items) {
      const image = await capture(node);
      page.doc.addImage(
        image,
        "PNG",
        PAGE.margin + (rect.left - origin.left) * scale * fit,
        y + (rect.top - band.top) * scale * fit,
        rect.width * scale * fit,
        rect.height * scale * fit,
        undefined,
        "FAST",
      );
    }
    y += height * fit + PAGE.gap;
  }

  drawFooters(page, title);
  page.doc.save(fileName);
}

/**
 * One widget, as shown (grid cell or maximized), fitted to the page.
 *
 * @param {object} options
 * @param {HTMLElement} options.node The widget element.
 */
export async function exportWidgetPdf({ node, title, subtitle, fileName }) {
  const { jsPDF, htmlToImage } = await loadLibraries();
  const page = createDocument(jsPDF);
  const capture = await createCapture(htmlToImage, node);

  const rect = node.getBoundingClientRect();
  const top = drawHeader(page, { title, subtitle });
  const ratio = Math.min(page.contentWidth / rect.width, (page.bottom - top) / rect.height, MAX_SINGLE_WIDGET_SCALE);

  page.doc.addImage(await capture(node), "PNG", PAGE.margin, top, rect.width * ratio, rect.height * ratio, undefined, "FAST");
  drawFooters(page, title);
  page.doc.save(fileName);
}

/** "Management dashboard" -> "Management-dashboard-2026-12-10.pdf" */
export function pdfFileName(label, date = new Date()) {
  const slug = String(label).trim().replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "") || "dashboard";
  const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
  return `${slug}-${day}.pdf`;
}
