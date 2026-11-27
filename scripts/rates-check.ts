import { findStaleRates, instrumentRates } from "../src/lib/instruments";

const staleRates = findStaleRates(instrumentRates);
if (staleRates.length) {
  console.error("Rates older than 60 days:");
  for (const rate of staleRates) {
    console.error(`- ${rate.id}: ${rate.ageDays} days old`);
  }
  process.exitCode = 1;
} else {
  console.log("All investment rates are 60 days old or newer.");
}
