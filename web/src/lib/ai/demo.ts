import { DEFAULT_DEPARTMENT, type AiAnalysis, type Category, type Priority, type Sentiment } from "../domain";
import type { ComplaintForAnalysis } from "./prompt";

/**
 * Deterministic demo analysis. Used when no AI provider key is configured.
 * Same input → same output, so demos and tests are reproducible. Always labelled "demo" in the UI.
 */

const CATEGORY_RULES: Array<[Category, RegExp]> = [
  ["Billing", /\b(invoice|bill(ed|ing)?|charge[ds]?|overcharg\w*|refund|payment|subscription|price|vat|receipt|double[- ]charged)\b/i],
  ["Delivery", /\b(deliver(y|ed)?|shipping|shipped|courier|parcel|package|tracking|dispatch\w*|arriv\w*|late order|lost in transit)\b/i],
  ["Installation", /\b(install\w*|setup|set up|mount\w*|technician (did not|didn't) (come|arrive)|commission\w*|wiring|fitted|fitting)\b/i],
  ["Product Defect", /\b(defect\w*|broken|crack\w*|faulty|stopped working|dead on arrival|doa|leak\w*|overheat\w*|smoke|burn\w*|damaged|manufactur\w*)\b/i],
  ["Technical Support", /\b(error|bug|crash\w*|login|log in|password|app|software|firmware|update|wifi|wi-fi|connect\w*|sync\w*|outage|down|offline|not loading)\b/i],
  ["Customer Service", /\b(rude|unhelpful|no response|no reply|ignored|on hold|waited|call ?back|agent|staff|support team|complaint about (the )?service)\b/i],
];

const CRITICAL = /\b(fire|smoke|sparks?|burn(ing|t)?|electric shock|injur\w*|unsafe|danger\w*|gas leak|lawyer|legal action|solicitor|lawsuit|data breach|entire (site|office|team)|all (users|customers|staff))\b/i;
const HIGH = /\b(urgent\w*|asap|immediately|cannot work|can't work|unable to (use|work|access)|completely|not working at all|third time|again|still|repeated\w*|weeks?|business (is )?down|losing (money|customers))\b/i;
const LOW = /\b(question|wondering|minor|small issue|suggestion|cosmetic|just (wanted|curious)|clarif\w*)\b/i;

const NEGATIVE = /\b(angry|furious|unacceptable|disappoint\w*|terrible|awful|worst|frustrat\w*|ridiculous|disgust\w*|never again|cancel|annoy\w*|upset|poor|useless)\b/i;
const POSITIVE = /\b(thank(s| you)|appreciate|great|happy|love|pleased|excellent|helpful)\b/i;

const ACTIONS: Record<Category, string> = {
  Installation: "Contact the customer to confirm the site details and book a technician visit; check the original installation job notes.",
  "Technical Support": "Reproduce the issue with the customer's account details, check recent incidents and release notes, and reply with troubleshooting steps.",
  Billing: "Review the customer's invoices and payment history; if an error is confirmed, prepare a correction or refund request for manager approval.",
  Delivery: "Check the courier tracking record and warehouse dispatch log, then give the customer a confirmed delivery update.",
  "Product Defect": "Ask for photos and the serial number, log the fault with Quality Assurance, and offer the standard repair/replacement assessment.",
  "Customer Service": "Review the previous interactions, have a team lead contact the customer to acknowledge the experience, and agree next steps.",
  Other: "Read the complaint in full, contact the customer to clarify the request, and route it to the right team.",
};

function firstSentence(text: string, max = 220): string {
  const s = text.replace(/\s+/g, " ").trim();
  const m = s.match(/^(.{20,}?[.!?])(\s|$)/);
  const out = m ? m[1] : s;
  return out.length > max ? `${out.slice(0, max - 1).trimEnd()}…` : out;
}

export function demoAnalysis(c: ComplaintForAnalysis): AiAnalysis {
  const text = `${c.subject}\n${c.description}`;

  let category: Category = "Other";
  for (const [cat, re] of CATEGORY_RULES) {
    if (re.test(text)) {
      category = cat;
      break;
    }
  }

  let priority: Priority = "Medium";
  if (CRITICAL.test(text)) priority = "Critical";
  else if (HIGH.test(text)) priority = "High";
  else if (LOW.test(text)) priority = "Low";

  let sentiment: Sentiment = "Neutral";
  if (NEGATIVE.test(text) || priority === "Critical") sentiment = "Negative";
  else if (POSITIVE.test(text) && !HIGH.test(text)) sentiment = "Positive";
  else if (priority === "High") sentiment = "Negative";

  const escalation_recommended = priority === "Critical" || (priority === "High" && sentiment === "Negative" && /\b(third time|again|repeated\w*|still)\b/i.test(text));

  const summary = `${category} issue with ${c.product.trim()}: ${firstSentence(c.description)}`.slice(0, 300);

  let action = ACTIONS[category];
  if (priority === "Critical") action = `Escalate to the duty manager today. ${action}`;

  return {
    category,
    priority,
    sentiment,
    summary,
    suggested_department: DEFAULT_DEPARTMENT[category],
    suggested_next_action: action.slice(0, 500),
    escalation_recommended,
  };
}
