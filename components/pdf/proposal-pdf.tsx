import { Document, Page, View, Text, StyleSheet, Font } from "@react-pdf/renderer";
import { brandTheme, readableOn } from "@/lib/proposals/branding";
import { computeTotals, isIncluded, money } from "@/lib/proposals/totals";
import { parseBody, parseInline, type BodyBlock } from "@/lib/proposals/richtext";
import { allLineItems, proposalTabs, type Proposal, type ProposalContent, type ProposalLineItem, type ProposalSection } from "@/lib/proposals/types";
import { inferKindFromItems, inferKindFromTerms, serviceTermLine } from "@/lib/proposals/contract-terms";

Font.registerHyphenationCallback((word) => [word]);

const INK = "#111111";
const SOFT = "#3A3733";
const MUTED = "#8A867F";
const LINE = "#E8E5DE";

const styles = StyleSheet.create({
  page: { paddingTop: 72, paddingBottom: 64, paddingHorizontal: 64, fontFamily: "Helvetica", color: INK, fontSize: 10.5, lineHeight: 1.6 },
  cover: { padding: 0 },
  coverFill: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  eyebrow: { position: "absolute", top: 56, left: 56, fontSize: 9, letterSpacing: 2.2, fontFamily: "Helvetica-Bold" },
  eyebrowRight: { position: "absolute", top: 56, right: 56, fontSize: 9, letterSpacing: 2.2, fontFamily: "Helvetica-Bold" },
  coverTitleWrap: { position: "absolute", bottom: 96, left: 56, right: 56 },
  coverTitle: { fontSize: 54, fontFamily: "Helvetica-Bold", letterSpacing: -1.2, lineHeight: 1.03 },
  coverSubject: { marginTop: 12, fontSize: 16, fontFamily: "Helvetica-Bold", lineHeight: 1.25, maxWidth: 440 },
  coverSub: { marginTop: 12, fontSize: 12, lineHeight: 1.5, maxWidth: 400 },
  coverFooter: { position: "absolute", bottom: 48, left: 56, right: 56 },
  coverFooterText: { fontSize: 8, letterSpacing: 1.6, fontFamily: "Helvetica-Bold" },

  intro: { fontSize: 13, color: SOFT, lineHeight: 1.6, marginBottom: 24 },
  // Flat-stream section head: a top border + the "01" index, rendered as a Text so the
  // body is one continuous stream of Text nodes (react-pdf paginates those reliably;
  // per-section wrapper Views overlap/vanish when several share a page).
  sectionIndexTop: { fontSize: 8, color: MUTED, letterSpacing: 1.6, fontFamily: "Helvetica-Bold", marginTop: 22, paddingTop: 18, borderTopWidth: 0.5, borderTopColor: LINE, marginBottom: 6 },
  sectionTitle: { fontSize: 19, fontFamily: "Helvetica-Bold", color: INK, marginBottom: 8, letterSpacing: -0.2 },
  body: { fontSize: 10.5, lineHeight: 1.7, color: INK },
  bodyLabel: { fontSize: 10.5, fontFamily: "Helvetica-Bold", marginTop: 11, marginBottom: 3 },
  bodyPara: { fontSize: 10.5, lineHeight: 1.65, color: INK, marginTop: 6 },
  bullet0: { fontSize: 10.5, lineHeight: 1.5, color: INK, marginTop: 4, paddingLeft: 12 },
  bullet1: { fontSize: 10, lineHeight: 1.45, color: SOFT, marginTop: 3, paddingLeft: 26 },

  // Fixed column widths (content = Letter 612 - 128 padding = 484; rows pad 13 each side -> 458).
  // Columns sum to ~444 (< 458 content width) so react-pdf never sub-pixel-wraps a row.
  invTable: { marginTop: 0 },
  invHead: { flexDirection: "row", alignItems: "center", minHeight: 26, paddingVertical: 7, paddingHorizontal: 13 },
  invHeadItem: { width: 316, fontSize: 8, letterSpacing: 1.1, fontFamily: "Helvetica-Bold" },
  invHeadQty: { width: 38, textAlign: "right", fontSize: 8, letterSpacing: 1.1, fontFamily: "Helvetica-Bold" },
  invHeadPrice: { width: 90, textAlign: "right", fontSize: 8, letterSpacing: 1.1, fontFamily: "Helvetica-Bold" },
  invItemRow: { flexDirection: "row", alignItems: "center", minHeight: 34, borderTopWidth: 0.4, borderTopColor: LINE, paddingTop: 10, paddingBottom: 6, paddingHorizontal: 13 },
  invItemLabel: { width: 316, paddingRight: 10, fontSize: 11.5, fontFamily: "Helvetica-Bold", color: INK, lineHeight: 1.3 },
  invItemQty: { width: 38, textAlign: "right", fontSize: 10, color: MUTED },
  invItemPrice: { width: 90, textAlign: "right", fontSize: 12, fontFamily: "Helvetica-Bold", color: INK },
  invItemDesc: { paddingHorizontal: 13, paddingTop: 0, paddingBottom: 11, fontSize: 9, color: MUTED, lineHeight: 1.45 },
  invGroupLabel: { fontSize: 8, letterSpacing: 1, fontFamily: "Helvetica-Bold", paddingHorizontal: 13, paddingTop: 9, paddingBottom: 3, borderTopWidth: 0.4, borderTopColor: LINE, backgroundColor: "#f4f2ee" },
  invCheckCell: { width: 20, paddingTop: 1 },
  invCheckBox: { width: 10, height: 10, borderWidth: 1, borderRadius: 2 },
  invSubRow: { flexDirection: "row", alignItems: "center", minHeight: 18, paddingVertical: 3, paddingHorizontal: 13, borderTopWidth: 0.4, borderTopColor: LINE },
  invSubLabel: { width: 354, textAlign: "right", paddingRight: 10, fontSize: 9.5 },
  invSubValue: { width: 90, textAlign: "right", fontSize: 9.5 },
  invTotalRow: { flexDirection: "row", alignItems: "center", minHeight: 30, paddingVertical: 12, paddingHorizontal: 13 },
  invTotalLabel: { width: 324, fontSize: 9, letterSpacing: 1.3, fontFamily: "Helvetica-Bold" },
  invTotalValue: { width: 120, textAlign: "right", fontSize: 17, fontFamily: "Helvetica-Bold" },

  // Terms begin on their own page (see the `break` below), so no top divider.
  termsHeadTop: { fontSize: 9, color: MUTED, letterSpacing: 1.6, fontFamily: "Helvetica-Bold", marginBottom: 10 },
  termsBody: { fontSize: 9.5, color: MUTED, lineHeight: 1.7 },

  accepted: { marginTop: 24, padding: 14, borderWidth: 0.5, borderColor: LINE, borderRadius: 6 },
  acceptedText: { fontSize: 10, color: SOFT },

  pageFooter: { position: "absolute", bottom: 36, left: 64, right: 64, flexDirection: "row", justifyContent: "space-between" },
  pageFooterText: { fontSize: 7.5, color: MUTED, letterSpacing: 1.2, fontFamily: "Helvetica-Bold" },
});

export function ProposalPdf({ proposal }: { proposal: Proposal }) {
  const theme = brandTheme(proposal.brand);
  const heroBg = theme.heroBg;
  const heroFg = theme.heroFg;
  const subtle = readableOn(heroBg) === "#FFFFFF" ? "rgba(255,255,255,0.78)" : "rgba(17,17,17,0.65)";
  const headingColor = theme.headingColor;
  const tableHeadBg = theme.tableHeadBg;
  const tableHeadFg = theme.tableHeadFg;
  const tableTotalBg = theme.tableTotalBg;
  const tableTotalFg = readableOn(tableTotalBg);
  const discountColor = theme.discountText;
  const upper = theme.headingUppercase;
  const c = proposal.content;
  // The PDF is static: it shows the rep's default package (the items whose
  // default `selected` flag is on, plus every non-selectable item).
  const totals = computeTotals(c, proposal.discount); // grand (sums every tab)
  const tabs = proposalTabs(c);
  const allItems = allLineItems(c);
  const accent = theme.accent;
  const date = new Date(proposal.sent_at || proposal.created_at).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
  const preparedFor = proposal.client_contact_name || proposal.client_name || "";
  const len = (proposal.client_name ?? "").length;
  const titleSize = len <= 12 ? 54 : len <= 20 ? 44 : 34;
  // Mirror the share page: show what the proposal is for under the client name.
  // House titles are "Client | What it is"; take the part after the "|", else
  // the whole title when it adds something beyond the client name.
  const rawTitle = (proposal.title ?? "").trim();
  const subject = rawTitle.includes("|")
    ? rawTitle.split("|").slice(1).join("|").trim()
    : rawTitle && rawTitle.toLowerCase() !== (proposal.client_name ?? "").trim().toLowerCase()
      ? rawTitle
      : "";

  // A tab's (or the flat proposal's) scope sections, numbered within the tab.
  const renderSections = (sections: ProposalSection[]) =>
    sections.flatMap((s, i) => [
      <Text key={`${s.id}-i`} style={styles.sectionIndexTop}>{String(i + 1).padStart(2, "0")}</Text>,
      <Text key={`${s.id}-t`} style={[styles.sectionTitle, { color: headingColor }]}>{upper ? s.title.toUpperCase() : s.title}</Text>,
      ...parseBody(s.body).map((b, j) => pdfBlock(b, `${s.id}-b${j}`, headingColor)),
    ]);

  // The investment table for a set of items. mode "flat": the grand total rows
  // (with discount). mode "tab": just that tab's subtotal (the discount + the
  // combined total land once, on the combined card below).
  const renderInvestment = (items: ProposalLineItem[], sectionNumber: string, mode: "flat" | "tab", kind?: string) => {
    if (!items.length) return null;
    const t = mode === "flat" ? totals : computeTotals({ sections: [], lineItems: items } as ProposalContent, 0);
    const oneT = items.some((li) => !li.recurring && isIncluded(li, null));
    const recT = items.some((li) => li.recurring && isIncluded(li, null));
    const sel = items.some((li) => li.selectable);
    // Service term is a retainer line: show it only when this part is a retainer.
    const tLine = serviceTermLine({ startDate: c.startDate, variant: c.termsVariant, kind: kind ?? (c.termsKind || inferKindFromTerms(c.terms)) });
    return (
      <View>
        <View wrap={false}>
          <Text style={styles.sectionIndexTop}>{sectionNumber}</Text>
          <Text style={[styles.sectionTitle, { color: headingColor }]}>{upper ? "INVESTMENT" : "Investment"}</Text>
          {tLine ? <Text style={styles.body}>Service term: {tLine}</Text> : null}
          {c.validUntil ? <Text style={styles.body}>Offer valid through: {fmtPdfDay(c.validUntil)}</Text> : null}
          <View style={[styles.invHead, { backgroundColor: tableHeadBg, marginTop: 14 }]}>
            <Text style={[styles.invHeadItem, { color: tableHeadFg }]}>ITEM</Text>
            <Text style={[styles.invHeadQty, { color: tableHeadFg }]}>QTY</Text>
            <Text style={[styles.invHeadPrice, { color: tableHeadFg }]}>PRICE</Text>
          </View>
        </View>

        <View style={styles.invTable}>
          {pdfGroupItems(items).flatMap((g, gi) => {
            const out: JSX.Element[] = [];
            if (g.label) out.push(<Text key={`gl${gi}`} style={[styles.invGroupLabel, { color: headingColor }]}>{g.label.toUpperCase()}</Text>);
            for (const li of g.items) {
              const lineAmt = (Number(li.qty) || 0) * (Number(li.unitPrice) || 0);
              const checked = isIncluded(li, null);
              out.push(
                <View key={`${li.id}-item`} wrap={false}>
                  <View style={styles.invItemRow}>
                    {sel ? (
                      <View style={styles.invCheckCell}>
                        {li.selectable ? <View style={[styles.invCheckBox, { borderColor: checked ? accent : LINE, backgroundColor: checked ? accent : "#ffffff" }]} /> : null}
                      </View>
                    ) : null}
                    <Text style={[styles.invItemLabel, sel ? { width: 296 } : {}, !checked ? { color: MUTED } : {}]}>{li.label ? inlinePdf(li.label, true) : "Item"}</Text>
                    <Text style={styles.invItemQty}>{li.qty}</Text>
                    <Text style={[styles.invItemPrice, !checked ? { color: MUTED } : {}]}>{money(lineAmt, proposal.currency)}{li.recurring ? "/mo" : ""}</Text>
                  </View>
                  {li.description ? <Text style={[styles.invItemDesc, sel ? { paddingLeft: 33 } : {}]}>{inlinePdf(li.description)}</Text> : null}
                </View>
              );
            }
            return out;
          })}

          <View wrap={false}>
            {mode === "tab" ? (
              <>
                {oneT ? (
                  <View style={styles.invSubRow}>
                    <Text style={[styles.invSubLabel, { color: MUTED }]}>Subtotal</Text>
                    <Text style={[styles.invSubValue, { color: INK }]}>{money(t.subtotal, proposal.currency)}</Text>
                  </View>
                ) : null}
                {recT ? (
                  <View style={styles.invSubRow}>
                    <Text style={[styles.invSubLabel, { color: MUTED }]}>Monthly</Text>
                    <Text style={[styles.invSubValue, { color: INK }]}>{money(t.recurring, proposal.currency)}/mo</Text>
                  </View>
                ) : null}
              </>
            ) : (
              <>
                {oneT && t.discount > 0 ? (
                  <>
                    <View style={styles.invSubRow}>
                      <Text style={[styles.invSubLabel, { color: MUTED }]}>Subtotal</Text>
                      <Text style={[styles.invSubValue, { color: INK }]}>{money(t.subtotal, proposal.currency)}</Text>
                    </View>
                    <View style={styles.invSubRow}>
                      <Text style={[styles.invSubLabel, { color: discountColor, fontFamily: "Helvetica-Bold" }]}>Discount</Text>
                      <Text style={[styles.invSubValue, { color: discountColor, fontFamily: "Helvetica-Bold" }]}>-{money(t.discount, proposal.currency)}</Text>
                    </View>
                  </>
                ) : null}
                {oneT ? (
                  <View style={[styles.invTotalRow, { backgroundColor: tableTotalBg }]}>
                    <Text style={[styles.invTotalLabel, { color: tableTotalFg }]}>{recT ? "ONE-TIME TOTAL" : "TOTAL"}</Text>
                    <Text style={[styles.invTotalValue, { color: tableTotalFg }]}>{money(t.total, proposal.currency)}</Text>
                  </View>
                ) : null}
                {recT ? (
                  <View style={[styles.invTotalRow, { backgroundColor: tableTotalBg, borderTopWidth: oneT ? 0.5 : 0, borderTopColor: "rgba(255,255,255,0.2)" }]}>
                    <Text style={[styles.invTotalLabel, { color: tableTotalFg }]}>MONTHLY TOTAL</Text>
                    <Text style={[styles.invTotalValue, { color: tableTotalFg }]}>{money(t.recurring, proposal.currency)}/mo</Text>
                  </View>
                ) : null}
              </>
            )}
          </View>
        </View>
      </View>
    );
  };

  // Combined total across every tab (shown once, after the tab parts).
  const combinedOneTime = allItems.some((li) => !li.recurring && isIncluded(li, null));
  const combinedRecurring = allItems.some((li) => li.recurring && isIncluded(li, null));
  const renderCombinedTotal = () =>
    !combinedOneTime && !combinedRecurring ? null : (
      <View wrap={false} style={{ marginTop: 20 }}>
        <Text style={[styles.sectionTitle, { color: headingColor }]}>{upper ? "COMBINED INVESTMENT" : "Combined investment"}</Text>
        <View style={[styles.invTable, { marginTop: 10 }]}>
          {combinedOneTime && totals.discount > 0 ? (
            <>
              <View style={styles.invSubRow}>
                <Text style={[styles.invSubLabel, { color: MUTED }]}>Subtotal</Text>
                <Text style={[styles.invSubValue, { color: INK }]}>{money(totals.subtotal, proposal.currency)}</Text>
              </View>
              <View style={styles.invSubRow}>
                <Text style={[styles.invSubLabel, { color: discountColor, fontFamily: "Helvetica-Bold" }]}>Discount</Text>
                <Text style={[styles.invSubValue, { color: discountColor, fontFamily: "Helvetica-Bold" }]}>-{money(totals.discount, proposal.currency)}</Text>
              </View>
            </>
          ) : null}
          {combinedOneTime ? (
            <View style={[styles.invTotalRow, { backgroundColor: tableTotalBg }]}>
              <Text style={[styles.invTotalLabel, { color: tableTotalFg }]}>{combinedRecurring ? "ONE-TIME TOTAL" : "TOTAL"}</Text>
              <Text style={[styles.invTotalValue, { color: tableTotalFg }]}>{money(totals.total, proposal.currency)}</Text>
            </View>
          ) : null}
          {combinedRecurring ? (
            <View style={[styles.invTotalRow, { backgroundColor: tableTotalBg, borderTopWidth: combinedOneTime ? 0.5 : 0, borderTopColor: "rgba(255,255,255,0.2)" }]}>
              <Text style={[styles.invTotalLabel, { color: tableTotalFg }]}>MONTHLY TOTAL</Text>
              <Text style={[styles.invTotalValue, { color: tableTotalFg }]}>{money(totals.recurring, proposal.currency)}/mo</Text>
            </View>
          ) : null}
        </View>
      </View>
    );

  return (
    <Document title={`${proposal.client_name ?? "Proposal"} — Proposal`}>
      {/* Cover */}
      <Page size="LETTER" style={[styles.page, styles.cover]}>
        <View style={[styles.coverFill, { backgroundColor: heroBg }]} />
        <Text style={[styles.eyebrow, { color: heroFg, opacity: 0.85 }]}>PROPOSAL</Text>
        <Text style={[styles.eyebrowRight, { color: heroFg, opacity: 0.85 }]}>{date.toUpperCase()}</Text>
        <View style={styles.coverTitleWrap}>
          <Text style={[styles.coverTitle, { color: heroFg, fontSize: titleSize }]}>{proposal.client_name}</Text>
          {subject ? <Text style={[styles.coverSubject, { color: heroFg }]}>{subject}</Text> : null}
          <Text style={[styles.coverSub, { color: subtle }]}>
            {preparedFor ? `Prepared for ${preparedFor} by ${theme.name}` : `Prepared by ${theme.name}`}
          </Text>
        </View>
        <View style={styles.coverFooter}>
          <Text style={[styles.coverFooterText, { color: heroFg, opacity: 0.6 }]}>{theme.name.toUpperCase()}</Text>
        </View>
      </Page>

      {/* Body */}
      <Page size="LETTER" style={styles.page}>
        {c.intro ? <Text style={styles.intro}>{c.intro}</Text> : null}

        {/* Tabbed: each tab is a titled part (new page after the first) with its
            own scope + investment, then one combined total. Flat: the scope
            sections and the single investment table, exactly as before. */}
        {tabs ? (
          <>
            {tabs.map((tab, ti) => (
              <View key={tab.id}>
                <Text style={{ fontSize: 22, fontFamily: "Helvetica-Bold", color: headingColor, marginTop: ti > 0 ? 24 : 4, marginBottom: 2 }} break={ti > 0}>{upper ? tab.label.toUpperCase() : tab.label}</Text>
                {renderSections(tab.sections)}
                {renderInvestment(tab.lineItems, String(tab.sections.length + 1).padStart(2, "0"), "tab", tab.termsKind || inferKindFromItems(tab.lineItems))}
              </View>
            ))}
            {renderCombinedTotal()}
          </>
        ) : (
          <>
            {renderSections(c.sections)}
            {renderInvestment(c.lineItems, String(c.sections.length + 1).padStart(2, "0"), "flat")}
          </>
        )}

        {c.terms ? (
          <>
            <Text style={styles.termsHeadTop} break>TERMS</Text>
            <Text style={styles.termsBody}>{c.terms}</Text>
          </>
        ) : null}

        {proposal.status === "accepted" ? (
          <View style={styles.accepted} wrap={false}>
            <Text style={styles.acceptedText}>
              Accepted by {proposal.accepted_by_name}
              {proposal.accepted_at ? ` on ${new Date(proposal.accepted_at).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })}` : ""}.
              {proposal.signature_name ? ` Signed: ${proposal.signature_name}.` : ""}
              {proposal.countersigned_at
                ? ` Countersigned by ${proposal.countersigned_by_name} on ${new Date(proposal.countersigned_at).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })}.`
                : ""}
            </Text>
          </View>
        ) : null}

        <View style={styles.pageFooter} fixed>
          <Text style={styles.pageFooterText}>{theme.name.toUpperCase()}</Text>
          <Text style={styles.pageFooterText} render={({ pageNumber, totalPages }) => `${String(pageNumber).padStart(2, "0")} / ${String(totalPages).padStart(2, "0")}`} />
        </View>
      </Page>
    </Document>
  );
}

function pdfGroupItems(items: ProposalLineItem[]): Array<{ label: string; items: ProposalLineItem[] }> {
  const order: string[] = [];
  const map = new Map<string, ProposalLineItem[]>();
  for (const li of items) {
    const key = li.group ?? "";
    if (!map.has(key)) {
      map.set(key, []);
      order.push(key);
    }
    map.get(key)!.push(li);
  }
  return order.map((label) => ({ label, items: map.get(label)! }));
}

// Format a bare YYYY-MM-DD as a calendar day without a timezone shift.
function fmtPdfDay(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  if (!y || !m || !d) return ymd;
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
}

// Built-in PDF font variants — no registration needed (AFM-metric standard
// fonts). Underline is a style, not a font.
function helv(bold: boolean, italic: boolean): string {
  if (bold && italic) return "Helvetica-BoldOblique";
  if (bold) return "Helvetica-Bold";
  if (italic) return "Helvetica-Oblique";
  return "Helvetica";
}

// Render a block's text as inline <Text> runs honoring **bold** / *italic* /
// __underline__. baseBold keeps an already-bold block (a heading label) bold
// while still layering italic/underline on top.
function inlinePdf(text: string, baseBold = false) {
  return parseInline(text).map((t, i) => (
    <Text
      key={i}
      style={{
        fontFamily: helv(!!t.bold || baseBold, !!t.italic),
        textDecoration: t.underline ? "underline" : "none",
      }}
    >
      {t.text}
    </Text>
  ));
}

function pdfBlock(b: BodyBlock, key: string, accent: string) {
  if (b.kind === "label") return <Text key={key} style={[styles.bodyLabel, { color: accent }]}>{inlinePdf(b.text, true)}</Text>;
  if (b.kind === "para") return <Text key={key} style={styles.bodyPara}>{inlinePdf(b.text)}</Text>;
  if (b.level === 1) return <Text key={key} style={styles.bullet1}>{"–  "}{inlinePdf(b.text)}</Text>;
  return <Text key={key} style={styles.bullet0}>{"•  "}{inlinePdf(b.text)}</Text>;
}
