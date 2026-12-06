// Prints the FlowOps n8n credentials as JSON for `n8n import:credentials`.
// Values come from environment variables only; n8n encrypts them with N8N_ENCRYPTION_KEY on import.
const env = (k, d = "") => (process.env[k] ?? d).trim();

const secret = env("FLOWOPS_INTERNAL_SECRET");
if (secret.length < 16) {
  console.error("[flowops] FLOWOPS_INTERNAL_SECRET must be at least 16 characters.");
  process.exit(1);
}

const smtpPort = Number(env("SMTP_PORT", "587")) || 587;
const credentials = [
  {
    id: "flowopsPostgres1",
    name: "FlowOps PostgreSQL",
    type: "postgres",
    data: {
      host: env("FLOWOPS_DB_HOST", "flowops-postgres"),
      port: Number(env("FLOWOPS_DB_PORT", "5432")),
      database: env("POSTGRES_DB", "flowops"),
      user: env("POSTGRES_USER", "flowops"),
      password: env("POSTGRES_PASSWORD"),
      ssl: "disable",
      allowUnauthorizedCerts: false,
    },
  },
  {
    id: "flowopsSecret001",
    name: "FlowOps Shared Secret",
    type: "httpHeaderAuth",
    data: { name: "x-flowops-secret", value: secret },
  },
  {
    id: "flowopsSmtp00001",
    name: "FlowOps SMTP",
    type: "smtp",
    // When SMTP_HOST is empty the workflows never reach the Send Email nodes (they log "pending").
    data: {
      host: env("SMTP_HOST", "smtp.invalid"),
      port: smtpPort,
      user: env("SMTP_USER"),
      password: env("SMTP_PASSWORD"),
      secure: env("SMTP_SECURE", smtpPort === 465 ? "true" : "false") === "true",
      disableStartTls: false,
    },
  },
];

process.stdout.write(JSON.stringify(credentials));
