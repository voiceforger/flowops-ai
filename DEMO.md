# FlowOps AI — Demo script (≈ 4 minutes)

Before recording: `docker compose up -d`, then open <http://localhost:3010> and <http://localhost:5680> in two tabs. You can optionally reset the demo data first with `docker compose exec flowops-web node scripts/seed.mjs --reset`.

**1. The problem (15 s): Dashboard**
> "Support teams drown in unstructured complaints. FlowOps AI reads each one, classifies and prioritises it, routes it to the right department, and tracks it to resolution. Everything you see is synthetic data."

Point at the KPI cards, the 30-day volume chart, priority and category distribution, and the average resolution time ("calculated from N resolved records, so it's honest about its sample size").

**2. Submit a complaint (45 s): Submit Complaint**
Click **Fill with sample data** until the *EV charger … burning smell* example appears, then **Submit**.
> "The form validates input, then hands the complaint to an n8n workflow through a secured webhook."

The success panel appears: reference, **Critical**, escalation recommended, routed to a department.
> "The AI only recommends. Here it flags a safety issue as Critical and suggests escalation, but people make the decisions."

**3. Show the automation (45 s): n8n tab**
Open **complaint_intake_and_ai_analysis** and walk left to right: webhook with header auth → validation → duplicate check → AI analysis → second validation → one atomic PostgreSQL write → email-or-pending → execution log → response. Point at the red error branches.
> "Every failure has its own path. If the AI fails, the complaint is still saved with safe defaults and flagged for manual review. If there's no mail server, the notification is logged as pending. It never pretends an email was sent."

Optionally open **Executions** to show the run you just triggered.

**4. Work the case (45 s): Complaint detail**
Click **Open complaint**. Show the AI analysis card (mode badge, summary, suggested action), then change **Status → Resolved** and **Department**, and add an internal note.
> "Every change is saved to PostgreSQL with an audit trail, and moving to Resolved triggers a second n8n workflow that notifies the customer."

Scroll to **Activity** and **Notifications** to show the new entries.

**5. Find and report (30 s): Complaints and Reports**
Filter Complaints by **High + Critical** and **All unresolved**, then search for a customer name. Open **Reports**: switch to 90 days, point at resolution rate, median and 90th percentile, then click **Export CSV**.

**6. Operations view (30 s): Automation Status and Settings**
Show the health of PostgreSQL, n8n, AI and SMTP, the per-workflow counts, and the execution log. Click **Run daily summary now**. In **Settings**, run **Test AI analysis**.
> "API keys stay on the server and are never shown. The same build switches between OpenAI, Gemini and Groq, or this labelled demo mode, with one environment variable."

**7. Close (10 s)**
> "Next.js, n8n, PostgreSQL and Docker Compose. One command to run it, with tests and documented failure handling."
