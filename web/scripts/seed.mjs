#!/usr/bin/env node
/**
 * Seeds SYNTHETIC demo data. No real people: names are generated, emails use the reserved
 * example.com domain. Demo rows are marked is_demo = true.
 *
 *   node scripts/seed.mjs            → seed only if the complaints table is empty
 *   node scripts/seed.mjs --reset    → delete demo rows (is_demo = true) and re-seed; real submissions are kept
 */
import pg from "pg";

const RESET = process.argv.includes("--reset");
if (!process.env.DATABASE_URL) {
  console.error("[seed] DATABASE_URL is not set.");
  process.exit(1);
}

// Deterministic PRNG so every fresh install shows the same demo dataset.
let state = 20260601;
const rand = () => ((state = (state * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const between = (a, b) => a + rand() * (b - a);

const FIRST = ["Amelia", "Noah", "Sofia", "Liam", "Hana", "Mateo", "Priya", "Lucas", "Zara", "Ethan", "Leila", "Omar", "Chloe", "Daniel", "Aisha", "Jonas", "Mia", "Samuel", "Yuki", "Elena", "Ravi", "Grace", "Tomás", "Nadia", "Felix", "Ingrid", "Kofi", "Maya", "Hugo", "Sara"];
const LAST = ["Hartley", "Okafor", "Lindqvist", "Moreau", "Tanaka", "Silva", "Kowalski", "Brennan", "Haddad", "Novak", "Fischer", "Mensah", "Romero", "Petrov", "Clarke", "Nakamura", "Duarte", "Weber", "Osei", "Varga"];

const DEPT = {
  Installation: "Field Services",
  "Technical Support": "Technical Support",
  Billing: "Finance & Billing",
  Delivery: "Logistics",
  "Product Defect": "Quality Assurance",
  "Customer Service": "Customer Care",
  Other: "Customer Care",
};
const ACTION = {
  Installation: "Contact the customer to confirm the site details and book a technician visit; check the original installation job notes.",
  "Technical Support": "Reproduce the issue with the customer's account details, check recent incidents and release notes, and reply with troubleshooting steps.",
  Billing: "Review the customer's invoices and payment history; if an error is confirmed, prepare a correction or refund request for manager approval.",
  Delivery: "Check the courier tracking record and warehouse dispatch log, then give the customer a confirmed delivery update.",
  "Product Defect": "Ask for photos and the serial number, log the fault with Quality Assurance, and offer the standard repair/replacement assessment.",
  "Customer Service": "Review the previous interactions, have a team lead contact the customer to acknowledge the experience, and agree next steps.",
  Other: "Read the complaint in full, contact the customer to clarify the request, and route it to the right team.",
};

// [category, priority, sentiment, escalate, product, subject, description, summary]
const T = [
  ["Installation", "High", "Negative", false, "SolarEdge Home Battery 10kWh", "Installer did not arrive for booked slot", "We took the day off for the battery installation booked for 9am. Nobody arrived and nobody called. This is the second time the visit has been missed.", "Installation visit missed twice; customer took time off and received no contact."],
  ["Installation", "Medium", "Neutral", false, "SmartHeat Thermostat Pro", "Thermostat installed but app shows offline", "The engineer installed the thermostat yesterday. It works from the wall but the app says the device is offline. Can someone check the setup?", "Thermostat works locally but is offline in the app after installation."],
  ["Installation", "Critical", "Negative", true, "EV Charger Wallbox 22kW", "Burning smell from newly installed charger", "Since the charger was fitted on Monday there is a burning smell near the consumer unit when the car charges. We have switched it off. Please send someone urgently, this feels unsafe.", "Possible electrical safety issue: burning smell from a newly installed EV charger, now switched off."],
  ["Installation", "Low", "Neutral", false, "Fibre Broadband 500", "Question about router placement", "Just wondering whether the technician can move the router to the upstairs office during the installation next week.", "Customer asks whether the router can be placed upstairs during next week's install."],
  ["Technical Support", "High", "Negative", false, "FlowDesk CRM Cloud", "Cannot log in after password reset", "After resetting my password this morning I get 'session expired' every time I try to log in. My whole sales team is blocked and we cannot work.", "Login loop after password reset is blocking the customer's sales team."],
  ["Technical Support", "Medium", "Negative", false, "FlowDesk Mobile App", "App crashes when uploading photos", "The Android app crashes whenever I attach more than two photos to a job report. Updated to the latest version, still happens.", "Android app crashes when attaching more than two photos; persists after update."],
  ["Technical Support", "Critical", "Negative", true, "Managed Wi-Fi for Business", "Entire office offline since 8am", "All staff at our Leeds office have had no internet since 8am. The router lights are red. We are losing customers by the hour.", "Complete outage at the customer's office since 8am, affecting all staff."],
  ["Technical Support", "Low", "Positive", false, "FlowDesk CRM Cloud", "Small display issue in dark mode", "Thanks for the great update. Minor thing: in dark mode the invoice totals are hard to read. Not urgent at all.", "Minor readability issue with invoice totals in dark mode; customer otherwise positive."],
  ["Technical Support", "Medium", "Neutral", false, "SmartHeat Thermostat Pro", "Schedule not syncing between devices", "Changes I make to the heating schedule on my phone do not appear on my partner's phone until the next day.", "Heating schedule changes sync to other devices only after a long delay."],
  ["Billing", "High", "Negative", false, "Fibre Broadband 500", "Charged twice for November", "My bank statement shows two charges of £42.99 for November. I have one account. Please fix this, it has left my account overdrawn.", "Customer was double charged for November, causing an overdraft."],
  ["Billing", "Medium", "Negative", false, "FlowDesk CRM Cloud", "Invoice shows wrong number of seats", "Our invoice is for 25 seats but we reduced to 18 last month. Please correct the invoice.", "Invoice shows 25 seats although the customer reduced to 18 last month."],
  ["Billing", "Low", "Neutral", false, "Business Mobile Plan", "Need VAT receipt for October", "Could you send a VAT receipt for October? Our accountant needs it for the quarterly return.", "Customer requests a VAT receipt for October."],
  ["Billing", "High", "Negative", true, "Business Mobile Plan", "Still being charged after cancellation", "I cancelled in August and have the confirmation email. I am still being charged every month. This is the third time I have contacted you. I will take legal advice if this is not fixed.", "Charges continue after confirmed cancellation; third contact and customer mentions legal advice."],
  ["Delivery", "High", "Negative", false, "SolarEdge Home Battery 10kWh", "Battery delivery two weeks late", "The battery was due on the 3rd. Tracking has said 'in transit' for two weeks. Our installer is booked and we will lose the slot.", "Battery delivery is two weeks late and threatens the booked installation."],
  ["Delivery", "Medium", "Negative", false, "SmartHeat Thermostat Pro", "Parcel marked delivered but not received", "Tracking says the parcel was delivered yesterday at 14:02 but nothing arrived and the neighbours have nothing either.", "Parcel shows as delivered but the customer did not receive it."],
  ["Delivery", "Low", "Neutral", false, "Smart Plug 4-pack", "Can I change the delivery address?", "Is it possible to change the delivery address to my office? The order has not shipped yet.", "Customer wants to change the delivery address before dispatch."],
  ["Delivery", "Medium", "Negative", false, "EV Charger Wallbox 22kW", "Box arrived damaged", "The outer box was crushed on arrival. The charger looks fine but I am worried about hidden damage.", "Charger arrived in a crushed box; customer worried about hidden damage."],
  ["Product Defect", "High", "Negative", false, "SmartHeat Thermostat Pro", "Thermostat screen went blank", "The thermostat screen went completely blank after three weeks. The heating is stuck on and we cannot turn it down.", "Thermostat display failed after three weeks; heating is stuck on."],
  ["Product Defect", "Critical", "Negative", true, "Smart Plug 4-pack", "Smart plug sparked and melted", "One of the smart plugs sparked when I switched on the kettle and the casing has melted. Thankfully nobody was hurt. The other three are unplugged.", "Smart plug sparked and melted during use; possible product safety issue."],
  ["Product Defect", "Medium", "Negative", false, "Noise-Cancelling Headset H2", "Left earcup crackles", "The left earcup crackles during calls. It started after a month of normal use.", "Headset left earcup crackles after a month of use."],
  ["Product Defect", "Medium", "Neutral", false, "EV Charger Wallbox 22kW", "Cable holster cracked", "The plastic holster that holds the cable has a crack. The charger works but the cable now hangs on the ground.", "Charger's cable holster is cracked; unit still works."],
  ["Customer Service", "Medium", "Negative", false, "Business Mobile Plan", "On hold for 50 minutes", "I waited on hold for 50 minutes yesterday and the call was dropped. Nobody called back.", "Customer waited 50 minutes on hold, call dropped, no call-back."],
  ["Customer Service", "High", "Negative", false, "Fibre Broadband 500", "Agent was rude and closed my ticket", "The agent was dismissive and closed my ticket without solving the problem. I am very disappointed with how I was treated.", "Customer reports a dismissive agent who closed the ticket unresolved."],
  ["Customer Service", "Low", "Positive", false, "FlowDesk CRM Cloud", "Thanks to Maria in support, one suggestion", "Maria in support was really helpful. One suggestion: email confirmations for callbacks would be useful.", "Positive feedback about support; suggests email confirmations for callbacks."],
  ["Customer Service", "Medium", "Negative", false, "Managed Wi-Fi for Business", "No reply to my email for a week", "I emailed support about adding a new access point a week ago and have had no reply.", "No response to a support email for a week."],
  ["Other", "Low", "Neutral", false, "General enquiry", "Do you offer a charity discount?", "We are a registered charity and wondered whether you offer discounted pricing.", "Customer asks about charity pricing."],
  ["Other", "Medium", "Neutral", false, "Account management", "Need to transfer account ownership", "Our director has left the company. How do we transfer ownership of the account to me?", "Customer needs to transfer account ownership after a director left."],
  ["Billing", "Medium", "Neutral", false, "Fibre Broadband 500", "Price went up without notice", "My monthly price went up by £4 this month. I don't remember being told. Can you explain?", "Customer queries an unannounced £4 monthly price increase."],
];

const STATUS_WEIGHTS = (ageDays) => {
  if (ageDays < 2) return [["New", 6], ["Assigned", 3], ["In Progress", 1]];
  if (ageDays < 7) return [["New", 1], ["Assigned", 3], ["In Progress", 4], ["Waiting for Customer", 2], ["Resolved", 3]];
  if (ageDays < 20) return [["Assigned", 1], ["In Progress", 2], ["Waiting for Customer", 2], ["Resolved", 6], ["Closed", 2]];
  return [["In Progress", 1], ["Waiting for Customer", 1], ["Resolved", 5], ["Closed", 6]];
};
const weighted = (pairs) => {
  const total = pairs.reduce((a, [, w]) => a + w, 0);
  let r = rand() * total;
  for (const [v, w] of pairs) if ((r -= w) <= 0) return v;
  return pairs[0][0];
};
const RES_HOURS = { Critical: [2, 20], High: [6, 60], Medium: [18, 130], Low: [24, 200] };

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  if (RESET) {
    const del = await client.query("DELETE FROM complaints WHERE is_demo = true");
    await client.query("DELETE FROM automation_events WHERE details->>'demo' = 'true'");
    console.log(`[seed] removed ${del.rowCount} demo complaints.`);
  } else {
    const { rows } = await client.query("SELECT count(*)::int AS n FROM complaints");
    if (rows[0].n > 0) {
      console.log(`[seed] complaints table already has ${rows[0].n} rows; skipping (use --reset to replace demo rows).`);
      process.exit(0);
    }
  }

  await client.query("BEGIN");
  const now = Date.now();
  const COUNT = 140;
  for (let i = 0; i < COUNT; i++) {
    const t = T[i % T.length];
    const [category, templatePriority, sentiment, escalate, product, subject, description, summary] = t;
    // Skew volume towards recent days.
    const ageDays = Math.pow(rand(), 1.4) * 58;
    const created = new Date(now - ageDays * 86_400_000 - rand() * 3_600_000);
    const first = pick(FIRST);
    const last = pick(LAST);
    const name = `${first} ${last}`;
    const email = `${first}.${last}`.toLowerCase().normalize("NFD").replace(/[^a-z.]/g, "") + `${i % 7 === 0 ? i : ""}@example.com`;
    let status = weighted(STATUS_WEIGHTS(ageDays));
    const priority = templatePriority;
    let resolvedAt = null;
    if (status === "Resolved" || status === "Closed") {
      const [lo, hi] = RES_HOURS[priority];
      const hrs = between(lo, hi);
      resolvedAt = new Date(Math.min(created.getTime() + hrs * 3_600_000, now - 60_000));
    }
    const manual = i % 23 === 5; // a few records show the "manual review" path
    const mode = manual ? "fallback" : "demo";
    const finalCategory = manual ? "Other" : category;
    const finalPriority = manual ? "Medium" : priority;
    const dept = DEPT[finalCategory];
    if (manual && (status === "Resolved" || status === "Closed")) {
      status = "In Progress";
      resolvedAt = null;
    }
    const updated = resolvedAt ?? new Date(Math.min(created.getTime() + between(1, 30) * 3_600_000, now));

    const { rows } = await client.query(
      `INSERT INTO complaints (customer_name, customer_email, subject, description, product, submitted_on, status, category, priority,
                               department, requires_manual_review, idempotency_key, processed_via, is_demo, created_at, updated_at, resolved_at)
       VALUES ($1,$2,$3,$4,$5,$6::date,$7,$8,$9,$10,$11,$12,'seed',true,$13,$14,$15) RETURNING id, reference`,
      [name, email, subject, description, product, created.toISOString().slice(0, 10), status, finalCategory, finalPriority, dept, manual,
        `seed-${String(i).padStart(4, "0")}`, created, updated, resolvedAt],
    );
    const { id, reference } = rows[0];

    await client.query(
      `INSERT INTO ai_analyses (complaint_id, mode, provider, model, category, priority, sentiment, summary, suggested_department,
                                suggested_action, escalation_recommended, error, latency_ms, created_at)
       VALUES ($1,$2,'demo','deterministic-rules-v1',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [id, mode, finalCategory, finalPriority, manual ? "Neutral" : sentiment,
        manual ? `${subject} — automatic analysis unavailable; needs manual review.` : summary, dept,
        manual ? "Manual review required: read the complaint, set category and priority, and assign a department. (AI: demo fallback example)" : priority === "Critical" ? `Escalate to the duty manager today. ${ACTION[category]}` : ACTION[category],
        manual ? false : escalate, manual ? "Demo example of the fallback path (no live AI call was made)." : null, Math.round(between(3, 40)), created],
    );

    await client.query(
      "INSERT INTO complaint_events (complaint_id, event_type, new_value, actor, created_at) VALUES ($1,'created','New','seed · synthetic data',$2)",
      [id, created],
    );
    if (status !== "New") {
      await client.query(
        "INSERT INTO complaint_events (complaint_id, event_type, field, old_value, new_value, actor, created_at) VALUES ($1,'status_changed','status','New',$2,'Operations Staff',$3)",
        [id, status, updated],
      );
    }
    if (rand() < 0.35) {
      await client.query("INSERT INTO complaint_notes (complaint_id, author, body, created_at) VALUES ($1,'Operations Staff',$2,$3)", [
        id,
        pick(["Called the customer and confirmed the details.", "Waiting for photos from the customer.", "Raised with the supplier; ticket ref pending.", "Customer agreed to a follow-up call on Friday.", "Checked logs, issue reproduced on our side."]),
        new Date(created.getTime() + 2 * 3_600_000),
      ]);
    }
    await client.query(
      `INSERT INTO notifications (complaint_id, kind, recipient, subject, status, reason, workflow, created_at)
       VALUES ($1,'ops_new_complaint',NULL,$2,'pending','Demo data: no email was sent.','seed',$3)`,
      [id, `[FlowOps] New ${finalPriority} complaint ${reference}`, created],
    );
  }
  await client.query("COMMIT");
  console.log(`[seed] inserted ${COUNT} synthetic complaints (example.com addresses only).`);
} catch (err) {
  await client.query("ROLLBACK").catch(() => {});
  console.error(`[seed] failed: ${err.message}`);
  process.exitCode = 1;
} finally {
  await client.end();
}
