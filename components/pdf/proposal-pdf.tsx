import { Document, Page, View, Text, StyleSheet, Font } from "@react-pdf/renderer";
import { brandTheme, readableOn } from "@/lib/proposals/branding";
import { computeTotals, money } from "@/lib/proposals/totals";
import type { Proposal } from "@/lib/proposals/types";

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
  coverSub: { marginTop: 16, fontSize: 12, lineHeight: 1.5, maxWidth: 400 },
  coverFooter: { position: "absolute", bottom: 48, left: 56, right: 56 },
  coverFooterText: { fontSize: 8, letterSpacing: 1.6, fontFamily: "Helvetica-Bold" },

  intro: { fontSize: 13, color: SOFT, lineHeight: 1.6, marginBottom: 24 },
  sectionWrap: { marginBottom: 20, paddingTop: 18, borderTopWidth: 0.5, borderTopColor: LINE },
  sectionIndex: { fontSize: 8, color: MUTED, letterSpacing: 1.6, fontFamily: "Helvetica-Bold", marginBottom: 6 },
  sectionTitle: { fontSize: 17, fontFamily: "Helvetica-Bold", color: INK, marginBottom: 8, letterSpacing: -0.3 },
  body: { fontSize: 10.5, lineHeight: 1.7, color: INK },

  invRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 8, borderTopWidth: 0.4, borderTopColor: LINE },
  invLabel: { fontSize: 10.5, color: INK, flex: 1, paddingRight: 16 },
  invDesc: { fontSize: 9, color: MUTED, marginTop: 2 },
  invAmt: { fontSize: 10.5, fontFamily: "Helvetica-Bold", color: INK },
  totalsWrap: { marginTop: 14, marginLeft: "auto", width: 220 },
  totalsRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 3 },
  totalsLabel: { fontSize: 10, color: MUTED },
  totalsValue: { fontSize: 10, color: INK },
  grandRow: { flexDirection: "row", justifyContent: "space-between", paddingTop: 8, marginTop: 4, borderTopWidth: 0.5, borderTopColor: LINE },
  grandLabel: { fontSize: 11, fontFamily: "Helvetica-Bold", color: INK },
  grandValue: { fontSize: 14, fontFamily: "Helvetica-Bold" },

  terms: { marginTop: 28, paddingTop: 16, borderTopWidth: 0.5, borderTopColor: LINE },
  termsHead: { fontSize: 9, color: MUTED, letterSpacing: 1.6, fontFamily: "Helvetica-Bold", marginBottom: 8 },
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
  const figure = theme.accentText;
  const c = proposal.content;
  const totals = computeTotals(c, proposal.discount);
  const hasRecurring = c.lineItems.some((li) => li.recurring);
  const hasOneTime = c.lineItems.some((li) => !li.recurring);
  const date = new Date(proposal.sent_at || proposal.created_at).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
  const preparedFor = proposal.client_contact_name || proposal.client_name || "";
  const len = (proposal.client_name ?? "").length;
  const titleSize = len <= 12 ? 54 : len <= 20 ? 44 : 34;

  return (
    <Document title={`${proposal.client_name ?? "Proposal"} — Proposal`}>
      {/* Cover */}
      <Page size="LETTER" style={[styles.page, styles.cover]}>
        <View style={[styles.coverFill, { backgroundColor: heroBg }]} />
        <Text style={[styles.eyebrow, { color: heroFg, opacity: 0.85 }]}>PROPOSAL</Text>
        <Text style={[styles.eyebrowRight, { color: heroFg, opacity: 0.85 }]}>{date.toUpperCase()}</Text>
        <View style={styles.coverTitleWrap}>
          <Text style={[styles.coverTitle, { color: heroFg, fontSize: titleSize }]}>{proposal.client_name}</Text>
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

        {c.sections.map((s, i) => (
          <View key={s.id} style={styles.sectionWrap} wrap={false}>
            <Text style={styles.sectionIndex}>{String(i + 1).padStart(2, "0")}</Text>
            <Text style={styles.sectionTitle}>{s.title}</Text>
            {s.body ? <Text style={styles.body}>{s.body}</Text> : null}
          </View>
        ))}

        {c.lineItems.length > 0 ? (
          <View style={styles.sectionWrap}>
            <Text style={styles.sectionIndex}>{String(c.sections.length + 1).padStart(2, "0")}</Text>
            <Text style={styles.sectionTitle}>Investment</Text>
            {c.lineItems.map((li) => {
              const line = (Number(li.qty) || 0) * (Number(li.unitPrice) || 0);
              return (
                <View key={li.id} style={styles.invRow} wrap={false}>
                  <View style={{ flex: 1, paddingRight: 16 }}>
                    <Text style={styles.invLabel}>{li.label || "Item"}</Text>
                    {li.description ? <Text style={styles.invDesc}>{li.description}</Text> : null}
                  </View>
                  <Text style={styles.invAmt}>
                    {money(line, proposal.currency)}
                    {li.recurring ? ` ${li.cadence || "per month"}` : ""}
                  </Text>
                </View>
              );
            })}
            <View style={styles.totalsWrap}>
              {hasOneTime && totals.discount > 0 ? (
                <>
                  <View style={styles.totalsRow}>
                    <Text style={styles.totalsLabel}>Subtotal</Text>
                    <Text style={styles.totalsValue}>{money(totals.subtotal, proposal.currency)}</Text>
                  </View>
                  <View style={styles.totalsRow}>
                    <Text style={styles.totalsLabel}>Discount</Text>
                    <Text style={styles.totalsValue}>-{money(totals.discount, proposal.currency)}</Text>
                  </View>
                </>
              ) : null}
              {hasOneTime ? (
                <View style={styles.grandRow}>
                  <Text style={styles.grandLabel}>{hasRecurring ? "One-time total" : "Total"}</Text>
                  <Text style={[styles.grandValue, { color: figure }]}>{money(totals.total, proposal.currency)}</Text>
                </View>
              ) : null}
              {hasRecurring ? (
                <View style={styles.grandRow}>
                  <Text style={styles.grandLabel}>Monthly</Text>
                  <Text style={[styles.grandValue, { color: figure }]}>{money(totals.recurring, proposal.currency)}/mo</Text>
                </View>
              ) : null}
            </View>
          </View>
        ) : null}

        {c.terms ? (
          <View style={styles.terms} wrap={false}>
            <Text style={styles.termsHead}>TERMS</Text>
            <Text style={styles.termsBody}>{c.terms}</Text>
          </View>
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
