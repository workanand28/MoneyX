import path from "node:path";
import {
  Document,
  Font,
  Page,
  StyleSheet,
  Text,
  View,
  renderToBuffer,
} from "@react-pdf/renderer";
import { formatRupees } from "./money";
import {
  formatChange,
  type MonthEndSummary,
  type SummaryDebt,
} from "./summary";

// The PDF standard fonts have no ₹ glyph, so one that does is embedded.
Font.register({
  family: "Noto Sans",
  src: path.join(process.cwd(), "assets", "fonts", "NotoSans-Regular.ttf"),
});
// Wrap merchant and category names at spaces instead of hyphenating them.
Font.registerHyphenationCallback((word) => [word]);

const styles = StyleSheet.create({
  page: {
    padding: 36,
    paddingBottom: 48,
    fontFamily: "Noto Sans",
    fontSize: 10,
    color: "#18181b",
  },
  title: { fontSize: 20, marginBottom: 4 },
  muted: { color: "#52525b" },
  total: { fontSize: 24, marginTop: 16 },
  heading: { fontSize: 13, marginTop: 18, marginBottom: 4 },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
    paddingVertical: 4,
    borderBottomWidth: 1,
    borderBottomColor: "#e4e4e7",
  },
  label: { flex: 1 },
  footer: {
    position: "absolute",
    bottom: 24,
    left: 36,
    right: 36,
    fontSize: 8,
    color: "#52525b",
  },
});

type Row = { key: string; label: string; value: string };

function Section(props: { title: string; rows: Row[]; empty: string }) {
  return (
    <View>
      <Text minPresenceAhead={40} style={styles.heading}>
        {props.title}
      </Text>
      {props.rows.length ? (
        props.rows.map((row) => (
          <View key={row.key} style={styles.row} wrap={false}>
            <Text style={styles.label}>{row.label}</Text>
            <Text>{row.value}</Text>
          </View>
        ))
      ) : (
        <Text style={styles.muted}>{props.empty}</Text>
      )}
    </View>
  );
}

function debtRows(debts: readonly SummaryDebt[]): Row[] {
  return debts.map((debt) => ({
    key: debt.userId,
    label: debt.name,
    value: formatRupees(debt.amountPaise),
  }));
}

export function SummaryPdf({ summary }: { summary: MonthEndSummary }) {
  return (
    <Document title={`MoneyX summary ${summary.cycleLabel}`}>
      <Page size="A4" style={styles.page}>
        <Text style={styles.title}>MoneyX month-end summary</Text>
        <Text style={styles.muted}>{summary.cycleLabel}</Text>
        <Text style={styles.total}>{formatRupees(summary.spendPaise)}</Text>
        <Text style={styles.muted}>
          True Spend · {formatChange(summary.changePercent)}
          {summary.changePercent === null
            ? ""
            : ` (${formatRupees(summary.previousSpendPaise)})`}
        </Text>

        <Section
          empty=""
          rows={[
            {
              key: "income",
              label: "Income",
              value: formatRupees(summary.incomePaise),
            },
            {
              key: "spend",
              label: "True Spend",
              value: formatRupees(summary.spendPaise),
            },
            {
              key: "surplus",
              label: "Surplus",
              value: formatRupees(summary.surplusPaise),
            },
            {
              key: "contributed",
              label: "Already saved to goals this cycle",
              value: formatRupees(summary.contributedPaise),
            },
          ]}
          title="Income and surplus"
        />
        <Section
          empty="No spending this cycle."
          rows={summary.byCategory
            .filter(({ amountPaise }) => amountPaise !== 0n)
            .map((row) => ({
              key: row.name,
              label: row.name,
              value: formatRupees(row.amountPaise),
            }))}
          title="Spend by category"
        />
        <Section
          empty="No bills this cycle."
          rows={summary.topBills.map((bill) => ({
            key: bill.id,
            label: `${bill.merchant} · ${bill.billDate}`,
            value: formatRupees(bill.amountPaise),
          }))}
          title="Top bills (your share)"
        />
        <Section
          empty="Nothing to collect."
          rows={debtRows(summary.owedToYou)}
          title="Owed to you"
        />
        <Section
          empty="Nothing to pay."
          rows={debtRows(summary.owedByYou)}
          title="You owe"
        />
        <Section
          empty="No goals yet."
          rows={summary.goals.map((goal) => ({
            key: goal.id,
            label: `${goal.name} · ${formatRupees(goal.savedPaise)} of ${formatRupees(goal.targetPaise)} (${Math.min(100, Math.floor(goal.progressPercent))}%)`,
            value: `suggested ${formatRupees(goal.suggestedPaise)}`,
          }))}
          title="Goals and suggested surplus split"
        />
        <Text fixed style={styles.footer}>
          Amounts are your own share of each bill. Debts and goal progress are
          as of the day this was exported.
        </Text>
      </Page>
    </Document>
  );
}

export function renderSummaryPdf(summary: MonthEndSummary) {
  return renderToBuffer(<SummaryPdf summary={summary} />);
}
