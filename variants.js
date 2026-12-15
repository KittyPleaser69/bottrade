// Spustí varianty běhů s dříve vyřazenými strategiemi (každá izolovaně na teplé cache)
// a archivuje je do output_v9<name>/
const { execSync } = require("child_process");
const fs = require("fs");

const VARIANTS = [
  { name: "pairs", over: { PAIR_ENABLED: true } },
  { name: "rsi", over: { RSI_ENABLED: true } },
  { name: "shorts", over: { EMA_SHORT: true, MOM_SHORT: true } },
  { name: "fgseas", over: { FG_ENABLED: true, SEAS_ENABLED: true } },
];

for (const v of VARIANTS) {
  console.log(`\n##############################################`);
  console.log(`# VARIANTA: ${v.name}  (${JSON.stringify(v.over)})`);
  console.log(`##############################################`);
  const env = { ...process.env, OVERRIDES: JSON.stringify(v.over) };
  try {
    execSync(`node simulate.js 2>&1 | tee output_v9${v.name}_run.log`, { stdio: "inherit", env });
    fs.mkdirSync(`output_v9${v.name}`, { recursive: true });
    fs.copyFileSync("output/equity.csv", `output_v9${v.name}/equity.csv`);
    fs.copyFileSync("output/trades.csv", `output_v9${v.name}/trades.csv`);
    const log = fs.readFileSync(`output_v9${v.name}_run.log`, "utf8")
      .split("\n").filter(l => !/nedostupne|nedostupné|fetch failed/.test(l)).join("\n");
    fs.writeFileSync(`output_v9${v.name}/run_log.txt`, log);
    console.log(`\n>>> ${v.name}: OK, archivováno do output_v9${v.name}/`);
  } catch (e) {
    console.log(`\n>>> ${v.name}: SELHALO (exit ${e.status}) — viz output_v9${v.name}_run.log`);
  }
}
console.log("\n===== VŠECHNY VARIANTY DOKONČENY =====");
